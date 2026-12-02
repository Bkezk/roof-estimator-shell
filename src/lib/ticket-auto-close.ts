/**
 * A ticket closes by itself when its last invoice is paid (owner, Dec 2, 2026: "i think option
 * 3 makes the most sense, if we have the payment and the ticket is done it should take care of
 * itself no?").
 *
 * Before: recording a payment said "close the ticket from its stage when it is finished", only
 * a manager can pick Closed, and no list showed the tickets that were paid and still Invoiced.
 * Now:
 *
 *  - An Invoiced ticket goes Closed by itself when it has at least one invoice that is not void
 *    and every invoice that is not void is Paid. Paid means paid in full (owner, Nov 9;
 *    invoice-payment.ts paidStatusFor is the only thing that sets that status), so a part
 *    payment leaves the invoice Final and the ticket Invoiced; a $0 invoice marked paid counts.
 *    A draft on the ticket is not paid, so the ticket waits for it.
 *  - A ticket at any other stage is left alone: Done again after a reopen, Authorized, Open.
 *  - A ticket that was closed BY ITSELF goes back to Invoiced when that is no longer true: a
 *    payment was taken off, or another invoice was made on it. A ticket a manager closed by
 *    hand is never reopened by this (owner, Oct 12: a second invoice on a Closed ticket leaves
 *    it Closed).
 *
 * Whose invoices: the ticket's own, the rows whose service_job_id is the ticket (what
 * listTicketInvoices lists). A Roof Care plan year's invoice and a trade bid's invoice have no
 * ticket and never come here.
 *
 * How it was closed is not a new column: the database writes one Timeline row at the close
 * (ticket_stage_from_payment, 20261202800000), and the ticket was closed by itself while that
 * row is not older than the ticket's last change of stage.
 *
 * This file is the rule and the words. The reads and the move are ticket-auto-close.server.ts;
 * the database holds the same rule and is the one that lets the move through. Pure.
 */

/** A ticket's invoice, as much of it as this rule reads. */
export interface InvoiceForClose {
  status: string;
}

/** Not void: a void invoice has released its number and counts for nothing. */
const live = (invoices: readonly InvoiceForClose[]) => invoices.filter((i) => i.status !== "void");

/** At least one invoice that is not void, and every one of them Paid. */
export function everyInvoicePaid(invoices: readonly InvoiceForClose[]): boolean {
  const rows = live(invoices);
  return rows.length > 0 && rows.every((i) => i.status === "paid");
}

/** Some invoice that is not void is still to be paid (a draft or a Final one). */
export function someInvoiceOpen(invoices: readonly InvoiceForClose[]): boolean {
  return live(invoices).some((i) => i.status !== "paid");
}

/**
 * Was the ticket closed by itself? It is Closed, and the Timeline row the close wrote is not
 * older than the ticket's last change of stage. A manager who reopens it and closes it by hand
 * moves the stage again, so the old row no longer counts.
 */
export function closedByItself(
  ticket: { stage: string; stage_changed_at?: string | null | undefined },
  marks: readonly (string | null | undefined)[],
): boolean {
  if (ticket.stage !== "closed") return false;
  const newest = Math.max(
    ...marks.map((m) => (m ? Date.parse(m) : NaN)).filter((n) => !Number.isNaN(n)),
    -Infinity,
  );
  if (newest === -Infinity) return false;
  const changed = ticket.stage_changed_at ? Date.parse(ticket.stage_changed_at) : NaN;
  return Number.isNaN(changed) || newest >= changed;
}

/**
 * The stage the site gives the ticket now, or null when it is left as it is.
 * `closed_by_itself` is closedByItself above; it matters only on a Closed ticket.
 */
