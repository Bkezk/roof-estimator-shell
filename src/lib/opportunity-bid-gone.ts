/**
 * An opportunity whose bid was deleted (owner, Dec 2, 2026, of the audit's dead ends: "8. go").
 *
 * Deleting a bid leaves the opportunity's pointer on it (crm_opportunities.bid_id), so a restore
 * puts everything back. Until then the opportunity showed the deleted bid as its bid, the list
 * said "Bid: Draft", "Start a bid" was not drawn, and a new bid could not be linked: the job was
 * stuck. The database already counts a pointer to a deleted bid as free for a bid started from
 * an inspection (20261113100000, bids_carry_opportunity). The site does the same now:
 *
 *   - a linked bid that is deleted counts as no bid on the opportunity's page, its list and a
 *     customer's page, and one muted line says which bid was deleted and where it is restored;
 *   - a new bid may take the place of a deleted one (linkBid).
 *
 * Pure, so the screens and the server ask the same rule and it is tested without either.
 */
import { isTradeBid } from "@/lib/bid-kind";

/** What a row says of its linked bid: the pointer, and whether the bid it names is deleted. */
export interface LinkedBidState {
  bid_id: string | null;
  bid_deleted?: boolean | null;
}

/** The opportunity has a bid that is on file: its card and its chip are shown. */
export const hasLiveBid = (o: LinkedBidState): boolean => !!o.bid_id && !o.bid_deleted;

/** The opportunity's pointer names a bid that was deleted: "Start a bid" is offered again. */
export const bidWasDeleted = (o: LinkedBidState): boolean => !!o.bid_id && !!o.bid_deleted;

/** The one muted line on the opportunity: which bid went, and where it is brought back. */
export function deletedBidLine(
  name: string | null | undefined,
  kind?: string | null | undefined,
): string {
  const list = isTradeBid({ kind }) ? "Trade Bids" : "Project Bids";
  const which = (name ?? "").trim();
  return `The bid${which ? ` "${which}"` : ""} was deleted. It can be restored from Recently deleted on ${list}.`;
}

/** Said when a new bid is linked to an opportunity whose own bid is still on file. */
export const LINKED_TO_ANOTHER_BID = "This opportunity is already linked to another bid";

/**
 * May this bid be linked to the opportunity? `pointer` is the bid the opportunity names now and
 * `pointerDeleted` whether that bid is deleted. Answers:
 *   "linked"   the opportunity names this bid already, nothing to write;
 *   "free"     the opportunity names no bid: the link is written;
 *   "replace"  the opportunity names a deleted bid: the new bid takes its place;
 *   "refused"  the opportunity names another bid that is on file (LINKED_TO_ANOTHER_BID).
 */
export function linkBidAnswer(o: {
  pointer: string | null;
  bidId: string;
  pointerDeleted: boolean;
}): "linked" | "free" | "replace" | "refused" {
  if (!o.pointer) return "free";
  if (o.pointer === o.bidId) return "linked";
  return o.pointerDeleted ? "replace" : "refused";
}

/**
 * The roofing estimator opened on a deleted bid (the audit, Dec 2: it opened with no warning and
 * refused only at Save). The same words as the trade bid's screen, with where its bin is.
 */
export const DELETED_BID_BANNER =
  "This bid was deleted. A change made here is not saved. To work on it again, restore it.";
