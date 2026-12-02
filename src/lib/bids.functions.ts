import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Json } from "@/integrations/supabase/types";
import { isAdmin, isManager } from "@/lib/access";
import {
  asBidStatus,
  BID_STATUSES,
  bidMovesOpportunity,
  bidDueDateProblem,
  importDueProblem,
  bidOfficeToday,
  bidReminderColumns,
  bidStatusStamps,
  wonOnColumns,
  bidCustomerProblem,
} from "@/lib/bid-status";
import { bidFiguresSchema } from "@/lib/bid-figures";
import {
  customerBidName,
  customerNamePrefix,
  isCustomerBidName,
  isUntitledBid,
  UNTITLED_BID,
} from "@/lib/bid-name";
import { assertPricingRead } from "@/lib/auth.functions";
import { liveLockHeldElsewhere } from "@/lib/bid-locks.functions";
import { folderKey, folderOptions, normalizeFolder } from "@/lib/bids-folders";
import { type BidListRow, bidRoofSystems } from "@/lib/bids-list";
import { DOCUMENTS_BUCKET, documentImageFolder } from "@/lib/documents/server-pure";
import { bidDeletedMessage, bidSaveIsStale, bidStaleMessage } from "@/lib/bid-stale-save";
import { COPIED_FROM_COLUMN, copiedFromMissing, duplicateBidRow } from "@/lib/duplicate-bid";
import {
  keptByBid,
  syncOpportunityFromBid,
  undoOpportunityFromBid,
  type BidSync,
} from "@/lib/opportunities.functions";
import { bidHref } from "@/lib/bid-kind";
import { BID_WATCH_KIND, bidStepNotice } from "@/lib/work-steps";
import type { Client as StepClient } from "@/lib/notify.server";
import { syncInspectionOutcomeAfterBidChange } from "@/lib/service-inspection.functions";
import {
  asTradeBidData,
  calcTradeBid,
  tradeBidNotReady,
  tradeBidProblems,
  tradeFigures,
} from "@/lib/trade-bid";

// All bid operations require a signed-in user. The user-scoped Supabase client
// from the auth middleware runs under RLS, so the database is the final guard.
/**
 * The columns the Bids list reads (bids-list.ts BidListRow; owner, Nov 6, audit finding 1: the
 * list had selected `*` — 7.9 MB for 24 bids, the frozen price snapshot of every bid included).
 * The sections ride DB → server only (a few KB each) so the roof systems can be read off them;
 * the browser gets the systems, never the sections or the payload.
 */
const LIST_COLUMNS: string =
  "id, name, status, grand_total, created_at, updated_at, updated_by_name, folder, due_date, lost_reason, account_id, opportunity_id, from_job_id, estimator_name:data->customer->>estimatorName, typed_customer:data->customer->>name, roof_system:data->>roofSystem, sections:data->sections, import_source:data->importInfo->>source, account:crm_accounts!bids_account_id_fkey(id, name)";
/** A row as LIST_COLUMNS reads it (typed by hand: the select parser cannot follow the JSON paths). */
interface RawListRow {
  id: string;
  name: string;
  status: string;
  grand_total: number | string | null;
  created_at: string;
  updated_at: string;
  updated_by_name: string | null;
  folder: string | null;
  due_date: string | null;
  lost_reason: string | null;
  account_id: string | null;
  opportunity_id: string | null;
  from_job_id: string | null;
  estimator_name: string | null;
  typed_customer: string | null;
  roof_system: string | null;
  sections: unknown;
  import_source: string | null;
  account: { id: string; name: string } | null;
}

export const listBids = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BidListRow[]> => {
    // The linked customer's name rides along so the list can show, search and sort by it
    // (owner, Sep 30: "make it to where you can sort bids by customers").
    const { data, error } = await context.supabase
      .from("bids")
      .select(LIST_COLUMNS)
      // Roofing bids only (Nov 16): a trade bid (kind 'trade') has its own list, Trade Bids.
      .neq("kind", "trade")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .returns<RawListRow[]>();
    if (error) throw error;
    // The opportunity a bid was started from (bids.opportunity_id; owner, Oct 12: "From
    // opportunity: <title>" on the row). Read under the opportunities' own RLS; one that cannot be
    // read is left null.
    const oppIds = [
      ...new Set((data ?? []).map((b) => b.opportunity_id).filter((x): x is string => !!x)),
    ];
    const titles = new Map<string, string>();
    if (oppIds.length) {
      const { data: opps } = await context.supabase
        .from("crm_opportunities")
        .select("id, title")
        .in("id", oppIds);
      for (const o of opps ?? []) titles.set(o.id, o.title);
    }
    // The inspection ticket a bid was started from (bids.from_job_id; owner, Nov 9: "From
    // inspection #6058 — Done, Nov 9" on the row). Under the tickets' own RLS; one that cannot be
    // read, or is deleted, leaves the line off.
    const jobIds = [
      ...new Set((data ?? []).map((b) => b.from_job_id).filter((x): x is string => !!x)),
    ];
    const tickets = new Map<string, NonNullable<BidListRow["from_job"]>>();
    if (jobIds.length) {
      const { data: jobs } = await context.supabase
        .from("service_jobs")
        .select("id, number, stage, completed_at")
        .in("id", jobIds)
        .is("deleted_at", null);
      for (const j of jobs ?? []) tickets.set(j.id, j);
    }
    return (data ?? []).map(({ sections, roof_system, estimator_name, typed_customer, ...b }) => ({
      ...b,
      account: b.account ? { id: b.account.id, name: b.account.name } : null,
      opportunity: b.opportunity_id
        ? { id: b.opportunity_id, title: titles.get(b.opportunity_id) ?? null }
        : null,
      from_job: b.from_job_id ? (tickets.get(b.from_job_id) ?? null) : null,
      estimator_name: (estimator_name ?? "").trim(),
      typed_customer: (typed_customer ?? "").trim(),
      roof_systems: bidRoofSystems(roof_system, sections),
      import_source: b.import_source ?? null,
    }));
  });

/** Soft-deleted bids are kept this long, then purged (lazily, whenever the bin is listed). */
export const DELETED_BID_RETENTION_DAYS = 30;