export function stageAfterInvoices(
  ticket: { stage: string; closed_by_itself?: boolean; deleted_at?: string | null | undefined },
  invoices: readonly InvoiceForClose[],
): "closed" | "invoiced" | null {
  if (ticket.deleted_at) return null;
  if (ticket.stage === "invoiced") return everyInvoicePaid(invoices) ? "closed" : null;
  if (ticket.stage === "closed" && ticket.closed_by_itself)
    return someInvoiceOpen(invoices) ? "invoiced" : null;
  return null;
}

/** What made the site look at the ticket. The database knows the same four words. */
export const SETTLE_CAUSES = ["payment", "invoice_gone", "payment_off", "invoice_made"] as const;
export type SettleCause = (typeof SETTLE_CAUSES)[number];

/** The start of the Timeline row that marks a ticket closed by itself. */
export const CLOSED_BY_ITSELF = "Closed by itself:";

/** The Timeline rows, as the database writes them (a test reads the migration against these). */
export function closedByItselfNote(cause: SettleCause, name: string | null | undefined): string {
  const who = (name ?? "").trim() || "the office";
  return cause === "invoice_gone"
    ? `${CLOSED_BY_ITSELF} every invoice is paid in full (the unpaid invoice was removed by ${who}).`
    : `${CLOSED_BY_ITSELF} every invoice is paid in full (payment recorded by ${who}).`;
}
export function backToInvoicedNote(cause: SettleCause): string {
  return cause === "invoice_made"
    ? "Back to Invoiced: another invoice was made."
    : "Back to Invoiced: a payment was taken off.";
}

/** What became of the ticket when an invoice's paid state changed, for the screen's words. */
export interface TicketSettled {
  /** The stage the site gave the ticket just now; null when it was left as it is. */
  moved: "closed" | "invoiced" | null;
  /** The ticket is Invoiced and waits for another invoice to be paid. */
  waits: boolean;
  /** The move was due and did not happen: why, said loudly. The invoice's own change stands. */
  problem?: string;
}

/** The toast after Mark paid / Edit payment paid an invoice in full. */
export function paidToast(label: string, settled: TicketSettled | null | undefined): string {
  if (settled?.moved === "closed") return `Invoice #${label} marked paid. The ticket is closed.`;
  if (settled?.waits)
    return `Invoice #${label} marked paid. The ticket closes by itself when every invoice is paid.`;
  return `Invoice #${label} marked paid.`;
}
/** Said when the ticket closed and the invoice's own toast did not already say so. */
export const CLOSED_ITSELF_TOAST = "The ticket is closed: every invoice on it is paid in full.";
/** Said with a payment taken off, or another invoice made, that sent a ticket back. */
export const BACK_TO_INVOICED_TOAST = "The ticket is back to Invoiced.";
/** The line in the Mark paid window. */
export const PAID_WINDOW_NOTE =
  "The ticket closes by itself when every invoice on it is paid in full.";
/** When the move was due and failed. The invoice's own change stands, and its toast says so. */
export const settleProblem = (stage: "closed" | "invoiced", reason: string): string =>
  stage === "closed"
    ? `The ticket was not closed by itself: ${reason}. A manager can close it from its stage.`
    : `The ticket did not go back to Invoiced: ${reason}. A manager can move it from its stage.`;

/**
 * What a screen says about the ticket after an invoice changed, beside the invoice's own toast:
 * a move that failed (a warning), the ticket closing (unless `closedSaid`: the paid toast has
 * said it), or the ticket going back to Invoiced. Null when there is nothing to add.
 */
export function settledToast(
  settled: TicketSettled | null | undefined,
  opts: { closedSaid?: boolean } = {},
): { tone: "warning" | "info"; text: string } | null {
  if (!settled) return null;
  if (settled.problem) return { tone: "warning", text: settled.problem };
  if (settled.moved === "closed")
    return opts.closedSaid ? null : { tone: "info", text: CLOSED_ITSELF_TOAST };
  if (settled.moved === "invoiced") return { tone: "info", text: BACK_TO_INVOICED_TOAST };
  return null;
}
