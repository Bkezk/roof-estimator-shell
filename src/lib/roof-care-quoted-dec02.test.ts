/**
 * A Roof Care plan signed at a quoted price (owner, Dec 2, 2026: "10. go"; what he was told and
 * approved: "Today the sign-up says 'This roof gets a custom quote' and stops. With the fix, a
 * manager or an admin sees one more box under that line, 'Quoted price for the year'. The rest
 * of the sign-up carries on as usual, and the plan is signed at that price with the manager's
 * name kept beside it. Everyone else reads 'A manager signs this plan at a quoted price.'").
 *
 * Until that day a roof over the custom quote size could not be recorded as a plan at all: the
 * sign-up showed no plans and stopped, and the database refused.
 *
 * Four parts: the box's rule and the words (roof-care-quoted.ts), the server against a stand-in
 * database, the database file (one piece of the sign-up patched in place, and new functions:
 * nothing that exists is replaced), and a reading of the sign-up window. None of it passes on
 * the code before: the rule file, the server's door and the file did not exist.
 *
 * Every name, address and number below is made up.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  hasServiceRole: () => false,
  notify: vi.fn(async () => 0),
  sendEmail: vi.fn(async () => ({ ok: true })),
  emailConfigured: () => false,
  appUrl: () => "",
}));

import { signUpMissing } from "@/lib/roof-care-benefits";
import { ROOF_CARE_TERMS_VERSION, sizeCorrectHeld } from "@/lib/roof-care-plan";
import {
  correctRoofCareSize,
  listRoofCarePlans,
  plansQuoted,
  renewRoofCarePlan,
  roofCareRenewalOffer,
  roofCareSizeOffer,
  signUpRoofCare,
  signUpRoofCareFromRequest,
} from "@/lib/roof-care-plan.functions";
import {
  customQuoteLine,
  QUOTED_BAD,
  QUOTED_LABEL,
  QUOTED_MANAGERS,
  QUOTED_MAX,
  QUOTED_NOT_CUSTOM,
  QUOTED_OTHERS,
  quotedOffers,
  quotedPriceOk,
  quotedPriceWords,
  readQuoted,
  readQuotedBox,
  RENEW_QUOTED,
  SIZE_QUOTED,
} from "@/lib/roof-care-quoted";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(p, "utf8"));

// ── The box and the words ───────────────────────────────────────────────────────────────────

describe("the words, as the owner was told them", () => {
  it("the box's label, and what everyone else reads", () => {
    expect(QUOTED_LABEL).toBe("Quoted price for the year");
    expect(QUOTED_OTHERS).toBe("A manager signs this plan at a quoted price.");
  });
  it("the line under the roof size: a manager gets the box, everyone else is told who signs it", () => {
    expect(customQuoteLine(75_000, true)).toBe("A roof over 75,000 sq ft gets a custom quote.");
    expect(customQuoteLine(75_000, false)).toBe(
      "A roof over 75,000 sq ft gets a custom quote. A manager signs this plan at a quoted price.",
    );
    // Nobody is told to call the office any more.
    for (const boss of [true, false])
      expect(customQuoteLine(75_000, boss).toLowerCase()).not.toContain("call the office");
  });
  it("beside who signed it up: the price and who quoted it", () => {
    expect(
      quotedPriceWords({
        quoted: { price: 4800, by_name: "Mo Manager", at: "2026-12-02T15:00:00Z" },
      }),
    ).toBe("Signed at a quoted price of $4,800 by Mo Manager.");
    expect(quotedPriceWords({ quoted: { price: 4800, by_name: "", at: "" } })).toBe(
      "Signed at a quoted price of $4,800.",
    );
    expect(quotedPriceWords({ quoted: null })).toBe("");
    expect(quotedPriceWords({})).toBe("");
  });
});

describe("the quoted price box", () => {
  it("starts blank, and a blank box is not a problem", () => {
    expect(readQuotedBox("")).toEqual({ price: null, problem: null });
    expect(readQuotedBox("   ")).toEqual({ price: null, problem: null });
  });
  it("whole dollars, typed plainly or with a dollar sign and commas", () => {
    expect(readQuotedBox("4800")).toEqual({ price: 4800, problem: null });
    expect(readQuotedBox("$4,800")).toEqual({ price: 4800, problem: null });
    expect(readQuotedBox(" 4 800 ")).toEqual({ price: 4800, problem: null });
  });
  it("0, a negative, cents and nonsense are refused in one plain line", () => {
    const refused = { price: null, problem: `${QUOTED_BAD}.` };
    for (const t of ["0", "-500", "4800.50", "12.5", "abc", "4800 a year", "1e5", "∞"])
      expect(readQuotedBox(t), t).toEqual(refused);
    expect(readQuotedBox(String(QUOTED_MAX + 1))).toEqual(refused);
    expect(QUOTED_BAD).toBe(
      "Type the quoted price for the year in whole dollars: a number above 0",
    );
  });
  it("the same rule is the server's", () => {
    expect(quotedPriceOk(4800)).toBe(true);
    expect(quotedPriceOk(QUOTED_MAX)).toBe(true);
    for (const n of [0, -1, 12.5, NaN, Infinity, QUOTED_MAX + 1, "4800", null, undefined])
      expect(quotedPriceOk(n), String(n)).toBe(false);
  });
  it("the three plans then show the quoted price, and one is picked as usual", () => {
    expect(quotedOffers(4801)).toEqual([
      { plan: "watch", name: "Roof Watch", price: 4801, visit1: 2401, visit2: 2400 },
      { plan: "care", name: "Roof Care", price: 4801, visit1: 2401, visit2: 2400 },
      { plan: "guard", name: "Roof Guard", price: 4801, visit1: 2401, visit2: 2400 },
    ]);
  });
  it("what is still needed says the quoted price, not the roof size", () => {
    const base = {
      priced: false,
      stale: false,
      plan: true,
      first: true,
      daysBad: false,
      pay: true,
      name: true,
      emailBad: false,
      agreed: true,
    };
    expect(signUpMissing({ ...base, quote: true })).toEqual(["the quoted price for the year"]);
    expect(signUpMissing(base)).toEqual(["the roof size, then Show my price"]);
    expect(signUpMissing({ ...base, priced: true, quote: true })).toEqual([]);
  });
});

describe("what the plan keeps of its quote", () => {
  it("is read strictly", () => {
    expect(
      readQuoted({ price: 4800, by: "x", by_name: " Mo Manager ", at: "2026-12-02T15:00:00Z" }),
    ).toEqual({ price: 4800, by_name: "Mo Manager", at: "2026-12-02T15:00:00Z" });
    expect(readQuoted({ price: "4800" })).toEqual({ price: 4800, by_name: "", at: "" });
    for (const v of [null, undefined, "4800", 4800, [], {}, { price: 0 }, { price: "abc" }])
      expect(readQuoted(v), JSON.stringify(v)).toBeNull();
  });
});

// ── The server ──────────────────────────────────────────────────────────────────────────────

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MANAGER = "aaaaaaaa-aaaa-4aaa-8aaa-bbbbbbbbbbbb";
const OFFICE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TECH = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SITE = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const REQUEST = "77777777-7777-4777-8777-777777777777";
const OPP = "88888888-8888-4888-8888-888888888888";
const OVER = 75_000;

const people = [
  { id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin", email: "a@x" },
  {
    id: MANAGER,
    role: "manager",
    access: [],
    technician: false,
    full_name: "Mo Manager",
    email: "m@x",
  },
  {
    id: OFFICE,
    role: "user",
    access: ["customers", "service", "invoices"],
    technician: false,
    full_name: "Olive Office",
    email: "o@x",
  },
  {
    id: TECH,
    role: "user",
    access: ["service"],
    technician: true,
    full_name: "Tom Tech",
    email: "t@x",
  },
];
const site = {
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
};
const planRow = (over: Record<string, unknown> = {}) => ({
  id: PLAN,
  account_id: ACCOUNT,
  site_id: SITE,
  plan: "guard",
  status: "awaiting_payment",
  pay_first: true,
  plan_number: 1077,
  first_visit: "window",
  signed_on: "2026-12-02",
  renews_on: "2027-12-02",
  roof_sqft: 90_000,
  price: 4800,
  agreed_by: "Pat Smith",
  pay_method: "check",
  size_unchecked: true,
  renewal_credit: 0,
  repair_allowance: 0,
  free_travel_calls: 0,
  notes: "",
  paid_on: null,
  ended_on: null,
  quoted_price: {
    price: 4800,
    by: MANAGER,
    by_name: "Mo Manager",
    at: "2026-12-02T15:00:00Z",
  },
  ...over,
});
/** The price list: a custom quote over 75,000 sq ft, a price of its own under it. */
const priced = (a: Record<string, unknown>) =>
  Number(a["p_sqft"]) > OVER
    ? { ready: true, custom_quote: true, custom_quote_over_sqft: OVER, plans: [] }
    : {
        ready: true,
        custom_quote: false,
        beyond_baseline: false,
        baseline_hours: 1,
        baseline_miles: 50,
        plans: [
          { plan: "watch", list: 100, travel: 10, price: 110, visit1: 55, visit2: 55, trips: 2 },
          { plan: "care", list: 200, travel: 10, price: 210, visit1: 105, visit2: 105, trips: 2 },
          { plan: "guard", list: 300, travel: 21, price: 321, visit1: 161, visit2: 160, trips: 4 },
        ],
      };