/** The least a client needs for removeBidDocumentFiles (so a test can hand in a fake). */
export interface DocumentFilesClient {
  from: (table: "documents") => {
    select: (cols: "id") => {
      in: (col: "bid_id", ids: string[]) => PromiseLike<{ data: { id: string }[] | null }>;
    };
  };
  storage: {
    from: (bucket: string) => {
      list: (
        prefix: string,
        opts: { limit: number },
      ) => PromiseLike<{ data: { name: string }[] | null; error: { message: string } | null }>;
      remove: (paths: string[]) => PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

/**
 * The files of the bids' documents (every version's PDF and every uploaded picture, under
 * docs/<document id>/), removed before the bids' rows go (owner, Nov 6, audit finding 8: the
 * FK cascade deleted the document rows and left the files in the bucket). Best effort: a file
 * that cannot be listed or removed is logged and the purge goes on — an orphaned file is a
 * nuisance, a bid that cannot be purged is a bug. Returns how many files went.
 */
export async function removeBidDocumentFiles(
  sb: DocumentFilesClient,
  bidIds: readonly string[],
): Promise<number> {
  if (!bidIds.length) return 0;
  const { data: docs } = await sb
    .from("documents")
    .select("id")
    .in("bid_id", [...bidIds]);
  let removed = 0;
  for (const d of docs ?? []) {
    const folder = documentImageFolder({ documentId: d.id });
    const bucket = sb.storage.from(DOCUMENTS_BUCKET);
    const { data: files, error } = await bucket.list(folder, { limit: 1000 });
    if (error) {
      console.warn(`[bids] could not list ${folder}: ${error.message}`);
      continue;
    }
    const paths = (files ?? []).map((f) => `${folder}/${f.name}`);
    if (!paths.length) continue;
    const { error: rmErr } = await bucket.remove(paths);
    if (rmErr)
      console.warn(`[bids] could not remove ${paths.length} under ${folder}: ${rmErr.message}`);
    else removed += paths.length;
  }
  return removed;
}

/** The "Recently deleted" bin: soft-deleted bids still inside the retention window. */
export const listDeletedBids = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  // Each list has its own bin (Nov 16): Project Bids asks for nothing and gets roofing bids,
  // Trade Bids asks for kind "trade". The purge of old ones covers both.
  .validator((d) => z.object({ kind: z.enum(["roof", "trade"]).optional() }).parse(d ?? {}))
  .handler(async ({ data: asked, context }) => {
    const cutoff = new Date(
      Date.now() - DELETED_BID_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    // Purge anything past the window before listing what is left — its documents' files first.
    const { data: aged, error: agedErr } = await context.supabase
      .from("bids")
      .select("id")
      .not("deleted_at", "is", null)
      .lt("deleted_at", cutoff);
    if (agedErr) throw new Error(agedErr.message);
    if (aged?.length) {
      await removeBidDocumentFiles(
        // The narrow client shape: comparing the full client's types blows TypeScript's stack.
        context.supabase as unknown as DocumentFilesClient,
        aged.map((b) => b.id),
      );
      const { error: purgeError } = await context.supabase
        .from("bids")
        .delete()
        .in(
          "id",
          aged.map((b) => b.id),
        );
      if (purgeError) throw new Error(purgeError.message);
    }
    let q = context.supabase
      .from("bids")
      .select("id, name, status, grand_total, updated_at, deleted_at")
      .not("deleted_at", "is", null);
    q = asked.kind === "trade" ? q.eq("kind", "trade") : q.neq("kind", "trade");
    const { data, error } = await q.order("deleted_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/** A folder name as typed; normalizeFolder trims, collapses and cuts it to FOLDER_MAX. */
const folderText = z.string().max(400);
/** The won day as sent: a day (YYYY-MM-DD). */
const WON_ON = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "The won day must be a day (YYYY-MM-DD)");

const saveBidSchema = z.object({
  // Prospecting link (nullable spine column); absent = leave as is.
  buildingId: z.string().uuid().nullable().optional(),
  /** Takeoff link (nullable spine column); absent = leave as is. */
  takeoffId: z.string().uuid().nullable().optional(),
  /** Customer profile link (crm_accounts, docs §11); absent = leave as is, null = unlink. */
  accountId: z.string().uuid().nullable().optional(),
  /** The profile's site the bid is for (crm_sites); absent = leave as is, null = none. */
  siteId: z.string().uuid().nullable().optional(),
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(200),
  data: z.record(z.string(), z.unknown()),
  grandTotal: z.number(),
  /**
   * The estimator's money figures for the Margin report (bids.figures; owner, Oct 21; lib/
   * bid-figures.ts bidFigures on the browser's engine result). Sent on every save, null when the
   * page had no result yet; absent = leave as is.
   */
  figures: bidFiguresSchema.nullable().optional(),
  status: z.enum(BID_STATUSES).optional(),
  /** Why the bid was lost (only meaningful with status "lost"; null clears it). */
  lostReason: z.string().trim().max(300).nullable().optional(),
  /**
   * The day the bid was won (bids.won_on, YYYY-MM-DD; owner, Oct 21). With status won: this day,
   * else the stored one, else today (bid-status.ts wonOnColumns); any other status clears it.
   */
  wonOn: WON_ON.nullable().optional(),
  /**
   * When the bid must go out (bids.due_date, YYYY-MM-DD; owner, Oct 12). Required on a new bid
   * (no id): the save is refused with BID_DUE_REQUIRED without it. On an existing bid: absent =
   * leave as is; a day replaces it; null clears it — allowed only on a won / lost / unused bid
   * (bidDueDateProblem). A bid from before due dates existed saves without one.
   */
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "The bid due date must be a day (YYYY-MM-DD)")
    .nullable()
    .optional(),
  /**
   * The folder the bid is filed under (bids.folder; owner, Oct 13), normalized here
   * (bids-folders.ts normalizeFolder: blank → null = unfiled). Absent = leave as is.
   */
  folder: folderText.nullable().optional(),
  /**
   * The estimator's own reminder (bids.reminder_on / reminder_note; owner, Oct 13: "set up a
   * custom reminder on there as well on setup"). Absent = leave as is; a day sets it (the note
   * with it, trimmed, at most BID_REMINDER_NOTE_MAX); null clears the date AND the note
   * (bid-status.ts bidReminderColumns). The pass (bids-notify.server.ts) sends "Bid reminder:
   * <name>" with the note on that day, whatever the status, and stamps reminded_at; changing the
   * date clears the stamp (the trigger), so the box can be set again.
   */
  reminderOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "The reminder day must be a day (YYYY-MM-DD)")
    .nullable()
    .optional(),
  reminderNote: z.string().max(400).nullable().optional(),
  /** The saving tab's edit-lock session key (see bid-locks); a live lock elsewhere refuses the save. */
  sessionKey: z.string().min(8).max(80).optional(),
  /**
   * The row's updated_at as this tab loaded it (owner, Oct 6: a Towneplace bid "went back in and
   * a lot of things were missing … saved again and the total changed"). A save whose copy is
   * older than the last save of the bid's CONTENTS (bids.content_saved_at; lib/bid-stale-save.ts)
   * refuses, so a stale tab never writes over another save. A filing change from a list page
   * (folder, customer link, status) moves only updated_at and does not refuse the save; the
   * estimator sends only the header fields it changed, so the newer filing is kept.
   */
  expectUpdatedAt: z.string().datetime({ offset: true }).optional(),
});

/** Create a new bid or update an existing one (by id) with the full estimator payload. */
export const saveBid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => saveBidSchema.parse(d))
  .handler(async ({ data, context }) => {
    // Who is saving — shown on the Bids page as "Last saved … by <name>".
    const { data: me } = await context.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", context.userId)
      .maybeSingle();
    const now = new Date().toISOString();
    // A bid saved with no job name is named after its customer (bid-name.ts; owner, Nov 9):
    // the linked customer, else the name typed on Setup; "(1)", "(2)"… when a live bid has it.
    const name = isUntitledBid(data.name)
      ? await nameAfterCustomer(context.supabase, data)
      : data.name.trim();
    const payload = {
      name,
      data: data.data as Json,
      grand_total: data.grandTotal,
      ...(data.figures !== undefined ? { figures: data.figures } : {}),
      updated_at: now,
      // The contents stamp the stale-tab rule reads (the trigger moves updated_at on any update).
      content_saved_at: now,
      updated_by_name: (me?.full_name ?? "").trim() || me?.email || null,
      ...(data.status ? { status: data.status } : {}),
      ...(data.status && data.status !== "lost"
        ? { lost_reason: null }
        : data.lostReason !== undefined
          ? { lost_reason: data.lostReason }
          : {}),
      ...(data.buildingId !== undefined ? { building_id: data.buildingId } : {}),
      ...(data.takeoffId !== undefined ? { takeoff_id: data.takeoffId } : {}),
      ...(data.accountId !== undefined ? { account_id: data.accountId } : {}),
      ...(data.siteId !== undefined ? { site_id: data.siteId } : {}),
      ...(data.dueDate !== undefined ? { due_date: data.dueDate } : {}),
      ...(data.folder !== undefined ? { folder: normalizeFolder(data.folder) } : {}),
      ...bidReminderColumns(data.reminderOn, data.reminderNote),
    };
    if (data.id) {
      const other = await liveLockHeldElsewhere(context.supabase, data.id, data.sessionKey);
      if (other)
        throw new Error(
          `Read only: ${other.holderName} is currently editing this bid — your changes were not saved.`,
        );
      const { data: cur, error: cErr } = await context.supabase
        .from("bids")
        .select(
          "updated_at, content_saved_at, updated_by_name, status, submitted_at, due_date, won_on, status_changed_at, deleted_at, account_id, kind",
        )
        .eq("id", data.id)
        .maybeSingle();
      if (cErr) throw new Error(cErr.message);
      if (!cur) throw new Error("Not saved: this bid no longer exists.");
      // The roofing estimator never writes over a trade bid (Nov 16): its numbers are its own.
      if (cur.kind === "trade") throw new Error(TRADE_BID_NOT_SAVED_HERE);
      // A bid deleted from the Bids list while this tab had it open: refused, nothing written.
      if (cur.deleted_at) throw new Error(bidDeletedMessage(cur.deleted_at));
      if (data.expectUpdatedAt && bidSaveIsStale(data.expectUpdatedAt, cur))
        throw new Error(
          bidStaleMessage(
            cur.updated_by_name,
            cur.content_saved_at ?? cur.updated_at,
            payload.updated_by_name,
          ),
        );
      // Every save leaves the bid linked to a customer (owner, Oct 26): the stored link stays
      // unless the save changes it; unlinking is refused.
      const customerProblem = bidCustomerProblem({
        accountId: data.accountId,
        storedAccountId: cur.account_id,
      });
      if (customerProblem) throw new Error(customerProblem);
      // The customer changed and the name is still the automatic one for the old customer: the
      // bid is named after its new customer (owner, Nov 10). A typed name is kept.
      let renamed: string | null = null;
      if (data.accountId && cur.account_id && data.accountId !== cur.account_id) {
        const { data: old } = await context.supabase
          .from("crm_accounts")
          .select("name")
          .eq("id", cur.account_id)
          .maybeSingle();
        if (isCustomerBidName(name, old?.name))
          renamed = await nameAfterCustomer(context.supabase, data);
      }
      // The due date may be changed any time, and cleared only on a won / lost / unused bid
      // (owner, Oct 12; Unused since Dec 1, 2026); a bid that never had one is not held up.
      const dueProblem = bidDueDateProblem({
        isNew: false,
        dueDate: data.dueDate,
        status: data.status ?? cur?.status,
        hadDueDate: !!cur?.due_date,
      });
      if (dueProblem) throw new Error(dueProblem);
      // The status stamps (owner, Oct 12): status_changed_at on a change, submitted_at the first
      // time it is submitted (never overwritten).
      const statusChanged = !!data.status && !!cur && asBidStatus(cur.status) !== data.status;
      // The won day (owner, Oct 21): the day sent, else the stored one, else today while the bid
      // is won; cleared by any other status (bid-status.ts wonOnColumns).
      const { data: bid, error } = await context.supabase
        .from("bids")
        .update({
          ...payload,
          ...(renamed ? { name: renamed } : {}),
          ...(data.status && cur ? bidStatusStamps(cur, data.status) : {}),
          ...wonOnColumns(
            cur ?? null,
            { status: data.status ?? cur?.status, wonOn: data.wonOn },
            bidOfficeToday(),
          ),
        })
        .eq("id", data.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      // The bid drives its opportunity (opportunities.functions.ts syncOpportunityFromBid), after
      // the bid write succeeded. Owner, Oct 12 (A): on a status change as before, and on EVERY
      // save that leaves the bid submitted / won / lost while the row names its opportunity — the
      // database function answers 'unchanged' when there is nothing to do, so a bid linked after
      // it was saved as Won, or a sync that failed once, catches up on the next save. A draft
      // moves nothing, and neither does an unused bid (owner, Dec 1, 2026: "bid variations that
      // werent necessarily lost but were selected"; bid-status.ts bidMovesOpportunity); a bid
      // with no opportunity is left silent (no warning: a bid does not have to be linked to one).
      let synced: BidSync | null = null;
      if (bidMovesOpportunity(bid.status) && (statusChanged || bid.opportunity_id))
        synced = await syncOpportunityFromBid(context, bid.id);
      if (statusChanged) {
        await tellBidStep(
          context,
          bid,
          { prevStatus: cur?.status ?? null },
          payload.updated_by_name,
        );
        await bidLeftDraft(context, bid.id, cur?.status ?? null, payload.updated_by_name ?? null);
      }
      // Nov 30, 2026 (the audit's 14a): a bid marked Won or Lost leaves a Roof Care request's
      // opportunity where it is, and the page says why. Said on the save that changed the
      // status only: every later save of the same bid asks the database again and would
      // repeat it.
      return { ...bid, ...(statusChanged ? await keptByBid(synced) : {}) };
    }
    const status = data.status ?? "draft";
    // A new bid needs its customer (owner, Oct 26) and its due date (owner, Oct 12: "at the
    // origination of bids we should have a bid due date required"): the estimator asks first;
    // these are the final guards.
    const customerProblem = bidCustomerProblem({
      accountId: data.accountId ?? null,
      storedAccountId: null,
    });
    if (customerProblem) throw new Error(customerProblem);
    const dueProblem = bidDueDateProblem({ isNew: true, dueDate: data.dueDate, status });
    if (dueProblem) throw new Error(dueProblem);
    const { data: bid, error } = await context.supabase
      .from("bids")
      .insert({
        ...payload,
        status,
        ...bidStatusStamps(null, status),
        ...wonOnColumns(null, { status, wonOn: data.wonOn }, bidOfficeToday()),
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    // A new bid is linked to its opportunity only after this (linkBid), so there is nothing to
    // sync yet unless the row already names one.
    let synced: BidSync | null = null;
    if (bidMovesOpportunity(status) && bid.opportunity_id)
      synced = await syncOpportunityFromBid(context, bid.id);
    await tellBidStep(context, bid, { created: true }, payload.updated_by_name);
    return { ...bid, ...(await keptByBid(synced)) };
  });

/**
 * "Each step" of a bid (owner, Nov 18; work-steps.ts): started, a new status, deleted, to the
 * people on the bids' line on Admin › Reminders. Nobody is on it until someone picks people
 * there. Never fails the save (work-steps.server.ts).
 */
async function tellBidStep(
  context: { supabase: StepClient; userId: string },
  bid: { id: string; name: string; status: string; kind?: string | null },
  step: { prevStatus?: string | null; created?: boolean; deleted?: boolean },
  who: string | null,
) {
  const notice = bidStepNotice({
    name: bid.name,
    status: bid.status,
    prevStatus: step.prevStatus ?? null,
    created: step.created,
    deleted: step.deleted,
    who: who ?? "Someone",
  });
  if (!notice) return;
  const { tellStep } = await import("@/lib/work-steps.server");
  await tellStep({
    key: "bid.steps",
    kind: BID_WATCH_KIND,
    notice,
    url: bidHref(bid),
    actorId: context.userId,
    sb: context.supabase,
  });
}

/** saveBid's refusal for a trade bid: the roofing estimator cannot read or price one. */
export const TRADE_BID_NOT_SAVED_HERE =
  "Not saved: this is a trade bid. Open it from Trade Bids to change it.";

/** What a copy of a trade bid carries beyond duplicateBidRow; nothing for a roofing bid. */
function tradeCopyColumns(source: {
  kind?: string | null;
  trade_type_id?: string | null;
  data: Json;
}) {
  if (source.kind !== "trade") return {};
  const trade = asTradeBidData(source.data);
  return {
    kind: "trade",
    trade_type_id: source.trade_type_id ?? null,
    ...(trade
      ? { figures: tradeFigures(calcTradeBid(trade.setup, trade.quantities)) as unknown as Json }
      : {}),
  };
}

/**
 * The name for an untitled save (bid-name.ts customerBidName): the customer the save links or
 * the bid already has (crm_accounts.name), else the customer typed on Setup; the placeholder
 * when there is neither. Live bids starting with that name, this one excluded, are the taken
 * names.
 */
export async function nameAfterCustomer(
  sb: Parameters<typeof liveLockHeldElsewhere>[0],
  data: { id?: string | undefined; accountId?: string | null | undefined; data: unknown },
): Promise<string> {
  let accountId = data.accountId ?? null;
  if (!accountId && data.id) {
    const { data: cur } = await sb
      .from("bids")
      .select("account_id")
      .eq("id", data.id)
      .maybeSingle();
    accountId = cur?.account_id ?? null;
  }
  let customer: string | null = null;
  if (accountId) {
    const { data: acc } = await sb
      .from("crm_accounts")
      .select("name")
      .eq("id", accountId)
      .maybeSingle();
    customer = acc?.name ?? null;
  }
  if (!customer) {
    const typed = (data.data as { customer?: { name?: unknown } } | null)?.customer?.name;
    customer = typeof typed === "string" ? typed : null;
  }
  if (!customer?.trim()) return UNTITLED_BID;
  let q = sb
    .from("bids")
    .select("name")
    .is("deleted_at", null)
    .ilike("name", customerNamePrefix(customer));
  if (data.id) q = q.neq("id", data.id);
  const { data: rows, error } = await q;
  if (error) throw new Error(error.message);
  return (
    customerBidName(
      customer,
      (rows ?? []).map((r) => r.name),
    ) ?? UNTITLED_BID
  );
}

const importBidsSchema = z.object({
  bids: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        data: z.record(z.string(), z.unknown()),
        grandTotal: z.number(),
        status: z.enum(BID_STATUSES),
        /** The legacy file's last-save time; becomes created_at so the list dates read right. */
        createdAt: z.string().datetime().nullable().optional(),
        /**
         * The bid's due date (Dec 2, 2026): asked in the import popup for every bid that comes
         * in as Draft or Submitted. A won or lost one needs none (bidDueDateProblem).
         */
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "The bid due date must be a day (YYYY-MM-DD)")
          .nullable()
          .optional(),
      }),
    )
    .min(1)
    .max(50),
});

/**
 * Insert bids converted from legacy Bid-Advantage .bax files (src/lib/bax). Each row keeps the
 * legacy last-save time as created_at and is stamped "imported by <name>"; the data blob already
 * carries the frozen pricing snapshot the dialog built from the file's own price tables.
 */
export const importBids = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => importBidsSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: me } = await context.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", context.userId)
      .maybeSingle();
    const who = (me?.full_name ?? "").trim() || me?.email || null;
    const now = new Date().toISOString();
    // The one due date rule (owner, Dec 2, 2026: "a bid that was able to be created with no due
    // date"): an old bid that comes in as Draft or Submitted carries a day like any new bid.
    // Until then this was the one way a new bid could be saved without one. Nothing is
    // imported when any of them is missing its day.
    for (const b of data.bids) {
      const dueProblem = bidDueDateProblem({
        isNew: true,
        dueDate: b.dueDate ?? null,
        status: b.status,
        imported: true,
      });
      if (dueProblem) throw new Error(importDueProblem(b.name, dueProblem));
    }
    const rows = data.bids.map((b) => ({
      name: b.name,
      data: b.data as Json,
      grand_total: b.grandTotal,
      status: b.status,
      due_date: b.dueDate || null,
      created_at: b.createdAt ?? now,
      updated_at: now,
      content_saved_at: now,
      updated_by_name: who ? `${who} (import)` : "import",
    }));
    const { data: inserted, error } = await context.supabase
      .from("bids")
      .insert(rows)
      .select("id, name");
    if (error) throw new Error(error.message);
    return inserted ?? [];
  });

