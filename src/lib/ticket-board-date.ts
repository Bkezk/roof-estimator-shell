/**
 * A ticket's date on and off the Tech Board (owner, Nov 30, 2026: "when a ticket is dragged to a
 * day it should become due on that day. then if its unassigned it reclaims it previously assigned
 * due date").
 *
 * A ticket always has a date. While nobody has it, that date is when it is due. Put on the board
 * (given to a technician on a day) the date becomes that day, as it always has. What was missing
 * is the way back: taken off the board, the ticket kept the day it had been on, and the date it
 * was due before was gone.
 *
 * So the date a ticket had when it was first given to a technician is kept
 * (`service_jobs.date_before_board`, 20261130300000_ticket_date_before_board.sql), and given back
 * when the technician is taken off:
 *
 *   - PUT ON (nobody had it, now somebody does): the date it had is kept. The day it goes to is
 *     written as before.
 *   - MOVED while somebody has it (another day, another technician): nothing is kept again, so
 *     the first date stays.
 *   - TAKEN OFF (somebody had it, now nobody does): its date goes back to the kept one, and the
 *     kept one is cleared. A ticket with no kept date keeps the day it was on, as before.
 *   - A date somebody states is the date. Taken off AND given another day in the same step
 *     (the phone's pop-up: Nobody and a day), it gets that day. A date typed on the ticket's own
 *     form while a technician has it, or a Roof Care inspection pushed back, clears the kept
 *     date: the person has now said what the date is, and taking the technician off later must
 *     not undo it.
 *   - Only an Open or Scheduled ticket: those are the ones that move on the board. A finished
 *     ticket's date is left alone, whoever is put on it or taken off.
 *
 * Nov 30, 2026, later (the audit of that day, faults 10 and 11): "had no date" is not "nothing
 * kept". A Roof Care inspection is made with no date when its window is longer than a day, and
 * such a ticket, taken off the board, kept the board day as if it had been due then. So a
 * ticket that had NO date when it was put on is remembered too
 * (`service_jobs.no_date_before_board`, 20261130600000_ticket_board_date_fixes.sql), and taken
 * off it goes back to no date. Both kept values are written together and emptied together.
 * They are also emptied when the ticket leaves Open and Scheduled (a trigger in that file):
 * the kept date belonged to that visit, not to the ticket reopened months later.
 *
 * Pure: the server functions that write a ticket's technician or date ask it
 * (service.functions.ts: assignServiceJob, saveServiceJob, claimServiceJob, takeTechnicianOff),
 * and the board asks `dateGivenBack` and `noDateGivenBack` to say in words what taking a ticket
 * off will do before it is done.
 */

/** The column, newer than the generated database types: read and written through loose casts. */
export const DATE_BEFORE_BOARD = "date_before_board";
/** Beside it: true when the ticket had no date when it was put on the board. Loose casts too. */
export const NO_DATE_BEFORE_BOARD = "no_date_before_board";

export interface BoardDateBefore {
  stage: string;
  technician_id: string | null;
  scheduled_date: string | null;
  /** The kept date. Only read when the technician is taken off. */
  date_before_board?: string | null | undefined;
  /** It had no date when it was put on. Only read when the technician is taken off. */
  no_date_before_board?: boolean | null | undefined;
}
export interface BoardDateAfter {
  technician_id: string | null;
  scheduled_date: string | null;
}
export interface BoardDateWrite {
  /** The date to write: the one asked for, or the kept one given back. */
  scheduled_date: string | null;
  /** The kept date to write. Left out: neither kept column is touched by this write. */
  kept?: string | null;
  /**
   * Written with `kept`, never without it: true when the ticket is put on with no date of its
   * own. Left out, the "had no date" mark is emptied with the kept date.
   */
  keptNoDate?: true;
}

const onBoardStage = (stage: string): boolean => stage === "open" || stage === "scheduled";

/**
 * What a write of a ticket's technician and date does to its date and its kept date.
 * `how`: "drop" for the board, Work Overview and a claim; "form" for the ticket's own form, where
 * the date is typed.
 */
export function boardDateWrite(
  before: BoardDateBefore,
  after: BoardDateAfter,
  how: "drop" | "form" = "drop",
): BoardDateWrite {
  const date = after.scheduled_date ?? null;
  if (!onBoardStage(before.stage)) return { scheduled_date: date };
  const was = !!before.technician_id;
  const is = !!after.technician_id;
  const dayChanged = date !== (before.scheduled_date ?? null);
  // Put on: the date it had is kept, whatever was kept before (nobody had it, so that is stale).
  // A ticket with no date keeps that it had none.
  if (!was && is) {
    const had = before.scheduled_date ?? null;
    return had
      ? { scheduled_date: date, kept: had }
      : { scheduled_date: date, kept: null, keptNoDate: true };
  }
  if (was && !is) {
    const kept = before.date_before_board ?? null;
    // A kept date wins over the mark: the two are written together, so both set is a leftover.
    const hadNone = !kept && before.no_date_before_board === true;
    if (!kept && !hadNone) return { scheduled_date: date };
    // Another day named in the same step is the day: what was kept is done with either way.
    // Else it goes back: to the kept date, or to no date when it had none.
    return { scheduled_date: dayChanged ? date : kept, kept: null };
  }
  // Somebody had it and somebody has it: a date typed on the form is now its date.
  if (was && is && how === "form" && dayChanged) return { scheduled_date: date, kept: null };
  return { scheduled_date: date };
}

/**
 * The date a ticket goes back to when this move takes its technician off, or null when its date
 * stays as the move says. The board says it before the move ("Unassigned, back to Mon, Dec 1")
 * and draws it while the save is on its way.
 */
export function dateGivenBack(before: BoardDateBefore, after: BoardDateAfter): string | null {
  const w = boardDateWrite(before, after);
  return w.scheduled_date && w.scheduled_date !== (after.scheduled_date ?? null)
    ? w.scheduled_date
    : null;
}

/**
 * Does this move take the technician off a ticket that had no date when it was put on, so that
 * it goes back to no date? The board then says "back to no date" where it would say a day.
 * False when the move names no day itself: nothing is given back, it simply has none.
 */
export function noDateGivenBack(before: BoardDateBefore, after: BoardDateAfter): boolean {
  if (!(after.scheduled_date ?? null)) return false;
  return boardDateWrite(before, after).scheduled_date === null;
}

/**
 * May this write leave the ticket with no date? Every ticket needs a date (ticket-date.ts), with
 * one way round it: taking the technician off a ticket that has no date, or that had none when
 * it was put on, writes no date, because none is taken away. Until this fix such a ticket
 * could not be taken off on the board at all ("Pick a date").
 */
export function takeOffLeavesNoDate(before: BoardDateBefore, after: BoardDateAfter): boolean {
  if (!onBoardStage(before.stage) || !before.technician_id || after.technician_id) return false;
  return !(after.scheduled_date ?? null) && !(before.scheduled_date ?? null);
}