const request = {
  id: REQUEST,
  reference: "R-4077",
  kind: "care",
  created_at: "2026-12-02T14:00:00Z",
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
  plan: "guard",
  sqft: 26000,
  size_range: null,
  sqft_source: "typed",
  shown_price: 321,
  quote: null,
  pay_method: "check",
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
};
const world = (o: { plans?: Record<string, unknown>[] } = {}) => {
  const plans: Record<string, unknown>[] = [...(o.plans ?? [])];
  const sign = (a: Record<string, unknown>) => {
    plans.push(
      planRow({
        site_id: a["p_site"],
        plan: a["p_plan"],
        price: a["p_quoted"] ?? 321,
        quoted_price: a["p_quoted"]
          ? { price: a["p_quoted"], by: MANAGER, by_name: "Mo Manager", at: "2026-12-02T15:00:00Z" }
          : null,
      }),
    );
    return PLAN;
  };
  return fakeSupabase(
    {
      profiles: people,
      crm_sites: [site],
      crm_opportunities: [{ id: OPP, account_id: ACCOUNT, site_id: SITE, deleted_at: null }],
      public_requests: [request],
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
        roof_care_sign_up_quoted: sign,
        roof_care_sign_up_quoted_from_request: sign,
        roof_care_sign_up_await_payment: sign,
        roof_care_sign_up_from_request: sign,
        roof_care_set_email: () => null,
        roof_care_pay_notice_claim: () => [],
        roof_care_size_offer: () => ({}),
        roof_care_correct_size: () => ({}),
        roof_care_renewal_offer: () => ({}),
        roof_care_renew: () => PLAN,
      },
    },
  );
};
type Env = ReturnType<typeof world>;
const run = <T>(fn: unknown, env: Env, data: unknown, userId: string) =>
  (fn as (a: { data: unknown; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const called = (env: Env, fn: string) => env.rpcCalls.filter((c) => c.fn === fn);
const SIGN_UPS = [
  "roof_care_sign_up_quoted",
  "roof_care_sign_up_quoted_from_request",
  "roof_care_sign_up_await_payment",
  "roof_care_sign_up_from_request",
];
const signUps = (env: Env) => env.rpcCalls.filter((c) => SIGN_UPS.includes(c.fn));
const FORM = {
  site_id: SITE,
  plan: "guard",
  sqft: 90_000,
  first: "window",
  pay_method: "check",
  pay_note: "",
  agreed_by: "Pat Smith",
  notes: "",
  email: "",
  terms_agreed: true,
  // The price on the screen is the quoted one.
  shown_price: 4800,
  quoted_price: 4800,
};

beforeEach(() => {
  drive.mockReset();
  drive.mockResolvedValue({
    hours: 1,
    miles: 50,
    source: "estimated",
    note: "25 mi each way",
    placed_by: "building",
    place: null,
  });
});

describe("the sign-up at a quoted price", () => {
  it("a manager, a roof the price list calls a custom quote: signed through the quoted door", async () => {
    const env = world();
    const made = await run<{ id: string; price: number }>(signUpRoofCare, env, FORM, MANAGER);
    expect(made.id).toBe(PLAN);
    expect(made.price).toBe(4800);
    expect(signUps(env).map((c) => c.fn)).toEqual(["roof_care_sign_up_quoted"]);
    const args = signUps(env)[0]!.args;
    expect(args).toMatchObject({
      p_site: SITE,
      p_plan: "guard",
      p_sqft: 90_000,
      p_first: "window",
      p_pay_method: "check",
      p_agreed_by: "Pat Smith",
      p_terms: ROOF_CARE_TERMS_VERSION,
      p_size_ok: false,
      p_quoted: 4800,
      // The drive has no part in a quoted price: it is no estimate.
      p_estimated: false,
    });
    // No price of the price list's is sent: there is none to compare with.
    expect(args).not.toHaveProperty("p_shown_price");
  });
  it("an admin too", async () => {
    const env = world();
    await run(signUpRoofCare, env, FORM, ADMIN);
    expect(signUps(env).map((c) => c.fn)).toEqual(["roof_care_sign_up_quoted"]);
  });
  it("anyone else is refused before the database is asked to sign", async () => {
    for (const who of [OFFICE, TECH]) {
      const env = world();
      await expect(run(signUpRoofCare, env, FORM, who)).rejects.toThrow(QUOTED_MANAGERS);
      expect(signUps(env)).toEqual([]);
    }
  });
  it("a roof with a price of its own is never signed at a typed one", async () => {
    const env = world();
    await expect(run(signUpRoofCare, env, { ...FORM, sqft: 26_000 }, MANAGER)).rejects.toThrow(
      QUOTED_NOT_CUSTOM,
    );
    expect(signUps(env)).toEqual([]);
  });
  it("0, cents and a negative never reach the database", async () => {
    for (const bad of [0, 12.5, -4800, QUOTED_MAX + 1]) {
      const env = world();
      // The form is refused as it is read, before the handler runs.
      await expect(
        (async () => run(signUpRoofCare, env, { ...FORM, quoted_price: bad }, MANAGER))(),
      ).rejects.toThrow(QUOTED_BAD);
      expect(signUps(env)).toEqual([]);
    }
  });
  it("the window opened from a public request signs and ties through the quoted door for requests", async () => {
    const env = world();
    const out = await run<{ tied: boolean; plan: { id: string } | null }>(
      signUpRoofCareFromRequest,
      env,
      { ...FORM, request_id: REQUEST },
      MANAGER,
    );
    expect(out.tied).toBe(true);
    expect(out.plan?.id).toBe(PLAN);
    expect(signUps(env).map((c) => c.fn)).toEqual(["roof_care_sign_up_quoted_from_request"]);
    expect(signUps(env)[0]!.args).toMatchObject({ p_request: REQUEST, p_quoted: 4800 });
    expect(signUps(env)[0]!.args).not.toHaveProperty("p_shown_price");
    expect(signUps(env)[0]!.args).not.toHaveProperty("p_price_choice");
  });
  it("with no quoted price the sign-up goes through its usual door, as before", async () => {
    const env = world();
    const { quoted_price: _none, ...plain } = FORM;
    void _none;
    await run(signUpRoofCare, env, { ...plain, sqft: 26_000, shown_price: 321 }, OFFICE);
    expect(signUps(env).map((c) => c.fn)).toEqual(["roof_care_sign_up_await_payment"]);
    expect(signUps(env)[0]!.args).toMatchObject({ p_shown_price: 321 });
    expect(signUps(env)[0]!.args).not.toHaveProperty("p_quoted");
  });
});

describe("the plan says it was quoted, and by whom", () => {
  it("to those who see invoices", async () => {
    const env = world({ plans: [planRow()] });
    const [plan] = await run<{ quoted: unknown }[]>(
      listRoofCarePlans,
      env,
      { site_ids: [SITE] },
      MANAGER,
    );
    expect(plan!.quoted).toEqual({
      price: 4800,
      by_name: "Mo Manager",
      at: "2026-12-02T15:00:00Z",
    });
  });
  it("a plan from the price list has none", async () => {
    const env = world({ plans: [planRow({ quoted_price: null })] });
    const [plan] = await run<{ quoted: unknown }[]>(
      listRoofCarePlans,
      env,
      { site_ids: [SITE] },
      MANAGER,
    );
    expect(plan!.quoted).toBeNull();
  });
  it("a database from before the column is read as: cannot tell", async () => {
    const broken = {
      from: () => ({
        select: () => ({ in: async () => ({ data: null, error: { message: "no such column" } }) }),
      }),
    };
    expect(await plansQuoted(broken, [PLAN])).toBeNull();
    expect((await plansQuoted(broken, []))?.size).toBe(0);
  });
});

describe("a quoted price is never replaced by the price list afterwards", () => {
  it("Correct the roof size is refused, with what to do, before the database is asked", async () => {
    expect(SIZE_QUOTED).toBe(
      "This plan was signed at a quoted price. End it and sign it again at the new price.",
    );
    const env = world({ plans: [planRow()] });
    await expect(
      run(roofCareSizeOffer, env, { plan_id: PLAN, sqft: 95_000 }, MANAGER),
    ).rejects.toThrow(SIZE_QUOTED);
    await expect(
      run(correctRoofCareSize, env, { plan_id: PLAN, sqft: 95_000, shown_price: 5000 }, MANAGER),
    ).rejects.toThrow(SIZE_QUOTED);
    expect(called(env, "roof_care_size_offer")).toEqual([]);
    expect(called(env, "roof_care_correct_size")).toEqual([]);
  });
  it("the window says so before a size is typed, whether the plan waits or is in force", () => {
    const quoted = { price: 4800, by_name: "Mo Manager", at: "" };
    for (const status of ["awaiting_payment", "active"] as const)
      expect(sizeCorrectHeld({ id: PLAN, status, renewal_credit: 0, quoted }, [])).toBe(
        SIZE_QUOTED,
      );
    // A plan from the price list is as it was.
    expect(
      sizeCorrectHeld({ id: PLAN, status: "active", renewal_credit: 0, quoted: null }, []),
    ).toBeNull();
  });
  it("a plan from the price list still reaches the database's own rules", async () => {
    const env = world({ plans: [planRow({ quoted_price: null })] });
    await run(roofCareSizeOffer, env, { plan_id: PLAN, sqft: 95_000 }, MANAGER).catch(() => null);
    expect(called(env, "roof_care_size_offer")).toHaveLength(1);
  });
  it("Renew is refused, with what to do, before the database is asked", async () => {
    expect(RENEW_QUOTED).toBe(
      "This plan was signed at a quoted price, so the price list cannot renew it. When its year is over, close it out and sign it again at the new quoted price.",
    );
    const env = world({ plans: [planRow({ status: "active" })] });
    await expect(run(roofCareRenewalOffer, env, { plan_id: PLAN }, MANAGER)).rejects.toThrow(
      RENEW_QUOTED,
    );
    await expect(
      run(
        renewRoofCarePlan,
        env,
        { plan_id: PLAN, pay_method: "check", shown_price: 321 },
        MANAGER,
      ),
    ).rejects.toThrow(RENEW_QUOTED);
    expect(called(env, "roof_care_renewal_offer")).toEqual([]);
    expect(called(env, "roof_care_renew")).toEqual([]);
  });
  it("a plan from the price list is renewed as before", async () => {
    const env = world({ plans: [planRow({ status: "active", quoted_price: null })] });
    await run(roofCareRenewalOffer, env, { plan_id: PLAN }, MANAGER).catch(() => null);
    expect(called(env, "roof_care_renewal_offer")).toHaveLength(1);
  });
});

// ── The database file ───────────────────────────────────────────────────────────────────────

const DIR = "supabase/migrations";
const FILE = "20261202930000_roof_care_quoted_price.sql";
const sqlRaw = readFileSync(join(DIR, FILE), "utf8");
const SQL = flat(sqlRaw);
const plain = (s: string) => s.replace(/''/g, "'").replace(/\\n/g, "\n");
/** The value of `<name> text := E'…' || E'…' …;`, read as the database reads it. */
const piece = (name: string) => {
  const from = sqlRaw.indexOf(`${name} text :=`);
  const to = sqlRaw.indexOf(";\n", sqlRaw.indexOf("\\n';", from) < 0 ? from : from);
  const until = sqlRaw.indexOf(name === "v_old" ? "v_new text :=" : "\nbegin", from);
  void to;
  return plain(
    [...sqlRaw.slice(from, until).matchAll(/E'((?:[^']|'')*)'/g)].map((m) => m[1]!).join(""),
  );
};
const oldPiece = piece("v_old");
const newPiece = piece("v_new");
/** The sign-up as the newest file that defines it left it. */
const newest = (() => {
  let found: { file: string; body: string } | null = null;
  for (const f of readdirSync(DIR)
    .filter((x) => x.endsWith(".sql") && x < FILE)
    .sort()) {
    const text = readFileSync(join(DIR, f), "utf8");
    const at = text.indexOf("create or replace function public.roof_care_sign_up_await_payment(");
    if (at < 0) continue;
    const start = text.indexOf("$function$", at);
    const end = text.indexOf("$function$;", start + 10);
    found = { file: f, body: text.slice(start + 10, end) };
  }
  return found!;
})();

describe("the database: the sign-up's one piece is patched in place", () => {
  it("reads the function as it stands and replaces one piece, loudly when it is not there", () => {
    expect(SQL).toContain("select pg_get_functiondef(p.oid) into v_def");
    expect(SQL).toContain("p.proname = 'roof_care_sign_up_await_payment'");
    expect(SQL).toContain("execute replace(v_def, v_old, v_new);");
    expect(SQL).toContain(
      "if v_def is null then raise exception 'roof_care_sign_up_await_payment was not found'; end if;",
    );
    expect(SQL).toContain(
      "if position(v_old in v_def) = 0 then raise exception 'roof_care_sign_up_await_payment does not hold the piece this change replaces'; end if;",
    );
  });
  it("does nothing when the change is already there", () => {
    expect(SQL).toContain("if position('jbk.care_quoted_price' in v_def) > 0 then return; end if;");
    expect(newPiece).toContain("jbk.care_quoted_price");
    expect(oldPiece).not.toContain("jbk.care_quoted_price");
  });
  it("the piece it replaces is exactly the one the main session read on the live database", () => {
    expect(oldPiece).toBe(
      "  if coalesce((v_price->>'custom_quote')::boolean, false) then\n" +
        "    raise exception 'A roof this size gets a custom quote. Call the office.';\n" +
        "  end if;\n" +
        "  select e into v_row from jsonb_array_elements(v_price->'plans') e where e->>'plan' = p_plan;\n",
    );
  });
  it("and the newest file that defines the sign-up holds it exactly once", () => {
    expect(newest.file).toBe("20261120842000_roof_care_first_inspection_must_fit.sql");
    expect(newest.body.split(oldPiece)).toHaveLength(2);
  });
  it("no existing function is written again, and no argument changes", () => {
    const made = [...SQL.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]);
    expect(made).toEqual([
      "roof_care_quoted_hand_over",
      "roof_care_quoted_keep",
      "roof_care_sign_up_quoted",
      "roof_care_sign_up_quoted_from_request",
    ]);
    // None of the four existed before this file.
    for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql") && x < FILE))
      expect(readFileSync(join(DIR, f), "utf8"), f).not.toMatch(
        /roof_care_(quoted_|sign_up_quoted)/,
      );
    expect(SQL).not.toContain("drop function");
    expect(SQL).not.toContain("create trigger");
  });
});

describe("the sign-up after the change", () => {
  const after = flat(newest.body.replace(oldPiece, newPiece));
  it("with no quoted price handed over, the refusal stands word for word", () => {
    expect(after).toContain(
      "if coalesce(nullif(current_setting('jbk.care_quoted_price', true), '')::numeric, 0) <= 0 then raise exception 'A roof this size gets a custom quote. Call the office.'; end if;",
    );
  });
  it("with one, the price row is the quoted price: list and price, no travel", () => {
    expect(after).toContain(
      "v_row := jsonb_build_object( 'plan', p_plan, 'list', nullif(current_setting('jbk.care_quoted_price', true), '')::numeric, 'travel', 0, 'price', nullif(current_setting('jbk.care_quoted_price', true), '')::numeric);",
    );
  });
  it("a roof the price list has a price for is priced from the list, as before", () => {
    expect(after).toContain(
      "else select e into v_row from jsonb_array_elements(v_price->'plans') e where e->>'plan' = p_plan; end if;",
    );
  });
  it("every key the sign-up reads from the price row afterwards is one the quoted row has", () => {
    const tail = after.slice(after.indexOf("v_row := jsonb_build_object("));
    const keys = [...tail.matchAll(/v_row->>'(\w+)'/g)].map((m) => m[1]);
    expect([...new Set(keys)].sort()).toEqual(["list", "price", "travel"]);
  });
  it("what the plan includes still comes from the settings by plan, not from the price row", () => {
    expect(after).toContain(
      "select coalesce(nullif(s.data->'plans'->p_plan->>'allowance', '')::numeric, 0),",
    );
  });
  it("everything else in the sign-up is as it was", () => {
    const before = flat(newest.body);
    const [head, tail] = before.split(flat(oldPiece));
    expect(after.startsWith(head!)).toBe(true);
    expect(after.endsWith(tail!)).toBe(true);
    // The shown-price comparison is untouched: the quoted door sends no shown price.
    expect(after).toContain(
      "if p_shown_price is not null and round(p_shown_price) <> round((v_row->>'price')::numeric) then",
    );
  });
});

describe("the database: the quoted price is handed over only through the new doors", () => {
  const handOver = SQL.slice(
    SQL.indexOf("create or replace function public.roof_care_quoted_hand_over"),
    SQL.indexOf("create or replace function public.roof_care_quoted_keep"),
  );
  it("a manager or an admin, by the very check the size tick uses", () => {
    expect(flat(newest.body)).toContain("v_boss := public.is_admin() or public.is_manager();");
    expect(handOver).toContain(
      "if not (public.is_admin() or public.is_manager()) then raise exception 'A manager or an admin signs a plan at a quoted price' using errcode = '42501'; end if;",
    );
    expect(QUOTED_MANAGERS).toBe("A manager or an admin signs a plan at a quoted price");
  });
  it("a whole positive number of dollars", () => {
    expect(handOver).toContain(
      "if p_quoted is null or p_quoted = 'NaN'::numeric or p_quoted <= 0 or p_quoted <> round(p_quoted) or p_quoted > 10000000 then raise exception 'Type the quoted price for the year in whole dollars: a number above 0'; end if;",
    );
    expect(QUOTED_MAX).toBe(10_000_000);
  });
  it("only a roof the price list itself calls a custom quote", () => {
    expect(handOver).toContain(
      "if not coalesce((v_price->>'custom_quote')::boolean, false) then raise exception 'This roof has a price on the price list, so it is not signed at a quoted price. Show the price again and sign it up at that price.'; end if;",
    );
    expect(QUOTED_NOT_CUSTOM).toBe(
      "This roof has a price on the price list, so it is not signed at a quoted price. Show the price again and sign it up at that price.",
    );
  });
  it("the price is handed over for this transaction only, after every check", () => {
    expect(handOver).toContain(
      "perform set_config('jbk.care_quoted_price', p_quoted::text, true);",
    );
    expect(handOver.indexOf("set_config(")).toBeGreaterThan(handOver.indexOf("custom_quote"));
    // `true`: local to the transaction, like jbk.care_link.
    expect(SQL).not.toMatch(/set_config\('jbk\.care_quoted_price', [^)]*, false\)/);
  });
  it("it is taken back, the plan is checked to hold it, and who quoted it is kept", () => {
    const keep = SQL.slice(
      SQL.indexOf("create or replace function public.roof_care_quoted_keep"),
      SQL.indexOf("revoke all on function public.roof_care_quoted_hand_over"),
    );
    expect(keep).toContain("perform set_config('jbk.care_quoted_price', '', true);");
    expect(keep).toContain(
      "if v_saved is null or v_saved <> p_quoted then raise exception 'The plan was not saved at the quoted price, so nothing was signed. Reload the page and sign it up again.'; end if;",
    );
    expect(keep).toContain(
      "set quoted_price = jsonb_build_object( 'price', p_quoted, 'by', auth.uid(), 'by_name', coalesce(v_name, ''),",
    );
  });
  it("the two doors call the existing sign-ups, with no shown price and no price pick", () => {
    expect(SQL).toContain(
      "v_plan := public.roof_care_sign_up_await_payment( p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days, p_agreed_by, p_notes, p_terms, p_pay_method, p_pay_note, coalesce(p_size_ok, false), null);",
    );
    expect(SQL).toContain(
      "v_plan := public.roof_care_sign_up_from_request( p_request, p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days, p_agreed_by, p_notes, p_terms, p_pay_method, p_pay_note, null, null, coalesce(p_size_ok, false));",
    );
    // Each: hand over, sign, keep.
    for (const fn of ["roof_care_sign_up_quoted(", "roof_care_sign_up_quoted_from_request("]) {
      const body = SQL.slice(SQL.indexOf(`create or replace function public.${fn}`));
      const a = body.indexOf("perform public.roof_care_quoted_hand_over(");
      const b = body.indexOf("v_plan := public.roof_care_sign_up_");
      const c = body.indexOf("perform public.roof_care_quoted_keep(v_plan, p_quoted);");
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThan(a);
      expect(c).toBeGreaterThan(b);
    }
  });
  it("who may call what", () => {
    expect(SQL).toContain(
      "revoke all on function public.roof_care_quoted_hand_over(numeric, numeric, numeric, numeric) from public, anon, authenticated;",
    );
    expect(SQL).toContain(
      "revoke all on function public.roof_care_quoted_keep(uuid, numeric) from public, anon, authenticated;",
    );
    expect(SQL).toContain(
      "grant execute on function public.roof_care_sign_up_quoted( uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text, text, boolean, numeric) to authenticated;",
    );
    expect(SQL).toContain(
      "grant execute on function public.roof_care_sign_up_quoted_from_request( uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text, text, boolean, numeric) to authenticated;",
    );
    expect(SQL).not.toMatch(/grant [^;]* to anon/);
    expect(SQL.split("security definer set search_path = public")).toHaveLength(5);
  });
  it("the mark is one new column", () => {
    expect(SQL).toContain(
      "alter table public.roof_care_plans add column if not exists quoted_price jsonb;",
    );
  });
});

