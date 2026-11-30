/**
 * A corrected price the customer never hears about (the audit of Nov 30, 2026, finding 3;
 * owner: "go on").
 *
 * In Correct the roof size the "email the customer the new price" box starts unticked, at the
 * owner's word that day, and that stays. The fault: on a plan that waits for its payment, a
 * correction saved with the box unticked said only "The plan is now $… a year". A card plan
 * whose payment link was already emailed still read "Emailed to … on" the earlier day, and
 * that link opens a card page at the new price with no explanation. The softer email ("You
 * have not been charged… we will cancel the plan at no cost") had one caller, inside that
 * Save, so it could no longer be sent.
 *
 * Now the Save says the customer has not been told, the plan says it until they are, the Card
 * payment link box no longer claims the link was emailed at this price, and one button sends
 * the softer email afterwards.
 *
 * None of these pass on the code before: there was no such rule, no such words, no such
 * function and no such button. Names and amounts are made up, and no email leaves a test.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: { to: string; subject: string; text: string; kind?: string }[] = [];
const cfg = { stripe: true, sendOk: true, bank: false };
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
  sendEmail: async (m: { to: string; subject: string; text: string; kind?: string }) => {
    sent.push(m);
    return cfg.sendOk ? { ok: true } : { ok: false, error: "the mail company said no" };
  },
}));
vi.mock("@/lib/roof-care-checkout.server", () => ({
  stripeConfigured: () => cfg.stripe,
  planOwedCents: async (_a: unknown, p: { price: number }) => Math.round(Number(p.price) * 100),
  planCardState: async () => ({
    sessions: [],
    bank_pending: cfg.bank
      ? { ref: "pi_made_up", amount: 470, at: new Date().toISOString() }
      : null,
    paid_by_bank: false,
  }),
  expirePlanCardPages: async () => undefined,
}));
vi.mock("@/lib/roof-care-plan-invoice.functions", () => ({
  makePlanInvoice: async () => ({ id: "inv-new", made: true }),
  makeSizeInvoice: async () => ({ id: "inv-size", made: true }),
}));

import { longDay } from "@/lib/followup-rules";
// Loaded here, as the other email tests do, so the stand-in for the mail module above is the
// one this module holds when the server function reaches it.
import { EMAIL_NOT_SET_UP } from "@/lib/roof-care-email.server";
import { BANK_PENDING_OFFICE, CHECKOUT_NOT_WAITING } from "@/lib/roof-care-checkout";
import {
  PAY_HELD_SIZE,
  PAY_LINK_NO_EMAIL,
  payLinkPriceChangedWords,
  payLinkSentWords,
} from "@/lib/roof-care-pay-link";
import { emailPlanNewPrice, emailSizeCorrected } from "@/lib/roof-care-pay-link.functions";
import {
  SIZE_SAVED_NOT_TOLD,
  sizeSavedNotTold,
  sizeSavedWords,
  type PlanSizeChange,
  type RoofCarePlan,
} from "@/lib/roof-care-plan";
import { correctRoofCareSize, listRoofCarePlans } from "@/lib/roof-care-plan.functions";
import {
  PAY_LINK_PRICE_CHANGED,
  PRICE_ALREADY_TOLD,
  PRICE_TOLD_BUTTON,
  PRICE_TOLD_MANAGERS,
  priceNotTold,
  priceNotToldWords,
  priceToldDone,
  readTimedChanges,
  type TimedChange,
} from "@/lib/roof-care-price-told";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OFFICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac";
const SITE = "11111111-1111-4111-8111-111111111111";
const ACC = "55555555-5555-4555-8555-555555555555";
const PLAN = "33333333-3333-4333-8333-333333333333";
const TOKEN = "4f1c2a9e-7b3d-4c5e-9a1f-0b2c3d4e5f78";

/** One correction as the database keeps it. */
const kept = (over: Record<string, unknown> = {}) => ({
  at: "2026-11-30T15:00:00Z",
  on: "2026-11-30",
  by_name: "Mo Manager",
  from_sqft: 20000,
  to_sqft: 26000,
  from_price: 410,
  to_price: 470,
  would_be: 470,
  repriced: true,
  paid: false,
  note: null,
  nth: 1,
  ...over,
});
const timed = (...rows: Record<string, unknown>[]): TimedChange[] => readTimedChanges(rows);

