/**
 * A public Roof Care request becoming a plan: the server's side of the faults the audit of
 * Nov 30, 2026 found (the box and the database are in request-box-fix-nov30.test.ts).
 *
 *  1.   The sign-up window opened from a request went around the price question: it signed
 *       through the office's own door and tied the request in a second call.
 *  16.  One press worked the drive out twice, and a pick of a price was not checked against
 *       the number on the button.
 *  7.   A request whose plan was ended before it was ever paid could not be started again.
 *  14c. The box was not told where the request's plan is.
 *
 * The server functions are run against a stand-in database. None of these pass on the code
 * before. Names, addresses and amounts are made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
const drive = vi.fn<(...a: unknown[]) => Promise<unknown>>();
vi.mock("@/lib/roof-care.functions", () => ({
  officeOrigin: async () => ({ line: "1 Office Rd, London, KY", state: "KY" }),
  driveTo: (...a: unknown[]) => drive(...a),
}));

import {
  CARE_SIGNED_NOT_READ,
  CARE_START_NOT_A_PLAN,
  REQUEST_HAS_PLAN,
  REQUEST_OTHER_PROPERTY,
  REQUEST_SAY_WHO_FIRST,
  carePriceMovedWords,
  type CareSignUpPrefill,
} from "@/lib/public-requests";
import {
  getOpportunityRequest,
  publicCarePrefill,
  type OpportunityRequest,
} from "@/lib/public-requests.functions";
import { ROOF_CARE_TERMS_VERSION } from "@/lib/roof-care-plan";
import {
  signUpRoofCare,
  signUpRoofCareFromRequest,
  startPlanFromRequest,
  type StartedFromRequest,
} from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(p, "utf8"));

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TECH = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SITE = "11111111-1111-4111-8111-111111111111";
const SITE2 = "11111111-1111-4111-8111-222222222222";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const OLD_PLAN = "33333333-3333-4333-8333-444444444444";
const REQUEST = "77777777-7777-4777-8777-777777777777";
const OPP = "88888888-8888-4888-8888-888888888888";

const people = [
  { id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin", email: "a@x" },
  {
    id: TECH,
    role: "user",
    access: ["service"],
    technician: true,
    full_name: "Tom Tech",
    email: "t@x",
  },
];
const request = (over: Record<string, unknown> = {}) => ({
  id: REQUEST,
  reference: "R-4077",
  kind: "care",
  created_at: "2026-11-30T14:00:00Z",
  status: "matched",
  contact_name: "Pat Smith",
  company: "",
  phone: "6065550142",
  email: "pat@example.com",
  address: "200 S Main St",
  city: "London",
  state: "KY",
  zip: "40741",
  building_name: "",
  referred_by: "",
  plan: "care",
  sqft: 26000,
  size_range: null,
  sqft_source: "typed",
  // The price the page showed them is today's, unless a test says otherwise.
  shown_price: 210,
  quote: null,
  pay_method: "card",
  terms_version: ROOF_CARE_TERMS_VERSION,
  agreed_by: "Pat Smith",
  several_buildings: false,
  notes: "",
  services: [],
  details: "",
  handled_at: null,
  handled_by_name: null,
  dismiss_reason: null,
  account_id: ACCOUNT,
  site_id: SITE,
  opportunity_id: OPP,
  roof_care_plan_id: null,
  ...over,
});
const site = (over: Record<string, unknown> = {}) => ({
  id: SITE,
  account_id: ACCOUNT,
  name: "Plant 2",
  address1: "200 South Main Street",
  address2: null,
  city: "London",
  state: "KY",
  zip: "40741",
  lat: null,
  lng: null,
  map_roof_sqft: null,
  deleted_at: null,
  ...over,
});
const planRow = (over: Record<string, unknown> = {}) => ({
  id: PLAN,
  account_id: ACCOUNT,
  site_id: SITE,
  plan: "care",
  status: "awaiting_payment",
  pay_first: true,
  plan_number: 1077,
  first_visit: "window",
  signed_on: "2026-11-30",
  renews_on: "2027-11-30",
  roof_sqft: 26000,
  price: 210,
  agreed_by: "Pat Smith",
  pay_method: "card",
  size_unchecked: true,
  renewal_credit: 0,
  repair_allowance: 0,
  free_travel_calls: 0,
  notes: "",
  paid_on: null,
  ended_on: null,
  ...over,
});
/** Today's prices. A longer drive costs more, so a drive that changed changes the price. */
const priced = (a: Record<string, unknown>) => {
  const far = Number(a["p_hours"]) > 1 ? 50 : 0;
  return {
    ready: true,
    custom_quote: false,
    beyond_baseline: false,
    baseline_hours: 1,
    baseline_miles: 50,
    plans: [
      { plan: "watch", list: 100, travel: 10, price: 110 + far, visit1: 55, visit2: 55, trips: 2 },
      { plan: "care", list: 200, travel: 10, price: 210 + far, visit1: 105, visit2: 105, trips: 2 },
      {
        plan: "guard",
        list: 300,
        travel: 21,
        price: 321 + far,
        visit1: 161,
        visit2: 160,
        trips: 4,
      },
    ],
  };
};
type Rpcs = Record<string, (a: Record<string, unknown>) => unknown>;
/** A made-up database. The sign-up "saves" PLAN, which is added so it can be read back. */
const world = (
  o: {
    req?: ReturnType<typeof request>;
    sites?: ReturnType<typeof site>[];
    plans?: ReturnType<typeof planRow>[];
    opps?: Record<string, unknown>[];
    rpcs?: Rpcs;
    keep?: boolean;
  } = {},
) => {
  const plans: Record<string, unknown>[] = [...(o.plans ?? [])];
  return fakeSupabase(
    {
      profiles: people,
      crm_sites: o.sites ?? [site()],
      crm_opportunities: o.opps ?? [
        { id: OPP, account_id: ACCOUNT, site_id: SITE, deleted_at: null },
      ],
      public_requests: [o.req ?? request()],
      roof_care_plans: plans,
      roof_care_visits: [],
      roof_care_no_access: [],
      roof_care_card_payments: [],
      invoices: [],
      invoice_lines: [],
      service_jobs: [],
    },
    {
      rpcs: {
        roof_care_price: priced,
        roof_care_sign_up_from_request: (a) => {
          if (o.keep !== false) plans.push(planRow({ site_id: a["p_site"] }));
          return PLAN;
        },
        roof_care_sign_up_await_payment: (a) => {
          plans.push(planRow({ site_id: a["p_site"] }));
          return PLAN;
        },
        roof_care_set_email: () => null,
        public_request_handle: () => o.req ?? request(),
        roof_care_pay_notice_claim: () => [],
        ...o.rpcs,
      },
    },
  );
};
type Env = ReturnType<typeof world>;
const run = <T>(fn: unknown, env: Env, data: unknown, userId = ADMIN) =>
  (fn as (a: { data: unknown; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const start = (env: Env, data: unknown, userId = ADMIN) =>
  run<StartedFromRequest>(startPlanFromRequest, env, data, userId);
/** The sign-up window, opened from the request. */
const FORM = {
  site_id: SITE,
  plan: "care",
  sqft: 26000,
  first: "days",
  days: 30,
  pay_method: "check",
  pay_note: "check 4411",
  agreed_by: "Pat Smith",
  notes: "From the public Roof Care page, request R-4077.",
  email: "pat@example.com",
  terms_agreed: true,
  shown_price: 210,
  request_id: REQUEST,
};
const windowSign = (env: Env, over: Record<string, unknown> = {}, userId = ADMIN) =>
  run<StartedFromRequest>(signUpRoofCareFromRequest, env, { ...FORM, ...over }, userId);
const ASK = { request_id: REQUEST, site_id: SITE };
const SIGN_UPS = ["roof_care_sign_up_await_payment", "roof_care_sign_up_from_request"];
const signUps = (env: Env) => env.rpcCalls.filter((c) => SIGN_UPS.includes(c.fn));
const fns = (env: Env) => env.rpcCalls.map((c) => c.fn);

const NEAR = {
  hours: 1,
  miles: 50,
  source: "routed",
  note: "25 mi each way",
  placed_by: "building",
  place: null,
};
beforeEach(() => {
  drive.mockReset();
  drive.mockResolvedValue(NEAR);
});

// ── 1. The sign-up window opened from a request ─────────────────────────────────────────────

describe("1. the window opened from a request signs through the request's own door", () => {
  it("signed and tied in one step of the database, with everything the window asked", async () => {
    const env = world();
    const out = await windowSign(env);
    expect(out.tied).toBe(true);
    expect(out.plan?.id).toBe(PLAN);
    const signed = signUps(env);
    expect(signed.map((c) => c.fn)).toEqual(["roof_care_sign_up_from_request"]);
    expect(signed[0]!.args).toMatchObject({
      p_request: REQUEST,
      p_site: SITE,
      p_plan: "care",
      p_sqft: 26000,
      // The first inspection is the window's to choose, and is kept.
      p_first: "days",
      p_days: 30,
      p_pay_method: "check",
      p_pay_note: "check 4411",
      p_shown_price: 210,
    });
    // No second call that could fail and leave a plan the request does not know of.
    expect(fns(env)).not.toContain("public_request_handle");
  });
  it("the page showed them another price: both are answered and nothing is signed", async () => {
    const env = world({ req: request({ shown_price: 205 }) });
    expect(await windowSign(env)).toEqual({
      plan: null,
      tied: false,
      price: { shown: 205, today: 210 },
    });
    expect(signUps(env)).toEqual([]);
  });
  it("with the pick the plan is signed, and the pick goes to the database", async () => {
    for (const pick of ["shown", "today"] as const) {
      const env = world({ req: request({ shown_price: 205 }) });
      const out = await windowSign(env, {
        price_choice: pick,
        price_seen: { shown: 205, today: 210 },
      });
      expect(out.tied, pick).toBe(true);
      const [call] = signUps(env);
      expect(call!.fn, pick).toBe("roof_care_sign_up_from_request");
      // The window's own price is still today's; the pick says which one the plan starts at.
      expect(call!.args, pick).toMatchObject({ p_price_choice: pick, p_shown_price: 210 });
    }
  });
  it("another size or another plan typed in the window is a price the office chose: not asked", async () => {
    const size = world({ req: request({ shown_price: 205 }) });
    expect((await windowSign(size, { sqft: 31000 })).tied).toBe(true);
    expect(signUps(size)[0]!.args).toMatchObject({ p_request: REQUEST, p_sqft: 31000 });
    expect(signUps(size)[0]!.args).not.toHaveProperty("p_price_choice");
    const plan = world({ req: request({ shown_price: 205 }) });
    expect((await windowSign(plan, { plan: "guard", shown_price: 321 })).tied).toBe(true);
    expect(signUps(plan)[0]!.args).not.toHaveProperty("p_price_choice");
  });
  it("a request with a size range only, which is what opens the window, is signed there", async () => {
    const env = world({
      req: request({ sqft: null, sqft_source: "range", size_range: "10000-25000" }),
    });
    const out = await windowSign(env, { sqft: 18000 });
    expect(out.tied).toBe(true);
    expect(signUps(env)[0]!.args).toMatchObject({ p_request: REQUEST, p_sqft: 18000 });
  });
  it("the window's own check stays: the price on the screen is today's, or nothing is saved", async () => {
    const env = world();
    await expect(windowSign(env, { shown_price: 199 })).rejects.toThrow(/price changed/i);
    expect(signUps(env)).toEqual([]);
  });
  it("a manager's tick that the typed size is right reaches the database; without it nothing is asked of it", async () => {
    const mapped = [site({ map_roof_sqft: 40000 })];
    const ticked = world({ sites: mapped });
    expect((await windowSign(ticked, { size_ok: true })).tied).toBe(true);
    expect(signUps(ticked)[0]!.args).toMatchObject({ p_request: REQUEST, p_size_ok: true });
    const plain = world({ sites: mapped });
    await expect(windowSign(plain)).rejects.toThrow(/more than 20% smaller/);
    expect(signUps(plain)).toEqual([]);
    // No tick, no setting: the Start button's call is as it was.
    const usual = world();
    await windowSign(usual);
    expect(signUps(usual)[0]!.args).not.toHaveProperty("p_size_ok");
  });
  it("the request is read as it stands: refused in the box's own words, with nothing signed", async () => {
    for (const [o, why] of [
      [
        { req: request({ site_id: SITE2 }), sites: [site(), site({ id: SITE2 })] },
        REQUEST_OTHER_PROPERTY,
      ],
      [{ req: request({ status: "new", account_id: null, site_id: null }) }, REQUEST_SAY_WHO_FIRST],
      [
        { req: request({ roof_care_plan_id: OLD_PLAN }), plans: [planRow({ id: OLD_PLAN })] },
        REQUEST_HAS_PLAN,
      ],
      [{ req: request({ status: "dismissed" }) }, CARE_START_NOT_A_PLAN],
      [{ req: request({ kind: "service", plan: null }) }, CARE_START_NOT_A_PLAN],
    ] as const) {
      const env = world(o as Parameters<typeof world>[0]);
      await expect(windowSign(env), why).rejects.toThrow(why);
      expect(signUps(env), why).toEqual([]);
    }
  });
  it("is the office's: a technician is refused", async () => {
    const env = world();
    await expect(windowSign(env, {}, TECH)).rejects.toThrow();
    expect(signUps(env)).toEqual([]);
  });
  it("the database is the judge: its own refusal for two prices is answered as the question", async () => {
    const env = world({
      rpcs: {
        roof_care_sign_up_from_request: () => {
          throw new Error(
            "The page showed them $205 a year, and today's price at this property is $215 a year. Choose which price the plan starts at.",
          );
        },
      },
    });
    expect(await windowSign(env)).toEqual({
      plan: null,
      tied: false,
      price: { shown: 205, today: 215 },
    });
  });
  it("a plan that is signed and cannot be read back is said as that", async () => {
    const env = world({ keep: false });
    expect(await windowSign(env)).toEqual({ plan: null, tied: true, unread: true });
    expect(signUps(env).map((c) => c.args["p_request"])).toEqual([REQUEST]);
  });
  it("the window opened with no request is exactly as it was", async () => {
    const env = world();
    const { request_id: _none, ...form } = FORM;
    void _none;
    const made = await run<{ id: string }>(signUpRoofCare, env, form);
    expect(made.id).toBe(PLAN);
    expect(signUps(env).map((c) => c.fn)).toEqual(["roof_care_sign_up_await_payment"]);
    expect(signUps(env)[0]!.args).not.toHaveProperty("p_request");
    expect(read("src/lib/roof-care-plan.functions.ts")).toContain(
      ".handler(({ data, context }): Promise<RoofCarePlan> => signUpPlan(context, data));",
    );
  });

  describe("the window itself", () => {
    const card = read("src/components/roof-care/plan-card.tsx");
    it("opened from a request it calls the request's door, and the second call is gone", () => {
      expect(card).toContain("const signRequestFn = useServerFn(signUpRoofCareFromRequest);");
      expect(card).toContain(
        "const out = await signRequestFn({ data: { ...form, request_id: prefill.request_id, ...(pick ? { price_choice: pick.choice, price_seen: pick.seen } : {}), }, });",
      );
      expect(card).toContain("} else made = await signFn({ data: form });");
      expect(card).not.toContain("handlePublicRequest");
      expect(card).not.toContain("handleFn");
      // Its warning could only follow that second call.
      expect(card).not.toContain("could not be tied to it");
    });
    it("two prices: both are shown with the box's own two choices, and the plain button waits", () => {
      expect(card).toContain("data-sign-prices");
      expect(card).toContain("{carePriceAskWords(asked.ask)}");
      expect(card).toContain("{carePriceShownButton(asked.ask)}");
      expect(card).toContain("{carePriceTodayButton(asked.ask)}");
      expect(card).toContain("{CARE_PRICE_CHOICE_NOTE}");
      expect(card).toContain('sign.mutateAsync({ choice: "shown", seen: asked.ask })');
      expect(card).toContain('sign.mutateAsync({ choice: "today", seen: asked.ask })');
      expect(card).toContain("disabled={!ready || sign.isPending || !!asked}");
    });
    it("the question stands only for the plan and the size it was asked for", () => {
      expect(card).toContain(
        "priceAsk && ready && priceAsk.plan === plan && priceAsk.size === size ? priceAsk : null;",
      );
    });
    it("a plan signed and not read back is still said as that, never as a failure", () => {
      expect(card).toContain("if (!out.plan) throw new Error(CARE_SIGNED_NOT_READ);");
      expect(card).toContain("if (message.includes(CARE_SIGNED_NOT_READ)) {");
      expect(CARE_SIGNED_NOT_READ).toBe(
        "The plan is signed. The page could not read it back: reload.",
      );
    });
  });
});

// ── 16. One drive for one press, and the pick against the button ────────────────────────────

describe("16. one press works the drive out once", () => {
  it("Start the plan: one lookup, and the sign-up is handed the same drive", async () => {
    const env = world();
    await start(env, ASK);
    expect(drive).toHaveBeenCalledTimes(1);
    expect(signUps(env)[0]!.args).toMatchObject({ p_hours: 1, p_miles: 50, p_shown_price: 210 });
  });
  it("a lookup that would answer differently a second time cannot change the price of the press", async () => {
    // The first answer is the road route; a second would be the straight-line fallback.
    drive.mockReset();
    drive.mockResolvedValueOnce(NEAR);
    drive.mockResolvedValue({ ...NEAR, hours: 2, miles: 110, source: "estimated" });
    const env = world();
    const out = await start(env, ASK);
    expect(out.tied).toBe(true);
    expect(signUps(env)[0]!.args).toMatchObject({
      p_hours: 1,
      p_miles: 50,
      p_estimated: false,
      p_shown_price: 210,
    });
    // Every price question of the press was asked for the one drive.
    const asked = env.rpcCalls.filter((c) => c.fn === "roof_care_price").map((c) => c.args);
    expect(asked.length).toBeGreaterThan(0);
    for (const a of asked) expect(a).toMatchObject({ p_hours: 1, p_miles: 50 });
  });
  it("the sign-up window from a request: one lookup too", async () => {
    const env = world();
    await windowSign(env);
    expect(drive).toHaveBeenCalledTimes(1);
  });
});

describe("16. the pick is checked against the number on the button", () => {
  const differ = () => world({ req: request({ shown_price: 205 }) });
  it("the numbers the box showed are still right: signed", async () => {
    const env = differ();
    const out = await start(env, {
      ...ASK,
      price_choice: "today",
      price_seen: { shown: 205, today: 210 },
    });
    expect(out.tied).toBe(true);
    expect(signUps(env)[0]!.args).toMatchObject({ p_price_choice: "today", p_shown_price: 210 });
  });
  it("today's price is no longer the one on the button: nothing is signed, and the box is given the new numbers", async () => {
    const env = differ();
    const out = await start(env, {
      ...ASK,
      price_choice: "today",
      price_seen: { shown: 205, today: 199 },
    });
    expect(out).toEqual({
      plan: null,
      tied: false,
      price: { shown: 205, today: 210 },
      price_changed: carePriceMovedWords({ shown: 205, today: 210 }, 210),
    });
    expect(out.price_changed).toBe(
      "The prices changed while you were choosing, so nothing was started. The page showed them $205 a year and today's price is now $210 a year. Choose again.",
    );
    expect(signUps(env)).toEqual([]);
  });
  it("the price they were shown is still the number on its button, whatever today's did: signed", async () => {
    const env = differ();
    const out = await start(env, {
      ...ASK,
      price_choice: "shown",
      price_seen: { shown: 205, today: 199 },
    });
    expect(out.tied).toBe(true);
    expect(signUps(env)[0]!.args).toMatchObject({ p_price_choice: "shown" });
  });
  it("the two prices are the same again and today's button said another number: nothing is signed", async () => {
    const env = world();
    const out = await start(env, {
      ...ASK,
      price_choice: "today",
      price_seen: { shown: 210, today: 222 },
    });
    expect(out).toEqual({
      plan: null,
      tied: false,
      price_changed: carePriceMovedWords(null, 210),
    });
    expect(signUps(env)).toEqual([]);
  });
  it("the server takes two plain numbers with the pick, for the box and for the window", () => {
    const src = read("src/lib/roof-care-plan.functions.ts");
    expect(src).toContain(
      "const priceSeenInput = z.object({ shown: z.number().finite().positive(), today: z.number().finite().positive(), });",
    );
    expect(src.split("price_seen: priceSeenInput.optional(),")).toHaveLength(3);
  });
});

// ── 7. A plan that was ended before it was ever paid ────────────────────────────────────────

describe("7. a request whose plan was ended before it was paid", () => {
  const ended = (over: Record<string, unknown> = {}) =>
    planRow({ id: OLD_PLAN, status: "ended", ended_on: "2026-11-30", paid_on: null, ...over });
  it("the box is told it was never paid, and is given the property again to compare addresses", async () => {
    const env = world({ req: request({ roof_care_plan_id: OLD_PLAN }), plans: [ended()] });
    const out = await run<OpportunityRequest>(getOpportunityRequest, env, { opportunity_id: OPP });
    expect(out).toMatchObject({
      plan_status: "ended",
      plan_paid: false,
      plan_ended_on: "2026-11-30",
    });
    expect(out.site).toMatchObject({ id: SITE, same_address: true });
  });
  it("a plan that was paid and later ended gives the box no property to start at", async () => {
    const env = world({
      req: request({ roof_care_plan_id: OLD_PLAN }),
      plans: [ended({ paid_on: "2026-11-20" })],
    });
    const out = await run<OpportunityRequest>(getOpportunityRequest, env, { opportunity_id: OPP });
    expect(out).toMatchObject({ plan_status: "ended", plan_paid: true });
    expect(out.site).toBeNull();
  });
  it("is started again where it was, with the price asked afresh", async () => {
    const env = world({
      req: request({ roof_care_plan_id: OLD_PLAN, shown_price: 205 }),
      plans: [ended()],
    });
    expect(await start(env, ASK)).toEqual({
      plan: null,
      tied: false,
      price: { shown: 205, today: 210 },
    });
    const again = world({ req: request({ roof_care_plan_id: OLD_PLAN }), plans: [ended()] });
    const out = await start(again, ASK);
    expect(out.plan?.id).toBe(PLAN);
    expect(signUps(again).map((c) => c.args["p_request"])).toEqual([REQUEST]);
  });

  /** The opportunity was put on another property of the customer while the old plan stood. */
  const moved = (plan: ReturnType<typeof planRow>, handled: Record<string, unknown>[] = []) =>
    world({
      req: request({ roof_care_plan_id: OLD_PLAN }),
      plans: [plan],
      sites: [site(), site({ id: SITE2, name: "Plant 3" })],
      opps: [{ id: OPP, account_id: ACCOUNT, site_id: SITE2, deleted_at: null }],
      rpcs: {
        public_request_handle: (a) => {
          handled.push(a);
          return request({ roof_care_plan_id: OLD_PLAN, site_id: a["p_site"] });
        },
      },
    });
  it("is started again at the property its opportunity is on now: the request moves there first", async () => {
    const handled: Record<string, unknown>[] = [];
    const env = moved(ended(), handled);
    const out = await start(env, { request_id: REQUEST, site_id: SITE2 });
    expect(out.plan?.id).toBe(PLAN);
    expect(handled).toEqual([
      { p_id: REQUEST, p_status: "matched", p_account: ACCOUNT, p_site: SITE2 },
    ]);
    expect(signUps(env)[0]!.args).toMatchObject({ p_request: REQUEST, p_site: SITE2 });
    // Moved before anything is signed.
    expect(fns(env).indexOf("public_request_handle")).toBeLessThan(
      fns(env).indexOf("roof_care_sign_up_from_request"),
    );
  });
  it("a plan that was paid and ended does not move: refused as before, and nothing is asked of the request", async () => {
    const handled: Record<string, unknown>[] = [];
    const env = moved(ended({ paid_on: "2026-11-20" }), handled);
    await expect(start(env, { request_id: REQUEST, site_id: SITE2 })).rejects.toThrow(
      REQUEST_OTHER_PROPERTY,
    );
    expect(handled).toEqual([]);
    expect(signUps(env)).toEqual([]);
  });
  it("only to the property the opportunity is on, never to another one that is asked for", async () => {
    const handled: Record<string, unknown>[] = [];
    const env = world({
      req: request({ roof_care_plan_id: OLD_PLAN }),
      plans: [ended()],
      sites: [site(), site({ id: SITE2 })],
      rpcs: {
        public_request_handle: (a) => {
          handled.push(a);
          return request();
        },
      },
    });
    // The opportunity is still on the first property.
    await expect(start(env, { request_id: REQUEST, site_id: SITE2 })).rejects.toThrow(
      REQUEST_OTHER_PROPERTY,
    );
    expect(handled).toEqual([]);
  });
  it("the sign-up window opens filled in at that property too, and signs there", async () => {
    const handled: Record<string, unknown>[] = [];
    const env = moved(ended(), handled);
    const prefill = await run<CareSignUpPrefill | null>(publicCarePrefill, env, {
      id: REQUEST,
      site_id: SITE2,
    });
    expect(prefill).toMatchObject({ request_id: REQUEST, plan: "care", sqft: 26000 });
    const out = await windowSign(env, { site_id: SITE2 });
    expect(out.tied).toBe(true);
    expect(signUps(env)[0]!.args).toMatchObject({ p_request: REQUEST, p_site: SITE2 });
    // A plan that was paid: the window is given nothing at another property, as before.
    const paid = moved(ended({ paid_on: "2026-11-20" }));
    expect(
      await run<CareSignUpPrefill | null>(publicCarePrefill, paid, { id: REQUEST, site_id: SITE2 }),
    ).toBeNull();
  });
});

// ── 14c. Where the plan is ──────────────────────────────────────────────────────────────────

describe("14c. the box is told the plan's own property", () => {
  it("by name and address, whatever property the request or its opportunity is on", async () => {
    const env = world({
      req: request({ roof_care_plan_id: PLAN }),
      plans: [planRow({ site_id: SITE2 })],
      sites: [site(), site({ id: SITE2, name: "Plant 3", address1: "9 Quarry Rd" })],
    });
    const out = await run<OpportunityRequest>(getOpportunityRequest, env, { opportunity_id: OPP });
    expect(out.plan_status).toBe("awaiting_payment");
    expect(out.plan_site).toEqual({
      id: SITE2,
      name: "Plant 3",
      address: "9 Quarry Rd, London, KY 40741",
    });
  });
  it("a request with no plan has none", async () => {
    const env = world();
    const out = await run<OpportunityRequest>(getOpportunityRequest, env, { opportunity_id: OPP });
    expect(out.plan_site ?? null).toBeNull();
  });
});
