/**
 * The other bids of a project, the server side (owner, Dec 2, 2026: "go on 5 but show the bids
 * that will be marked unused."). The rule and every word are lib/bid-siblings.ts.
 *
 *   listBidSiblings         after a bid became Won, every screen asks this for the project's
 *                           other bids. It only reads. None: the screen shows nothing.
 *   markBidSiblingsUnused   the popup's button. It reads everything again itself, refuses any
 *                           bid that is not one of the project's others by the rule, and marks
 *                           the rest Unused through the one function that writes a status by
 *                           hand (bids.functions.ts setBidStatusWith), so the stamps, the notice
 *                           of the step and the hand-back are what a hand change to Unused gives.
 *
 * The opportunity follows the won bid: when the won bid has none of its own and exactly one is
 * tied to the bids being marked, that one is tied to the won bid (both sides of the link,
 * opportunities.functions.ts tieOpportunityToBid) and the database's own rule then makes it Won
 * (syncOpportunityFromBid). That is done BEFORE the bids are marked, so the opportunity's person
 * is not told "the bid is marked Unused, it is back with you" a moment before it is Won.
 * Nothing is ever untied or deleted here.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database } from "@/integrations/supabase/types";
import {
  copyRoots,
  FOLLOW_NOT_WRITTEN,
  followErrorSentence,
  followStatusErrorSentence,
  notWonAnyMore,
  opportunityToFollow,
  projectSiblings,
  siblingRefusal,
  type ProjectBid,
  type SiblingOpportunity,
  type SiblingsAsk,
  type SiblingsMarked,
} from "@/lib/bid-siblings";
import { asBidStatus, bidIsClosed } from "@/lib/bid-status";
import { setBidStatusWith } from "@/lib/bids.functions";
import { COPIED_FROM_COLUMN, copiedFromMissing } from "@/lib/duplicate-bid";
import {
  keptByBid,
  opportunityFromCareRequest,
  syncOpportunityFromBid,
  tieOpportunityToBid,
} from "@/lib/opportunities.functions";

type Ctx = { supabase: SupabaseClient<Database>; userId: string };

/** What the rule reads of a bid. `string`, not a literal: the select parser cannot follow it. */
const COLUMNS: string =
  "id, name, status, kind, deleted_at, account_id, site_id, building_id, roof_id, opportunity_id, from_job_id, takeoff_id, grand_total, trade_type_id, trade_name:data->>trade_name";

interface RawBid extends Omit<ProjectBid, "opportunity_ids"> {
  opportunity_id: string | null;
}
type Read = { data: RawBid[] | null; error: { code?: string; message: string } | null };

/**
 * Bids as the rule reads them. `copies`: with which bid each was copied from. `copied_from` is
 * newer than the generated database types (a loose cast), and may not be in the database yet:
 * the read then goes again without it, and a copy is found by its name.
 */
async function readBids(
  sb: Ctx["supabase"],
  where: { column: "id" | "account_id"; value: string },
  copies: boolean,
): Promise<RawBid[]> {
  const run = (cols: string) =>
    sb
      .from("bids")
      .select(cols)
      .eq(where.column, where.value)
      .limit(1000) as unknown as Promise<Read>;
  let r = await run(copies ? `${COLUMNS}, ${COPIED_FROM_COLUMN}` : COLUMNS);
  if (copies && r.error && copiedFromMissing(r.error)) r = await run(COLUMNS);
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
}

/** Did the opportunity come from a public Roof Care request? Null when it cannot be asked. */
async function fromCareRequest(ctx: Ctx, opportunityId: string): Promise<boolean | null> {
  const { hasServiceRole, serverClient } = await import("@/lib/notify.server");
  // The people who save bids cannot all read the requests, so the published site asks with the
  // server's own rights. The preview has none: the database's own function is asked, which
  // answers only someone with Service access; anyone else gets "not known" and nothing is tied.
  if (!hasServiceRole()) return opportunityFromCareRequest(ctx, opportunityId);
  const admin = await serverClient(ctx.supabase);
  const { data, error } = await admin
    .from("public_requests")
    .select("id")
    .eq("opportunity_id", opportunityId)
    .eq("kind", "care")
    .limit(1);
  return error ? null : !!data?.length;
}

