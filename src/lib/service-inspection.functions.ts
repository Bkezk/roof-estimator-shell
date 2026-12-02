/**
 * Inspection tickets (owner, Sep 30; src/lib/inspection.ts has the rules): the checklist the
 * admin keeps (inspection_checklist_items, Setup › Inspection checklist), the answers saved on the
 * ticket (service_jobs.inspection), and — from a completed inspection, at the office's choice —
 * a repair ticket linked back to it (service_jobs.from_job_id). "Create bid" is a link to the
 * estimator with the customer prefilled (bidPrefillFromInspection) and the ticket's id in the URL;
 * the estimator's first save links the new bid back (bids.from_job_id, linkBidToInspection), and
 * only then is the outcome "bid" recorded (owner, Nov 9). Nothing is created automatically.
 *
 * Access: Service. A technician saves only their own ticket's inspection, not once the office
 * has invoiced or closed it; only the office creates the repair ticket.
 *
 * Owner, Oct 12 (the inspection close-out flow): the checklist saves as it is answered (the
 * close-out and the ticket page autosave through saveTicketInspection; no Save button), the
 * "Recommend repairs" switch rides in the same JSON, and what the office chose afterwards is
 * recorded on the ticket (inspection_outcome: repair_ticket by createRepairFromInspection, bid or
 * none by setInspectionOutcome) with who and when, for the "Outcome: …" line.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database, Json } from "@/integrations/supabase/types";
import { canAccess, dispatchesTickets, isOffice, managesTickets } from "@/lib/access";
import { INSPECTION_OUTCOMES, type InspectionOutcome } from "@/lib/inspection";
import {
  outcomeAfterDelete,
  outcomeAfterRestore,
  repairDeletedNote,
  repairRestoredNote,
} from "@/lib/inspection-outcome-follows";
import { officeStageMessage } from "@/lib/office-stage-message";
import { ticketDateProblem } from "@/lib/ticket-date";
import type { TicketDuplicateAnswer } from "@/lib/ticket-duplicate";
import { duplicateTicketAsk, noteMadeAnyway } from "@/lib/ticket-duplicate.server";
import {
  inspectionComplete,
  inspectionFindings,
  inspectionSchema,
  parseInspection,
  repairTicketText,
  type ChecklistItem,
  type Inspection,
} from "@/lib/inspection";
import { isOfficeStage } from "@/lib/ticket-stages";
import {
  moveOpportunityFromTicket,
  movedByTicket,
  keptByBid,
  syncOpportunityFromBid,
  type OpportunityMove,
  type OpportunityMoved,
} from "@/lib/opportunities.functions";
import {
  NO_ACTION_ANSWERS,
  noActionAnswerNote,
  oppStillOpen,
  type NoActionAnswer,
} from "@/lib/ticket-moves";

type Ctx = { supabase: SupabaseClient<Database>; userId: string };
type JobRow = Database["public"]["Tables"]["service_jobs"]["Row"];

async function me(ctx: Ctx) {
  const { data } = await ctx.supabase
    .from("profiles")
    .select("role, access, technician, full_name, email")
    .eq("id", ctx.userId)
    .maybeSingle();
  if (!data || !(canAccess(data, "service") || canAccess(data, "customers")))
    throw new Error("Forbidden: Service access required");
  return data;
}
const nameOf = (p: { full_name: string | null; email: string }) =>
  (p.full_name ?? "").trim() || p.email;
const isTech = (p: { technician: boolean; role: string }) => !isOffice(p);

// ── The checklist ─────────────────────────────────────────────────────────────────────────

export const listChecklistItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ChecklistItem[]> => {
    const { data: p } = await context.supabase
      .from("profiles")
      .select("role, access")
      .eq("id", context.userId)
      .maybeSingle();
    if (!p || !(canAccess(p, "service") || canAccess(p, "customers") || p.role === "admin"))
      throw new Error("Forbidden: Service access required");
    const { data, error } = await context.supabase
      .from("inspection_checklist_items")
      .select("id, label, sort")
      .order("sort")
      .order("label");
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/**
 * Replace the checklist with this list, in this order (admins and Estimate Pricing, as the other
 * service settings). Items left out are removed; inspections already done keep their answers
 * and labels (they are stored on the ticket).
 */