/**
 * File one or several live bids under a folder from the Bids page ("Move to folder…" on a row,
 * "Move N to folder…" on a selection; owner, Oct 13). The name is normalized (blank / "Unfiled"
 * → null = unfiled). Only the folder changes: "Last saved … by" is left alone, so the list keeps
 * its order and an estimator tab with the bid open is not told its copy is stale. RLS
 * (`bids_authenticated_all`) is the access rule, as for saveBid. Returns how many rows changed.
 */
export const setBidFolder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(200),
        folder: folderText.nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const folder = normalizeFolder(data.folder);
    const { error, count } = await context.supabase
      .from("bids")
      .update({ folder }, { count: "exact" })
      .in("id", data.ids)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return { count: count ?? 0, folder };
  });

/**
 * Rename a folder (owner, Oct 13): every live bid whose folder matches `from` — case-insensitive
 * (bids-folders.ts folderKey), so both spellings of one folder move together — is filed under
 * `to`. Returns how many bids moved and the name as stored.
 */
export const renameBidFolder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => z.object({ from: folderText.min(1), to: folderText.min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const to = normalizeFolder(data.to);
    if (!to) throw new Error("Give the folder a name.");
    const fromKey = folderKey(data.from);
    if (!fromKey) throw new Error("Unfiled is not a folder and cannot be renamed.");
    const { data: rows, error } = await context.supabase
      .from("bids")
      .select("id, folder")
      .not("folder", "is", null)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    const ids = (rows ?? []).filter((r) => folderKey(r.folder) === fromKey).map((r) => r.id);
    if (ids.length === 0) return { count: 0, folder: to };
    const { error: uErr, count } = await context.supabase
      .from("bids")
      .update({ folder: to }, { count: "exact" })
      .in("id", ids);
    if (uErr) throw new Error(uErr.message);
    return { count: count ?? ids.length, folder: to };
  });

