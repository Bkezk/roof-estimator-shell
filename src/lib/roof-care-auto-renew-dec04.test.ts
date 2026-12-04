/**
 * Automatic renewal of a Roof Care plan, part 1 (Dec 4, 2026). The owner: "go with option A",
 * then "ensure the terms meet the tn and ky requirements".
 *
 * Kentucky KRS 365.400(2) lists what an automatic renewal offer must say, clearly and next to
 * the request for consent: (a) that it continues until the consumer cancels, (b) how to cancel,
 * (c) the recurring charge, and that it may change, (d) the length of the term, (e) any minimum
 * purchase. Tennessee 47-18-133 asks the same in its own words. The customer ticks a box of its
 * own, never ticked for them; the words they saw are kept on the plan; the agreement email is
 * the acknowledgment they keep, with the link that turns it off online.
 *
 *  - The discount is a Setup box, a percent of the price before travel.
 *  - The window and the payment link's page show the offer beside its own tick.
 *  - Stripe saves the card only for a plan with automatic renewal.
 *  - The office and the customer can turn it off; the customer is emailed a confirmation.
 *
 * Every price, percent and name here is made up and matches no real setting.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (sb: unknown) => sb,
  appUrl: () => "https://portal.example.com",
  emailConfigured: () => true,
  hasServiceRole: () => true,
  notify: async () => 0,
  sendEmail: async () => ({ ok: true }),
}));

import { fakeSupabase } from "@/test/fake-supabase";
import { longDay } from "@/lib/followup-rules";
import { PUBLIC_TRY_AGAIN } from "@/lib/public-forms";
import {
  AUTO_RENEW_CARD_ONLY,
  AUTO_RENEW_CHECKOUT_LINE,
  AUTO_RENEW_HEADING,
  AUTO_RENEW_TICK,
  autoRenewDiscount,
  autoRenewLine,
  autoRenewOffer,
  autoRenewWords,
  cleanRenewalToken,
  isPublicRenewalPath,
  renewalLinkFor,
} from "@/lib/roof-care-auto-renew";
import { keepAutoRenew } from "@/lib/roof-care-auto-renew.server";
import {
  checkoutForm,
  savedCardEvent,
  savedCardOf,
  type CheckoutAsk,
} from "@/lib/roof-care-checkout";
import { keepSavedCard } from "@/lib/roof-care-checkout.server";
import {
  agreementEmail,
  autoRenewBlocks,
  autoRenewOffEmail,
  receiptEmail,
  type PlanEmailFacts,
} from "@/lib/roof-care-email";
import { payPageFor, payStartFor, type PayDeps } from "@/lib/roof-care-pay-link.functions";
import { ROOF_CARE_TERMS, ROOF_CARE_TERMS_VERSION } from "@/lib/roof-care-plan";
import { isPublicFormPath } from "@/lib/public-forms";
import { isPublicPayPath } from "@/lib/roof-care-pay-link";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

// Made-up amounts: a plan of $1,150 a year whose price before travel is $1,000, at 10% off.
const OFFER_IN = { plan: "care", price: 1150, discount: 100, pct: 10 };
const OFFER = autoRenewOffer(OFFER_IN);

// ── The discount ────────────────────────────────────────────────────────────────────────────

describe("the automatic renewal discount", () => {
  it("is a percent of the price before travel, in whole dollars", () => {
    expect(autoRenewDiscount(1000, 10)).toBe(100);
    expect(autoRenewDiscount(1000, 7.5)).toBe(75);
    // Rounded to the dollar, half up.
    expect(autoRenewDiscount(333, 10)).toBe(33);
    expect(autoRenewDiscount(335, 10)).toBe(34);
  });
  it("a blank, 0 or a box that is not a number takes nothing off", () => {
    expect(autoRenewDiscount(1000, null)).toBe(0);
    expect(autoRenewDiscount(1000, undefined)).toBe(0);
    expect(autoRenewDiscount(1000, 0)).toBe(0);
    expect(autoRenewDiscount(1000, -3)).toBe(0);
    expect(autoRenewDiscount(1000, Number.NaN)).toBe(0);
    expect(autoRenewDiscount(0, 10)).toBe(0);
    expect(autoRenewDiscount(-50, 10)).toBe(0);
  });
  it("is never more than the price itself", () => {
    expect(autoRenewDiscount(1000, 100)).toBe(1000);
    expect(autoRenewDiscount(1000, 150)).toBe(1000);
  });
});

// ── The offer beside the tick ───────────────────────────────────────────────────────────────

describe("the offer says each thing Kentucky KRS 365.400(2) lists", () => {
  const all = OFFER.join(" ");
  it("(a) it continues until it is turned off", () => {
    expect(OFFER[0]).toBe(
      "Your Roof Care plan renews by itself for another twelve months at the end of each plan year, and keeps renewing each year until you turn automatic renewal off.",
    );
  });
  it("(b) how to cancel, at no cost, online among the ways", () => {
    expect(all).toContain(
      "Turn automatic renewal off at any time before the renewal day, at no cost: online with the link in any email about your plan, by email or by phone.",
    );
  });
  it("(c) the recurring charge at today's price, and that it may change", () => {
    expect(OFFER[1]).toBe(
      "On each renewal day we charge the card you pay with today for the next year: that year's price for your roof less the automatic renewal discount of 10% of the price before travel. At today's price that is $1,050 a year ($1,150 less $100).",
    );
    expect(all).toContain("The price can change from year to year.");
    expect(all).toContain(
      "At least 30 days before each renewal we email you the date and the amount we will charge, and we never charge more than that email says.",
    );
  });
  it("(d) the length of the term", () => {
    expect(all).toContain("for another twelve months");
  });
  it("(e) no minimum purchase", () => {
    expect(all).toContain("There is no minimum purchase beyond the year you pay for today.");
  });
  it("with no discount it says the price alone, and still all five", () => {
    const plain = autoRenewOffer({ plan: "guard", price: 2222, discount: 0, pct: null });
    expect(plain[0]).toMatch(/^Your Roof Guard plan renews by itself /);
    expect(plain[1]).toBe(
      "On each renewal day we charge the card you pay with today for the next year at that year's price for your roof. At today's price that is $2,222 a year.",
    );
    expect(plain.join(" ")).not.toMatch(/discount/i);
    expect(plain).toHaveLength(OFFER.length);
    for (const i of [2, 3, 4]) expect(plain[i]).toBe(OFFER[i]);
  });
  it("never a charge below nothing", () => {
    const odd = autoRenewOffer({ plan: "watch", price: 50, discount: 80, pct: 10 });
    expect(odd[1]).toContain("At today's price that is $0 a year");
  });
  it("the words kept on the plan: the heading, every line, and the tick as it read", () => {
    const words = autoRenewWords(OFFER);
    const lines = words.split("\n");
    expect(lines[0]).toBe(`${AUTO_RENEW_HEADING}:`);
    expect(lines.slice(1, -1)).toEqual(OFFER);
    expect(lines[lines.length - 1]).toBe(`Ticked: "${AUTO_RENEW_TICK}".`);
    expect(AUTO_RENEW_TICK).toBe("Renew my plan automatically each year");
  });
});

// ── The terms ───────────────────────────────────────────────────────────────────────────────

describe("the plan's terms, version 2026-12-04.1", () => {
  const term12 = ROOF_CARE_TERMS[11]!;
  it("is a new version with a twelfth term, and no amount in any of them", () => {
    expect(ROOF_CARE_TERMS_VERSION).toBe("2026-12-04.1");
    expect(ROOF_CARE_TERMS).toHaveLength(12);
    expect(ROOF_CARE_TERMS.join(" ")).not.toMatch(/\$\s?\d|\d\s?%/);
  });
  it("term 12: the customer's choice, renews by itself until it is turned off", () => {
    expect(term12).toMatch(/^Automatic renewal is your choice, made with its own tick box/);
    expect(term12).toContain("your plan renews by itself for another twelve months");
    expect(term12).toContain(
      "keeps renewing each year until you turn automatic renewal off or the plan is ended",
    );
  });
  it("term 12: what is charged, and that it can change", () => {
    expect(term12).toContain("we charge the card you paid with for the next year");
    expect(term12).toContain("less the automatic renewal discount");
    expect(term12).toContain("The price can change from year to year.");
  });
  it("term 12: the email 30 days before, and never more than it says", () => {
    expect(term12).toContain(
      "At least 30 days before each renewal we email you the date, the amount we will charge and how to turn automatic renewal off",
    );
    expect(term12).toContain("we never charge more than that email says");
  });
  it("term 12: turned off online, by email or by phone, at no cost; no minimum purchase", () => {
    expect(term12).toContain(
      "You can turn automatic renewal off at any time before the renewal day, at no cost: online with the link in any email about your plan, by email or by phone.",
    );
    expect(term12).toContain(
      "There is no minimum purchase beyond the plan year you have paid for.",
    );
    expect(term12).toContain("Turning automatic renewal off does not end the current plan year");
  });
  it("term 10 says a plan is renewed by the customer, or by itself as term 12 says", () => {
    expect(ROOF_CARE_TERMS[9]).toMatch(
      /^The plan ends after its twelve months unless it is renewed, by you or, if you chose automatic renewal, by itself as term 12 says\. /,
    );
  });
});

// ── The plan card's line ────────────────────────────────────────────────────────────────────

describe("the plan card's line", () => {
  it("on, with the card Stripe saved", () => {
    expect(autoRenewLine({ auto_renew: true, card_brand: "visa", card_last4: "4242" })).toBe(
      "Automatic renewal: on, Visa ending 4242",
    );
    expect(autoRenewLine({ auto_renew: true, card_brand: null, card_last4: "1881" })).toBe(
      "Automatic renewal: on, Card ending 1881",
    );
  });
  it("on, with no card saved yet (or a card number that is not four digits)", () => {
    const waits = "Automatic renewal: on. The card is saved when the plan is paid by card.";
    expect(autoRenewLine({ auto_renew: true })).toBe(waits);
    expect(autoRenewLine({ auto_renew: true, card_brand: "visa", card_last4: "42" })).toBe(waits);
  });
  it("off: said only once it was turned off; never chosen says nothing", () => {
    expect(autoRenewLine({ auto_renew: false, auto_renew_off_at: "2026-12-04T15:00:00Z" })).toBe(
      "Automatic renewal: turned off",
    );
    expect(autoRenewLine({ auto_renew: false })).toBeNull();
    expect(autoRenewLine({ auto_renew: null })).toBeNull();
  });
});

// ── The renewal page's address ──────────────────────────────────────────────────────────────

describe("the renewal page's address", () => {
  const T = "4f1c2a9e-7b3d-4c5e-9a1f-0b2c3d4e5f60";
  it("its token is a whole uuid, or nothing", () => {
    expect(cleanRenewalToken(T)).toBe(T);
    expect(cleanRenewalToken(`  ${T.toUpperCase()} `)).toBe(T);
    for (const bad of ["", "abc", `${T}x`, T.slice(0, -1), "<script>", 7, null, undefined])
      expect(cleanRenewalToken(bad), String(bad)).toBeNull();
  });
  it("only a path that is exactly /renewal/<token> is public", () => {
    expect(isPublicRenewalPath(`/renewal/${T}`)).toBe(true);
    expect(isPublicRenewalPath(`/renewal/${T}/`)).toBe(true);
    for (const bad of ["/renewal", "/renewal/", `/renewal/${T}/more`, `/renewals/${T}`, "/"])
      expect(isPublicRenewalPath(bad), bad).toBe(false);
    // The other public rules are not widened by it, nor it by them.
    expect(isPublicFormPath(`/renewal/${T}`)).toBe(false);
    expect(isPublicPayPath(`/renewal/${T}`)).toBe(false);
    expect(isPublicRenewalPath(`/pay/${T}`)).toBe(false);
  });
  it("the link is the site's address and the token", () => {
    expect(renewalLinkFor("https://portal.example.com", T)).toBe(
      `https://portal.example.com/renewal/${T}`,
    );
    expect(renewalLinkFor("https://portal.example.com//", T)).toBe(
      `https://portal.example.com/renewal/${T}`,
    );
  });
  it("the sign-in gate lets it through, beside the QR pages and the payment link", () => {
    expect(flat(read("src/components/auth-gate.tsx"))).toContain(
      "const isPublicForm = isPublicFormPath(pathname) || isPublicPayPath(pathname) || isPublicRenewalPath(pathname);",
    );
    const route = read("src/routes/renewal.$token.tsx");
    expect(route).toContain('createFileRoute("/renewal/$token")');
    expect(route).toContain('{ name: "robots", content: "noindex, nofollow" }');
    expect(route).toContain('{ name: "referrer", content: "no-referrer" }');
  });
});

// ── Stripe ──────────────────────────────────────────────────────────────────────────────────

describe("Stripe's card page saves the card only for automatic renewal", () => {
  const ask = (over: Partial<CheckoutAsk> = {}): CheckoutAsk => ({
    plan_id: "3d6a3c1e-1111-4222-8333-444455556666",
    plan: "care",
    plan_number: 1007,
    site_name: "Main plant",
    cents: 115000,
    email: "pat@example.com",
    success_url: "https://portal.example.com/pay/x?paid=1",
    cancel_url: "https://portal.example.com/pay/x",
    ...over,
  });
  const SAVE_FIELDS = [
    "customer_creation",
    "payment_intent_data[setup_future_usage]",
    "custom_text[submit][message]",
  ];
  it("with save_card it adds exactly three fields", () => {
    const without = checkoutForm(ask());
    const withIt = checkoutForm(ask({ save_card: true }));
    const added = [...withIt.keys()].filter((k) => !without.has(k));
    expect(added.sort()).toEqual([...SAVE_FIELDS].sort());
    expect(withIt.get("customer_creation")).toBe("always");
    expect(withIt.get("payment_intent_data[setup_future_usage]")).toBe("off_session");
    expect(withIt.get("custom_text[submit][message]")).toBe(AUTO_RENEW_CHECKOUT_LINE);
    // Every other field is as it was.
    for (const [k, v] of without) expect(withIt.get(k), k).toBe(v);
  });
  it("without it, or with it false, the form is unchanged", () => {
    const without = checkoutForm(ask());
    for (const f of SAVE_FIELDS) expect(without.has(f), f).toBe(false);
    expect(checkoutForm(ask({ save_card: false })).toString()).toBe(without.toString());
  });
  it("the paid page's message names the customer and the payment Stripe made", () => {
    expect(
      savedCardEvent({
        data: { object: { customer: "cus_made_up", payment_intent: "pi_made_up" } },
      }),
    ).toEqual({ customer: "cus_made_up", payment_intent: "pi_made_up" });
    for (const bad of [
      null,
      undefined,
      "event",
      {},
      { data: {} },
      { data: { object: { customer: null, payment_intent: "pi_made_up" } } },
      { data: { object: { customer: "cus_made_up", payment_intent: null } } },
      { data: { object: { customer: "acct_x", payment_intent: "pi_made_up" } } },
      { data: { object: { customer: "cus_made_up", payment_intent: "seti_x" } } },
      { data: { object: { customer: { id: "cus_made_up" }, payment_intent: "pi_made_up" } } },
    ])
      expect(savedCardEvent(bad), JSON.stringify(bad)).toBeNull();
  });
  it("the saved card is read from the payment: its brand and last four digits only", () => {
    expect(
      savedCardOf({
        id: "pi_made_up",
        payment_method: {
          id: "pm_made_up",
          card: { brand: "visa", last4: "4242", exp_month: 1, fingerprint: "zzz" },
        },
      }),
    ).toEqual({ id: "pm_made_up", brand: "visa", last4: "4242" });
    // A payment method that is not a card still names itself.
    expect(savedCardOf({ payment_method: { id: "pm_made_up" } })).toEqual({
      id: "pm_made_up",
      brand: "",
      last4: "",
    });
    for (const bad of [
      null,
      {},
      { payment_method: "pm_made_up" },
      { payment_method: null },
      { payment_method: { id: "card_x", card: { brand: "visa", last4: "4242" } } },
    ])
      expect(savedCardOf(bad), JSON.stringify(bad)).toBeNull();
  });
  it("the webhook keeps the card: read from Stripe, kept on the plan, best effort", async () => {
    const PLAN = "3d6a3c1e-1111-4222-8333-444455556666";
    const event = { data: { object: { customer: "cus_made_up", payment_intent: "pi_made_up" } } };
    const before = process.env["STRIPE_SECRET_KEY"];
    try {
      process.env["STRIPE_SECRET_KEY"] = "sk_test_made_up";
      const env = fakeSupabase({}, { rpcs: { roof_care_card_saved: () => null } });
      const asked: string[] = [];
      const fetcher = (async (url: string) => {
        asked.push(url);
        return new Response(
          JSON.stringify({
            payment_method: { id: "pm_made_up", card: { brand: "visa", last4: "4242" } },
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch;
      await keepSavedCard(env.db as never, PLAN, event, fetcher);
      expect(asked).toEqual([
        "https://api.stripe.com/v1/payment_intents/pi_made_up?expand[]=payment_method",
      ]);
      expect(env.rpcCalls).toEqual([
        {
          fn: "roof_care_card_saved",
          args: {
            p_plan: PLAN,
            p_customer: "cus_made_up",
            p_payment_method: "pm_made_up",
            p_brand: "visa",
            p_last4: "4242",
          },
        },
      ]);
      // Stripe not answering: the customer alone is kept, and nothing is thrown.
      const env2 = fakeSupabase({}, { rpcs: { roof_care_card_saved: () => null } });
      const down = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
      await keepSavedCard(env2.db as never, PLAN, event, down);
      expect(env2.rpcCalls[0]!.args).toMatchObject({ p_customer: "cus_made_up", p_last4: "" });
      // A payment Stripe made no customer for (no automatic renewal): nothing at all.
      const env3 = fakeSupabase({}, { rpcs: { roof_care_card_saved: () => null } });
      await keepSavedCard(env3.db as never, PLAN, { data: { object: {} } }, fetcher);
      expect(env3.rpcCalls).toEqual([]);
    } finally {
      if (before === undefined) delete process.env["STRIPE_SECRET_KEY"];
      else process.env["STRIPE_SECRET_KEY"] = before;
    }
  });
});

// ── The emails ──────────────────────────────────────────────────────────────────────────────

const LINK = "https://portal.example.com/renewal/4f1c2a9e-7b3d-4c5e-9a1f-0b2c3d4e5f60";
const facts = (over: Partial<PlanEmailFacts> = {}): PlanEmailFacts => ({
  plan: "care",
  plan_number: 1007,
  site: "Main plant",
  address: "120 Mill St, London, KY 40741",
  agreed_by: "Pat Smith",
  signed_on: "2026-12-04",
  price: 1150,
  pay_method: "card",
  first_visit: "window",
  first_days: null,
  terms_version: ROOF_CARE_TERMS_VERSION,
  benefits: null,
  company: "JBK Roofing",
  contact: "888-555-0100",
  ...over,
});

describe("the emails the customer keeps", () => {
  it("no automatic renewal, no part of it", () => {
    expect(autoRenewBlocks(null)).toEqual([]);
    expect(autoRenewBlocks(undefined)).toEqual([]);
    expect(autoRenewBlocks({ words: "  ", off_link: LINK })).toEqual([]);
  });
  it("its part: a heading, the terms as agreed, how to turn it off, and the link", () => {
    const blocks = autoRenewBlocks({ words: autoRenewWords(OFFER), off_link: LINK });
    expect(blocks.map((b) => b.kind)).toEqual(["h", "p", "ul", "p", "link"]);
    expect(blocks[0]).toEqual({ kind: "h", text: "Automatic renewal" });
    // The heading and the tick line of the kept words are not repeated as terms.
    expect(blocks[2]).toEqual({ kind: "ul", items: OFFER });
    expect(blocks[3]).toMatchObject({ kind: "p" });
    expect((blocks[3] as { text: string }).text).toContain(
      "use this link at any time before a renewal day, reply to this email, or call us. There is no cost.",
    );
    expect(blocks[4]).toEqual({ kind: "link", text: "Turn off automatic renewal", url: LINK });
  });
  it("the agreement carries it when the customer chose it, and only then", () => {
    const withIt = agreementEmail(
      facts({ auto_renew: { words: autoRenewWords(OFFER), off_link: LINK } }),
    )!;
    expect(withIt.text).toContain(`Turn off automatic renewal: ${LINK}`);
    for (const line of OFFER) expect(withIt.text).toContain(line);
    expect(withIt.html).toContain(LINK);
    const without = agreementEmail(facts())!;
    expect(without.text).not.toContain("Turn off automatic renewal");
    expect(without.text).not.toContain(OFFER[1]!);
    // Term 12 is printed with the terms either way: it says what the tick would do.
    expect(without.text).toContain(ROOF_CARE_TERMS[11]!);
  });
  it("so does the receipt", () => {
    const r = receiptEmail({
      ...facts({ auto_renew: { words: autoRenewWords(OFFER), off_link: LINK } }),
      paid: 1150,
      paid_on: "2026-12-04",
      starts_on: "2026-12-04",
      renews_on: "2027-12-04",
      invoice_number: "RC-1007",
    });
    expect(r.text).toContain(`Turn off automatic renewal: ${LINK}`);
  });
  it("turning it off is confirmed by email", () => {
    const m = autoRenewOffEmail({
      plan: "care",
      plan_number: 1007,
      site: "Main plant",
      address: "120 Mill St, London, KY 40741",
      agreed_by: "Pat Smith",
      renews_on: "2027-12-04",
      company: "JBK Roofing",
      contact: "888-555-0100",
    });
    expect(m.subject).toBe(
      "Automatic renewal is off for your JBK Roofing Roof Care plan (RC-1007)",
    );
    expect(m.text).toContain("Hello Pat Smith,");
    expect(m.text).toContain(
      "Automatic renewal is off for the Roof Care plan (RC-1007) at Main plant, 120 Mill St, London, KY 40741. Your plan goes on to the end of its year and your card is not charged again.",
    );
    expect(m.text).toContain(`It runs until ${longDay("2027-12-04")}.`);
    expect(m.text).toContain("888-555-0100");
    const bare = autoRenewOffEmail({
      plan: "guard",
      plan_number: null,
      site: "",
      address: "",
      agreed_by: " ",
      renews_on: null,
      company: "JBK Roofing",
      contact: "",
    });
    expect(bare.text).toContain("Hello there,");
    expect(bare.text).toContain("for the Roof Guard plan at your property.");
    expect(bare.text).not.toContain("It runs until");
  });
});

// ── The server keeps the words itself ───────────────────────────────────────────────────────

describe("the agreement is kept from the saved plan, never from the browser", () => {
  const PLAN = "3d6a3c1e-1111-4222-8333-444455556666";
  const world = (over: Record<string, unknown> = {}) =>
    fakeSupabase(
      {
        roof_care_plans: [
          {
            id: PLAN,
            plan: "care",
            list_price: 1000,
            price: 1150,
            pay_method: "card",
            quoted_price: null,
            status: "awaiting_payment",
            auto_renew: false,
            ...over,
          },
        ],
        roof_care_settings: [{ id: 1, data: { auto_renew_discount_pct: 10 } }],
      },
      { rpcs: { roof_care_auto_renew_agree: () => null } },
    );
  it("the words are worked out again here, with the Setup box's discount", async () => {
    const env = world();
    await keepAutoRenew(env.db as never, PLAN, "in_person", "Pat Smith");
    expect(env.rpcCalls).toEqual([
      {
        fn: "roof_care_auto_renew_agree",
        args: {
          p_plan: PLAN,
          p_by: "Pat Smith",
          p_how: "in_person",
          p_words: autoRenewWords(OFFER),
        },
      },
    ]);
  });
  it("a plan paid by check is refused before the database is asked", async () => {
    const env = world({ pay_method: "check" });
    await expect(keepAutoRenew(env.db as never, PLAN, "online", "Pat")).rejects.toThrow(
      AUTO_RENEW_CARD_ONLY,
    );
    expect(env.rpcCalls).toEqual([]);
  });
});

// ── The payment link's page ─────────────────────────────────────────────────────────────────

describe("the customer's payment link offers it, and keeps the tick before the card page", () => {
  const TOKEN = "4f1c2a9e-7b3d-4c5e-9a1f-0b2c3d4e5f60";
  const PLAN = "3d6a3c1e-1111-4222-8333-444455556666";
  const SITE = "2b6a3c1e-1111-4222-8333-444455556666";
  const steps: string[] = [];
  beforeEach(() => {
    steps.length = 0;
  });
  const world = (over: Record<string, unknown> = {}) =>
    fakeSupabase(
      {
        roof_care_plans: [
          {
            id: PLAN,
            plan: "care",
            plan_number: 1007,
            site_id: SITE,
            status: "awaiting_payment",
            price: 1150,
            renewal_credit: 0,
            customer_email: "pat@example.com",
            renews_on: null,
            pay_token: TOKEN,
            size_unchecked: false,
            agreed_by: "Pat Smith",
            ...over,
          },
        ],
        crm_sites: [{ id: SITE, name: "Main plant" }],
      },
      { rpcs: { public_form_take: () => true } },
    );
  const deps = (db: unknown, over: Partial<PayDeps> = {}): PayDeps => ({
    admin: db as never,
    key: "k".repeat(40),
    sample: false,
    base: "https://portal.example.com",
    stripe: true,
    owed: async () => 115000,
    card: async () => ({ bank_pending: null }),
    makePage: async () => {
      steps.push("page");
      return { id: "cs_test_1", url: "https://card.example.com/pay/cs_test_1" };
    },
    autoRenew: {
      offer: async (_a, planId) => {
        steps.push(`offer:${planId}`);
        return { offer: OFFER, on: false };
      },
      keep: async (_a, planId, by) => {
        steps.push(`keep:${planId}:${by}`);
      },
    },
    ...over,
  });

  it("the page that can be paid shows the offer", async () => {
    const env = world();
    const out = await payPageFor(TOKEN, deps(env.db));
    expect(out.state).toBe("pay");
    expect(out.auto_renew).toEqual({ offer: OFFER, on: false });
  });
  it("a page that cannot be paid does not, and does not ask", async () => {
    for (const [over, state] of [
      [{ status: "active", renews_on: "2027-12-04" }, "paid"],
      [{ size_unchecked: true }, "held"],
    ] as const) {
      steps.length = 0;
      const out = await payPageFor(TOKEN, deps(world(over).db));
      expect(out.state).toBe(state);
      expect(out.auto_renew ?? null).toBeNull();
      expect(steps).toEqual([]);
    }
    // Card payment not set up: offline, no offer.
    const off = await payPageFor(TOKEN, deps(world().db, { stripe: false }));
    expect(off.state).toBe("offline");
    expect(off.auto_renew ?? null).toBeNull();
    // A server with no automatic renewal to offer: none.
    const { autoRenew: _unused, ...noOffer } = deps(world().db);
    const none = await payPageFor(TOKEN, noOffer);
    expect(none.state).toBe("pay");
    expect(none.auto_renew).toBeNull();
  });
  it("ticked: it is kept, in the name of who agreed, before the card page is made", async () => {
    const env = world();
    await payStartFor(TOKEN, deps(env.db), { auto_renew: true });
    expect(steps).toEqual([`keep:${PLAN}:Pat Smith`, "page"]);
    // Nobody named on the plan: the customer.
    steps.length = 0;
    await payStartFor(TOKEN, deps(world({ agreed_by: " " }).db), { auto_renew: true });
    expect(steps).toEqual([`keep:${PLAN}:The customer`, "page"]);
  });
  it("not ticked: nothing is kept", async () => {
    await payStartFor(TOKEN, deps(world().db));
    await payStartFor(TOKEN, deps(world().db), { auto_renew: false });
    expect(steps).toEqual(["page", "page"]);
  });
  it("a tick that could not be kept stops the payment: they ticked it", async () => {
    const failing = deps(world().db, {
      autoRenew: {
        offer: async () => null,
        keep: async () => {
          throw new Error("the database said no");
        },
      },
    });
    await expect(payStartFor(TOKEN, failing, { auto_renew: true })).rejects.toThrow(
      PUBLIC_TRY_AGAIN,
    );
    expect(steps).toEqual([]);
  });
  it("a plan that cannot be paid keeps no tick", async () => {
    await expect(
      payStartFor(TOKEN, deps(world({ size_unchecked: true }).db), { auto_renew: true }),
    ).rejects.toThrow();
    expect(steps).toEqual([]);
  });
});

// ── Where it is wired ───────────────────────────────────────────────────────────────────────

describe("the database's three functions are the server's alone", () => {
  const SQL = flat(read("supabase/migrations/20261204500000_roof_care_auto_renew.sql"));
  const fns = [
    "roof_care_auto_renew_agree(uuid, text, text, text)",
    "roof_care_auto_renew_off(uuid, text)",
    "roof_care_card_saved(uuid, text, text, text, text)",
  ];
  it("revoked from everyone signed in or not, granted to the service key", () => {
    for (const f of fns) {
      expect(SQL).toContain(`revoke all on function public.${f} from public, anon, authenticated;`);
      expect(SQL).toContain(`grant execute on function public.${f} to service_role;`);
    }
  });
  it("the agreement: a card plan, not at a quoted price, before it is paid, with who and the words", () => {
    const from = SQL.indexOf("create or replace function public.roof_care_auto_renew_agree(");
    const body = SQL.slice(from, SQL.indexOf("$function$;", from));
    expect(body).toContain("security definer");
    expect(body).toContain(
      "if p.status <> 'awaiting_payment' or p.paid_on is not null then raise exception",
    );
    expect(body).toContain(
      `if coalesce(p.pay_method, '') <> 'card' then raise exception '${AUTO_RENEW_CARD_ONLY}';`,
    );
    expect(body).toContain(
      "if p.quoted_price is not null then raise exception 'A plan at a quoted price is renewed by the office.';",
    );
    expect(body).toContain(
      "if btrim(coalesce(p_by, '')) = '' or btrim(coalesce(p_words, '')) = '' then raise exception",
    );
    expect(body).toContain("if p_how not in ('in_person', 'online') then");
    expect(body).toContain("auto_renew_words = left(p_words, 4000)");
  });
  it("turning it off forgets the saved card; the card is kept only on a plan that has it", () => {
    const off = SQL.slice(
      SQL.indexOf("create or replace function public.roof_care_auto_renew_off("),
    );
    expect(off.slice(0, off.indexOf("$function$;", 200))).toContain("stripe_payment_method = null");
    expect(SQL).toContain("where id = p_plan and auto_renew;");
  });
});

describe("the screens and the server ask for it only where it is offered", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  const server = read("src/lib/roof-care-plan.functions.ts");
  it("the sign-up window: card, a price-list price, not from a request, a plan picked", () => {
    expect(card).toContain(
      'const autoRenewOffered = payMethod === "card" && quoted == null && !prefill && !!pickedOffer;',
    );
    // The tick starts unticked, and is sent only where the box was shown.
    expect(card).toContain("const [autoRenew, setAutoRenew] = useState(false);");
    expect(card).toContain("...(autoRenewOffered && autoRenew ? { auto_renew: true } : {}),");
    expect(card).toContain("{autoRenewOffered && autoRenewLines && (");
    expect(card).toContain("data-auto-renew-offer");
    expect(card).toContain("data-auto-renew");
  });
  it("the server keeps it only for a card plan at a price-list price", () => {
    expect(server).toContain("auto_renew: z.boolean().optional(),");
    expect(server).toContain(
      'if (data.auto_renew === true && data.pay_method === "card" && quoted == null) {',
    );
  });
  it("signUpPlan keeps it before the invoice and the emails, so the agreement carries it", () => {
    const from = server.indexOf("async function signUpPlan(");
    const body = server.slice(from);
    const kept = body.indexOf('await keepAutoRenew(await serverClient(sb), planId, "in_person"');
    expect(kept).toBeGreaterThan(-1);
    const invoice = body.indexOf("await makePlanInvoice(");
    const emails = body.indexOf("await sendPlanEmailsNow(");
    expect(invoice).toBeGreaterThan(kept);
    expect(emails).toBeGreaterThan(kept);
  });
  it("the payment link's page offers it only for a card plan at a price-list price", () => {
    const pay = flat(read("src/lib/roof-care-pay-link.functions.ts"));
    expect(pay).toContain(
      'if (!read || read.plan["quoted_price"] != null || read.plan["pay_method"] !== "card") return null;',
    );
    expect(pay).toContain('auto_renew: state === "pay" && d.autoRenew ?');
    const page = flat(read("src/components/public/pay-page.tsx"));
    expect(page).toContain("const [autoRenew, setAutoRenew] = useState(false);");
    expect(page).toContain(
      "start({ data: { token, ...(autoRenew ? { auto_renew: true } : {}) } })",
    );
    expect(page).toContain('data-pay="auto-renew-tick"');
  });
  it("the webhook keeps the saved card once the other card pages are closed", () => {
    const hook = read("src/routes/api.stripe.webhook.ts");
    const closed = hook.lastIndexOf(
      "await expirePlanCardPages(supabaseAdmin, plan.id, { over: overNow });",
    );
    const kept = hook.indexOf("await keepSavedCard(supabaseAdmin, plan.id, event);");
    expect(closed).toBeGreaterThan(-1);
    expect(kept).toBeGreaterThan(closed);
    expect(flat(hook)).toContain(
      'const { stripeSecretKey, expirePlanCardPages, keepSavedCard } = await import("@/lib/roof-care-checkout.server");',
    );
  });
  it("the card page saves the card when the plan has it, and is still made if Stripe refuses", () => {
    const co = read("src/lib/roof-care-checkout.server.ts");
    expect(co).toContain("ask = { ...ask, save_card: await planSavesCard(admin, ask.plan_id) };");
    expect(co).toContain("if (!ask.save_card) throw e;");
    expect(co).toContain("ask = { ...ask, save_card: false };");
  });
});

describe("turning it off takes two presses, on the plan and on the renewal page", () => {
  it("the plan card: Turn off automatic renewal, then Yes, turn it off", () => {
    const card = flat(read("src/components/roof-care/plan-card.tsx"));
    expect(card).toContain(
      'onClick={() => setSure(true)} data-action="auto-renew-off" > Turn off automatic renewal',
    );
    expect(card).toContain('onClick={() => off.mutate()} data-action="auto-renew-off-sure" >');
    expect(card).toContain("Yes, turn it off");
    expect(card).toContain("{office && <AutoRenewRow siteId={siteId} plan={active} />}");
  });
  it("the renewal page: the first press asks, the second turns it off", () => {
    const page = flat(read("src/components/public/renewal-page.tsx"));
    expect(page).toContain(
      'onClick={() => setSure(true)} data-action="renewal-off"> Turn off automatic renewal',
    );
    expect(page).toContain('onClick={turnOff} data-action="renewal-off-sure"');
    // The second press is drawn only after the first.
    expect(page.indexOf("(sure ? (")).toBeLessThan(page.indexOf('data-action="renewal-off-sure"'));
    expect(page).toContain("Keep it on");
  });
  it("the confirmation goes to the customer as a customer's email", () => {
    const fns = flat(read("src/lib/roof-care-auto-renew.functions.ts"));
    expect(fns).toContain('kind: "customer",');
    expect(fns).toContain("if (!readsPlanTables(me)) throw new Error(AUTO_RENEW_OFFICE_ONLY);");
    expect(fns).toContain('await stopAutoRenew(read.admin, id, "The customer, online");');
  });
});
