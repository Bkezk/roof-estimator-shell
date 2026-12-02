/**
 * The other bids of a project, offered as Unused when one of them is marked Won (owner, Dec 2,
 * 2026: "go on 5 but show the bids that will be marked unused."). He was answering what he had
 * been told on Dec 1: "A copied bid does not move the opportunity. If the picked bid is a copy
 * and you mark it Won, the opportunity stays where it was. Solution: when a bid is marked Won,
 * ask 'mark the other bids of this project Unused?' and tie the opportunity to the won one."
 *
 * Nothing in the database says "these bids are one project", so this file is the rule. A bid is
 * one of the won bid's others when it is:
 *
 *   - not deleted, and still Draft or Submitted;
 *   - the same kind (a roofing bid with roofing bids, a trade bid with trade bids);
 *   - the same customer (both have one);
 *   - and tied to the won bid by at least one of: the same opportunity, a copy of one another,
 *     the same inspection, the same takeoff, the same property, or the same job name.
 *
 * Each one comes with the few words of why, so the person can judge and take a tick off.
 *
 * Decided here, not spelled out by him:
 *   - "the same property" does not count when both bids name a building, or a roof, and the two
 *     differ: two buildings on one property are two jobs.
 *   - for trade bids "the same property" also needs the same trade: a painting bid and a siding
 *     bid at one building are two jobs, and winning one says nothing about the other.
 *   - a job name that is blank, or the "Untitled bid" placeholder, ties nothing.
 *
 * Pure: no database and no screen. The server reads the rows and asks this file
 * (bid-siblings.functions.ts); the popup reads its words here (components/bid-siblings-dialog.tsx).
 */
import { asBidKind } from "@/lib/bid-kind";
import { isUntitledBid } from "@/lib/bid-name";
import { asBidStatus, bidIsClosed, STATUS_LABELS } from "@/lib/bid-status";

/** A bid as the rule reads it. `opportunity_ids` is worked out by the server. */
export interface ProjectBid {
  id: string;
  name: string;
  status: string | null;
  kind: string | null;
  deleted_at: string | null;
  account_id: string | null;
  site_id: string | null;
  building_id?: string | null;
  roof_id?: string | null;
  from_job_id: string | null;
  takeoff_id: string | null;
  /**
   * The bid this one was copied from (bids.copied_from, since Dec 2, 2026). Empty on every
   * older copy, and on every bid until the column is there: those are found by their names.
   */
  copied_from?: string | null;
  /**
   * Every live opportunity tied to this bid, from either side of the link: the bid's own
   * `opportunity_id`, and an opportunity whose `bid_id` names the bid.
   */
  opportunity_ids?: readonly string[];
  /** A trade bid's trade: the trade type it was started from, and the trade's name as saved. */
  trade_type_id?: string | null;
  trade_name?: string | null;
  grand_total?: number | string | null;
}

