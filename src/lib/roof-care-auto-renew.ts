/**
 * Automatic renewal of a Roof Care plan (Dec 4, 2026, owner: "go with option A", then "ensure
 * the terms meet the tn and ky requirements"). The customer chooses it with its own tick box at
 * sign-up, paying by card; Stripe saves the card at the payment; on the renewal day the next
 * year is charged to it, less the automatic renewal discount.
 *
 * What the two states ask, read from their own text on Dec 4 (Kentucky KRS 365.400 to 365.408,
 * 2023 SB 30, in force Jan 1, 2024; Tennessee 47-18-133). Both cover a consumer: "an individual
 * who acquires goods or services for personal, family, or household purposes". A business
 * buying for its building is outside them, but every plan is treated the same way.
 *   - The offer's terms shown clearly and conspicuously, next to the request for consent: that
 *     it continues until cancelled, the cancellation policy, the recurring charge and that it
 *     may change, the length of the term, any minimum purchase (autoRenewOffer, set off in its
 *     own box beside the tick).
 *   - The customer's affirmative consent before the card is charged for it, discounted terms
 *     included (the tick, never ticked for them; who, how and the words are kept on the plan).
 *   - An acknowledgment they can keep with the terms, the cancellation policy and how to cancel
 *     (the agreement email's automatic renewal part).
 *   - A cost-effective, timely, easy way to cancel; online when they agreed online (the
 *     renewal page /renewal/<token>, linked from every email about the plan, by email, by phone).
 *   - Notice of a material change (Kentucky), and in Tennessee clear notice of when the charge
 *     will be when it is more than 60 days after the consent (the 30-day email, part 2).
 *
 * Built in part 1 (Dec 4): the tick, the words, the saved card, turning it off (the office and
 * the customer online), the acknowledgment, the discount's Setup box. Part 2: the 30-day email,
 * the renewal-day charge, a charge that fails, the office's notices. A plan agreed today first
 * renews a year from now, and its 30-day email is due eleven months from now.
 */
import { planName } from "@/lib/roof-care-plan";

export const AUTO_RENEW_TICK = "Renew my plan automatically each year";
export const AUTO_RENEW_CARD_ONLY = "Automatic renewal is for a plan paid by card.";
/** The heading of the box beside the tick, and of the agreement email's part. */
export const AUTO_RENEW_HEADING = "Automatic renewal";

/** The discount in whole dollars: `pct` of the price before the drive, never below 0. */
export function autoRenewDiscount(listPrice: number, pct: number | null | undefined): number {
  const p = Number(pct ?? 0);
  if (!(listPrice > 0) || !(p > 0)) return 0;
  return Math.round((listPrice * Math.min(p, 100)) / 100);
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export interface AutoRenewOfferIn {
  plan: unknown;
  /** The whole year's price (price). */
  price: number;
  /** The discount in dollars (autoRenewDiscount of the price before travel). */
  discount: number;
  /** The Setup box "Automatic renewal discount, %". */
  pct: number | null | undefined;
}

/**
 * The automatic renewal offer's terms for one plan, as shown in the box beside the tick and
 * kept word for word on the plan when the tick is given (Kentucky KRS 365.400(2) (a) to (e)).
 */
export function autoRenewOffer(a: AutoRenewOfferIn): string[] {
  const off = Math.max(0, Math.round(a.discount));
  const pct = Number(a.pct ?? 0);
  const next = Math.max(0, Math.round(a.price) - off);
  return [
    `Your ${planName(a.plan)} plan renews by itself for another twelve months at the end of each plan year, and keeps renewing each year until you turn automatic renewal off.`,
    off > 0
      ? `On each renewal day we charge the card you pay with today for the next year: that year's price for your roof less the automatic renewal discount of ${pct}% of the price before travel. At today's price that is ${usd(next)} a year (${usd(a.price)} less ${usd(off)}).`
      : `On each renewal day we charge the card you pay with today for the next year at that year's price for your roof. At today's price that is ${usd(next)} a year.`,
    "The price can change from year to year. At least 30 days before each renewal we email you the date and the amount we will charge, and we never charge more than that email says.",
    "Turn automatic renewal off at any time before the renewal day, at no cost: online with the link in any email about your plan, by email or by phone. No further renewal is then charged.",
    "There is no minimum purchase beyond the year you pay for today.",
  ];
}

/** The words kept on the plan: the heading, the offer, and the tick as it read. */
export function autoRenewWords(offer: readonly string[]): string {
  return [`${AUTO_RENEW_HEADING}:`, ...offer, `Ticked: "${AUTO_RENEW_TICK}".`].join("\n");
}

/** The line on Stripe's own card page when the card is saved for it (custom_text). */
export const AUTO_RENEW_CHECKOUT_LINE =
  "You chose automatic renewal: this card is saved and charged for each next year of your plan, as the plan's terms say. Turn it off at any time before a renewal with the link in any email about your plan.";

/** The plan card's line: on with the card, on with no card yet, or off. */
export function autoRenewLine(p: {
  auto_renew?: boolean | null;
  card_brand?: string | null;
  card_last4?: string | null;
  auto_renew_off_at?: string | null;
}): string | null {
  if (p.auto_renew) {
    const card =
      p.card_last4 && /^\d{4}$/.test(p.card_last4)
        ? `${(p.card_brand ?? "card").replace(/^\w/, (c) => c.toUpperCase())} ending ${p.card_last4}`
        : null;
    return card
      ? `Automatic renewal: on, ${card}`
      : "Automatic renewal: on. The card is saved when the plan is paid by card.";
  }
  return p.auto_renew_off_at ? "Automatic renewal: turned off" : null;
}

/** Said when it is turned off, on the screen and in the email that confirms it. */
export const AUTO_RENEW_OFF_DONE =
  "Automatic renewal is off. Your plan goes on to the end of its year and is not charged again. You can still renew it by hand before it ends.";
export const AUTO_RENEW_ALREADY_OFF = "Automatic renewal was already off for this plan.";

/** The customer's renewal page, where automatic renewal is turned off online. */
export const renewalLinkFor = (base: string, token: string) =>
  `${base.replace(/\/+$/, "")}/renewal/${token}`;

/** A renewal page's token: a whole uuid, or null. */
export function cleanRenewalToken(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(t) ? t : null;
}

const RENEWAL_PREFIX = "/renewal/";
/** Exactly /renewal/<token>: a public page, no sign-in (components/auth-gate.tsx). */
export function isPublicRenewalPath(pathname: string): boolean {
  if (!pathname.startsWith(RENEWAL_PREFIX)) return false;
  const rest = pathname.slice(RENEWAL_PREFIX.length).replace(/\/+$/, "");
  return rest.length > 0 && !rest.includes("/");
}

export const RENEWAL_PAGE_TITLE = "Your Roof Care plan's renewal";
export const RENEWAL_PAGE_LEAD =
  "Turn automatic renewal off here at any time before your renewal day. There is no cost.";
