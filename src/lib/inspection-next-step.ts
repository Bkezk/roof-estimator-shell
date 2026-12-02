/**
 * A finished inspection: what the office is offered next (the "After the inspection" box in the
 * Inspection section, and the banner under the ticket's title, which draws the same box).
 *
 * Owner, Dec 2, 2026: asked "what about an inspection that is set to done but no checklist was
 * saved?" he said "go with 1 on the inspection set to done with no checklist saved." Choice 1:
 * show the three buttons anyway, with one line saying no checklist was saved, because the office
 * can still move the job on. Before, such a ticket (the office set the stage to Done by hand)
 * showed "The checklist has not been saved on this ticket." and no button, and the server
 * refused a repair ticket: a dead end.
 *
 * The rule, in one place for the screen and its tests:
 *  - not Done: one line says the choices come with Done, and no buttons;
 *  - Done with a checklist: the three buttons;
 *  - Done with no checklist: the same three buttons under `NO_CHECKLIST_LINE`;
 *  - an outcome already chosen: the "Outcome: …" line, and the buttons stay (the latest press
 *    wins). The banner under the title is gone then, as before (InspectionNextStep decides
 *    that itself: Done, and nothing chosen yet; it never asked about the checklist).
 *
 * Who may press which button is not decided here (a manager makes the repair ticket and presses
 * "No action needed", Estimate makes the bid): the box says only whether the buttons are drawn.
 */
import { inspectionComplete, type InspectionOutcome } from "@/lib/inspection";

/** The one line above the buttons on a finished inspection with no saved checklist. */
export const NO_CHECKLIST_LINE =
  "No checklist was saved on this inspection. You can still choose what happens next.";

export interface NextStepBox {
  /** The inspection is not finished: the box says the choices come with Done, and nothing else. */
  waits: boolean;
  /** Create repair ticket, Create bid and No action needed are drawn. */
  buttons: boolean;
  /** `NO_CHECKLIST_LINE` above the buttons, or null when a checklist is saved (or not Done). */
  noChecklist: string | null;
  /** What was chosen, for the "Outcome: …" line; null until something is. */
  outcome: InspectionOutcome | null;
}

/** What the next-step box shows for an inspection ticket. */
export function nextStepBox(s: {
  stage: string;
  /** The ticket holds a saved checklist (service_jobs.inspection reads as one). */
  checklistSaved: boolean;
  outcome: InspectionOutcome | null;
}): NextStepBox {
  const done = inspectionComplete(s.stage);
  return {
    waits: !done,
    buttons: done,
    noChecklist: done && !s.checklistSaved ? NO_CHECKLIST_LINE : null,
    outcome: s.outcome,
  };
}

/**
 * The buttons wait while the checklist on the screen is not what the server holds: an answer is
 * on its way, or the read has not started the draft yet. A checklist that was never saved and
 * that nobody touched is NOT waiting (Dec 2, 2026): there is nothing to send. Until then the
 * Inspection section took "never saved" for "still saving", which would have kept the three
 * buttons off for good on a finished inspection with no checklist.
 */
export function checklistUnsent<T>(
  draft: T | null,
  server: T | null,
  same: (a: T, b: T) => boolean,
): boolean {
  return draft === null || server === null || !same(draft, server);
}

/**
 * The date box beside "Create repair ticket" (owner, Dec 2, 2026: "3. go"). The button is grey
 * until a day is picked, because every ticket needs a date, and nothing on the screen said so:
 * the box had no name on it. It is the date of the new repair ticket, the day the repair is to
 * be done. Now the box wears a label, and while it is empty one line under the row says what to
 * do; the line goes once a day is picked. The box still starts blank.
 */
export const REPAIR_DATE_LABEL = "Repair date";
export const REPAIR_DATE_NEEDED = "Pick the repair date first.";
/** The line under the row: said while the date box is empty, null once it holds a day. */
export const repairDateHint = (date: string | null | undefined): string | null =>
  (date ?? "").trim() ? null : REPAIR_DATE_NEEDED;