/** The folder names in use (live bids), A–Z, for the estimator's Folder picker. */
export const listBidFolders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<string[]> => {
    const { data, error } = await context.supabase
      .from("bids")
      .select("folder")
      .not("folder", "is", null)
      // Folders are the Project Bids list's (a trade bid is not filed in one).
      .neq("kind", "trade")
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return folderOptions(
      (data ?? []).map((r) => ({ folder: r.folder, created_at: "", grand_total: null })),
    );
  });

/**
 * One job, one row (owner, Nov 25; job-steps.ts): a draft bid is a step its opportunity waits
 * on. The moment it is no longer a draft, an opportunity that now waits on nothing is handed
 * back to its person with two working days. Won and Lost close the opportunity the bid drives,
 * so nobody is told then. Best effort: the bid is saved either way.
 *
 * Dec 1, 2026 (owner: "add another status to bids called unused"): a draft marked Unused is a
 * finished step like a lost one, and the notice says "is marked Unused". It closes no
 * opportunity, so an open opportunity that now waits on nothing comes back to its person.
 *
 * Nov 26, 2026 (the audit's 24): the outcome is said as it was. A second bid of the job (a
 * copy, an option for the customer) does not drive the opportunity, so marking it Won or Lost
 * leaves the opportunity open, and its person was told the bid "is submitted".
 */