describe("the rule: a price the customer has not been emailed", () => {
  it("each correction is read with the moment it was made", () => {
    const [one] = timed(kept());
    expect(one!.at).toBe("2026-11-30T15:00:00Z");
    expect(one!.change.to_price).toBe(470);
    // A record with no moment, or one that is no moment, is kept and never counted.
    expect(
      readTimedChanges([kept({ at: undefined }), kept({ at: "soon" })]).map((c) => c.at),
    ).toEqual([null, null]);
    expect(readTimedChanges(null)).toEqual([]);
    expect(readTimedChanges([{ junk: true }])).toEqual([]);
  });
  it("the fault itself: the link was emailed on the 28th, the price changed on the 30th", () => {
    expect(
      priceNotTold({
        status: "awaiting_payment",
        changes: timed(kept()),
        told: ["2026-11-28T16:00:00.000+00:00", null],
      }),
    ).toEqual({
      on: "2026-11-30",
      from_sqft: 20000,
      to_sqft: 26000,
      from_price: 410,
      to_price: 470,
      nth: 1,
    });
  });
  it("never emailed anything: a changed price is still one they have not been told", () => {
    expect(
      priceNotTold({ status: "awaiting_payment", changes: timed(kept()), told: [] })?.to_price,
    ).toBe(470);
    expect(
      priceNotTold({ status: "awaiting_payment", changes: timed(kept()), told: [null, undefined] }),
    ).not.toBeNull();
  });
  it("an email after the correction clears it: the link's, or the size email's", () => {
    const changes = timed(kept());
    expect(
      priceNotTold({ status: "awaiting_payment", changes, told: ["2026-11-30T15:00:05Z", null] }),
    ).toBeNull();
    // A check plan has no link: the size email's own mark clears it.
    expect(
      priceNotTold({ status: "awaiting_payment", changes, told: [null, "2026-11-30T15:00:05Z"] }),
    ).toBeNull();
    // The later of the two counts.
    expect(
      priceNotTold({
        status: "awaiting_payment",
        changes,
        told: ["2026-11-20T12:00:00Z", "2026-12-01T09:00:00Z"],
      }),
    ).toBeNull();
  });
  it("a correction that left the price where it was is nothing to tell", () => {
    expect(
      priceNotTold({
        status: "awaiting_payment",
        changes: timed(kept({ to_price: 410 })),
        told: [],
      }),
    ).toBeNull();
    // To the dollar, as the email says prices.
    expect(
      priceNotTold({
        status: "awaiting_payment",
        changes: timed(kept({ to_price: 410.4 })),
        told: [],
      }),
    ).toBeNull();
  });
  it("two corrections since the last email are one change, from the first price to the last", () => {
    const changes = timed(
      kept({ at: "2026-11-29T15:00:00Z", on: "2026-11-29" }),
      kept({
        at: "2026-11-30T15:00:00Z",
        from_sqft: 26000,
        to_sqft: 30000,
        from_price: 470,
        to_price: 520,
        nth: 2,
      }),
    );
    expect(priceNotTold({ status: "awaiting_payment", changes, told: [] })).toEqual({
      on: "2026-11-30",
      from_sqft: 20000,
      to_sqft: 30000,
      from_price: 410,
      to_price: 520,
      nth: 1,
    });
    // Told of the first, not of the second: only the second is left, and it is their second.
    expect(
      priceNotTold({ status: "awaiting_payment", changes, told: ["2026-11-29T15:00:05Z"] }),
    ).toEqual({
      on: "2026-11-30",
      from_sqft: 26000,
      to_sqft: 30000,
      from_price: 470,
      to_price: 520,
      nth: 2,
    });
  });
  it("two that cancel out: the size put back, the price back where they know it", () => {
    const changes = timed(
      kept({ at: "2026-11-29T15:00:00Z" }),
      kept({
        at: "2026-11-30T15:00:00Z",
        from_sqft: 26000,
        to_sqft: 20000,
        from_price: 470,
        to_price: 410,
      }),
    );
    expect(priceNotTold({ status: "awaiting_payment", changes, told: [] })).toBeNull();
  });
  it("only a plan that waits for its payment; a paid plan's difference has its own line", () => {
    for (const status of ["active", "ended", "expired"])
      expect(priceNotTold({ status, changes: timed(kept()), told: [] })).toBeNull();
    // A correction made after the year was paid is not this state's either.
    expect(
      priceNotTold({
        status: "awaiting_payment",
        changes: timed(kept({ paid: true, owed: 60 })),
        told: [],
      }),
    ).toBeNull();
  });
});

