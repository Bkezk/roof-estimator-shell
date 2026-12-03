/**
 * The ticket's Aerial saves by itself (owner, Dec 3, 2026: "the markup should auto save please
 * instead of having to manually save"). There is no Save markup button any more.
 *
 * - A change is saved AUTOSAVE_MS after the last one, so a run of taps is one save.
 * - It waits while something is half done: a Line or an Area being drawn, a Tag, Text, Line or
 *   Count whose form is open. Those are saved once they are added.
 * - One save at a time: a change made while a save runs is saved right after it.
 * - A save that fails says so under the picture with Try again, and the next change tries again.
 * - The ticket's timeline gets one line per sitting, not one per save: a save by the same person
 *   within AERIAL_EVENT_QUIET_MIN of their last aerial line adds none (`aerialEventDue`).
 *
 * Pure: the rules and the words. The screen is src/components/service/aerial-markup.tsx; the
 * server is `saveTicketAerial` in src/lib/service-aerial.functions.ts.
 */

/** How long after the last change the markup is saved. */
export const AUTOSAVE_MS = 1500;
/** A person's saves this close together make one timeline line. */
export const AERIAL_EVENT_QUIET_MIN = 30;

/** What the save waits on. */
export interface AutosaveState {
  canEdit: boolean;
  /** Changes not saved yet. */
  dirty: boolean;
  /** A save is running. */
  saving: boolean;
  /** A Line or an Area being drawn, or a form open for a Tag, Text, Line or Count. */
  halfDone: boolean;
  /** No picture to save (no view or imagery). */
  noPicture: boolean;
}

/** True when a save should be started (after AUTOSAVE_MS of quiet). */
export const autosaveDue = (s: AutosaveState): boolean =>
  s.canEdit && s.dirty && !s.saving && !s.halfDone && !s.noPicture;

/** The line under the picture: where the markup stands. */
export function autosaveLine(s: {
  dirty: boolean;
  saving: boolean;
  halfDone: boolean;
  failed: string | null;
  savedWhen: string | null;
}): string {
  if (s.saving) return "Saving…";
  if (s.failed) return `Not saved: ${s.failed}`;
  if (s.dirty) return s.halfDone ? "Saves once this is added" : "Saving…";
  return s.savedWhen ? `Saved ${s.savedWhen}` : "Changes save by themselves";
}

/**
 * Whether a save adds a line to the ticket's timeline: not when the same person's last aerial
 * line is within AERIAL_EVENT_QUIET_MIN minutes.
 */
export function aerialEventDue(
  last: { by_user: string | null; at: string } | null | undefined,
  userId: string,
  now: Date,
): boolean {
  if (!last || last.by_user !== userId) return true;
  const age = now.getTime() - new Date(last.at).getTime();
  return !(age >= 0 && age < AERIAL_EVENT_QUIET_MIN * 60_000);
}