async function bidLeftDraft(
  context: Parameters<typeof syncOpportunityFromBid>[0],
  bidId: string,
  prevStatus: string | null,
  actorName: string | null,
) {
  if (asBidStatus(prevStatus) !== "draft") return;
  try {
    const { data: b } = await context.supabase
      .from("bids")
      .select("name, status, opportunity_id, from_job_id, account_id")
      .eq("id", bidId)
      .maybeSingle();
    if (!b || asBidStatus(b.status) === "draft") return;
    const [{ afterStepDone }, { bidOutcome, bidStepLabel }] = await Promise.all([
      import("@/lib/job-steps.server"),
      import("@/lib/job-steps"),
    ]);
    await afterStepDone(
      context.supabase,
      {
        kind: "bid",
        label: bidStepLabel(b),
        outcome: bidOutcome(b.status),
        from_opportunity_id: b.opportunity_id,
        from_job_id: b.from_job_id,
        account_id: b.account_id,
      },
      { id: context.userId, name: actorName },
    );
  } catch (e) {
    console.error("A bid that left Draft:", e instanceof Error ? e.message : e);
  }
}

const setBidStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(BID_STATUSES),
  lostReason: z.string().trim().max(300).nullable().optional(),
  wonOn: WON_ON.nullable().optional(),
  /**
   * An Undo (Work Overview's toast; the Nov 13 audit, finding 4): with Draft, the
   * opportunity's last step is taken back too, when it was this person's own a moment ago
   * (undoOpportunityFromBid). A plain change to Draft still moves nothing.
   */
  undo: z.boolean().optional(),
});