describe("the words", () => {
  const base = { invoice_made: true, emailed_to: null, email_reason: null };
  const change = (over: Partial<PlanSizeChange> = {}): PlanSizeChange => ({
    on: "2026-11-30",
    by_name: "Mo Manager",
    from_sqft: 20000,
    to_sqft: 26000,
    from_price: 410,
    to_price: 470,
    would_be: 470,
    repriced: true,
    note: null,
    ...over,
  });
  it("the Save says plainly that the customer has not been told, and what to press", () => {
    expect(sizeSavedWords({ ...base, change: change() })).toBe(
      "Roof size corrected to 26,000 sq ft. The plan is now $470 a year. The customer has not been told the new price: press Email the new price on the plan.",
    );
    expect(SIZE_SAVED_NOT_TOLD).toContain(PRICE_TOLD_BUTTON);
    expect(sizeSavedNotTold({ ...base, change: change() })).toBe(true);
  });
  it("a plan with no email address is told that, not sent to a button that is not there", () => {
    expect(sizeSavedWords({ ...base, change: change() }, false)).toBe(
      "Roof size corrected to 26,000 sq ft. The plan is now $470 a year. The customer has not been told the new price, and the plan has no email address to send it to.",
    );
  });
  it("it is not said when they were emailed, when the email failed, or when nothing changed", () => {
    expect(sizeSavedNotTold({ ...base, change: change(), emailed_to: "pat@example.com" })).toBe(
      false,
    );
    // An email that was asked for and did not go has its own words, as before.
    const failed = { ...base, change: change(), email_reason: "The email did not go: no" };
    expect(sizeSavedNotTold(failed)).toBe(false);
    expect(sizeSavedWords(failed)).toBe(
      "Roof size corrected to 26,000 sq ft. The plan is now $470 a year. The customer was not emailed: The email did not go: no",
    );
    expect(sizeSavedNotTold({ ...base, change: change({ to_price: 410 }) })).toBe(false);
    // A plan year already paid: the invoice for the difference, or the refund, says it.
    expect(sizeSavedNotTold({ ...base, change: change({ paid: true, owed: 60 }) })).toBe(false);
  });
  it("on the plan: when, and who has not been emailed", () => {
    expect(priceNotToldWords({ on: "2026-11-30" }, "pat@example.com", longDay)).toBe(
      "The price changed with the roof size on Nov 30, 2026, and pat@example.com has not been emailed the new price.",
    );
    expect(priceNotToldWords({ on: "2026-11-30" }, null, longDay)).toBe(
      "The price changed with the roof size on Nov 30, 2026. This plan has no email address, so the customer has not been told the new price.",
    );
    expect(PRICE_TOLD_BUTTON).toBe("Email the new price");
    expect(priceToldDone("pat@example.com", true)).toBe(
      "pat@example.com was emailed the new price, with the payment link.",
    );
    expect(priceToldDone("pat@example.com", false)).toBe(
      "pat@example.com was emailed the new price.",
    );
  });
  it("the Card payment link box no longer claims the link was emailed at this price", () => {
    const l = { to: "pat@example.com", sent_at: "2026-11-28T16:00:00.000+00:00" };
    expect(payLinkSentWords(l, longDay)).toBe("Emailed to pat@example.com on Nov 28, 2026.");
    expect(payLinkSentWords(l, longDay, "2026-11-30")).toBe(
      "Emailed to pat@example.com on Nov 28, 2026. The price changed on Nov 30, 2026, after that email.",
    );
    // Never emailed, and the price has changed since the sign-up.
    expect(payLinkSentWords({ to: "pat@example.com", sent_at: null }, longDay, "2026-11-30")).toBe(
      "",
    );
    expect(payLinkPriceChangedWords("2026-11-30", longDay)).toBe(
      "Not emailed to the customer yet. The price changed with the roof size on Nov 30, 2026.",
    );
    expect(PAY_LINK_PRICE_CHANGED).toBe(
      "To email this link, press Email the new price on the plan: that email explains the change and holds the link.",
    );
  });
});

