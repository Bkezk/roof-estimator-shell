/**
 * The warning beside the Setup box "Roof Guard: leak calls per year" (owner, Dec 1, 2026:
 * "go on 1").
 *
 * That day he had "any leak call travel we did not charge" taken out of the plan's refund term,
 * because Roof Guard has had no free leak calls since Nov 30 and the words took nothing off. The
 * refund's arithmetic was left as it is: it still takes off the travel of the free leak calls a
 * plan used. So if the box is ever typed above 0 again, a refund would take off money the terms
 * no longer name. The page says so right where the number is typed.
 *
 * It asks the terms in use, not a date: once the refund term names leak call travel again, in a
 * new version, the warning is gone by itself.
 */
import { ROOF_CARE_TERMS } from "@/lib/roof-care-plan";

/** Do these terms tell the customer that leak call travel comes off a refund? */
export function termsNameLeakCallTravel(terms: readonly string[]): boolean {
  return terms.some((t) => /refund/i.test(t) && /leak call travel/i.test(t));
}

export const LEAK_CALLS_TERMS_WARNING =
  "With free leak calls, a refund takes off the travel of the leak calls we did not charge, and the plan's terms no longer say so. Have term 9 of the terms changed before you save this number.";

/**
 * The warning for the number typed in the box, or null when there is nothing to warn about: no
 * free leak calls, a box that is empty or not a number, or terms that name the travel.
 */
export function leakCallsTermsWarning(
  leakCalls: number | null | undefined,
  terms: readonly string[] = ROOF_CARE_TERMS,
): string | null {
  if (leakCalls == null || !Number.isFinite(leakCalls) || leakCalls <= 0) return null;
  return termsNameLeakCallTravel(terms) ? null : LEAK_CALLS_TERMS_WARNING;
}
