/**
 * "Finished this week" on My tickets (owner, Dec 2, 2026: "also check for other dead ends like
 * this and stop workflows in their tracks", then "5. go").
 *
 * My tickets lists only the Open and Scheduled tickets of the person signed in, so a ticket a
 * technician finished was on no screen of his: the list dropped it, and the Service list is the
 * office's. Now a short folded list under his tickets shows the ones that became Done in the
 * last seven days, newest first, each opening the ticket where a technician opens one today
 * (the workflow). Nothing here loosens a lock: what he may still change on a finished ticket is
 * the workflow's own rule.
 *
 * Whose ticket it is, is counted the way My tickets counts it (service-field.functions.ts
 * myDay): the ticket's technician. Pure: the server's read (myFinishedWeek) asks the database
 * for the few rows that can qualify and this file decides.
 */
import { FINISHED_STAGES } from "@/lib/ticket-stages";

/** How far back the list goes. */
export const FINISHED_WEEK_DAYS = 7;
export const FINISHED_WEEK_TITLE = "Finished this week";
/** The one line under the list. */
export const FINISHED_WEEK_NOTE = "To change a finished ticket, ask a manager to reopen it.";
/** The link on My tickets that a technician-only login is not shown (it led straight back). */
export const EVERY_STAGE_LINK = "Every stage, on the Service page";

/** The columns the list reads: what a row shows, and what says when the ticket was finished. */
export const FINISHED_JOB_SELECT =
  "id, number, customer_name, site_name, stage, completed_at, stage_changed_at" as const;

export interface FinishedJob {
  id: string;
  number: number;
  customer_name: string;
  site_name: string | null;
  stage: string;
  /** When the close-out was completed; empty when a manager marked it Done from the picker. */
  completed_at: string | null;
  /** When the ticket last changed stage (the database stamps it). */
  stage_changed_at: string | null;
}

/** The moment the list starts at: seven days before `now`. */
export const finishedSince = (now: Date = new Date()): string =>
  new Date(now.getTime() - FINISHED_WEEK_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** When a ticket was finished: its close-out, else the day its stage last moved. */
export const finishedAt = (
  j: Pick<FinishedJob, "completed_at" | "stage_changed_at">,
): string | null => j.completed_at ?? j.stage_changed_at ?? null;

/** Done or later: the work is over. */
const FINISHED: readonly string[] = FINISHED_STAGES;

/** The tickets finished since `since`, newest first. */
export function finishedThisWeek<T extends FinishedJob>(rows: readonly T[], since: string): T[] {
  const from = Date.parse(since);
  const when = (j: T) => Date.parse(finishedAt(j) ?? "");
  return rows
    .filter((j) => FINISHED.includes(j.stage) && when(j) >= from)
    .sort((a, b) => when(b) - when(a));
}

/**
 * Where a row of the list opens: the ticket's workflow, the same place Open ticket on a My
 * tickets card goes (a technician works a ticket there and nowhere else).
 */
export const finishedTicketSearch = (id: string): { id: string; closeout: 1 } => ({
  id,
  closeout: 1,
});