// ── The server ──────────────────────────────────────────────────────────────────────────────

const world = (plan: Record<string, unknown> = {}) =>
  fakeSupabase(
    {
      profiles: [
        { id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin" },
        {
          id: OFFICE,
          role: "user",
          access: ["estimate", "customers", "service", "invoices"],
          technician: false,
          full_name: "Olive Office",
        },
      ],
      roof_care_plans: [
        {
          id: PLAN,
          account_id: ACC,
          plan: "care",
          plan_number: 1077,
          site_id: SITE,
          status: "awaiting_payment",
          signed_on: "2026-11-27",
          roof_sqft: 26000,
          price: 470,
          renewal_credit: 0,
          customer_email: "pat@example.com",
          pay_method: "card",
          pay_token: TOKEN,
          pay_link_sent_at: "2026-11-28T16:00:00.000+00:00",
          size_told_at: null,
          agreed_by: "Pat Smith",
          size_unchecked: false,
          size_changes: [kept()],
          ...plan,
        },
      ],
      roof_care_visits: [],
      roof_care_no_access: [],
      service_jobs: [],
      invoices: [],
      invoice_lines: [],
      crm_sites: [{ id: SITE, name: "Main plant", address1: "120 Mill St", city: "London" }],
      company_settings: [{ company_name: "JBK Roofing", phone: "888-555-0100", email: null }],
    },
    {
      rpcs: {
        roof_care_plan_seen: () => true,
        roof_care_correct_size: () => ({ ...kept(), plan_number: 1077, plan: "care" }),
        roof_care_benefits: () => ({
          watch: { allowance: 0, leak_calls: 0, storm: 0 },
          care: { allowance: 400, leak_calls: 0, storm: 0 },
          guard: { allowance: 1300, leak_calls: 2, storm: 1 },
        }),
      },
    },
  );
type Env = ReturnType<typeof world>;
const call = <T>(fn: unknown, env: Env, data: unknown, userId = ADMIN) =>
  (fn as (a: { data: unknown; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const planRow = (env: Env) => env.tables["roof_care_plans"]![0]!;

beforeEach(() => {
  sent.length = 0;
  // A made-up sender: the server sends nothing without one. No email leaves a test.
  process.env["NOTIFY_FROM_EMAIL"] = "JBK <office@example.com>";
  cfg.stripe = true;
  cfg.sendOk = true;
  cfg.bank = false;
});

describe("Email the new price: the softer email, sent afterwards", () => {
  type Sent = { to: string; with_link: boolean };
  it("the email module is the one the other tests use", () => {
    expect(EMAIL_NOT_SET_UP).toContain("Email is not set up yet");
  });
  it("a card plan: the size and price they knew, the price now, not charged, and the Pay by card button", async () => {
    const env = world();
    const r = await call<Sent>(emailPlanNewPrice, env, { plan_id: PLAN });
    expect(r).toEqual({ to: "pat@example.com", with_link: true });
    expect(sent).toHaveLength(1);
    const mail = sent[0]!;
    expect(mail.to).toBe("pat@example.com");
    expect(mail.subject).toContain("Your roof measurement and your");
    expect(mail.text).toContain("It is 26,000 sq ft.");
    expect(mail.text).toContain("was signed at 20,000 sq ft.");
    expect(mail.text).toContain("is now $470. It was $410.");
    expect(mail.text).toContain(
      "You have not been charged. If you would rather not go ahead at this price, reply to this email and we will cancel the plan at no cost.",
    );
    expect(mail.text).toContain(`Pay by card: https://portal.example.com/pay/${TOKEN}`);
    // It never says anyone was on the roof, nor what the distance adds.
    expect(mail.text).not.toMatch(/on (the|your) roof|drive|distance|travel|miles/i);
  });
  it("it is counted as a customer's email, so it still goes when the day's count runs high", async () => {
    await call(emailPlanNewPrice, world(), { plan_id: PLAN });
    expect(sent[0]!.kind).toBe("customer");
  });
  it("the send is recorded: the link's stamp for a card plan, and the size email's own mark", async () => {
    const env = world();
    await call(emailPlanNewPrice, env, { plan_id: PLAN });
    const at = planRow(env)["pay_link_sent_at"] as string;
    expect(Date.parse(at)).toBeGreaterThan(Date.parse("2026-11-30T15:00:00Z"));
    expect(planRow(env)["size_told_at"]).toBe(at);
  });
  it("so a second press finds nothing left to tell, and sends nothing", async () => {
    const env = world();
    await call(emailPlanNewPrice, env, { plan_id: PLAN });
    await expect(call(emailPlanNewPrice, env, { plan_id: PLAN })).rejects.toThrow(
      PRICE_ALREADY_TOLD,
    );
    expect(sent).toHaveLength(1);
  });
  it("a check plan gets the same email with no card button, and its mark clears the state", async () => {
    const env = world({ pay_method: "check", pay_link_sent_at: null });
    const r = await call<Sent>(emailPlanNewPrice, env, { plan_id: PLAN });
    expect(r).toEqual({ to: "pat@example.com", with_link: false });
    expect(sent[0]!.text).toContain("We will send you the invoice for $470.");
    expect(sent[0]!.text).toContain("You have not been charged.");
    expect(sent[0]!.text).not.toContain("/pay/");
    // No link went, so the link's stamp stays empty: the size email's own mark says they know.
    expect(planRow(env)["pay_link_sent_at"]).toBeNull();
    expect(planRow(env)["size_told_at"]).toEqual(expect.any(String));
    await expect(call(emailPlanNewPrice, env, { plan_id: PLAN })).rejects.toThrow(
      PRICE_ALREADY_TOLD,
    );
    expect(sent).toHaveLength(1);
  });
  it("what it says is worked from the plan's own record: two corrections go as one change", async () => {
    const env = world({
      price: 520,
      roof_sqft: 30000,
      pay_link_sent_at: null,
      size_changes: [
        kept({ at: "2026-11-29T15:00:00Z", on: "2026-11-29" }),
        kept({
          from_sqft: 26000,
          to_sqft: 30000,
          from_price: 470,
          to_price: 520,
          nth: 2,
        }),
      ],
    });
    await call(emailPlanNewPrice, env, { plan_id: PLAN });
    expect(sent[0]!.text).toContain("It is 30,000 sq ft.");
    expect(sent[0]!.text).toContain("was signed at 20,000 sq ft.");
    expect(sent[0]!.text).toContain("is now $520. It was $410.");
  });
  it("a manager's or an admin's, as the correction itself", async () => {
    const env = world();
    await expect(call(emailPlanNewPrice, env, { plan_id: PLAN }, OFFICE)).rejects.toThrow(
      PRICE_TOLD_MANAGERS,
    );
    expect(sent).toEqual([]);
  });
  it("the same gates as the other sends, each in plain words, and nothing is sent", async () => {
    await expect(
      call(emailPlanNewPrice, world({ status: "active" }), { plan_id: PLAN }),
    ).rejects.toThrow(CHECKOUT_NOT_WAITING);
    await expect(
      call(emailPlanNewPrice, world({ size_unchecked: true }), { plan_id: PLAN }),
    ).rejects.toThrow(PAY_HELD_SIZE);
    await expect(
      call(emailPlanNewPrice, world({ customer_email: null }), { plan_id: PLAN }),
    ).rejects.toThrow(PAY_LINK_NO_EMAIL);
    cfg.bank = true;
    await expect(call(emailPlanNewPrice, world(), { plan_id: PLAN })).rejects.toThrow(
      BANK_PENDING_OFFICE,
    );
    cfg.bank = false;
    // Already emailed since the correction.
    await expect(
      call(emailPlanNewPrice, world({ pay_link_sent_at: "2026-11-30T15:00:05Z" }), {
        plan_id: PLAN,
      }),
    ).rejects.toThrow(PRICE_ALREADY_TOLD);
    // A plan whose price no correction changed.
    await expect(
      call(emailPlanNewPrice, world({ size_changes: [] }), { plan_id: PLAN }),
    ).rejects.toThrow(PRICE_ALREADY_TOLD);
    expect(sent).toEqual([]);
  });
  it("an email that does not go leaves the state as it was, to press again", async () => {
    cfg.sendOk = false;
    const env = world();
    await expect(call(emailPlanNewPrice, env, { plan_id: PLAN })).rejects.toThrow(
      "The email did not go: the mail company said no",
    );
    expect(planRow(env)["pay_link_sent_at"]).toBe("2026-11-28T16:00:00.000+00:00");
    expect(planRow(env)["size_told_at"]).toBeNull();
  });
});

describe("the Save's own email leaves the same mark", () => {
  it("ticked on a check plan: until now that email left no record at all", async () => {
    const env = world({ pay_method: "check", pay_link_sent_at: null, size_changes: [] });
    await call(correctRoofCareSize, env, {
      plan_id: PLAN,
      sqft: 26000,
      shown_price: 470,
      email: true,
    });
    expect(sent).toHaveLength(1);
    expect(planRow(env)["size_told_at"]).toEqual(expect.any(String));
    expect(planRow(env)["pay_link_sent_at"]).toBeNull();
  });
  it("a plan year already paid is not marked: its email is about a difference, not a payment", async () => {
    const env = world({ status: "active", size_changes: [] });
    await emailSizeCorrected({ supabase: env.db, userId: ADMIN } as never, PLAN, {
      from_sqft: 20000,
      to_sqft: 26000,
      from_price: 410,
      to_price: 470,
      paid: true,
      owed: 60,
    });
    expect(sent).toHaveLength(1);
    expect(planRow(env)["size_told_at"]).toBeNull();
  });
});

describe("the plan's read carries it, so the plan says it until they are told", () => {
  const list = (env: Env) =>
    call<RoofCarePlan[]>(listRoofCarePlans, env, { site_ids: [SITE] }).then((r) => r[0]!);
  it("corrected after the link was emailed: not told", async () => {
    const plan = await list(world());
    expect(plan.size?.untold).toEqual({
      on: "2026-11-30",
      from_sqft: 20000,
      to_sqft: 26000,
      from_price: 410,
      to_price: 470,
      nth: 1,
    });
  });
  it("once the email went it is gone, for a card plan and for a check plan", async () => {
    const card = world();
    await call(emailPlanNewPrice, card, { plan_id: PLAN });
    expect((await list(card)).size?.untold).toBeNull();
    const check = world({ pay_method: "check", pay_link_sent_at: null });
    expect((await list(check)).size?.untold).not.toBeNull();
    await call(emailPlanNewPrice, check, { plan_id: PLAN });
    expect((await list(check)).size?.untold).toBeNull();
  });
  it("a plan nobody corrected, and a plan in force, have nothing to tell", async () => {
    expect((await list(world({ size_changes: [] }))).size?.untold).toBeNull();
    expect(
      (await list(world({ status: "active", starts_on: "2026-11-28", renews_on: "2027-11-28" })))
        .size?.untold,
    ).toBeNull();
  });
  it("a database from before the mark's column: no price is called not told", async () => {
    // The mark is read on its own. When that read fails, a check plan's button could never
    // clear, so nothing is offered at all.
    const env = world();
    const db = env.db as unknown as { from: (t: string) => { select: (c: string) => unknown } };
    const from = db.from.bind(db);
    db.from = (t: string) => {
      const table = from(t);
      if (t !== "roof_care_plans") return table;
      const select = table.select.bind(table);
      return {
        ...table,
        select: (c: string) =>
          c === "id, size_told_at"
            ? { in: async () => ({ data: null, error: { message: "column does not exist" } }) }
            : select(c),
      };
    };
    expect((await list(env)).size?.untold).toBeNull();
  });
});

describe("the screen", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  const box = read("src/components/roof-care/pay-link.tsx");
  it("the email box still starts unticked: the owner's word of Nov 30", () => {
    expect(card).toContain("const [emailIt, setEmailIt] = useState(false);");
  });
  it("the Save's words are a warning when the customer has not been told", () => {
    expect(card).toContain(
      "if (r.email_reason || invoiceMissing || owed < 0 || sizeSavedNotTold(r)) toast.warning(sizeSavedWords(r, !!to), { duration: 30_000 });",
    );
  });
  it("the line is on the plan's payment step, never folded, for a card plan and a check plan", () => {
    expect(card).toContain(
      "{office && plan.size?.untold && ( <PriceNotToldLine siteId={siteId} plan={plan} manager={manager} /> )}",
    );
    const step = card.slice(card.indexOf('key: "pay",'), card.indexOf('key: "start",'));
    expect(step).toContain("<PriceNotToldLine");
    expect(step).not.toContain("<details");
  });
  it("one button, a manager's or an admin's, and only with an address on the plan", () => {
    const line = card.slice(
      card.indexOf("function PriceNotToldLine("),
      card.indexOf("// ── Renew (owner, Nov 19)"),
    );
    expect(line).toContain("{manager && to && (");
    expect(line).toContain("{PRICE_TOLD_BUTTON}");
    expect(line.split("<Button").length - 1).toBe(1);
    expect(line).toContain("mutationFn: () => fn({ data: { plan_id: plan.id } }),");
    // Nothing about the price is sent from the screen: the server works it out.
    expect(line).not.toMatch(/to_price|from_price/);
    // The box reads itself again, so "Emailed to … on" is the new day at once.
    expect(line).toContain('qc.invalidateQueries({ queryKey: ["roof-care-pay-link", plan.id] })');
    expect(card.split("{PRICE_TOLD_BUTTON}").length - 1).toBe(1);
  });
  it("the Card payment link box is told, says so in amber, and gives way to the one button", () => {
    expect(card).toContain(
      "<PlanPayLinkBox planId={plan.id} priceChangedOn={plan.size?.untold?.on ?? null} />",
    );
    expect(box).toContain(
      "{payLinkSentWords(l, longDay, priceChangedOn) || payLinkPriceChangedWords(priceChangedOn, longDay)}",
    );
    expect(box).toContain('data-pay-link-sent="price-changed"');
    // Its own Email button would send the link at the new price with no explanation.
    const at = box.indexOf("{priceChangedOn ? (");
    expect(at).toBeGreaterThan(-1);
    expect(box.slice(at, box.indexOf("onClick={() => email.mutate()}"))).toContain(
      "{PAY_LINK_PRICE_CHANGED}",
    );
    // Copy is still there: the office may text the link.
    expect(box).toContain("onClick={() => void copy(l.url!)}");
  });
});

describe("the database", () => {
  const sql = read("supabase/migrations/20261130700000_care_request_bid_and_paid_guard.sql");
  it("one column, empty by default, safe to add twice, and nothing published reads it", () => {
    expect(sql).toContain(
      "alter table public.roof_care_plans add column if not exists size_told_at timestamptz;",
    );
    expect(sql).not.toMatch(/size_told_at timestamptz not null/);
  });
  it("it is written and read loose, on its own, so the link's stamp never depends on it", () => {
    const fns = read("src/lib/roof-care-pay-link.functions.ts");
    expect(fns).toContain(
      'if (link) await admin.from("roof_care_plans").update({ pay_link_sent_at: sentAt }).eq("id", plan.id);',
    );
    expect(fns).toContain("if (!settled) await markSizeTold(admin, plan.id, sentAt);");
    expect(read("src/integrations/supabase/types.ts")).not.toContain("size_told_at");
  });
});
