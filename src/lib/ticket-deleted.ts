/**
 * A deleted ticket opened from an old link (owner, Dec 2, 2026: "also check for other dead ends
 * like this and stop workflows in their tracks", then "16. go").
 *
 * A notice, a bookmark or the note on a void invoice opens a deleted ticket by its id. It
 * opened as an ordinary ticket page (or as the technician's workflow): nothing said it was
 * deleted, and it could be worked and invoiced. Now both screens lead with a banner, "This
 * ticket was deleted on <day>", with Restore for the people who may restore (a manager or an
 * admin, the same server function as Recently deleted on the Tickets list), and the page under
 * it is read-only. The server refuses the writes that matter with one sentence.
 *
 * Pure: the words, and the one question every write asks.
 */
import { easternYmd } from "@/lib/field-day";
import { longDay } from "@/lib/followup-rules";

/** The server's refusal of a write on a deleted ticket. */
export const TICKET_DELETED_REFUSAL = "This ticket was deleted. Restore it first.";

type MaybeDeleted = { deleted_at?: string | null | undefined } | null | undefined;

export const isDeletedTicket = (job: MaybeDeleted): boolean => !!job?.deleted_at;

/** Why a write on this ticket is refused (null: the ticket is live). */
export const deletedTicketProblem = (job: MaybeDeleted): string | null =>
  isDeletedTicket(job) ? TICKET_DELETED_REFUSAL : null;

/**
 * The banner's first sentence: the day on the office's clock and, when the row keeps it, who
 * (the delete stamps its own name as the last change, and a deleted ticket is not changed
 * again). "This ticket was deleted on Dec 2, 2026 by Dana Example."
 */
export function deletedTicketLine(job: {
  deleted_at: string | null | undefined;
  updated_by_name?: string | null | undefined;
}): string | null {
  if (!job.deleted_at) return null;
  const at = new Date(job.deleted_at);
  const day = Number.isNaN(at.getTime()) ? null : longDay(easternYmd(at));
  const who = (job.updated_by_name ?? "").trim();
  return `This ticket was deleted${day ? ` on ${day}` : ""}${who ? ` by ${who}` : ""}.`;
}

/** The banner's second sentence, by who is reading. */
export const DELETED_READ_ONLY = "It can be read here, but not changed.";
export const DELETED_RESTORE_HINT = "To work on it again, restore it.";
export const DELETED_ASK_MANAGER = "A manager can restore it.";
export const deletedTicketNote = (mayRestore: boolean): string =>
  `${DELETED_READ_ONLY} ${mayRestore ? DELETED_RESTORE_HINT : DELETED_ASK_MANAGER}`;

/**
 * A clock press on a deleted ticket. Starting travel, arriving and completing are refused; a
 * press that only stops a clock already running there (Leave site, or cancelling the travel)
 * goes through, so nobody is left with a clock he cannot stop.
 */
export function deletedPressProblem(
  job: MaybeDeleted,
  to: "en_route" | "on_site" | "leave" | "done" | "undo",
  clockIsHere: boolean,
): string | null {
  if (!isDeletedTicket(job)) return null;
  if (clockIsHere && (to === "leave" || to === "undo")) return null;
  return TICKET_DELETED_REFUSAL;
}
