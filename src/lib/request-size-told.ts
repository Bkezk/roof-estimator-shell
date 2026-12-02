/**
 * A public Roof Care request whose typed roof size is far under the map's (owner, Dec 2, 2026:
 * "also check for other dead ends like this and stop workflows in their tracks", then of the
 * audit's number 13: "13. go").
 *
 * Saying whose such a request is starts its plan by itself (Nov 24), and the sign-up's own
 * rule then stops it: a size more than 20% under the map's is signed only by a manager or an
 * admin, who ticks "The typed size is right" in the sign-up window (Nov 20). Until Dec 2 that
 * was a dead end twice over:
 *
 *   1. The request was answered, so it had left the owner's Needs attention list, and nobody
 *      who can sign it was told. Now the admins and the managers are told, ONCE for a request
 *      however often Start is pressed (public_requests.size_told_at; the sending is
 *      tellRequestSizeNeedsManager in roof-care-notify.server.ts), with a link to its
 *      opportunity. A manager or an admin who pressed Start is reading the sentence
 *      themselves, so their press tells nobody.
 *   2. A manager who pressed Start was told to tick "The typed size is right", and the request
 *      box has no such tick: it is in the sign-up window. The sentence now ends with where
 *      the tick is.
 *
 * Pure: the words, and who is told. No new kind of notice: it wears the Roof Care plan
 * notices' kind (plan_needs_payment), so it sits under the "Roof Care plan" tick on My account
 * (notice-types.ts) and needs no new tick in the database.
 */
import { requestFrom, requestOpportunityPath, type PublicRequestRow } from "@/lib/public-requests";
import { PLAN_NEEDS_PAYMENT_KIND } from "@/lib/roof-care-pay-notice";
import { SIZE_OK_LABEL, sizeSmallerBase } from "@/lib/roof-care-plan";

/** The kind the notice wears: one of the Roof Care plan notices. */
export const REQUEST_SIZE_NOTICE_KIND = PLAN_NEEDS_PAYMENT_KIND;

/** Does this person's refused Start tell the admins and managers? Not one of them: they read it. */
export const requestSizeTells = (manager: boolean): boolean => !manager;

/**
 * What the request box says when Start the plan is refused for the size. `manager`: a manager
 * or an admin (managesTickets). `told`: the admins and the managers have been told, now or at
 * an earlier press.
 */
export function sizeSmallerAtRequest(
  mapSqft: number,
  typed: number,
  manager: boolean,
  told = false,
): string {
  const base = sizeSmallerBase(mapSqft, typed);
  return manager
    ? `${base} To sign the plan up at the typed size, open the sign-up and tick "${SIZE_OK_LABEL}". Your name is kept with it.`
    : `${base} If the size is wrong, open the sign-up and type the whole roof. If it is right, a manager or an admin signs this plan up${told ? ", and they have been told" : ""}.`;
}

/** The notice the admins and the managers get, once for a request. */
export function requestSizeNotice(
  r: Pick<PublicRequestRow, "reference" | "contact_name" | "company" | "opportunity_id">,
  mapSqft: number,
  typed: number,
): { kind: string; title: string; body: string; url: string } {
  return {
    kind: REQUEST_SIZE_NOTICE_KIND,
    title: `Roof Care request waits for a manager: ${requestFrom(r)}`,
    body: `${sizeSmallerBase(mapSqft, typed)} So the plan was not started. Reference ${r.reference}. Open the opportunity and open the sign-up: correct the size, or tick "${SIZE_OK_LABEL}" to sign the plan up at the typed size.`,
    url: requestOpportunityPath(r.opportunity_id),
  };
}
