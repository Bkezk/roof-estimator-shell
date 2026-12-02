/**
 * A Roof Care plan signed at a quoted price (owner, Dec 2, 2026: "10. go"; what he was told and
 * approved: "Today the sign-up says 'This roof gets a custom quote' and stops. With the fix, a
 * manager or an admin sees one more box under that line, 'Quoted price for the year'. The rest
 * of the sign-up carries on as usual, and the plan is signed at that price with the manager's
 * name kept beside it. Everyone else reads 'A manager signs this plan at a quoted price.'").
 *
 * A roof over the custom quote size has no price on the price list. Until that day the sign-up
 * showed no plans and stopped, and the database refused, so a plan the office had quoted could
 * not be recorded. Now:
 *
 *   - In the sign-up window a manager or an admin types the quoted price, in whole dollars. The
 *     three plan cards then show that price, one is picked, and the rest of the sign-up is as
 *     for any plan.
 *   - The database signs it through its own door (roof_care_sign_up_quoted, 20261202930000),
 *     which takes only a manager or an admin, only a roof the price list itself calls a custom
 *     quote, and keeps who quoted it on the plan (roof_care_plans.quoted_price).
 *   - A quoted price is never replaced by the price list afterwards: Correct the roof size and
 *     Renew are refused for such a plan, each with one sentence that says what to do.
 *
 * Pure: the box's rule, the words, and the reading of what the plan keeps. The same rule is
 * asked by the window and by the server.
 */
import { PLAN_KEYS, PLAN_NAMES } from "@/lib/roof-care-price";
import type { ShownOffer } from "@/lib/roof-care-plan";

/** The box's label, in the owner's words. */
export const QUOTED_LABEL = "Quoted price for the year";
/** What everyone else reads in place of the box, in the owner's words. */
export const QUOTED_OTHERS = "A manager signs this plan at a quoted price.";
/** The largest quoted price taken: the database's own limit. */
export const QUOTED_MAX = 10_000_000;
/** A box that does not hold a whole number of dollars above 0. The database's own words. */
export const QUOTED_BAD = "Type the quoted price for the year in whole dollars: a number above 0";
/** The server's refusal of anyone who is not a manager or an admin. The database's own words. */
export const QUOTED_MANAGERS = "A manager or an admin signs a plan at a quoted price";
/** The price list has a price for this roof after all. The database's own words. */
export const QUOTED_NOT_CUSTOM =
  "This roof has a price on the price list, so it is not signed at a quoted price. Show the price again and sign it up at that price.";

const sqft = (n: number) => Math.round(n).toLocaleString("en-US");
const dollars = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

/**
 * The line under the roof size when the price list has no price for it. A manager or an admin
 * gets the box under it; everyone else is told who signs it.
 */
export function customQuoteLine(overSqft: number, manager: boolean): string {
  const base = `A roof over ${sqft(overSqft)} sq ft gets a custom quote.`;
  return manager ? base : `${base} ${QUOTED_OTHERS}`;
}

/** Is this a quoted price the plan can be signed at? A whole number of dollars above 0. */
export const quotedPriceOk = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n > 0 && n <= QUOTED_MAX;

/**
 * What the box holds. Blank is not a problem: nothing is typed yet. "$2,500" and "2500" are
 * 2,500; cents, 0, a negative and anything that is not a number are said in one plain line.
 */
export function readQuotedBox(text: string): { price: number | null; problem: string | null } {
  const t = text.trim();
  if (!t) return { price: null, problem: null };
  const plain = t.replace(/[$,\s]/g, "");
  const n = /^\d+$/.test(plain) ? Number(plain) : NaN;
  return quotedPriceOk(n)
    ? { price: n, problem: null }
    : { price: null, problem: `${QUOTED_BAD}.` };
}

/**
 * The three plans at the quoted price, for the plan cards and the rest of the sign-up: the
 * manager quotes one price and picks which plan it is for.
 */
export function quotedOffers(price: number): ShownOffer[] {
  const first = Math.ceil(price / 2);
  return PLAN_KEYS.map((plan) => ({
    plan,
    name: PLAN_NAMES[plan],
    price,
    visit1: first,
    visit2: price - first,
  }));
}

/** What the plan keeps of its quote (roof_care_plans.quoted_price). */
export interface PlanQuoted {
  price: number;
  by_name: string;
  /** When, as the database wrote it; "" when it is not there. */
  at: string;
}

/** The column, read strictly: anything that is not a quote is no quote. */
export function readQuoted(v: unknown): PlanQuoted | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const price = typeof o["price"] === "number" ? o["price"] : Number(o["price"]);
  if (!Number.isFinite(price) || price <= 0) return null;
  return {
    price,
    by_name: typeof o["by_name"] === "string" ? o["by_name"].trim() : "",
    at: typeof o["at"] === "string" ? o["at"] : "",
  };
}

/** Beside who signed the plan up: "Signed at a quoted price of $2,500 by Mo Manager." */
export function quotedPriceWords(p: { quoted?: PlanQuoted | null }): string {
  const q = p.quoted;
  if (!q) return "";
  return `Signed at a quoted price of ${dollars(q.price)}${q.by_name ? ` by ${q.by_name}` : ""}.`;
}

/** Correct the roof size, on a plan signed at a quoted price: refused, with what to do. */
export const SIZE_QUOTED =
  "This plan was signed at a quoted price. End it and sign it again at the new price.";
/** Renew, on a plan signed at a quoted price: refused, with what to do. */
export const RENEW_QUOTED =
  "This plan was signed at a quoted price, so the price list cannot renew it. When its year is over, close it out and sign it again at the new quoted price.";
