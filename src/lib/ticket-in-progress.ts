/**
 * A ticket in progress (Dec 4, 2026, owner: "go on 1"; the mockup "In progress without a new
 * tab"). A ticket past its date that somebody worked on in the last three working days is not
 * left untouched: its past-due reminders wait (notify.server.ts dueFollowups) and on Work
 * Overview it stays in the Overdue column, at the bottom, with an amber "In progress · last work
 * yesterday" and what the work was with "Reminders paused" in place of the red "Overdue N days"
 * and "Reminders every 3 days". The column's count reads "1 · 1 in progress". After three working
 * days with no work it is red again and its reminders go out again: the reminder was never
 * claimed, so it is still due.
 *
 * The work is the database's ticket_last_work (20261204400000): field work only — a time line, a
 * clock running, a picture, the clock's own events, the signature. Office notes, date moves and
 * edits are not work.
 */
import { shortDay } from "@/lib/followup-rules";
import { officeDay, plusDays, workingDaysBetween } from "@/lib/working-days";

/** Working days of no work before a ticket counts as untouched again. */
export const IN_PROGRESS_WORKING_DAYS = 3;

/** A ticket's latest work, as ticket_last_work returns it. */
export interface TicketLastWork {
  service_job_id: string;
  /** When the work was done (an ISO time). */
  at: string;
  /** 'labor' | 'travel' (a time line), 'clock', 'photo', 'field', 'signature'. */
  kind: string;
  /** A time line's hours; null otherwise. */
  hours: number | string | null;
}

/**
 * Worked on within the last three working days (`today` the office day): work on a Monday keeps
 * it in progress through Wednesday; on Thursday, the third working day with no work, it is not.
 */
export function workedRecently(lastWorkAt: string | null | undefined, today: string): boolean {
  if (!lastWorkAt) return false;
  return workingDaysBetween(officeDay(lastWorkAt), today) < IN_PROGRESS_WORKING_DAYS;
}

/** "today", "yesterday", else "Mon, Dec 7". */
export function lastWorkWhen(lastWorkAt: string, today: string): string {
  const day = officeDay(lastWorkAt);
  if (day >= today) return "today";
  if (day === plusDays(today, -1)) return "yesterday";
  return shortDay(day);
}

const hoursText = (h: number) => `${Number(h.toFixed(2))} h`;

/** What the work was, in a few words: "Photos added", "3 h on site", "Clock running". */
export function lastWorkWhat(w: Pick<TicketLastWork, "kind" | "hours">): string {
  const h = Number(w.hours ?? 0);
  switch (w.kind) {
    case "labor":
      return h > 0 ? `${hoursText(h)} on site` : "Time on site";
    case "travel":
      return h > 0 ? `${hoursText(h)} travel` : "Travel";
    case "clock":
      return "Clock running";
    case "photo":
      return "Photos added";
    case "signature":
      return "Customer signed";
    default:
      return "Clock used";
  }
}

export const REMINDERS_PAUSED = "Reminders paused";

/** The card's two lines: the amber one and the plain one. */
export function inProgressLines(
  w: Pick<TicketLastWork, "at" | "kind" | "hours">,
  today: string,
): { amber: string; plain: string } {
  return {
    amber: `In progress · last work ${lastWorkWhen(w.at, today)}`,
    plain: `${lastWorkWhat(w)} · ${REMINDERS_PAUSED}`,
  };
}

/**
 * The Overdue column's count, in two parts: the untouched ones (red, as before) and the ones in
 * progress (amber): "1 · 1 in progress" for two cards. With none in progress, the plain count.
 */
export function overdueCount(items: readonly { inProgress?: boolean | undefined }[]): {
  untouched: number;
  inProgress: number;
} {
  const inProgress = items.filter((i) => i.inProgress).length;
  return { untouched: items.length - inProgress, inProgress };
}

/** In-progress items go to the bottom of the Overdue column; the order is otherwise kept. */
export function inProgressLast<T extends { inProgress?: boolean | undefined }>(
  items: readonly T[],
): T[] {
  return [...items.filter((i) => !i.inProgress), ...items.filter((i) => i.inProgress)];
}

/** The ticket ids asked of ticket_last_work in one call (the readInChunks size). */
export const LAST_WORK_CHUNK = 100;
