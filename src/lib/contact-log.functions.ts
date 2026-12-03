/**
 * Contact log and untouched work (owner, Sep 28: things get assigned and sit; we need to see
 * that people have been contacted or jobs have been initiated).
 *
 * - logContact: one tap on a ticket or an opportunity — Called / Texted / Emailed / Visited
 *   plus an optional note. The database trigger stamps the item's contacted_at, moves an Open
 *   opportunity to Contacted, and writes a ticket timeline entry. With "They asked to try again
 *   on" (owner, Oct 9) the same save puts the item's follow-up on hold until that day, the note
 *   as the reason — the assignee may, as well as a manager (lib/followup-holds.ts); without a
 *   date, a contact ends a finished hold's "Back from hold" state.
 * - listUntouched: everything assigned and neither started nor contacted, from the SQL
 *   definition in crm_untouched() (RLS: a technician sees their own, the office everyone's).
 *   Each row carries its admin-set limit so the UI can grade it: muted before the limit, red
 *   past it. The reminder pass escalates the red ones to admins (notify.server.ts).
 *   A TICKET is untouched in a new sense since Nov 13 (owner: "give it the new meaning for
 *   untouched tickets"): its date has passed, it is still assigned and nobody has started it;
 *   crm_untouched() returns it only once it is past the limit, counted in working days, so a
 *   ticket row is always red. Each ticket row carries its date and the working days it is late.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database } from "@/integrations/supabase/types";
import { easternYmd } from "@/lib/field-day";
import {
  CONTACT_HOLD_NEEDS_NOTE,
  CONTACT_HOLD_NOTE_TOO_LONG,
  HOLD_ASSIGNEE_OR_MANAGER,
  HOLD_REASON_MAX,
  NO_FOLLOWUP_TO_HOLD,
  backFromHold,
  holdDateProblem,
} from "@/lib/followup-holds";
import { canManageFollowup } from "@/lib/followup-rules";
import { type MentionOutcome, NO_MENTIONS, opportunityWhat } from "@/lib/mentions";
import { techVisibleOnSave } from "@/lib/tech-visible";
import { ticketLate } from "@/lib/ticket-reminders";
import { officeDay } from "@/lib/working-days";

export type ContactLogRow = Database["public"]["Tables"]["crm_contact_log"]["Row"];
export type UntouchedRow = Database["public"]["Functions"]["crm_untouched"]["Returns"][number] & {
  /** A ticket's date (YYYY-MM-DD), when it could be read; opportunities have none. */
  due_day?: string | null;
  /**
   * Working days a ticket has sat past its date — or since it was assigned, when that was
   * later (lib/ticket-reminders.ts ticketLate), as of the office's day.
   */
  late_days?: number | null;
};

export const CONTACT_METHODS = ["called", "texted", "emailed", "visited", "other"] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];
export const CONTACT_METHOD_LABELS: Record<ContactMethod, string> = {
  called: "Called",
  texted: "Texted",
  emailed: "Emailed",
  visited: "Visited",
  other: "Other",
};
/**
 * A plain log note that is not a contact ("Expected close moved from … to …", owner, Oct 1): it
 * is listed with the contacts but does not stamp contacted_at or move an Open opportunity to
 * Contacted (crm_contact_log_apply skips it). Not one of the one-tap buttons.
 */
export const LOG_NOTE_METHOD = "note";
/**
 * The timeline (owner, Oct 14): a comment someone wrote (the Comment button; @mentions tell
 * people), and "Service done", written by the close-out with a brief summary. Neither is a
 * contact: the database trigger stamps nothing and moves nothing for them, as for a note.
 */
export const COMMENT_METHOD = "comment";
export const SERVICE_DONE_METHOD = "service";
/** The label a logged row shows: the contact method, "Note", "Comment" or "Service done". */
export const contactMethodLabel = (method: string): string =>
  method === LOG_NOTE_METHOD
    ? "Note"
    : method === COMMENT_METHOD
      ? "Comment"
      : method === SERVICE_DONE_METHOD
        ? "Service done"
        : CONTACT_METHOD_LABELS[
            (CONTACT_METHODS as readonly string[]).includes(method)
              ? (method as ContactMethod)
              : "other"
          ];
export const CONTACT_KINDS = ["ticket", "opportunity"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

type Ctx = { supabase: SupabaseClient<Database>; userId: string };
async function myProfile(ctx: Ctx) {
  const { data } = await ctx.supabase
    .from("profiles")
    .select("role, access, technician, full_name, email")
    .eq("id", ctx.userId)
    .maybeSingle();
  return {
    role: data?.role ?? null,
    access: data?.access ?? null,
    technician: data?.technician ?? false,
    name: (data?.full_name ?? "").trim() || data?.email || null,
  };
}

/** Whole days since `iso` (0 for today); null when unknown. */
export function daysSince(iso: string | null, now = new Date()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / 86400000));
}
/**
 * Past the admin limit: the row turns red and the reminder pass escalates it. A ticket row is
 * always past it (Nov 13: the database returns a ticket only once it is ticket_untouched_days
 * working days past its date); an opportunity is graded from the day it was assigned.
 */