/**
 * Change a bid's status from the list (Bids page dropdown); stamps who and when like a save, the
 * status stamps (bidStatusStamps), the won day (wonOnColumns: the day the list asked for when
 * marking Won, else the stored one, else today; cleared otherwise), and then drives the linked
 * opportunity (owner, Oct 12: opportunities.functions.ts syncOpportunityFromBid — submitted →
 * quoted, won → won, lost → lost; Unused, since Dec 1, 2026, moves nothing). `undo` (Nov 13):
 * back to Draft AND the opportunity back to where it stood, for the Undo on Work Overview's
 * toast; an Undo of Unused takes nothing back.
 */
export const setBidStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => setBidStatusSchema.parse(d))
  .handler(({ data, context }) => setBidStatusWith(context, data));

/**
 * setBidStatus's own work, as a plain function (Dec 2, 2026): the one way a bid's status is
 * written outside a full save. Marking a project's other bids Unused calls it once for each
 * (bid-siblings.functions.ts), so the stamps, the cleared lost reason, the notice of the step
 * and the hand-back are the same as for a change made by hand.
 */
export async function setBidStatusWith(
  context: Parameters<typeof syncOpportunityFromBid>[0],
  data: z.infer<typeof setBidStatusSchema>,
) {
  const [{ data: me }, { data: cur, error: cErr }] = await Promise.all([
    context.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", context.userId)
      .maybeSingle(),
    context.supabase
      .from("bids")
      .select("kind, status, submitted_at, won_on, status_changed_at")
      .eq("id", data.id)
      .maybeSingle(),
  ]);
  if (cErr) throw new Error(cErr.message);
  if (!cur) throw new Error("Bid not found (it may have been deleted).");
  // A trade bid with a line missing a number is not sent or won at its short price (owner,
  // Nov 18, of the audit; trade-bid.ts tradeBidNotReady). Only the bid screen warned before.
  if ((data.status === "submitted" || data.status === "won") && cur.kind === "trade") {
    const { data: body, error: bErr } = await context.supabase
      .from("bids")
      .select("data")
      .eq("id", data.id)
      .maybeSingle();
    if (bErr) throw new Error(bErr.message);
    const notReady = tradeBidNotReady(
      data.status === "won" ? "Not marked Won" : "Not marked Submitted",
      tradeBidProblems(body?.data),
    );
    if (notReady) throw new Error(notReady);
  }
  const { data: bid, error } = await context.supabase
    .from("bids")
    .update({
      status: data.status,
      lost_reason: data.status === "lost" ? (data.lostReason ?? null) : null,
      updated_at: new Date().toISOString(),
      updated_by_name: (me?.full_name ?? "").trim() || me?.email || null,
      ...bidStatusStamps(cur, data.status),
      ...wonOnColumns(cur, { status: data.status, wonOn: data.wonOn }, bidOfficeToday()),
    })
    .eq("id", data.id)
    .select("id, name, kind, status, updated_at, updated_by_name, submitted_at, won_on")
    .single();
  if (error) throw new Error(error.message);
  let synced: BidSync | null = null;
  // Unused moves no opportunity (Dec 1, 2026), so the database is not asked for it; the
  // notice of the step and the hand-back follow for every change of status.
  if (asBidStatus(cur.status) !== data.status) {
    if (bidMovesOpportunity(data.status)) synced = await syncOpportunityFromBid(context, bid.id);
    await tellBidStep(context, bid, { prevStatus: cur.status }, bid.updated_by_name);
    await bidLeftDraft(context, bid.id, cur.status, bid.updated_by_name);
  }
  // An Undo takes the opportunity back only from a status that could have moved it. An Undo of
  // Unused takes nothing back (Dec 1, 2026): the opportunity's last step, if it is this
  // person's own a moment ago, came from the bid that was picked, and it stays.
  const back =
    data.undo && data.status === "draft" && bidMovesOpportunity(cur.status)
      ? await undoOpportunityFromBid(context, bid.id)
      : null;
  // The status the opportunity went back to on an Undo; null when nothing moved.
  // `opportunity_kept` (Nov 30, 2026): a Roof Care request's opportunity was left where it
  // is by a bid marked Won or Lost, and the page says why.
  return {
    ...bid,
    opportunity_back_to: back?.action === "updated" ? (back.to ?? null) : null,
    ...(await keptByBid(synced)),
  };
}

/**
 * The bid's due date on its own (owner, Nov 4: Status and the due date save as soon as they
 * change in the estimator, without the bid's whole body). The same rule as saveBid: a day
 * replaces the stored one; clearing it is allowed only on a won / lost / unused bid
 * (bidDueDateProblem).
 * Stamps updated_at / updated_by_name but not content_saved_at, so an estimator tab's next full
 * save is not told its copy is stale. Returns the row's id, due_date and updated_at.
 */
export const setBidDueDate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) =>
    z
      .object({
        id: z.string().uuid(),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "The bid due date must be a day (YYYY-MM-DD)")
          .nullable(),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ id: string; due_date: string | null; updated_at: string }> => {
      const [{ data: me }, { data: cur, error: cErr }] = await Promise.all([
        context.supabase
          .from("profiles")
          .select("full_name, email")
          .eq("id", context.userId)
          .maybeSingle(),
        context.supabase
          .from("bids")
          .select("status, due_date, deleted_at")
          .eq("id", data.id)
          .maybeSingle(),
      ]);
      if (cErr) throw new Error(cErr.message);
      if (!cur || cur.deleted_at) throw new Error("Bid not found (it may have been deleted).");
      const problem = bidDueDateProblem({
        isNew: false,
        dueDate: data.dueDate,
        status: cur.status,
        hadDueDate: !!cur.due_date,
      });
      if (problem) throw new Error(problem);
      const { data: bid, error } = await context.supabase
        .from("bids")
        .update({
          due_date: data.dueDate,
          updated_at: new Date().toISOString(),
          updated_by_name: (me?.full_name ?? "").trim() || me?.email || null,
        })
        .eq("id", data.id)
        .select("id, due_date, updated_at")
        .single();
      if (error) throw new Error(error.message);
      return bid;
    },
  );