interface Project {
  won: ProjectBid;
  /** Every bid of the won bid's customer, closed and deleted ones included. */
  all: ProjectBid[];
  wonHasOpportunity: boolean;
  /** Every live opportunity tied to one of the customer's bids, by id. */
  opportunities: Map<string, { id: string; title: string; bid_id: string | null }>;
}

/** The won bid, its customer's bids and the opportunities tied to them, read fresh. */
async function readProject(ctx: Ctx, wonId: string): Promise<Project | null> {
  const sb = ctx.supabase;
  // The won bid first, for its customer; then every bid of that customer, the won one among
  // them, each with the bid it was copied from.
  const [wonRow] = await readBids(sb, { column: "id", value: wonId }, false);
  if (!wonRow) return null;
  const rows = wonRow.account_id
    ? await readBids(sb, { column: "account_id", value: wonRow.account_id }, true)
    : [wonRow];
  if (!rows.some((b) => b.id === wonRow.id)) rows.push(wonRow);

  // The opportunities, from both sides of the link, of the won bid and of every bid that could
  // still be set aside (a closed or deleted one is never listed, so its opportunity is not
  // asked for). Read under the person's own rights: one they cannot read, or a deleted one,
  // ties nothing.
  const inPlay = rows.filter(
    (b) => b.id === wonRow.id || (!b.deleted_at && !bidIsClosed(b.status)),
  );
  const named = [...new Set(inPlay.map((b) => b.opportunity_id).filter((x): x is string => !!x))];
  const bidIds = inPlay.map((b) => b.id);
  const oppColumns = "id, title, bid_id, deleted_at";
  const [byId, byBid] = await Promise.all([
    named.length
      ? sb.from("crm_opportunities").select(oppColumns).in("id", named)
      : Promise.resolve({ data: [], error: null }),
    sb.from("crm_opportunities").select(oppColumns).in("bid_id", bidIds),
  ]);
  if (byId.error) throw new Error(byId.error.message);
  if (byBid.error) throw new Error(byBid.error.message);
  const opportunities: Project["opportunities"] = new Map();
  for (const o of [...(byId.data ?? []), ...(byBid.data ?? [])])
    if (!o.deleted_at) opportunities.set(o.id, { id: o.id, title: o.title, bid_id: o.bid_id });

  const all: ProjectBid[] = rows.map((b) => {
    const ids = new Set<string>();
    if (b.opportunity_id && opportunities.has(b.opportunity_id)) ids.add(b.opportunity_id);
    for (const o of opportunities.values()) if (o.bid_id === b.id) ids.add(o.id);
    return { ...b, opportunity_ids: [...ids] };
  });
  const won = all.find((b) => b.id === wonRow.id)!;
  return {
    won,
    all,
    // A pointer to an opportunity that is deleted or cannot be read still counts as the bid's
    // own: nothing is written over it.
    wonHasOpportunity: !!wonRow.opportunity_id || (won.opportunity_ids ?? []).length > 0,
    opportunities,
  };
}

/** The opportunities tied to these bids, each with whether it came from a Roof Care request. */
async function opportunitiesOf(
  ctx: Ctx,
  project: Project,
  bids: readonly ProjectBid[],
): Promise<SiblingOpportunity[]> {
  const ids = [...new Set(bids.flatMap((b) => b.opportunity_ids ?? []))];
  const out: SiblingOpportunity[] = [];
  for (const id of ids) {
    const o = project.opportunities.get(id);
    if (o) out.push({ ...o, care: await fromCareRequest(ctx, id) });
  }
  return out;
}

const NOTHING = (won: { id: string; name: string }): SiblingsAsk => ({
  won,
  won_has_opportunity: false,
  siblings: [],
  opportunities: [],
});

