/**
 * Paid means paid in full (owner, Nov 9, after the audit's finding 4: a $700 payment on a
 * $711.57 invoice read Paid, the Paid group summed totals while the footer summed payments, and
 * nothing showed a balance). A payment that covers the total makes the invoice Paid; a smaller
 * one is recorded — day, amount, method, reference — and the invoice stays Final with the
 * balance due, so Open money is what is still owed and Paid money is what came in. Pure; the
 * server (invoices.functions.ts markInvoicePaid), the editor and the list read it.
 */
import { monthDay } from "@/lib/followup-rules";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;

export interface PaymentFields {
  status: string;
  total: number | string | null;
  paid_amount: number | string | null;
  paid_on?: string | null;
}

/** The status a payment of `amount` leaves an invoice of `total` in (a cent's rounding forgiven). */
export const paidStatusFor = (total: number | string | null, amount: number): "paid" | "final" =>
  amount + 0.005 >= num(total) ? "paid" : "final";

/**
 * A zero amount on an invoice that has a total takes the recorded payment off (owner, Nov 10,
 * re-audit finding 1: a payment typed on the wrong invoice could not be removed — set to $0 it
 * still read "Partly paid $0.00" with no Mark paid and no Void). The server then clears the day,
 * the method and the reference, and the invoice is a plain Final again. A $0 invoice is not
 * touched by this: marking it paid with $0 is its payment.
 */
export const clearsPayment = (total: number | string | null, amount: number): boolean =>
  amount <= 0 && num(total) > 0.005;

/**
 * How much a payment is over the total — 0 when it is not (a cent's rounding forgiven). The
 * dialog asks before recording one (owner, Nov 10, re-audit finding 2).
 */
export const overpaidBy = (total: number | string | null, amount: number): number => {
  const over = r2(amount - num(total));
  return over >= 0.01 ? over : 0;
};

/**
 * The notes on an invoice with a payment on it (owner, Dec 2, 2026: "20. go"). Such an invoice
 * has no Void button: the payment comes off first, with Edit payment and an amount of 0, and
 * until now that was said only inside Edit payment's own window.
 */
export const PAYMENT_OFF_HOW =
  "To take the payment off, press Edit payment and set the amount to 0.";
export const PAID_INVOICE_NOTE = `This invoice is paid, so it can't be edited. A correction goes through Sage. ${PAYMENT_OFF_HOW} The invoice is then Final again.`;
export const PART_PAID_INVOICE_NOTE = `This invoice is final with a payment recorded, so it can't be edited or voided. A correction goes through Sage. ${PAYMENT_OFF_HOW}`;

/** Has a payment been recorded (an amount, or a day)? */
export const hasPayment = (inv: Pick<PaymentFields, "paid_amount" | "paid_on">): boolean =>
  num(inv.paid_amount) > 0 || !!inv.paid_on;

/** What is still owed: the total less what was paid, never below zero. */
export const balanceDue = (inv: Pick<PaymentFields, "total" | "paid_amount">): number =>
  r2(Math.max(0, num(inv.total) - num(inv.paid_amount)));

/** A final invoice with a payment recorded that did not cover it. */
export const partlyPaid = (inv: PaymentFields): boolean =>
  inv.status === "final" && hasPayment(inv) && balanceDue(inv) > 0;

/** The footer's Paid: every payment recorded on a live invoice (partial ones included). */
export const paidSumOf = (rows: readonly PaymentFields[]): number =>
  r2(rows.filter((r) => r.status !== "void").reduce((n, r) => n + num(r.paid_amount), 0));

/** The footer's Open: what the final invoices still owe. */
export const openSumOf = (rows: readonly PaymentFields[]): number =>
  r2(rows.filter((r) => r.status === "final").reduce((n, r) => n + balanceDue(r), 0));

// ── The invoice of a Roof Care plan year (owner, Nov 20: break test, number 1) ───────────────
//
// A payment taken back must not leave a plan running unseen. While a plan is in force, the paid
// invoice it runs on is not voided, deleted or left holding less than its total: the plan is
// ended first, and the refund is worked there. While a plan waits for its payment, an invoice
// with a payment on it is not voided until the payment is taken off. After a plan has ended
// with a refund owed, the payment the refund was worked from stays while the refund stands.
// The database refuses the same, in the same words (invoices_plan_guard); the server says it
// before it tries.

/** The plan an invoice belongs to, as far as these rules read it. */
export interface InvoicePlan {
  status: string;
  plan_number: number | null;
  refund_due: number | string | null;
  /**
   * The invoice is the plan's invoice for a roof size difference (invoices.plan_part = 'size'),
   * not the plan year's own (Nov 26). The plan does not run on its payment.
   */
  size_invoice?: boolean;
  /**
   * Set while a payment from the customer's bank account is on its way for this plan
   * (roof_care_plans.bank_pending_at; Nov 30, 2026). Absent when it could not be read.
   */
  bank_pending_at?: string | null;
}

const planLabel = (n: number | null) => `RC-${n ?? ""}`;
const usd = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const planRunsOnPayment = (planNumber: number | null): string =>
  `Roof Care plan ${planLabel(planNumber)} is running on this invoice's payment. End the plan first: open the property, press Care Plan, then End plan. The refund is worked there.`;
export const planPaymentOnIt = (planNumber: number | null): string =>
  `This invoice has a payment recorded toward Roof Care plan ${planLabel(planNumber)}. Take the payment off before it is voided or deleted.`;
export const planRefundStands = (planNumber: number | null, refund: number): string =>
  `Roof Care plan ${planLabel(planNumber)} ended with a refund of $${usd(refund)} worked from this payment. The payment stays on the invoice while that refund stands.`;

