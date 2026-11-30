/**
 * Has the customer been told the price a corrected roof size left their plan at? (Nov 30, 2026,
 * the audit's 3.)
 *
 * In Correct the roof size the "email the customer the new price" box starts unticked, at the
 * owner's word that day. A plan that waits for its payment was then corrected, its price
 * changed, and nothing said the customer had not heard: the Save said only "The plan is now
 * $… a year", and a card plan's box still read "Emailed to … on" the earlier day. That link
 * opens a card page at the new price, with no word of explanation. The softer email that says
 * they have not been charged and can cancel had one caller, inside that Save, so it could no
 * longer be sent.
 *
 * Nothing is stored for the answer itself. It is worked out on read, from what the plan keeps:
 * every correction with its time (roof_care_plans.size_changes), and the two times an email
 * with a price went (pay_link_sent_at, size_told_at). Pure: the plan's read, the Save's words,
 * the card payment link box and the one button all ask here.
 */
import { readSizeChange, type PlanSizeChange } from "@/lib/roof-care-plan";

/** One correction as the database keeps it, with the moment it was made. */
export interface TimedChange {
  /** The moment, as the database wrote it (UTC). Null on a record with none: never counted. */
  at: string | null;
  change: PlanSizeChange;
}

/** A plan's corrections with their times, oldest first; anything unreadable is left out. */
export function readTimedChanges(x: unknown): TimedChange[] {
  const out: TimedChange[] = [];
  for (const e of Array.isArray(x) ? x : []) {
    const change = readSizeChange(e);
    if (!change) continue;
    const at = (e as { at?: unknown }).at;
    out.push({
      at: typeof at === "string" && Number.isFinite(Date.parse(at)) ? at : null,
      change,
    });
  }
  return out;
}

/** A price the customer has not been emailed: from what they last heard, to what it is now. */
export interface PriceNotTold {
  /** The day of the last correction that left it so, as YYYY-MM-DD. */
  on: string;
  from_sqft: number;
  to_sqft: number;
  from_price: number;
  to_price: number;
  /**
   * Which correction of the plan the first one they have not heard of is, counted from 1.
   * Above 1, the customer was told of an earlier one, and the email says "Until now we had
   * your plan at…" where it otherwise says the size it was signed at.
   */
  nth: number;
}

/**
 * What the customer of a plan that waits for its payment has not been told, or null.
 *
 * `told`: every time an email that carried the plan's price went to them (the card payment
 * link, the "Your roof measurement" email); null and undefined are skipped. Every correction
 * made after the last of those counts, together: two in a row are one change, from the price
 * before the first to the price after the last. A correction that left the price where it was,
 * or two that cancel out, is nothing to tell. To the dollar, as the email says prices.
 *
 * A plan that is paid, or ended, is never in this state: what a correction leaves to settle on
 * a paid plan is said by its own line (the invoice for the difference, the refund).
 */
export function priceNotTold(o: {
  status: string;
  changes: readonly TimedChange[];
  told: readonly (string | null | undefined)[];
}): PriceNotTold | null {
  if (o.status !== "awaiting_payment") return null;
  let last = -Infinity;
  for (const t of o.told) {
    const ms = typeof t === "string" ? Date.parse(t) : NaN;
    if (Number.isFinite(ms) && ms > last) last = ms;
  }
  const since = o.changes
    .map((c, i) => ({ ...c, i }))
    .filter((c) => !c.change.paid && c.at != null && Date.parse(c.at) > last);
  const first = since[0];
  const latest = since[since.length - 1];
  if (!first || !latest) return null;
  if (Math.round(first.change.from_price) === Math.round(latest.change.to_price)) return null;
  return {
    on: latest.change.on,
    from_sqft: first.change.from_sqft,
    to_sqft: latest.change.to_sqft,
    from_price: first.change.from_price,
    to_price: latest.change.to_price,
    nth: first.i + 1,
  };
}

/** The one button, on the plan's payment step, only while a price has not been told. */
export const PRICE_TOLD_BUTTON = "Email the new price";

/** The line beside it. `to`: the customer's email on the plan, or null when there is none. */
export function priceNotToldWords(
  u: Pick<PriceNotTold, "on">,
  to: string | null | undefined,
  day: (ymd: string) => string,
): string {
  const head = `The price changed with the roof size on ${day(u.on)}`;
  return to
    ? `${head}, and ${to} has not been emailed the new price.`
    : `${head}. This plan has no email address, so the customer has not been told the new price.`;
}

/** What that email says it holds, under the button. */
export const priceToldNote = (card: boolean): string =>
  card
    ? "The email explains the change and holds the Pay by card button."
    : "The email explains the change. The invoice still goes from its own page.";

/** In the Card payment link box, in place of its own Email button, while a price is not told. */
export const PAY_LINK_PRICE_CHANGED = `To email this link, press ${PRICE_TOLD_BUTTON} on the plan: that email explains the change and holds the link.`;

/** Said once it went. */
export const priceToldDone = (to: string, withLink: boolean): string =>
  withLink
    ? `${to} was emailed the new price, with the payment link.`
    : `${to} was emailed the new price.`;

/** A second press, or a press on a screen left open: there is nothing left to tell. */
export const PRICE_ALREADY_TOLD =
  "The customer has already been emailed this price. Nothing was sent.";
export const PRICE_TOLD_MANAGERS = "Only a manager or an admin emails a corrected price.";
/** Beside the line, for someone in the office who is neither: who sends it. */
export const PRICE_TOLD_BY_MANAGER = "A manager or an admin sends it from here.";
/** Whether the customer was already emailed could not be read: nothing is sent on a guess. */
export const PRICE_TOLD_NOT_READ =
  "The site could not read whether the customer was already emailed this price. Nothing was sent. Try again in a minute.";
