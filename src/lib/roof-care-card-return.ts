/**
 * Back on the ticket from the card payment page (owner, Dec 2, 2026: "6. go"; what he was told
 * and approved: "No new buttons. Today his phone lands on My tickets with nothing said. With the
 * fix it comes back to the ticket he was on, with one line at the top. In green: 'Payment
 * received. The plan has started.' In amber if the customer backed out: 'The card payment was
 * not finished. Nothing was charged.'").
 *
 * A technician who took a card payment on a ticket was sent, paid or not, to the property's
 * page, which a technician-only login may not open, so the gate quietly sent them home to My
 * tickets. Now a card page opened from a ticket comes back to that ticket, with a small marker
 * in the address that says which way it came back. The ticket reads the marker once, says one
 * line, and takes the marker out of the address so a reload does not say it again.
 *
 * "Payment received" has to be true. Coming back to the success address does not prove a
 * payment: the payment company tells the site a moment later, and that is what starts the plan.
 * So the plan's own state is asked of the server first (planCardReturn in
 * roof-care-checkout.functions.ts), and the line follows it:
 *
 *   the plan has started                      green   "Payment received. The plan has started."
 *   came back paid, the plan still waits      plain   the payment is being confirmed (asked again
 *                                                     a few times, as the customer's own payment
 *                                                     page does)
 *   …and still waits after those looks        amber   the payment is not confirmed yet
 *   a bank payment is on its way              amber   it takes a few business days
 *   came back without paying, the plan waits  amber   "The card payment was not finished. Nothing
 *                                                     was charged."
 *
 * The three sentences for "not confirmed yet" are the customer payment page's own
 * (roof-care-pay-link.ts: PAY_JUST_PAID, PAY_NOT_CONFIRMED, PAY_BANK_ON_ITS_WAY), said to the
 * person holding the ticket instead of to the customer: no "thank you", no "call us".
 *
 * Pure: the marker, the address, the view and the words. The address is built on the server
 * from the ticket it checked and the plan it read, never from text the browser sent.
 */

/** How the card page was left: paid (Stripe's success address) or not (its cancel address). */
export const CARD_RETURNS = ["paid", "back"] as const;
export type CardReturn = (typeof CARD_RETURNS)[number];

/** The two search params of the marker, on the ticket's own address. */
export const CARD_RETURN_PARAM = "card";
export const CARD_RETURN_PLAN_PARAM = "plan";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The marker out of the address, read strictly: both parts, or nothing. */
export function readCardReturn(
  card: unknown,
  plan: unknown,
): { card: CardReturn; plan: string } | null {
  if (typeof card !== "string" || !(CARD_RETURNS as readonly string[]).includes(card)) return null;
  if (typeof plan !== "string" || !UUID.test(plan)) return null;
  return { card: card as CardReturn, plan };
}

/**
 * Where the card page comes back to: the ticket it was opened on, where that person opens a
 * ticket. `workflow`: a technician-only login, or the card page was opened from the workflow's
 * own Care Plan button, so they land where they were; otherwise the ticket page.
 */
export function cardReturnPath(a: {
  job_id: string;
  plan_id: string;
  card: CardReturn;
  workflow: boolean;
}): string {
  const q = new URLSearchParams();
  q.set("id", a.job_id);
  if (a.workflow) q.set("closeout", "1");
  q.set(CARD_RETURN_PARAM, a.card);
  q.set(CARD_RETURN_PLAN_PARAM, a.plan_id);
  return `/service?${q.toString()}`;
}

/** What the server says of the plan the card page was for. */
export const CARD_PLAN_STATES = ["started", "waiting", "bank", "over"] as const;
export type CardPlanState = (typeof CARD_PLAN_STATES)[number];

/**
 * The plan's state from its row. `bank_pending`: a payment from a bank account has started and
 * not cleared. A plan that is neither in force nor waiting is over.
 */
export function cardPlanState(
  status: string | null | undefined,
  bank_pending: boolean,
): CardPlanState {
  if (status === "active") return "started";
  if (status !== "awaiting_payment") return "over";
  return bank_pending ? "bank" : "waiting";
}