// ── The sign-up window ──────────────────────────────────────────────────────────────────────

describe("the sign-up window", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  it("under the custom quote line a manager or an admin has the box, and everyone else the sentence", () => {
    expect(card).toContain("{customQuoteLine(answer.over_sqft, manager)}");
    expect(card).toContain(
      '{manager && !stale && ( <div className="space-y-1"> <Label htmlFor="rc-quoted">{QUOTED_LABEL}</Label>',
    );
    expect(card).toContain("data-quoted-price");
    expect(card).not.toContain("gets a custom quote. Call the office.");
  });
  it("the box starts blank, and is emptied when another price is shown", () => {
    expect(card).toContain('const [quotedText, setQuotedText] = useState("");');
    expect(card).toContain('setSizeOk(false); setQuotedText("");');
  });
  it("a box that does not hold a price says so in a plain line", () => {
    expect(card).toContain(
      '{quotedBox.problem && ( <p className="text-destructive" data-sign-line="quoted-bad"> {quotedBox.problem} </p> )}',
    );
  });
  it("with a quoted price the three plans show it and the rest of the sign-up carries on", () => {
    expect(card).toContain(
      "const quoted = customQuote && manager && !stale ? quotedBox.price : null;",
    );
    expect(card).toContain(
      "const plans = answer?.ready && !answer.custom_quote ? answer.plans : quoted != null ? quotedOffers(quoted) : [];",
    );
    // The steps after the plan cards are drawn from the same list as for any plan.
    expect(card).toContain("{plans.length > 0 && ( <> <SignStep n={3}");
  });
  it("the quoted price goes to the server only when one is in play", () => {
    expect(card).toContain("...(quoted != null ? { quoted_price: quoted } : {}),");
  });
  it("the plan says it beside who signed it up, waiting and in force", () => {
    expect(card).toContain('{quotedPriceWords(active) ? ` ${quotedPriceWords(active)}` : ""}');
    expect(card).toContain('{quotedPriceWords(plan) ? ` ${quotedPriceWords(plan)}` : ""}');
  });
  it("the drive's estimate lines are not said of a quoted price", () => {
    expect(card).toContain('{!customQuote && offer?.estimate === "just-now" && (');
    expect(card).toContain('{!customQuote && offer?.estimate === "rough" && (');
  });
});
