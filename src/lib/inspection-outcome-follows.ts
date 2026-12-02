/**
 * An inspection's outcome follows what came of it (owner, Nov 10 for a bid; Dec 2, 2026 for a
 * repair ticket: "17. go").
 *
 * An inspection says what happened next: "Outcome: Repair ticket", "Outcome: Bid" or "No action
 * needed". Deleting the last bid started from it already cleared "Bid", so its "what happens
 * next?" banner came back (service-inspection.functions.ts syncInspectionOutcomeAfterBidChange).
 * Deleting its repair ticket touched nothing: the inspection kept saying "Repair ticket" for a
 * ticket that was gone, and never asked again. Now a repair ticket is followed the same way.
 *
 * The rule, for either kind:
 *  - It is deleted, the outcome names its kind, and no other live one of its kind is left: the
 *    outcome falls back to the other kind when a live one of that came of the inspection, else
 *    it is cleared.
 *  - It is restored: the outcome is recorded again only when the inspection has none (a choice
 *    made since is not overridden) and is still complete.
 * Pure.
 */

/** What can come of an inspection and be deleted: a bid, or a repair ticket. */
export type CameOfInspection = "bid" | "repair_ticket";

const other = (kind: CameOfInspection): CameOfInspection =>
  kind === "bid" ? "repair_ticket" : "bid";

/**
 * After one of `gone` was deleted: `undefined` when the outcome stays as it is, else what it
 * becomes (null: cleared, so the inspection asks what happens next again). `left` says what
 * live work of each kind the inspection still has.
 */
export function outcomeAfterDelete(
  gone: CameOfInspection,
  outcome: string | null | undefined,
  left: Record<CameOfInspection, boolean>,
): CameOfInspection | null | undefined {
  if (outcome !== gone || left[gone]) return undefined;
  return left[other(gone)] ? other(gone) : null;
}

/** After one was restored: is its kind recorded as the outcome again? */
export function outcomeAfterRestore(
  outcome: string | null | undefined,
  o: { live: boolean; complete: boolean },
): boolean {
  return o.live && !outcome && o.complete;
}

/** The inspection's Timeline rows for a repair ticket. */
export const repairDeletedNote = (number: number | string): string =>
  `Repair ticket #${number} was deleted. This inspection has no repair ticket now.`;
export const repairRestoredNote = (number: number | string): string =>
  `Repair ticket #${number} was restored. It was made from this inspection.`;