export function isPastLimit(
  row: {
    kind?: string | null | undefined;
    assigned_at: string | null;
    limit_days: UntouchedRow["limit_days"];
  },
  now = new Date(),
) {
  if (row.kind === "ticket") return true;
  const d = daysSince(row.assigned_at, now);
  return d !== null && d >= row.limit_days;
}

const logSchema = z.object({
  kind: z.enum(CONTACT_KINDS),
  item_id: z.string().uuid(),
  /** A contact method, or "comment" (owner, Oct 14): a comment needs its text (checked below). */
  method: z.enum([...CONTACT_METHODS, COMMENT_METHOD]),
  note: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((v) => (v ? v : null)),
  /** "They asked to try again on" (YYYY-MM-DD): hold the follow-up until then (owner, Oct 9). */
  try_again_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /**
   * "Viewable to technicians" (owner, Nov 17; lib/tech-visible.ts): the office's checkbox on a
   * ticket entry. A technician-only writer's entry is always viewable, whatever is sent.
   */
  tech_visible: z.boolean().optional(),
});
export type LogContactInput = z.input<typeof logSchema>;
export const COMMENT_NEEDS_TEXT = "Write the comment first.";

/**
 * The logged row, the hold the same save set (null when no date was given), and the @mentions
 * in the note: how many people were told, or why they were not (owner, Oct 14).
 */
export type LogContactResult = ContactLogRow &
  MentionOutcome & {
    hold: { until: string; hold_count: number } | null;
  };

/**
 * Where a contact log note's @mention happened, for the notice's title: the customer first, then
 * "Ticket #6016" or "Opportunity: Courthouse roof" (owner, Dec 3, 2026: "go on all 3").
 */
async function contactPlace(
  sb: Ctx["supabase"],
  kind: ContactKind,
  itemId: string,
): Promise<{ customer: string | null; what: string; url: string }> {
  if (kind === "ticket") {
    const { data } = await sb
      .from("service_jobs")
      .select("number, customer_name")
      .eq("id", itemId)
      .maybeSingle();
    return {
      customer: data?.customer_name ?? null,
      what: data ? `Ticket #${data.number}` : "A ticket",
      url: `/service?id=${itemId}`,
    };
  }
  const { data } = await sb
    .from("crm_opportunities")
    .select("title, account_id")
    .eq("id", itemId)
    .maybeSingle();
  return {
    customer: data
      ? await (await import("@/lib/mention-notify")).accountName(sb, data.account_id)
      : null,
    what: data ? opportunityWhat(data.title) : "An opportunity",
    url: `/opportunities?id=${itemId}`,
  };
}