export type CardReturnView = "started" | "confirming" | "unconfirmed" | "bank" | "back";

/**
 * What the line says. `state`: the server's answer, null while it has not answered yet.
 * `looksDone`: the quick looks for the payment are over. Null: nothing is said.
 *
 * Nothing is claimed before the server has answered: a person who came back without paying is
 * told "Nothing was charged" only once the plan is known to be waiting still, and "Payment
 * received" is said only of a plan that has started, whichever way they came back.
 */
export function cardReturnView(
  card: CardReturn,
  state: CardPlanState | null,
  looksDone: boolean,
): CardReturnView | null {
  if (state === "started") return "started";
  if (state === "bank") return "bank";
  if (card === "back") return state === null ? null : "back";
  if (state === "over") return "unconfirmed";
  return looksDone ? "unconfirmed" : "confirming";
}

/** Whether the line keeps asking: only while a payment may still land. */
export const cardReturnLooks = (card: CardReturn, state: CardPlanState | null): boolean =>
  card === "paid" && (state === null || state === "waiting");

/**
 * When the plan is asked about again, back from the card page: soon at first, as the customer's
 * payment page does (PAID_LOOKS_MS there), then every ten seconds for five minutes, as a waiting
 * plan is read again while its page is open. After the quick looks the line says the payment
 * is not confirmed yet, and still turns green by itself when it lands.
 */
export const CARD_QUICK_LOOKS_MS = [1500, 2000, 3000, 4000, 4000, 4000, 4000, 4000] as const;
export const CARD_SLOW_LOOK_MS = 10_000;
export const CARD_SLOW_LOOKS = 30;
/**
 * After the look numbered `n` (0 for the first) found the plan still waiting: how long until
 * the next (null: no more), and whether the quick looks are over.
 */
export function cardReturnNextLook(n: number): { wait: number | null; looksDone: boolean } {
  if (n < CARD_QUICK_LOOKS_MS.length) return { wait: CARD_QUICK_LOOKS_MS[n]!, looksDone: false };
  return {
    wait: n - CARD_QUICK_LOOKS_MS.length < CARD_SLOW_LOOKS ? CARD_SLOW_LOOK_MS : null,
    looksDone: true,
  };
}

/** The ticket's address with the marker taken out, so a reload does not say the line again. */
export function withoutCardReturn<T extends object>(search: T): Omit<T, "card" | "plan"> {
  const rest = { ...search } as Record<string, unknown>;
  delete rest[CARD_RETURN_PARAM];
  delete rest[CARD_RETURN_PLAN_PARAM];
  return rest as Omit<T, "card" | "plan">;
}

export const CARD_PAID_LINE = "Payment received. The plan has started.";
export const CARD_BACK_LINE = "The card payment was not finished. Nothing was charged.";
export const CARD_CONFIRMING_LINE =
  "The payment is being confirmed. This line will say so in a moment.";
export const CARD_NOT_CONFIRMED_LINE =
  "The payment is not confirmed yet. If the customer paid, give it a few minutes.";
export const CARD_BANK_LINE =
  "A payment from the customer's bank account is on its way. It takes a few business days, and there is nothing more to do.";
/** The server's refusal: the ticket, or the plan at its property, is not this person's to read. */
export const CARD_RETURN_NOT_YOURS = "that ticket's plan was not found";
/** The plan's state could not be read: said, never swallowed. */
export const cardReturnUnread = (why: string): string =>
  `The card payment could not be checked: ${why}. Open Care Plan on this ticket to see where the plan stands.`;

export const CARD_RETURN_WORDS: Record<CardReturnView, string> = {
  started: CARD_PAID_LINE,
  confirming: CARD_CONFIRMING_LINE,
  unconfirmed: CARD_NOT_CONFIRMED_LINE,
  bank: CARD_BANK_LINE,
  back: CARD_BACK_LINE,
};

/** Green for a plan that has started, plain while it is being confirmed, amber for the rest. */
export const cardReturnTone = (view: CardReturnView): "green" | "plain" | "amber" =>
  view === "started" ? "green" : view === "confirming" ? "plain" : "amber";