/**
 * Why a change to a plan year's invoice is refused, or null when it may go ahead. `after` is
 * what the invoice would then hold; null when it would be void or gone.
 */
export function planHoldsInvoice(
  plan: InvoicePlan | null | undefined,
  before: PaymentFields,
  after: { status: string; paid_amount: number } | null,
): string | null {
  if (!plan) return null;
  const wasPaid = before.status === "paid";
  const had = num(before.paid_amount);
  if (plan.status === "active" && wasPaid) {
    // The invoice of a size difference (Nov 26): a payment marked on it by mistake could not be
    // taken off, with "the plan is running on this invoice's payment", which is not true of
    // it. The plan runs on its own invoice; this one settles a difference and nothing else.
    if (plan.size_invoice) return null;
    if (!after || after.status !== "paid" || after.paid_amount + 0.005 < num(before.total))
      return planRunsOnPayment(plan.plan_number);
    return null;
  }
  if (plan.status === "awaiting_payment")
    return had > 0 && !after ? planPaymentOnIt(plan.plan_number) : null;
  const refund = num(plan.refund_due);
  if (plan.status === "ended" && refund > 0 && (had > 0 || wasPaid)) {
    if (!after || (wasPaid && after.status !== "paid") || after.paid_amount + 0.005 < had)
      return planRefundStands(plan.plan_number, refund);
  }
  return null;
}

// ── A screen left open while the invoice was paid (Nov 30, 2026, the audit's 4) ──────────────
//
// Mark paid and Edit payment are one call, so the server took a payment on an invoice that was
// already paid. The office had a plan's invoice open as Final; the customer paid on the card
// page; Mark paid with a check, pressed on the screen that still said Final, wrote Check over
// the card payment and nobody was told. Two payments, one record. The screen now sends what it
// showed, and a payment is not written over a row that no longer matches it. It is the rule for
// every invoice, not only a plan's: the stale screen is the fault.

/** What the screen showed when Mark paid or Edit payment was pressed. */
export interface ShownPayment {
  status?: string | null | undefined;
  paid_amount?: number | null | undefined;
}

/** The invoice as it is stored now. */
export interface StoredPayment {
  status: string;
  paid_amount: number | string | null;
  paid_on?: string | null;
  paid_method?: string | null;
}

export const INVOICE_CHANGED_RELOAD =
  "This invoice changed while this page was open. Reload the page to see it.";
/** Is this refusal one of the "while this page was open" sentences? The page then reads again. */
export const isStaleInvoiceRefusal = (message: string | null | undefined): boolean =>
  !!message && message.includes("while this page was open");

/** " by card", " by check", " by ACH"; "" when no method is on record, or it says nothing. */
const byMethod = (method: string | null | undefined): string => {
  const m = (method ?? "").trim();
  if (!m || m.toLowerCase() === "other") return "";
  return ` by ${/^[A-Z]{2,}$/.test(m) ? m : m.toLowerCase()}`;
};
const onDay = (ymd: string | null | undefined): string =>
  ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ` on ${monthDay(ymd)}` : "";

/**
 * Why a payment is not recorded from this screen, or null when the screen is up to date. A
 * screen from before Nov 30 sends nothing (`shown` null, or no status): it is taken as before.
 * The sentence names what happened, from the stored row: the method and the day.
 */
export function staleInvoiceProblem(
  shown: ShownPayment | null | undefined,
  stored: StoredPayment,
): string | null {
  if (!shown || shown.status == null) return null;
  const was = num(shown.paid_amount);
  const now = num(stored.paid_amount);
  const sameMoney = shown.paid_amount == null || Math.round(was * 100) === Math.round(now * 100);
  if (shown.status === stored.status && sameMoney) return null;
  const how = `${byMethod(stored.paid_method)}${onDay(stored.paid_on)}`;
  if (stored.status === "paid" && shown.status !== "paid")
    return `This invoice was paid${how} while this page was open. Reload the page to see it.`;
  if (stored.status !== "void" && now > was + 0.005)
    return `A payment of $${usd(now)}${how} was recorded on this invoice while this page was open. Reload the page to see it.`;
  return INVOICE_CHANGED_RELOAD;
}

// ── Mark paid while a bank payment is on its way (Nov 30, 2026, the audit's 5) ───────────────
//
// A payment from the customer's bank account takes a few business days to clear. A check
// marked paid on the plan's invoice in that time starts the plan, and when the bank payment
// then clears it has to be sent back. A size correction is refused in that state; Mark paid
// said nothing. It is not refused: the office may well hold a check. It is asked first.

const BANK_ASK_HEAD = "A bank payment for this plan is on its way";
const BANK_ASK_TAIL = "Record this payment as well?";

/** "… since Nov 28." from roof_care_plans.bank_pending_at, the office's own day. */
function sinceDay(at: string | null | undefined): string {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "";
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(t));
  return ` since ${monthDay(ymd)}`;
}

/** The one line the invoice page shows while it is on its way. */
export const bankPendingLine = (at: string | null | undefined): string =>
  `${BANK_ASK_HEAD}${sinceDay(at)}.`;

/** The question the server answers Mark paid with, until the person says yes. */
export const bankPendingAsk = (at: string | null | undefined): string =>
  `${bankPendingLine(at)} ${BANK_ASK_TAIL}`;

/** Is this refusal the question above? The screen then asks it and sends the answer. */
export const isBankPendingAsk = (message: string | null | undefined): boolean =>
  !!message && message.includes(BANK_ASK_HEAD) && message.trim().endsWith(BANK_ASK_TAIL);

/** The question out of a refusal, without whatever the transport put in front of it. */
export const bankPendingAskIn = (message: string): string =>
  message.slice(message.indexOf(BANK_ASK_HEAD)).trim();