/**
 * Move the day a won bid was won (bids.won_on; owner, Oct 21: "a way to adjust the date the bid
 * was won to ensure the data appears correctly") — the Margin report's inline Won-on box. Admins
 * and managers only (the role from the caller's own profile row); a bid that is not won has no
 * won day and is refused; a deleted bid is not found. Writes won_on and nothing else: the row's
 * "Last saved … by" stays, so an estimator tab with the bid open is not told its copy is stale.
 */
export const setBidWonOn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => z.object({ id: z.string().uuid(), wonOn: WON_ON }).parse(d))
  .handler(async ({ data, context }): Promise<{ id: string; won_on: string }> => {
    const [{ data: me, error: meErr }, { data: cur, error: cErr }] = await Promise.all([
      context.supabase.from("profiles").select("id, role").eq("id", context.userId).maybeSingle(),
      context.supabase
        .from("bids")
        .select("id, status")
        .eq("id", data.id)
        .is("deleted_at", null)
        .maybeSingle(),
    ]);
    if (meErr) throw new Error(meErr.message);
    if (!me || !(isAdmin(me) || isManager(me)))
      throw new Error("Forbidden: admins and managers only");
    if (cErr) throw new Error(cErr.message);
    if (!cur) throw new Error("Bid not found (it may have been deleted).");
    if (asBidStatus(cur.status) !== "won") throw new Error("Only a won bid has a Won-on day");
    const { error } = await context.supabase
      .from("bids")
      .update({ won_on: data.wonOn })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { id: data.id, won_on: data.wonOn };
  });

const getBidSchema = z.object({ id: z.string().uuid() });

/**
 * Delete one bid — a SOFT delete: the row is stamped `deleted_at`, hidden from the list, and
 * kept in "Recently deleted" for DELETED_BID_RETENTION_DAYS with Restore. RLS
 * (`bids_authenticated_all`) is the final guard.
 */
export const deleteBid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => getBidSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("bids")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", data.id)
      .is("deleted_at", null)
      .select(
        "id, name, kind, status, updated_by_name, from_job_id, opportunity_id, account_id, created_by",
      );
    if (error) throw new Error(error.message);
    const gone = rows?.[0];
    if (!gone) throw new Error("Bid not found (it may already have been deleted).");
    {
      // "Each step": the people on the bids' line hear it was deleted, by whoever did it.
      const { data: me } = await context.supabase
        .from("profiles")
        .select("full_name, email")
        .eq("id", context.userId)
        .maybeSingle();
      const myName = (me?.full_name ?? "").trim() || me?.email || null;
      await tellBidStep(context, gone, { deleted: true }, myName);
      // One job, one row (Nov 26, the audit's 24): a draft its opportunity was waiting on is
      // gone, so the opportunity is handed back to its person, as when a bid leaves Draft.
      // Best effort: the bid is deleted either way.
      if (asBidStatus(gone.status) === "draft" && gone.created_by)
        try {
          const [{ afterStepDone }, { bidStepLabel }] = await Promise.all([
            import("@/lib/job-steps.server"),
            import("@/lib/job-steps"),
          ]);
          await afterStepDone(
            context.supabase,
            {
              kind: "bid",
              label: bidStepLabel(gone),
              outcome: "deleted",
              from_opportunity_id: gone.opportunity_id,
              from_job_id: gone.from_job_id,
              account_id: gone.account_id,
            },
            { id: context.userId, name: myName },
          );
        } catch (e) {
          console.error("A deleted draft bid:", e instanceof Error ? e.message : e);
        }
    }
    // The inspection it was started from follows (owner, Nov 10): with no live bid left its
    // "Outcome: Bid" is cleared, so the ticket asks what happens next again.
    if (gone.from_job_id)
      await syncInspectionOutcomeAfterBidChange(context, gone.from_job_id, {
        bidName: gone.name,
        deleted: true,
      });
    return { id: data.id };
  });

/**
 * Duplicate a bid as a new draft (owner, Oct 6): the same payload, total, customer, site,
 * building and folder under the job name typed in the Bids page's popup (owner, Nov 3), else
 * "<name> (copy)", with the due date the popup asked for (owner, Nov 6); status, lost reason and
 * the takeoff / opportunity links are not copied (lib/duplicate-bid.ts). The inspection it was
 * started from IS carried (owner, Nov 10): a second option for the customer is usually a copy,
 * and the ticket lists it beside the first.
 * Returns the new row; the Bids page opens it.
 */
export const duplicateBid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) =>
    getBidSchema
      .extend({
        name: z.string().max(200).optional(),
        /** The copy's due date (owner, Nov 6): required, like a new bid's first save. */
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "The bid due date must be a day (YYYY-MM-DD)"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: source, error } = await context.supabase
      .from("bids")
      .select("*")
      .eq("id", data.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!source) throw new Error("Bid not found (it may have been deleted).");
    const { data: me } = await context.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", context.userId)
      .maybeSingle();
    // The one due date rule (bid-status.ts bidDueDateProblem): a copy is a new bid, and every
    // path that makes one asks it here as well as in its popup (owner, Dec 2, 2026: "a bid that
    // was able to be created with no due date").
    const dueProblem = bidDueDateProblem({ isNew: true, dueDate: data.dueDate, status: "draft" });
    if (dueProblem) throw new Error(dueProblem);
    const row = {
      ...duplicateBidRow(
        source,
        (me?.full_name ?? "").trim() || me?.email || null,
        new Date().toISOString(),
        data.name,
        data.dueDate,
      ),
      // A copy of a trade bid is a trade bid (Nov 16), with the figures the Margin report
      // reads worked out again from the numbers it copied (a roofing copy gets its figures
      // at its first save in the estimator, as before).
      ...tradeCopyColumns(source),
    };
    const insertCopy = (r: typeof row) => context.supabase.from("bids").insert(r).select().single();
    // Which bid it was copied from (bids.copied_from; Dec 2, 2026): how a project's other bids
    // are found when one is marked Won (bid-siblings.ts). Newer than the generated types, so
    // it rides on a loose cast; and when the database does not have the column yet the copy is
    // made without it, as before, and is found by its name.
    let made = await insertCopy({ ...row, [COPIED_FROM_COLUMN]: source.id } as typeof row);
    if (made.error && copiedFromMissing(made.error)) made = await insertCopy(row);
    if (made.error) throw new Error(made.error.message);
    return made.data;
  });