export const logContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => logSchema.parse(d))
  .handler(async ({ data, context }): Promise<LogContactResult> => {
    // A deleted opportunity takes no contact: the log's trigger would move it Open → Contacted.
    if (data.kind === "opportunity") {
      const { assertLiveOpportunity } = await import("@/lib/opportunities.functions");
      await assertLiveOpportunity(context.supabase, data.item_id);
    }
    if (data.method === COMMENT_METHOD && !data.note) throw new Error(COMMENT_NEEDS_TEXT);
    const p = await myProfile(context);
    const by_name = p.name;
    const today = easternYmd();
    // The item's open follow-up: the one a date holds, or the one whose finished hold a plain
    // contact ends. Every column (the hold columns arrive with 20261009150000).
    const { data: fus, error: fuErr } = await context.supabase
      .from("crm_followups")
      .select("*")
      .eq("kind", data.kind)
      .eq("item_id", data.item_id)
      .eq("status", "open")
      .limit(1);
    if (fuErr) throw new Error(fuErr.message);
    const followup = fus?.[0] ?? null;
    if (data.try_again_on) {
      // Everything checked before anything is written: the save is the contact AND the hold.
      const problem = holdDateProblem(data.try_again_on, today);
      if (problem) throw new Error(problem);
      if (!data.note) throw new Error(CONTACT_HOLD_NEEDS_NOTE);
      if (data.note.length > HOLD_REASON_MAX) throw new Error(CONTACT_HOLD_NOTE_TOO_LONG);
      if (!followup) throw new Error(NO_FOLLOWUP_TO_HOLD);
      // Owner, Oct 9: a logged contact with a date is a recorded reason — the assignee may hold
      // their own follow-up; the database function says the same.
      if (!(canManageFollowup(p) || followup.assignee_id === context.userId))
        throw new Error(HOLD_ASSIGNEE_OR_MANAGER);
    }
    const { data: row, error } = await context.supabase
      .from("crm_contact_log")
      .insert({
        kind: data.kind,
        item_id: data.item_id,
        method: data.method,
        note: data.note,
        by_user: context.userId,
        by_name,
        tech_visible: techVisibleOnSave({
          profile: p,
          kind: data.kind,
          method: data.method,
          ticked: data.tech_visible,
        }),
      })
      .select("*")
      .single();
    if (error) {
      // RLS: the item is not one this user may see (or it was deleted).
      if (error.code === "42501")
        throw new Error("You cannot log a contact on this item (no access to it)");
      throw new Error(error.message);
    }
    // @mentions in the note (owner, Oct 14): told before the hold is set, so a hold problem never
    // loses them. sendMentions never throws; its outcome rides back on the row.
    let mentions: MentionOutcome = NO_MENTIONS;
    if (data.note?.includes("@")) {
      const { sendMentions } = await import("@/lib/mention-notify");
      const place = await contactPlace(context.supabase, data.kind, data.item_id);
      mentions = await sendMentions(context, {
        text: data.note,
        writer: by_name ?? "Someone",
        customer: place.customer,
        what: place.what,
        url: place.url,
      });
    }
    if (data.try_again_on && followup && data.note) {
      const { holdFollowup } = await import("@/lib/followups.functions");
      try {
        const hold = await holdFollowup(context.supabase, {
          followupId: followup.id,
          kind: followup.kind,
          itemId: followup.item_id,
          until: data.try_again_on,
          reason: data.note,
          via: "contact",
          today,
          actor: { id: context.userId, name: by_name },
        });
        return { ...row, ...mentions, hold };
      } catch (e) {
        // The contact is on record; say plainly that the hold is not.
        const msg = e instanceof Error ? e.message : String(e);
        throw new Error(`The contact was logged, but the hold was not set: ${msg}`);
      }
    }
    // A contact after a hold ended (owner's #5): the "Back from hold" state ends with it. A hold
    // still running is left alone — its date stands.
    if (followup && backFromHold(followup, today, (iso) => easternYmd(new Date(iso)))) {
      const { clearFollowupHold } = await import("@/lib/followups.functions");
      await clearFollowupHold(context.supabase, followup.id);
    }
    return { ...row, ...mentions, hold: null };
  });

/**
 * Tick or untick "Viewable to technicians" on an entry already on a ticket (owner, Nov 17). The
 * database decides who may (the office; contact_log_set_tech_visible) and answers what the entry
 * now holds; its refusal reaches the screen in its own plain words.
 */
export const setContactTechVisible = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.number().int().positive(), on: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ id: number; tech_visible: boolean }> => {
    const { data: now, error } = await context.supabase.rpc("contact_log_set_tech_visible", {
      p_id: data.id,
      p_on: data.on,
    });
    if (error) throw new Error(error.message);
    if (now !== data.on) throw new Error("The change was not saved. Try again.");
    return { id: data.id, tech_visible: now };
  });

export const listContactLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ kind: z.enum(CONTACT_KINDS), item_id: z.string().uuid() }).parse(d),
  )
  .handler(({ data, context }): Promise<ContactLogRow[]> =>
    readContactLog(context.supabase, data.kind, data.item_id),
  );

/**
 * listContactLog's read as a plain function (Nov 10, speed finding 4): the ticket's one bundle
 * read runs it for the ticket too. The rows are the database's row security's, as before.
 */
export async function readContactLog(
  sb: SupabaseClient<Database>,
  kind: (typeof CONTACT_KINDS)[number],
  itemId: string,
): Promise<ContactLogRow[]> {
  const { data: rows, error } = await sb
    .from("crm_contact_log")
    .select("*")
    .eq("kind", kind)
    .eq("item_id", itemId)
    .order("at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return rows ?? [];
}

/** Untouched items this user may see, oldest assignment first. */
export const listUntouched = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UntouchedRow[]> => {
    const { data, error } = await context.supabase.rpc("crm_untouched");
    if (error) throw new Error(error.message);
    const rows: UntouchedRow[] = [...(data ?? [])].sort((a, b) =>
      (a.assigned_at ?? "").localeCompare(b.assigned_at ?? ""),
    );
    // A ticket's tag says how late it is: its date, read under the caller's own row security.
    // Unreadable (it should not be: the ticket itself was): the tag says "Untouched" alone.
    const ticketIds = rows.filter((r) => r.kind === "ticket").map((r) => r.item_id);
    if (ticketIds.length) {
      const { data: jobs } = await context.supabase
        .from("service_jobs")
        .select("id, scheduled_date, assigned_at")
        .in("id", ticketIds);
      const today = officeDay(new Date());
      const byId = new Map((jobs ?? []).map((j) => [j.id, j]));
      for (const r of rows) {
        const j = r.kind === "ticket" ? byId.get(r.item_id) : undefined;
        if (!j?.scheduled_date) continue;
        r.due_day = j.scheduled_date;
        r.late_days = ticketLate(j.scheduled_date, j.assigned_at ?? r.assigned_at, today).days;
      }
    }
    return rows;
  });