export const saveChecklistItems = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        items: z
          .array(
            z.object({
              id: z.string().uuid().optional(),
              label: z.string().trim().min(1, "Every item needs a label").max(80),
            }),
          )
          .max(60),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ChecklistItem[]> => {
    const sb = context.supabase;
    const { data: p } = await sb
      .from("profiles")
      .select("role, access")
      .eq("id", context.userId)
      .maybeSingle();
    if (!p || !(p.role === "admin" || canAccess(p, "pricing")))
      throw new Error("Forbidden: only an admin (or Estimate Pricing) edits the checklist");
    const labels = data.items.map((i) => i.label.toLowerCase());
    const dup = labels.find((l, i) => labels.indexOf(l) !== i);
    if (dup) throw new Error(`"${data.items[labels.indexOf(dup)]!.label}" is on the list twice`);
    // One transaction for the whole list (Nov 10; save_checklist_items, 20261110214000): rows left
    // out are removed, the rest updated or added in this order, and a changed order leaves one
    // "moved" line in Setup's History. Row by row, a failure halfway left half a list and a
    // reorder could not be described.
    const { error: sErr } = await sb.rpc("save_checklist_items", {
      p_items: data.items.map((i) => ({ ...(i.id ? { id: i.id } : {}), label: i.label })),
    });
    if (sErr) throw new Error(sErr.message);
    const { data: rows, error } = await sb
      .from("inspection_checklist_items")
      .select("id, label, sort")
      .order("sort")
      .order("label");
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

// ── A ticket's inspection ─────────────────────────────────────────────────────────────────

export interface LinkedTicket {
  id: string;
  number: number;
  service_type: string;
  stage: string;
  /** When the tech marked it Done, for "From inspection #6058 — Done, Nov 9" (owner, Nov 9). */
  completed_at: string | null;
}
/** A bid started from this inspection (bids.from_job_id; owner, Nov 9). */
export interface LinkedBid {
  id: string;
  name: string;
  status: string;
  created_at: string;
}
/** What the office chose after the inspection, as the panel shows it. */
export interface OutcomeRecord {
  outcome: InspectionOutcome;
  at: string | null;
  /** The chooser's name (profiles), or null when unknown. */
  by: string | null;
}
export interface TicketInspection {
  inspection: Inspection | null;
  checklist: ChecklistItem[];
  /** Tickets created from this inspection (repair tickets). */
  created: LinkedTicket[];
  /** Bids started from this inspection, oldest first (none when the reader lacks Estimate access). */
  bids: LinkedBid[];
  /** The recorded outcome (service_jobs.inspection_outcome*), null until chosen. */
  outcome: OutcomeRecord | null;
  /** The site's address parts, for "Create bid". */
  site: {
    address1: string | null;
    address2: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
  } | null;
  /**
   * Who closed the inspection out (the name on the timeline's latest move to Done), for "Tyler
   * Reed recommended repairs" above the office's choices (owner, Nov 13); null when unknown.
   */
  closed_out_by?: string | null;
  /**
   * "No action needed" on an inspection that came from an opportunity (owner, Nov 13): the
   * opportunity as the question names it, and the office's answer once given. Only for the people
   * who answer (the office or a manager) and only while the outcome is "No action needed"; absent
   * otherwise.
   */
  opportunity?: OpportunityQuestion | null;
}
/** The opportunity behind a "No action needed" inspection, and what the office answered. */
export interface OpportunityQuestion {
  id: string;
  title: string;
  status: string;
  /** The office's answer since the outcome was recorded, or null: the question is still open. */
  answer: NoActionAnswer | null;
}

export const getTicketInspection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(({ data, context }): Promise<TicketInspection> =>
    readTicketInspection(context, data.id),
  );

/**
 * getTicketInspection's read as a plain function (Nov 10, speed finding 4): the ticket's one
 * bundle read (service-field.functions.ts getTicketBundle) runs it for an inspection ticket, so
 * the page does not ask again. The same access rule, checked here.
 */
export async function readTicketInspection(context: Ctx, id: string): Promise<TicketInspection> {
  const p = await me(context);
  const sb = context.supabase;
  const { data: job, error } = await sb
    .from("service_jobs")
    .select(
      "id, site_id, inspection, inspection_outcome, inspection_outcome_at, inspection_outcome_by, from_opportunity_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!job) throw new Error("Ticket not found");
  const [items, created, site, chooser, bids, doneBy] = await Promise.all([
    sb.from("inspection_checklist_items").select("id, label, sort").order("sort").order("label"),
    sb
      .from("service_jobs")
      .select("id, number, service_type, stage, completed_at")
      .eq("from_job_id", job.id)
      .is("deleted_at", null)
      .order("created_at"),
    job.site_id
      ? sb
          .from("crm_sites")
          .select("address1, address2, city, state, zip")
          .eq("id", job.site_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    job.inspection_outcome_by
      ? sb
          .from("profiles")
          .select("full_name, email")
          .eq("id", job.inspection_outcome_by)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // Bids started from this inspection (bids.from_job_id; owner, Nov 9). Under the bids' own
    // RLS: a Service user without Estimate access reads none, and the panel lists none.
    sb
      .from("bids")
      .select("id, name, status, created_at")
      .eq("from_job_id", job.id)
      .is("deleted_at", null)
      .order("created_at"),
    // Who closed it out: the latest move to Done on the timeline (the database writes it).
    sb
      .from("service_job_events")
      .select("by_name")
      .eq("service_job_id", job.id)
      .eq("kind", "stage")
      .eq("stage", "done")
      .order("at", { ascending: false })
      .limit(1),
  ]);
  if (items.error) throw new Error(items.error.message);
  if (created.error) throw new Error(created.error.message);
  if (bids.error) throw new Error(bids.error.message);
  const outcome = asOutcome(job.inspection_outcome);
  const opportunity =
    outcome === "none" && job.from_opportunity_id && dispatchesTickets(p)
      ? await readOpportunityQuestion(context, {
          id: job.id,
          inspection_outcome_at: job.inspection_outcome_at ?? null,
        })
      : null;
  return {
    inspection: parseInspection(job.inspection),
    checklist: items.data ?? [],
    created: created.data ?? [],
    bids: bids.data ?? [],
    outcome: outcome
      ? {
          outcome,
          at: job.inspection_outcome_at ?? null,
          by: chooser.data ? nameOf(chooser.data) : null,
        }
      : null,
    site: site.data ?? null,
    closed_out_by: closerName(doneBy.data?.[0]?.by_name),
    ...(opportunity ? { opportunity } : {}),
  };
}

/**
 * The opportunity a "No action needed" inspection came from, for the question that follows (owner,
 * Nov 13). Its title and status come from the database function ticket_opportunity
 * (20261113100000), which answers the people who are asked (the office dispatches tickets without
 * always having Customers access) and nobody else — only the title and the status, only for the
 * ticket's own opportunity. Nothing is read with the server's rights. Null when the opportunity is
 * gone or deleted. The answer is the latest one on the ticket's timeline since the outcome was
 * recorded (service_job_events.meta.opportunity_answer), so pressing "No action needed" again
 * asks again.
 */
async function readOpportunityQuestion(
  ctx: Ctx,
  job: { id: string; inspection_outcome_at: string | null },
): Promise<OpportunityQuestion | null> {
  const [opp, events] = await Promise.all([
    ctx.supabase.rpc("ticket_opportunity", { p_job: job.id }),
    ctx.supabase
      .from("service_job_events")
      .select("at, meta")
      .eq("service_job_id", job.id)
      .eq("kind", "note")
      .not("meta", "is", null)
      .order("at", { ascending: false })
      .limit(100),
  ]);
  if (opp.error) {
    // Before the migration is applied there is no function: nothing is asked.
    if (opp.error.code === "PGRST202") return null;
    throw new Error(opp.error.message);
  }
  const found = opp.data as { id: string; title: string; status: string } | null;
  if (!found?.id) return null;
  const answerOf = (meta: Json | null) =>
    (meta as { opportunity_answer?: string } | null)?.opportunity_answer;
  const last = (events.data ?? [])
    .filter((e) => !!answerOf(e.meta))
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const said = last ? answerOf(last.meta) : undefined;
  const fresh =
    !!last &&
    (!job.inspection_outcome_at ||
      new Date(last.at).getTime() >= new Date(job.inspection_outcome_at).getTime());
  return {
    id: found.id,
    title: found.title,
    status: found.status,
    answer:
      fresh && (NO_ACTION_ANSWERS as readonly string[]).includes(said ?? "")
        ? (said as NoActionAnswer)
        : null,
  };
}

/** The name on the move to Done; a move nobody made (the log says "system") has none. */
const closerName = (v: string | null | undefined): string | null => {
  const name = (v ?? "").trim();
  return name && name.toLowerCase() !== "system" ? name : null;
};

const asOutcome = (v: string | null | undefined): InspectionOutcome | null =>
  (INSPECTION_OUTCOMES as readonly string[]).includes(v ?? "") ? (v as InspectionOutcome) : null;

/**
 * Save the checklist answers, the "Recommend repairs" switch and the (legacy) notes — the tech on
 * their own ticket, or the office. The close-out and the ticket page autosave here as the
 * answers change (owner, Oct 12: no Save button); a field left out keeps its saved value.
 */
export const saveTicketInspection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        inspection: inspectionSchema
          .pick({
            items: true,
            notes: true,
            recommend_repairs: true,
            inspected_on: true,
            grade: true,
          })
          .partial({ notes: true, recommend_repairs: true, inspected_on: true, grade: true }),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Inspection> => {
    const p = await me(context);
    if (!canAccess(p, "service")) throw new Error("Forbidden: Service access required");
    const sb = context.supabase;
    const { data: job, error: jErr } = await sb
      .from("service_jobs")
      .select("id, technician_id, stage, service_type, inspection")
      .eq("id", data.id)
      .maybeSingle();
    if (jErr) throw new Error(jErr.message);
    if (!job) throw new Error("Ticket not found");
    if (job.service_type !== "inspection")
      throw new Error("Only an Inspection ticket has an inspection checklist");
    const before = parseInspection(job.inspection);
    if (isTech(p)) {
      if (job.technician_id !== context.userId)
        throw new Error("This ticket is assigned to someone else");
      // Authorized is still under review (owner, Oct 6): the message says which it is.
      if (isOfficeStage(job.stage))
        throw new Error(`${officeStageMessage(job.stage)}; ask the office to change it`);
    }
    const ins: Inspection = {
      v: 1,
      items: data.inspection.items,
      notes: data.inspection.notes ?? before?.notes ?? "",
      recommend_repairs: data.inspection.recommend_repairs ?? before?.recommend_repairs ?? false,
      // Property Inspected / Property Grade (phase 2): kept when a save leaves them out.
      inspected_on: data.inspection.inspected_on ?? before?.inspected_on ?? null,
      grade: data.inspection.grade ?? before?.grade ?? null,
      saved_at: new Date().toISOString(),
      saved_by: nameOf(p),
    };
    const { data: row, error } = await sb
      .from("service_jobs")
      .update({ inspection: ins as unknown as Json, updated_by_name: nameOf(p) })
      .eq("id", job.id)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row)
      throw new Error("Only the assigned technician, the office or an admin can edit this ticket");
    return ins;
  });

/**
 * "Create repair ticket" from a completed inspection: a new Open ticket for the same customer,
 * site and contact (PO #, labor rate as on the inspection), its description and notes prefilled
 * from the Issue items, linked back (from_job_id). Managers and admins only (owner, Oct 1: "The
 * manager creates the tickets"); unassigned. One per inspection: a second call returns the
 * first one (`existing: true`) instead of making another. An inspection with no saved checklist
 * gets one too (owner, Dec 2, 2026): its description is "From inspection #N", with the closing
 * notes when the ticket has any.
 */
export const createRepairFromInspection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        /** Repair (Leak until Nov 2), Warranty (owner, Oct 12) or Other: the repair ticket's type. */
        service_type: z.enum(["repair", "warranty", "other"]),
        /** The repair ticket's date (every ticket has one — owner, Oct 1). */
        scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        /**
         * "Make it anyway" (owner, Dec 1, 2026): without it a repair ticket that looks like one
         * made for this property in the last 24 hours is not made, and the answer is the
         * question (lib/ticket-duplicate.ts).
         */
        confirm_duplicate: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<
      ({ id: string; number: number; existing: boolean } & OpportunityMoved) | TicketDuplicateAnswer
    > => {
      const p = await me(context);
      if (!canAccess(p, "service") || !managesTickets(p))
        throw new Error("Only a manager creates a repair ticket");
      const sb = context.supabase;
      const { data: src, error } = await sb
        .from("service_jobs")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!src) throw new Error("Ticket not found");
      const job = src as JobRow;
      if (job.service_type !== "inspection") throw new Error("This ticket is not an inspection");
      // Idempotent (audit, Oct 2: a double click made two repair tickets): the inspection's live
      // repair ticket, when there is one, is returned instead of inserting another.
      const already = await repairTicketOf(sb, job.id);
      if (already) return { ...already, existing: true };
      if (!inspectionComplete(job.stage))
        throw new Error("The inspection is not done yet; mark it Done first");
      const dateProblem = ticketDateProblem({ scheduled_date: data.scheduled_date });
      if (dateProblem) throw new Error(dateProblem);
      // A finished inspection with no saved checklist still gets its repair ticket (owner, Dec
      // 2, 2026: "go with 1 on the inspection set to done with no checklist saved": the three
      // buttons are shown anyway, because the office can still move the job on). Until then
      // this refused when the ticket held no checklist, and a ticket set to Done by hand was a
      // dead end. Every other rule above and below stands.
      //
      // The findings note is the ticket's closing_notes since Oct 12 (one notes box); an older
      // inspection's own notes still win when it has them. With no checklist there are no rows:
      // the description says where the ticket came from, and the closing notes when there are
      // any (inspection.ts inspectionFindings).
      const text = repairTicketText(
        job.number,
        inspectionFindings(parseInspection(job.inspection), job.closing_notes),
      );
      // The same ticket made twice (owner, Dec 1, 2026: "if someone makes the same ticket for
      // the same property within 24 hours we need a popup that says are you sure"). Another
      // ticket of this type made for this property in the last 24 hours: nothing is written,
      // the answer is what was found, and "Make it anyway" sends this again with
      // confirm_duplicate (lib/ticket-duplicate.ts). This inspection's own repair ticket is not
      // this question: it was answered above (`already`).
      const same = await duplicateTicketAsk(
        sb,
        { service_type: data.service_type, account_id: job.account_id, site_id: job.site_id },
        data.confirm_duplicate,
      );
      if (same.stop) return same.stop;
      const { data: row, error: iErr } = await sb
        .from("service_jobs")
        .insert({
          account_id: job.account_id,
          site_id: job.site_id,
          contact_id: job.contact_id,
          customer_name: job.customer_name,
          site_name: job.site_name,
          site_address: job.site_address,
          labor_rate_kind: job.labor_rate_kind,
          po_number: job.po_number,
          description: text.description,
          notes: text.notes || null,
          service_type: data.service_type,
          scheduled_date: data.scheduled_date,
          stage: "open",
          from_job_id: job.id,
          created_by: context.userId,
          updated_by_name: nameOf(p),
        })
        .select("*")
        .single();
      if (iErr) {
        // Two requests at once: the second trips service_jobs_from_job_live_idx (migration
        // 20261002120000) and gets the first one's ticket.
        if (iErr.code === "23505") {
          const made = await repairTicketOf(sb, job.id);
          if (made) return { ...made, existing: true };
        }
        throw new Error(iErr.message);
      }
      // "Make it anyway" was pressed: the choice is one line in the new ticket's activity.
      await noteMadeAnyway(sb, row.id, same.found, { id: context.userId, name: nameOf(p) });
      await sb.from("service_job_events").insert({
        service_job_id: job.id,
        kind: "note",
        note: `Repair ticket #${row.number} created from this inspection`,
        by_user: context.userId,
        by_name: nameOf(p),
        meta: { created_job_id: row.id } as Json,
      });
      // The outcome (owner, Oct 12): a repair ticket came of this inspection.
      await recordOutcome(sb, job.id, "repair_ticket", context.userId, nameOf(p));
      // "Opened", to the people on the tickets' Each step line, as for a ticket made by hand
      // (owner, Nov 18, of the audit: a repair ticket made here told nobody until someone
      // scheduled it). Never fails the creation: the ticket is already made.
      try {
        const { afterTicketStage } = await import("@/lib/ticket-events.server");
        await afterTicketStage(row, null, { id: context.userId, name: nameOf(p) }, sb);
      } catch (e) {
        console.error(
          `createRepairFromInspection: the Opened notice for ticket #${row.number} was not sent: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      // The repair ticket took the inspection's opportunity as it was written (the database,
      // 20261113100000), and a repair ticket wins it (owner, Nov 13).
      return {
        id: row.id,
        number: row.number,
        existing: false,
        ...(await movedByTicket(context, row.id)),
      };
    },
  );

/** Stamp what came of the inspection: the choice, who, when (service_jobs.inspection_outcome*). */
async function recordOutcome(
  sb: SupabaseClient<Database>,
  jobId: string,
  outcome: InspectionOutcome,
  userId: string,
  name: string,
): Promise<{ at: string }> {
  const at = new Date().toISOString();
  const { error } = await sb
    .from("service_jobs")
    .update({
      inspection_outcome: outcome,
      inspection_outcome_at: at,
      inspection_outcome_by: userId,
      updated_by_name: name,
    })
    .eq("id", jobId);
  if (error) throw new Error(error.message);
  return { at };
}

/**
 * "No action needed" or "Create bid" pressed on a completed inspection (owner, Oct 12): records
 * the outcome on the ticket — the office or a manager (dispatchesTickets: anyone with Service
 * access who is not technician-only, the people the After the inspection panel shows to). A
 * repair ticket records itself (createRepairFromInspection). The choice can be changed: the
 * latest press wins, and the timeline keeps each.
 *
 * "No action needed" is a manager's or an admin's (owner, Nov 18, of the audit): it takes the
 * inspection off the Owner page's Needs attention list, and any office user could press it on
 * an inspection that found problems. It can be taken back (clearInspectionOutcome), and the
 * database clears it when the inspection is reopened (20261118170000).
 */
export const setInspectionOutcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), outcome: z.enum(["bid", "none"]) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<OutcomeRecord> => {
    const p = await me(context);
    if (!dispatchesTickets(p))
      throw new Error("Only the office or a manager records the inspection's outcome");
    if (data.outcome === "none" && !managesTickets(p)) throw new Error(NO_ACTION_MANAGERS_ONLY);
    const sb = context.supabase;
    const { data: job, error } = await sb
      .from("service_jobs")
      .select("id, number, service_type, stage")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!job) throw new Error("Ticket not found");
    if (job.service_type !== "inspection") throw new Error("This ticket is not an inspection");
    if (!inspectionComplete(job.stage))
      throw new Error("The inspection is not done yet; mark it Done first");
    const name = nameOf(p);
    const { at } = await recordOutcome(sb, job.id, data.outcome, context.userId, name);
    await sb.from("service_job_events").insert({
      service_job_id: job.id,
      kind: "note",
      note:
        data.outcome === "none"
          ? "Inspection outcome: no action needed"
          : "Inspection outcome: a bid was started from this inspection",
      by_user: context.userId,
      by_name: name,
      meta: { inspection_outcome: data.outcome } as Json,
    });
    return { outcome: data.outcome, at, by: name };
  });

/** The refusal when someone who is not a manager or an admin presses "No action needed". */
export const NO_ACTION_MANAGERS_ONLY =
  "Only a manager or an admin marks an inspection “No action needed”. It takes the inspection off the Owner page's list.";

/**
 * "No action needed" taken back (owner, Nov 18, of the audit: it had no undo, so a mis-press
 * could only be reversed by making a repair ticket or a bid). A manager or an admin; only while
 * the outcome is "No action needed" (a repair ticket or a bid is undone by deleting it). The
 * ticket is as if nothing had been chosen: its row is back on the Owner page's list when the
 * inspection found problems. An opportunity that was closed after the choice stays as it is.
 */
export const clearInspectionOutcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ cleared: true }> => {
    const p = await me(context);
    if (!managesTickets(p)) throw new Error(NO_ACTION_MANAGERS_ONLY);
    const sb = context.supabase;
    const { data: job, error } = await sb
      .from("service_jobs")
      .select("id, service_type, inspection_outcome")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!job) throw new Error("Ticket not found");
    if (job.service_type !== "inspection") throw new Error("This ticket is not an inspection");
    if (job.inspection_outcome !== "none")
      throw new Error("Nothing to take back: “No action needed” is not what was chosen");
    const name = nameOf(p);
    const { data: done, error: uErr } = await sb
      .from("service_jobs")
      .update({
        inspection_outcome: null,
        inspection_outcome_at: null,
        inspection_outcome_by: null,
        updated_by_name: name,
      })
      .eq("id", job.id)
      // Only while it still says so: two people at once take it back once.
      .eq("inspection_outcome", "none")
      .select("id");
    if (uErr) throw new Error(uErr.message);
    if (!done?.length) throw new Error("Not taken back: the outcome changed a moment ago");
    await sb.from("service_job_events").insert({
      service_job_id: job.id,
      kind: "note",
      note: "Inspection outcome: “No action needed” was taken back",
      by_user: context.userId,
      by_name: name,
      meta: { inspection_outcome: null } as Json,
    });
    return { cleared: true };
  });

/**
 * The office's answer after "No action needed" on an inspection whose opportunity is still open
 * (owner, Nov 13: "nothing closed without that answer"): mark it Lost, mark it No response, or
 * leave it open. The same people who record the outcome (dispatchesTickets). Lost and No response
 * go through the database function (it checks the ticket is an inspection marked "No action
 * needed" and that the opportunity is not already closed), with the log line and the follow-up as
 * for a status set by hand; every answer is kept on the ticket's timeline, which is also how the
 * panel knows the question was answered. An opportunity someone closed in the meantime is left as
 * it is (`move` null).
 */
export const answerInspectionOpportunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), answer: z.enum(NO_ACTION_ANSWERS) }).parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ answer: NoActionAnswer; move: OpportunityMove | null; status: string }> => {
      const p = await me(context);
      if (!dispatchesTickets(p))
        throw new Error("Only the office or a manager decides what happens to the opportunity");
      const sb = context.supabase;
      const { data: job, error } = await sb
        .from("service_jobs")
        .select(
          "id, number, service_type, inspection_outcome, inspection_outcome_at, from_opportunity_id",
        )
        .eq("id", data.id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!job) throw new Error("Ticket not found");
      if (job.service_type !== "inspection") throw new Error("This ticket is not an inspection");
      if (job.inspection_outcome !== "none")
        throw new Error('This is asked only after "No action needed"');
      if (!job.from_opportunity_id)
        throw new Error("This inspection did not come from an opportunity");
      const q = await readOpportunityQuestion(context, {
        id: job.id,
        inspection_outcome_at: job.inspection_outcome_at ?? null,
      });
      if (!q) throw new Error("The opportunity was deleted");
      const move =
        data.answer === "open" || !oppStillOpen(q.status)
          ? null
          : await moveOpportunityFromTicket(context, job.id, data.answer);
      // Kept on the ticket whenever the answer stands: left open, or closed just now.
      if (data.answer === "open" || move) {
        const name = nameOf(p);
        await sb.from("service_job_events").insert({
          service_job_id: job.id,
          kind: "note",
          note: noActionAnswerNote(data.answer, q.title),
          // The server's clock, like the outcome's own stamp it is compared with.
          at: new Date().toISOString(),
          by_user: context.userId,
          by_name: name,
          meta: { opportunity_answer: data.answer, opportunity_id: q.id } as Json,
        });
      }
      return { answer: data.answer, move, status: move?.to ?? q.status };
    },
  );

/** The inspection's live (not deleted) repair ticket, the first made; null when none. */
async function repairTicketOf(
  sb: SupabaseClient<Database>,
  inspectionId: string,
): Promise<{ id: string; number: number } | null> {
  const { data, error } = await sb
    .from("service_jobs")
    .select("id, number")
    .eq("from_job_id", inspectionId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

/** The inspection a ticket came from ("From inspection #6012"). */
export const getSourceInspection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<LinkedTicket | null> => {
    await me(context);
    // A deleted ticket is not linked to (owner, Nov 10: the estimator kept "From inspection #N"
    // for one the Bids page had dropped, and the link opened the deleted ticket).
    const { data: row, error } = await context.supabase
      .from("service_jobs")
      .select("id, number, service_type, stage, completed_at")
      .eq("id", data.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row ?? null;
  });

/**
 * A bid started from an inspection was deleted or restored (bids.functions.ts deleteBid /
 * restoreBid; owner, Nov 10, re-audit finding 5: with every linked bid deleted the ticket still
 * read "Outcome: Bid" and never asked what happens next again).
 *
 *  - Deleted, and no live bid of this inspection is left while its outcome is "bid": the outcome
 *    falls back to "repair_ticket" when a live repair ticket came of it, else it is cleared, so
 *    the "what happens next?" banner returns.
 *  - Restored, and the inspection has no outcome: "bid" is recorded again.
 *
 * Each leaves a timeline note. The ticket-side writes go through the server client: the person
 * deleting a bid has Estimate access, not always the right to edit tickets, and the change is
 * this narrow one. A deleted or non-inspection ticket is left alone.
 */
export async function syncInspectionOutcomeAfterBidChange(
  ctx: Ctx,
  jobId: string,
  change: { bidName: string; deleted: boolean },
): Promise<void> {
  const { serverClient } = await import("@/lib/notify.server");
  const admin = (await serverClient(
    ctx.supabase as unknown as Parameters<typeof serverClient>[0],
  )) as unknown as SupabaseClient<Database>;
  const { data: job, error } = await admin
    .from("service_jobs")
    .select("id, service_type, stage, deleted_at, inspection_outcome")
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!job || job.deleted_at || job.service_type !== "inspection") return;
  const { data: live, error: bErr } = await admin
    .from("bids")
    .select("id")
    .eq("from_job_id", jobId)
    .is("deleted_at", null)
    .limit(1);
  if (bErr) throw new Error(bErr.message);
  const { data: who } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", ctx.userId)
    .maybeSingle();
  const name = who ? nameOf(who) : "";
  const note = async (text: string, outcome: InspectionOutcome | null) => {
    await admin.from("service_job_events").insert({
      service_job_id: jobId,
      kind: "note",
      note: text,
      by_user: ctx.userId,
      by_name: name,
      meta: { inspection_outcome: outcome } as Json,
    });
  };
  if (change.deleted) {
    if (live?.length || job.inspection_outcome !== "bid") return;
    const repair = await repairTicketOf(admin, jobId);
    const next: InspectionOutcome | null = repair ? "repair_ticket" : null;
    const { error: uErr } = await admin
      .from("service_jobs")
      .update({
        inspection_outcome: next,
        inspection_outcome_at: next ? new Date().toISOString() : null,
        inspection_outcome_by: null,
        updated_by_name: name || null,
      })
      .eq("id", jobId);
    if (uErr) throw new Error(uErr.message);
    await note(`Bid "${change.bidName}" was deleted — this inspection has no bid now`, next);
    return;
  }
  if (!live?.length || job.inspection_outcome || !inspectionComplete(job.stage)) return;
  await recordOutcome(admin, jobId, "bid", ctx.userId, name);
  await note(`Bid "${change.bidName}" was restored — started from this inspection`, "bid");
}

/**
 * The repair ticket made from an inspection was deleted or restored (service.functions.ts
 * deleteServiceJob / restoreServiceJob; owner, Dec 2, 2026: "17. go"). Until now the inspection
 * kept "Outcome: Repair ticket" for a ticket that was gone and never asked what happens next
 * again; a deleted bid already cleared its outcome (above). The same rule for both
 * (lib/inspection-outcome-follows.ts):
 *
 *  - Deleted, the outcome is "repair_ticket" and no other live repair ticket of this inspection
 *    is left: it falls back to "bid" when a live bid came of it, else it is cleared, so the
 *    "what happens next?" banner returns.
 *  - Restored, and the inspection has no outcome: "repair_ticket" is recorded again.
 *
 * Each leaves a Timeline row. The ticket's side is written with the caller's own client: only a
 * manager or an admin deletes or restores a ticket, and they may change the inspection. Whether
 * a live bid is left is asked through the server client, as the bid's path does, because a
 * manager with no Estimate access reads no bids and the outcome would be cleared over one. A
 * deleted or non-inspection ticket is left alone.
 */
export async function syncInspectionOutcomeAfterRepairChange(
  ctx: Ctx,
  inspectionId: string,
  change: { number: number; deleted: boolean },
): Promise<void> {
  const sb = ctx.supabase;
  const { data: job, error } = await sb
    .from("service_jobs")
    .select("id, service_type, stage, deleted_at, inspection_outcome")
    .eq("id", inspectionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!job || job.deleted_at || job.service_type !== "inspection") return;
  const repair = await repairTicketOf(sb, inspectionId);
  const { data: who } = await sb
    .from("profiles")
    .select("full_name, email")
    .eq("id", ctx.userId)
    .maybeSingle();
  const name = who ? nameOf(who) : "";
  const note = async (text: string, outcome: InspectionOutcome | null) => {
    const { error: nErr } = await sb.from("service_job_events").insert({
      service_job_id: inspectionId,
      kind: "note",
      note: text,
      by_user: ctx.userId,
      by_name: name,
      meta: { inspection_outcome: outcome } as Json,
    });
    if (nErr) throw new Error(nErr.message);
  };
  if (!change.deleted) {
    const again = outcomeAfterRestore(job.inspection_outcome, {
      live: !!repair,
      complete: inspectionComplete(job.stage),
    });
    if (!again) return;
    await recordOutcome(sb, inspectionId, "repair_ticket", ctx.userId, name);
    await note(repairRestoredNote(change.number), "repair_ticket");
    return;
  }
  // Nothing to ask the bids when the outcome stays anyway.
  if (job.inspection_outcome !== "repair_ticket" || repair) return;
  const { serverClient } = await import("@/lib/notify.server");
  const admin = (await serverClient(
    sb as unknown as Parameters<typeof serverClient>[0],
  )) as unknown as SupabaseClient<Database>;
  const { data: bids, error: bErr } = await admin
    .from("bids")
    .select("id")
    .eq("from_job_id", inspectionId)
    .is("deleted_at", null)
    .limit(1);
  if (bErr) throw new Error(bErr.message);
  const next = outcomeAfterDelete("repair_ticket", job.inspection_outcome, {
    repair_ticket: !!repair,
    bid: !!bids?.length,
  });
  if (next === undefined) return;
  const { data: done, error: uErr } = await sb
    .from("service_jobs")
    .update({
      inspection_outcome: next,
      inspection_outcome_at: next ? new Date().toISOString() : null,
      inspection_outcome_by: null,
      updated_by_name: name || null,
    })
    .eq("id", inspectionId)
    // Only while it still says so: a choice made a moment ago is not written over.
    .eq("inspection_outcome", "repair_ticket")
    .select("id");
  if (uErr) throw new Error(uErr.message);
  if (!done?.length) return;
  await note(repairDeletedNote(change.number), next);
}

/**
 * The estimator's first save of a bid started with "Create bid" (owner, Nov 9: "make it to where
 * there is a stored link to the inspection on the bid"): the bid remembers its inspection
 * (bids.from_job_id) and only then is the inspection's outcome recorded as "bid" — backing out of
 * the estimator without saving leaves the ticket as it was. The same pair again changes nothing;
 * a bid already linked to another inspection is refused. More than one bid may come from one
 * inspection (two options for the customer): each is listed on the ticket.
 */
export const linkBidToInspection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ inspectionId: z.string().uuid(), bidId: z.string().uuid() }).parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      linked: boolean;
      opportunity_id?: string;
      opportunity_error?: string;
      /** Nov 30, 2026: a Roof Care request's opportunity left where it is, and why. */
      opportunity_kept?: string;
    }> => {
      const p = await me(context);
      // The same people the Create bid button shows to (owner, Nov 10: the server said less than
      // the screen) — the office or a manager, as for "No action needed".
      if (!dispatchesTickets(p))
        throw new Error("Only the office or a manager starts a bid from an inspection");
      const sb = context.supabase;
      const [{ data: job, error }, { data: bid, error: bErr }] = await Promise.all([
        sb
          .from("service_jobs")
          .select("id, number, service_type, stage, deleted_at")
          .eq("id", data.inspectionId)
          .maybeSingle(),
        sb
          .from("bids")
          .select("id, name, from_job_id, deleted_at")
          .eq("id", data.bidId)
          .maybeSingle(),
      ]);
      if (error) throw new Error(error.message);
      if (bErr) throw new Error(bErr.message);
      if (!job || job.deleted_at) throw new Error("Ticket not found");
      if (!bid || bid.deleted_at) throw new Error("Bid not found");
      if (job.service_type !== "inspection") throw new Error("This ticket is not an inspection");
      if (!inspectionComplete(job.stage))
        throw new Error("The inspection is not done yet; mark it Done first");
      if (bid.from_job_id === job.id) return { linked: true };
      if (bid.from_job_id) throw new Error("This bid is already linked to another inspection");
      const { data: rows, error: uErr } = await sb
        .from("bids")
        .update({ from_job_id: job.id })
        .eq("id", bid.id)
        .is("from_job_id", null)
        .select("id, opportunity_id");
      if (uErr) throw new Error(uErr.message);
      // Two saves at once: the other one linked it first (the pair is the same, so it stands).
      if (!rows?.length) return { linked: true };
      const name = nameOf(p);
      await recordOutcome(sb, job.id, "bid", context.userId, name);
      await sb.from("service_job_events").insert({
        service_job_id: job.id,
        kind: "note",
        note: `Bid "${bid.name}" started from this inspection`,
        by_user: context.userId,
        by_name: name,
        meta: { inspection_outcome: "bid", bid_id: bid.id } as Json,
      });
      // The bid took the inspection's opportunity as the link was written (the database,
      // 20261113100000: bids.opportunity_id and the opportunity's own bid pointer), so it drives the
      // opportunity like a bid started from it (owner, Nov 13) — one saved as Submitted moves it to
      // Quoted now; a draft moves nothing. The link stands either way: a failure is handed back.
      const opportunityId = rows[0]?.opportunity_id ?? null;
      if (!opportunityId) return { linked: true };
      try {
        // Nov 30, 2026: a Roof Care request's opportunity is not closed by a bid; said if so.
        const synced = await syncOpportunityFromBid(context, bid.id);
        return { linked: true, opportunity_id: opportunityId, ...(await keptByBid(synced)) };
      } catch (e) {
        return {
          linked: true,
          opportunity_id: opportunityId,
          opportunity_error: e instanceof Error ? e.message : String(e),
        };
      }
    },
  );