/** The same trade: the same trade type, or the same trade name (a deleted trade leaves no id). */
export function sameTrade(
  a: Pick<ProjectBid, "trade_type_id" | "trade_name">,
  b: Pick<ProjectBid, "trade_type_id" | "trade_name">,
): boolean {
  if (a.trade_type_id && b.trade_type_id) return a.trade_type_id === b.trade_type_id;
  const name = (x: string | null | undefined) =>
    (x ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return !!name(a.trade_name) && name(a.trade_name) === name(b.trade_name);
}

/** Why a bid is on the list, strongest first. */
export const SIBLING_REASONS = [
  "opportunity",
  "copy",
  "inspection",
  "takeoff",
  "property",
  "name",
] as const;
export type SiblingReason = (typeof SIBLING_REASONS)[number];

/** The few plain words beside a bid on the list. */
export const SIBLING_REASON_WORDS: Record<SiblingReason, string> = {
  opportunity: "same opportunity",
  copy: "a copy",
  inspection: "same inspection",
  takeoff: "same takeoff",
  property: "same property",
  name: "same name",
};

/** "a copy, same property": the reasons as one short line. */
export const siblingWhy = (reasons: readonly SiblingReason[]): string =>
  reasons.map((r) => SIBLING_REASON_WORDS[r]).join(", ");

const COPY_ENDING = /\s*\(copy(?: \d+)?\)\s*$/i;

/** Does the name end "(copy)" or "(copy 2)", the way a copy is named (duplicate-bid.ts)? */
export const hasCopyEnding = (name: string | null | undefined): boolean =>
  COPY_ENDING.test((name ?? "").trim());

/**
 * The job name with every trailing "(copy)" / "(copy 2)" taken off, spaces evened out, in small
 * letters: "Gym Reroof (copy 2)" and "gym  reroof" are both "gym reroof". Empty for a bid with
 * no job name of its own, which ties nothing.
 */
export function bidBaseName(name: string | null | undefined): string {
  let n = (name ?? "").replace(/\s+/g, " ").trim();
  while (COPY_ENDING.test(n)) n = n.replace(COPY_ENDING, "").trim();
  return isUntitledBid(n) ? "" : n.toLowerCase();
}

/**
 * Where each bid's line of copies starts: the bid it was copied from, and that one's source,
 * and so on, as far as the rows say. Two bids with the same start are copies of one another,
 * even when the bid between them is closed or deleted. A source that is no longer on file still
 * counts as the start (two copies of a bid since removed share it).
 */
export function copyRoots(bids: readonly ProjectBid[]): Map<string, string> {
  const parent = new Map<string, string | null>();
  for (const b of bids) parent.set(b.id, b.copied_from ?? null);
  const roots = new Map<string, string>();
  for (const b of bids) {
    let at = b.id;
    const seen = new Set<string>([at]);
    for (;;) {
      const up = parent.get(at) ?? null;
      // A loop cannot be made by the site (a copy is always newer than its source); a hand
      // edit that makes one must not hang the page.
      if (!up || seen.has(up)) break;
      at = up;
      seen.add(at);
    }
    roots.set(b.id, at);
  }
  return roots;
}

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a === b;
/** Both name one and the two differ. */
const differ = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a !== b;

/**
 * Every reason `other` is tied to `won`, strongest first; empty when it is not one of the
 * project's bids at all. Kind, customer, deleted and status are NOT asked here: see
 * `isOpenSibling`. `roots` is `copyRoots` of every bid of the customer.
 */
export function siblingReasons(
  won: ProjectBid,
  other: ProjectBid,
  roots: ReadonlyMap<string, string> = copyRoots([won, other]),
): SiblingReason[] {
  const out: SiblingReason[] = [];
  const mine = won.opportunity_ids ?? [];
  if ((other.opportunity_ids ?? []).some((id) => mine.includes(id))) out.push("opportunity");
  // Each bid is its own start until a row says otherwise, so two unrelated bids never match.
  const copyByRow =
    won.id !== other.id &&
    roots.get(won.id) !== undefined &&
    roots.get(won.id) === roots.get(other.id);
  const base = bidBaseName(won.name);
  const sameName = !!base && base === bidBaseName(other.name);
  const copyByName = sameName && (hasCopyEnding(won.name) || hasCopyEnding(other.name));
  if (copyByRow || copyByName) out.push("copy");
  if (same(won.from_job_id, other.from_job_id)) out.push("inspection");
  if (same(won.takeoff_id, other.takeoff_id)) out.push("takeoff");
  if (
    same(won.site_id, other.site_id) &&
    !differ(won.building_id, other.building_id) &&
    !differ(won.roof_id, other.roof_id) &&
    (asBidKind(won.kind) !== "trade" || sameTrade(won, other))
  )
    out.push("property");
  if (sameName && !out.includes("copy")) out.push("name");
  return out;
}

/** Why a bid that was asked for cannot be marked, or null when it can. One reason, the first. */
export function siblingRefusal(
  won: ProjectBid,
  other: ProjectBid | null | undefined,
  roots?: ReadonlyMap<string, string>,
): string | null {
  if (!other) return "it was not found";
  if (other.id === won.id) return "it is the bid you marked Won";
  if (other.deleted_at) return "it was deleted";
  if (bidIsClosed(other.status)) return `it is already ${STATUS_LABELS[asBidStatus(other.status)]}`;
  if (asBidKind(other.kind) !== asBidKind(won.kind)) return NOT_OF_PROJECT;
  if (!same(won.account_id, other.account_id)) return NOT_OF_PROJECT;
  if (!siblingReasons(won, other, roots).length) return NOT_OF_PROJECT;
  return null;
}
export const NOT_OF_PROJECT = "it is not one of this project's bids";

/** One of the project's other bids, with why. */
export interface SiblingFound {
  bid: ProjectBid;
  reasons: SiblingReason[];
}

/**
 * The won bid's others, out of every bid of its customer (`all`: closed and deleted ones
 * included, they carry the lines of copies). The strongest tie first, then by name.
 */
export function projectSiblings(won: ProjectBid, all: readonly ProjectBid[]): SiblingFound[] {
  if (!won.account_id) return [];
  const everyone = all.some((b) => b.id === won.id) ? all : [won, ...all];
  const roots = copyRoots(everyone);
  const found: SiblingFound[] = [];
  for (const b of everyone) {
    if (siblingRefusal(won, b, roots)) continue;
    found.push({ bid: b, reasons: siblingReasons(won, b, roots) });
  }
  const rank = (f: SiblingFound) => SIBLING_REASONS.indexOf(f.reasons[0]!);
  return found.sort((a, b) => rank(a) - rank(b) || a.bid.name.localeCompare(b.bid.name));
}

// ---- the opportunity follows the won bid ----------------------------------------------------

/** An opportunity tied to one of the bids, as the popup and the server read it. */
export interface SiblingOpportunity {
  id: string;
  title: string;
  /** The bid the opportunity's own pointer names (crm_opportunities.bid_id), or null. */
  bid_id: string | null;
  /**
   * Did it come from a public Roof Care request? Such a one turns Won when its plan is paid and
   * is left alone here. `null` when that could not be asked: left alone too.
   */
  care: boolean | null;
}

/**
 * The one opportunity that follows the won bid, or null. Only when the won bid has no
 * opportunity of its own, and exactly one opportunity is tied to the bids being marked Unused.
 * Two different opportunities: nothing is tied. One from a Roof Care request: nothing is tied.
 * One whose own pointer names a bid that is NOT being marked Unused: nothing is tied, because
 * the pointer only ever moves from a bid that is being set aside.
 */
export function opportunityToFollow(input: {
  wonHasOpportunity: boolean;
  /** The bids being marked Unused: the ticked ones on the popup, the marked ones on the server. */
  marked: readonly { id: string; opportunity_ids?: readonly string[] | undefined }[];
  opportunities: readonly SiblingOpportunity[];
}): SiblingOpportunity | null {
  if (input.wonHasOpportunity) return null;
  const ids = new Set<string>();
  for (const b of input.marked) for (const id of b.opportunity_ids ?? []) ids.add(id);
  if (ids.size !== 1) return null;
  const [id] = [...ids];
  const opp = input.opportunities.find((o) => o.id === id);
  if (!opp || opp.care !== false) return null;
  if (opp.bid_id && !input.marked.some((b) => b.id === opp.bid_id)) return null;
  return opp;
}

// ---- the popup's words ----------------------------------------------------------------------

export const UNUSED_OFFER_TITLE = "Mark the other bids of this project Unused?";
export const UNUSED_OFFER_LEAVE = "Leave them as they are";
/** "Mark 2 Unused"; the button is off at 0. */
export const unusedOfferButton = (n: number): string => `Mark ${n} Unused`;
/** The line under the title. */
export const unusedOfferLine = (wonName: string): string =>
  `"${wonName}" is marked Won. These bids look like the same project. Nothing changes until you press the button.`;
/** The extra line when the opportunity will be tied to the won bid. */
export const opportunityFollowLine = (title: string): string =>
  `The opportunity "${title}" will follow the bid you marked Won.`;

/** A bid's total as the Bids list shows a total: "$48,250.00". */
export const siblingTotal = (n: number | string | null | undefined): string =>
  (Number(n ?? 0) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Said when the project's other bids could not be looked up; the server's reason follows. */
export const SIBLINGS_NOT_READ = "The project's other bids could not be looked up.";

/** One row of the popup, as the server hands it over. */
export interface SiblingRow {
  id: string;
  name: string;
  status: string;
  grand_total: number;
  reasons: SiblingReason[];
  opportunity_ids: string[];
}

/** What the screen asks the server after a bid became Won. */
export interface SiblingsAsk {
  won: { id: string; name: string };
  /** The won bid already has an opportunity of its own: nothing will be tied. */
  won_has_opportunity: boolean;
  siblings: SiblingRow[];
  opportunities: SiblingOpportunity[];
}

/** The opportunity line for the ticks as they stand; null when nothing would be tied. */
export function followForTicks(ask: SiblingsAsk, ticked: ReadonlySet<string>): string | null {
  const opp = opportunityToFollow({
    wonHasOpportunity: ask.won_has_opportunity,
    marked: ask.siblings.filter((s) => ticked.has(s.id)),
    opportunities: ask.opportunities,
  });
  return opp ? opportunityFollowLine(opp.title) : null;
}

// ---- what the server answers, and how the screen says it ------------------------------------

/** The server's refusal of the whole press: the bid is not Won any more (an Undo, a change). */
export const notWonAnyMore = (name: string): string =>
  `Nothing was marked. "${name}" is no longer Won.`;

export interface SiblingsMarked {
  marked: { id: string; name: string }[];
  refused: { id: string; name: string | null; reason: string }[];
  /** The opportunity now tied to the won bid, and where it stands; null when none was tied. */
  followed: { id: string; title: string; status: string | null } | null;
  /**
   * An opportunity should have followed and something went wrong: the whole sentence, said as
   * an error (`followErrorSentence`: it was not tied; `followStatusErrorSentence`: it was tied
   * and its status did not follow).
   */
  follow_error: string | null;
  /** A Roof Care request's opportunity was left where it is (opportunity-move-toast.ts). */
  opportunity_kept?: string | undefined;
}

/** "Marked 2 bids Unused." / "Marked 1 bid Unused."; null when none was. */
export const markedSentence = (n: number): string | null =>
  n > 0 ? `Marked ${n} bid${n === 1 ? "" : "s"} Unused.` : null;

/** ""Gym reroof (copy)" could not be marked: it is already Won." */
export const refusedSentence = (r: { name: string | null; reason: string }): string =>
  `${r.name ? `"${r.name}"` : "A bid"} could not be marked: ${r.reason}.`;

/** "The opportunity "Leak at the dock" now follows the bid you marked Won. It is Won." */
export function followedSentence(f: { title: string; status: string | null }): string {
  const stands = f.status === "won" ? " It is Won." : "";
  return `The opportunity "${f.title}" now follows the bid you marked Won.${stands}`;
}

export const followErrorSentence = (reason: string): string =>
  `The opportunity could not be tied to the bid you marked Won: ${reason}`;
/** The reason when the write changed nothing: somebody moved it meanwhile, or it is not ours to write. */
export const FOLLOW_NOT_WRITTEN = "it was changed a moment ago, or it could not be written.";
/** Tied, but the database did not move its status: said beside "now follows". */
export const followStatusErrorSentence = (reason: string): string =>
  `The opportunity's status did not change: ${reason}`;

/** Everything the screen says after the press: what went well, and each thing that did not. */
export function markedToasts(r: SiblingsMarked): { ok: string[]; errors: string[] } {
  const ok: string[] = [];
  const done = markedSentence(r.marked.length);
  if (done) ok.push(done);
  if (r.followed) ok.push(followedSentence(r.followed));
  const errors = r.refused.map(refusedSentence);
  if (r.follow_error) errors.push(r.follow_error);
  return { ok, errors };
}