/**
 * Rename a bid from the Bids list (owner, Nov 3: "a way to edit the job name of a bid on the
 * project bid menu without having to open the bid"). A filing change, like a folder move: it
 * stamps "Last saved … by" and leaves content_saved_at alone, so an open estimator tab is not
 * told its copy is stale. Refused while someone has the bid open in the estimator (bid-locks):
 * that tab sends the name with every save and would put the old one back.
 */
export const renameBid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) =>
    z
      .object({
        id: z.string().uuid(),
        name: z.string().trim().min(1, "Give the bid a job name.").max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const other = await liveLockHeldElsewhere(context.supabase, data.id, undefined);
    if (other)
      throw new Error(
        `Read only: ${other.holderName} is currently editing this bid — rename it there, or wait until they close it.`,
      );
    const { data: me } = await context.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", context.userId)
      .maybeSingle();
    const { data: bid, error } = await context.supabase
      .from("bids")
      .update({
        name: data.name,
        updated_at: new Date().toISOString(),
        updated_by_name: (me?.full_name ?? "").trim() || me?.email || null,
      })
      .eq("id", data.id)
      .is("deleted_at", null)
      .select("id, name, updated_at, updated_by_name")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!bid) throw new Error("Bid not found (it may have been deleted).");
    return bid;
  });

/** Bring a soft-deleted bid back to the list. */
export const restoreBid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => getBidSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("bids")
      .update({ deleted_at: null })
      .eq("id", data.id)
      .not("deleted_at", "is", null)
      .select("id, name, from_job_id");
    if (error) throw new Error(error.message);
    const back = rows?.[0];
    if (!back) throw new Error("Bid not found in Recently deleted.");
    // Its inspection has a bid again (owner, Nov 10): the outcome is recorded once more.
    if (back.from_job_id)
      await syncInspectionOutcomeAfterBidChange(context, back.from_job_id, {
        bidName: back.name,
        deleted: false,
      });
    return { id: data.id };
  });

/**
 * Permanently remove a bid that is already in Recently deleted, its documents' files with it
 * (removeBidDocumentFiles; the rows go by the FK cascade). Cannot be undone.
 */
export const purgeBid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => getBidSchema.parse(d))
  .handler(async ({ data, context }) => {
    await removeBidDocumentFiles(context.supabase as unknown as DocumentFilesClient, [data.id]);
    const { error, count } = await context.supabase
      .from("bids")
      .delete({ count: "exact" })
      .eq("id", data.id)
      .not("deleted_at", "is", null);
    if (error) throw new Error(error.message);
    if (!count) throw new Error("Bid not found in Recently deleted.");
    return { id: data.id };
  });

/** Fetch one bid (with its stored estimator payload) by id. */
export const getBid = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d) => getBidSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: bid, error } = await context.supabase
      .from("bids")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw error;
    return bid;
  });

export interface CompanyInfo {
  company_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  phone: string | null;
}

export interface MarkupPreset {
  name: string;
  hourlyRate: number;
  markupAmount: number;
  markupType: string;
  includePerDiem: boolean;
  includeCommission: boolean;
  isDefault: boolean;
}

/** Labor & markup presets for the estimator's preset picker. Estimate Pricing or Estimate access. */
export const getMarkupPresets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MarkupPreset[]> => {
    await assertPricingRead(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("markup_options")
      .select(
        "name, hourly_rate, markup_amount, markup_type, include_per_diem, include_commission, is_default",
      )
      .order("sort");
    if (error) throw error;
    return (data ?? []).map((m) => ({
      name: m.name,
      hourlyRate: Number(m.hourly_rate),
      markupAmount: Number(m.markup_amount),
      markupType: m.markup_type,
      includePerDiem: !!m.include_per_diem,
      includeCommission: !!m.include_commission,
      isDefault: !!m.is_default,
    }));
  });

/** Warranty + high-wind pricing tables for the estimator's warranty picker. Estimate Pricing or Estimate access. */
export const getWarrantyData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPricingRead(context.supabase, context.userId);
    const [wRes, hwRes] = await Promise.all([
      context.supabase
        .from("warranties")
        .select(
          "name, price_per_sqft, non_master_elite_surcharge, req_thickness, is_high_wind, term_years, systems",
        )
        .order("sort"),
      context.supabase
        .from("high_wind_upcharges")
        .select("term_years, wind_band, mech_per_sqft, adhered_per_sqft")
        .order("sort"),
    ]);
    if (wRes.error) throw wRes.error;
    if (hwRes.error) throw hwRes.error;
    return {
      warranties: (wRes.data ?? []).map((w) => ({
        name: w.name,
        pricePerSqFt: Number(w.price_per_sqft),
        nonMasterEliteSurcharge: Number(w.non_master_elite_surcharge),
        reqThickness: Number(w.req_thickness ?? 40),
        isHighWind: !!w.is_high_wind,
        termYears: Number(w.term_years ?? 15),
        // The roof systems it is offered on (owner, Oct 22); null = every system.
        systems: w.systems ?? null,
      })),
      highWind: (hwRes.data ?? []).map((h) => ({
        termYears: Number(h.term_years),
        windBand: h.wind_band,
        mechPerSqFt: Number(h.mech_per_sqft),
        adheredPerSqFt: Number(h.adhered_per_sqft),
      })),
    };
  });

/**
 * Company header fields for the proposal (any signed-in user; no admin gate). Read through the
 * price-free `company_settings_public` view (Oct 20): the settings row itself — tax rate, labor
 * display, shipping — is Estimate Pricing / Estimate only now.
 */
export const getCompanyInfo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CompanyInfo> => {
    const { data, error } = await context.supabase
      .from("company_settings_public")
      .select("company_name, address, city, state, zip, phone")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    return (
      data ?? {
        company_name: null,
        address: null,
        city: null,
        state: null,
        zip: null,
        phone: null,
      }
    );
  });