/** After a bid became Won: the project's other bids, each with why. It only reads. */
export const listBidSiblings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<SiblingsAsk> => {
    const project = await readProject(context, data.id);
    if (!project) throw new Error("Bid not found (it may have been deleted).");
    const { won } = project;
    const head = { id: won.id, name: won.name };
    // Asked only of a bid that is Won: anything else has no others to set aside.
    if (won.deleted_at || asBidStatus(won.status) !== "won") return NOTHING(head);
    const found = projectSiblings(won, project.all);
    if (!found.length) return NOTHING(head);
    return {
      won: head,
      won_has_opportunity: project.wonHasOpportunity,
      siblings: found.map(({ bid, reasons }) => ({
        id: bid.id,
        name: bid.name,
        status: asBidStatus(bid.status),
        grand_total: Number(bid.grand_total ?? 0) || 0,
        reasons,
        opportunity_ids: [...(bid.opportunity_ids ?? [])],
      })),
      opportunities: await opportunitiesOf(
        context,
        project,
        found.map((f) => f.bid),
      ),
    };
  });

/** An error's words as the end of "… could not be marked: <reason>." */
const reasonOf = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).replace(/[.\s]+$/, "");

/** The popup's button: mark the ticked ones Unused, and let the opportunity follow. */
export const markBidSiblingsUnused = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        /** The bid that was marked Won. */
        id: z.string().uuid(),
        /** The ticked bids. */
        ids: z.array(z.string().uuid()).min(1).max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<SiblingsMarked> => {
    const project = await readProject(context, data.id);
    if (!project || project.won.deleted_at)
      throw new Error("Bid not found (it may have been deleted).");
    const { won } = project;
    // An Undo, or a change by somebody else, since the popup opened: nothing is set aside for
    // a bid that is not Won.
    if (asBidStatus(won.status) !== "won") throw new Error(notWonAnyMore(won.name));

    const roots = copyRoots(project.all);
    const out: SiblingsMarked = { marked: [], refused: [], followed: null, follow_error: null };
    const eligible: ProjectBid[] = [];
    for (const id of [...new Set(data.ids)]) {
      const bid = project.all.find((b) => b.id === id);
      const why = siblingRefusal(won, bid, roots);
      if (why || !bid) out.refused.push({ id, name: bid?.name ?? null, reason: why ?? "" });
      else eligible.push(bid);
    }

    // The opportunity first (see the top of this file), by the same rule the popup read.
    const follow = opportunityToFollow({
      wonHasOpportunity: project.wonHasOpportunity,
      marked: eligible,
      opportunities: await opportunitiesOf(context, project, eligible),
    });
    if (follow) {
      let tied = false;
      try {
        tied = await tieOpportunityToBid(context, {
          opportunityId: follow.id,
          bidId: won.id,
          replacing: eligible.map((b) => b.id),
        });
        if (!tied) out.follow_error = followErrorSentence(FOLLOW_NOT_WRITTEN);
      } catch (e) {
        out.follow_error = followErrorSentence(`${reasonOf(e)}.`);
      }
      if (tied) {
        out.followed = { id: follow.id, title: follow.title, status: null };
        try {
          const synced = await syncOpportunityFromBid(context, won.id);
          out.followed.status = (synced.action === "updated" ? synced.to : synced.status) ?? null;
          Object.assign(out, await keptByBid(synced));
        } catch (e) {
          // Tied, and said so; that its status did not follow is said as well.
          out.follow_error = followStatusErrorSentence(`${reasonOf(e)}.`);
        }
      }
    }

    for (const bid of eligible) {
      try {
        await setBidStatusWith(context, { id: bid.id, status: "unused" });
        out.marked.push({ id: bid.id, name: bid.name });
      } catch (e) {
        out.refused.push({ id: bid.id, name: bid.name, reason: reasonOf(e) });
      }
    }
    return out;
  });
