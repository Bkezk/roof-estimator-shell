/**
 * A public Roof Care request whose typed roof size is far under the map's (owner, Dec 2, 2026:
 * "also check for other dead ends like this and stop workflows in their tracks", then of the
 * audit's number 13: "13. go").
 *
 * Saying whose such a request is did not start its plan, and nothing came of it: the request
 * was answered, so it had left the Needs attention list, and no manager was told. A manager who
 * pressed Start was told to tick "The typed size is right" on a box that has no such tick.
 *
 * Three parts: the words (request-size-told.ts), the telling against a stand-in database
 * (once for a request, however often Start is pressed), and Start itself. None of it passes on
 * the code before: the rule file, the telling and the column did not exist, nobody was told,
 * and Start answered with the sign-up window's own sentence.
 *
 * Every name, address and number below is made up.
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
const sent = vi.fn<(...a: unknown[]) => Promise<number>>(async () => 1);
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  hasServiceRole: () => false,
  notify: (...a: unknown[]) => sent(...a),
}));

import { NOTICE_TYPES } from "@/lib/notice-types";
import {
  REQUEST_SIZE_NOTICE_KIND,
  requestSizeNotice,
  requestSizeTells,
  sizeSmallerAtRequest,
} from "@/lib/request-size-told";
import { tellRequestSizeNeedsManager } from "@/lib/roof-care-notify.server";
import { ROOF_CARE_TERMS_VERSION, sizeSmallerLine } from "@/lib/roof-care-plan";
import { startPlanFromRequest } from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(p, "utf8"));

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MANAGER = "aaaaaaaa-aaaa-4aaa-8aaa-bbbbbbbbbbbb";
const OFFICE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SITE = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const REQUEST = "77777777-7777-4777-8777-777777777777";
const OPP = "88888888-8888-4888-8888-888888888888";

const BASE =
  "The map shows about 40,000 sq ft of roof at this property, and 26,000 sq ft was typed: more than 20% smaller.";

// ── The words ───────────────────────────────────────────────────────────────────────────────

describe("what the request box says when Start is refused for the size", () => {
  it("a manager's sentence ends with where the tick is", () => {
    expect(sizeSmallerAtRequest(40_010, 26_000, true)).toBe(
      `${BASE} To sign the plan up at the typed size, open the sign-up and tick "The typed size is right". Your name is kept with it.`,
    );
  });
  it("anybody else is told what they can do, and who signs it", () => {
    expect(sizeSmallerAtRequest(40_010, 26_000, false)).toBe(
      `${BASE} If the size is wrong, open the sign-up and type the whole roof. If it is right, a manager or an admin signs this plan up.`,
    );
  });
  it("and that they have been told, only once they have", () => {
    expect(sizeSmallerAtRequest(40_010, 26_000, false, true)).toBe(
      `${BASE} If the size is wrong, open the sign-up and type the whole roof. If it is right, a manager or an admin signs this plan up, and they have been told.`,
    );
    // A manager is never told that somebody has been told: it is theirs.
    expect(sizeSmallerAtRequest(40_010, 26_000, true, true)).not.toContain("told");
  });
  it("it starts with the very words the sign-up window uses", () => {
    for (const boss of [true, false]) {
      expect(sizeSmallerLine(40_010, 26_000, boss).startsWith(BASE)).toBe(true);
      expect(sizeSmallerAtRequest(40_010, 26_000, boss).startsWith(BASE)).toBe(true);
    }
  });
  it("the sign-up window's own sentences are as they were: its tick is right there", () => {
    expect(sizeSmallerLine(40_010, 26_000, true)).toBe(
      `${BASE} Tick "The typed size is right" to sign the plan up at the typed size. Your name is kept with it.`,
    );
    expect(sizeSmallerLine(40_010, 26_000, false)).toBe(
      `${BASE} Check the size and type the whole roof. If the typed size is right, a manager or an admin signs this plan up: they can confirm it.`,
    );
  });
});

describe("the notice", () => {
  const notice = requestSizeNotice(
    { reference: "R-4077", contact_name: "Pat Smith", company: "", opportunity_id: OPP },
    40_010,
    26_000,
  );
  it("says who, both sizes, the reference and where the tick is, and opens the opportunity", () => {
    expect(notice).toEqual({
      kind: "plan_needs_payment",
      title: "Roof Care request waits for a manager: Pat Smith",
      body: `${BASE} So the plan was not started. Reference R-4077. Open the opportunity and open the sign-up: correct the size, or tick "The typed size is right" to sign the plan up at the typed size.`,
      url: `/opportunities?id=${OPP}`,
    });
  });
  it("wears a kind that already has its tick: the Roof Care plan notices'", () => {
    expect(REQUEST_SIZE_NOTICE_KIND).toBe("plan_needs_payment");
    const tick = NOTICE_TYPES.find((t) => t.key === "opportunities_care_plan")!;
    expect(tick.match.some((m) => m.kinds.includes(notice.kind))).toBe(true);
    // The tick asks nothing of where the notice opens, so an opportunity's link fits it.
    expect(tick.match.every((m) => !m.urlPrefix && !m.titles)).toBe(true);
  });
  it("a company's name leads when there is one, and nothing has a dash or an arrow", () => {
    expect(
      requestSizeNotice(
        {
          reference: "R-4078",
          contact_name: "Pat Smith",
          company: "Made Up Mills",
          opportunity_id: null,
        },
        40_010,
        26_000,
      ),
    ).toMatchObject({
      title: "Roof Care request waits for a manager: Made Up Mills",
      url: "/opportunities",
    });
    for (const s of [notice.title, notice.body, sizeSmallerAtRequest(40_010, 26_000, false, true)])
      expect(s).not.toMatch(/[—–→]|->/);
  });
  it("a manager's or an admin's own press tells nobody: they are reading the sentence", () => {
    expect(requestSizeTells(true)).toBe(false);
    expect(requestSizeTells(false)).toBe(true);
  });
});

// ── The telling: once for a request ─────────────────────────────────────────────────────────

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
    access: ["customers", "service"],
    technician: false,
    full_name: "Olive Office",
    email: "o@x",
  },
];
const request = (over: Record<string, unknown> = {}) => ({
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
  plan: "care",
  sqft: 26000,
  size_range: null,
  sqft_source: "typed",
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
  map_roof_sqft: 40_010,
  deleted_at: null,
  ...over,
});
const priced = () => ({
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
});
const world = (o: { req?: Record<string, unknown>; site?: Record<string, unknown> } = {}) => {
  const plans: Record<string, unknown>[] = [];
  return fakeSupabase(
    {
      profiles: people,
      crm_sites: [o.site ?? site()],
      crm_opportunities: [{ id: OPP, account_id: ACCOUNT, site_id: SITE, deleted_at: null }],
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
          plans.push({
            id: PLAN,
            account_id: ACCOUNT,
            site_id: a["p_site"],
            plan: "care",
            status: "awaiting_payment",
            pay_first: true,
            plan_number: 1077,
            first_visit: "window",
            signed_on: "2026-12-02",
            renews_on: "2027-12-02",
            roof_sqft: 26000,
            price: 210,
            agreed_by: "Pat Smith",
            pay_method: "card",
            notes: "",
          });
          return PLAN;
        },
        roof_care_set_email: () => null,
        roof_care_pay_notice_claim: () => [],
      },
    },
  );
};
type Env = ReturnType<typeof world>;
const row = (env: Env) => env.tables["public_requests"]![0]!;
const SIZES = { map: 40_010, typed: 26_000 };

beforeEach(() => {
  sent.mockClear();
  sent.mockResolvedValue(1);
  drive.mockReset();
  drive.mockResolvedValue({
    hours: 1,
    miles: 50,
    source: "routed",
    note: "25 mi each way",
    placed_by: "building",
    place: null,
  });
});

describe("the admins and the managers are told once for a request", () => {
  it("the first time: every admin and manager, nobody else, and the request is stamped", async () => {
    const env = world();
    const r = request() as never;
    expect(await tellRequestSizeNeedsManager(env.db, r, SIZES)).toBe(true);
    expect(sent).toHaveBeenCalledTimes(1);
    const [to, notice] = sent.mock.calls[0]!;
    expect(to).toEqual([ADMIN, MANAGER]);
    expect(notice).toEqual(requestSizeNotice(r, 40_010, 26_000));
    expect(typeof row(env)["size_told_at"]).toBe("string");
  });
  it("a second press, and a third: nothing more is sent, and they are still said to be told", async () => {
    const env = world();
    const r = request() as never;
    await tellRequestSizeNeedsManager(env.db, r, SIZES);
    const stamp = row(env)["size_told_at"];
    expect(await tellRequestSizeNeedsManager(env.db, r, SIZES)).toBe(true);
    expect(await tellRequestSizeNeedsManager(env.db, r, SIZES)).toBe(true);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(row(env)["size_told_at"]).toBe(stamp);
  });
  it("a send that fails puts the stamp back, so the next press tells", async () => {
    const env = world();
    const r = request() as never;
    sent.mockRejectedValueOnce(new Error("the notice was not written"));
    expect(await tellRequestSizeNeedsManager(env.db, r, SIZES)).toBe(false);
    expect(row(env)["size_told_at"] ?? null).toBeNull();
    expect(await tellRequestSizeNeedsManager(env.db, r, SIZES)).toBe(true);
    expect(sent).toHaveBeenCalledTimes(2);
  });
  it("a stamp that cannot be written (a database from before the column) sends nothing and never throws", async () => {
    const broken = {
      from: () => ({
        update: () => ({
          eq: () => ({
            is: () => ({
              select: async () => ({
                data: null,
                error: { message: "column public_requests.size_told_at does not exist" },
              }),
            }),
          }),
        }),
      }),
    };
    expect(await tellRequestSizeNeedsManager(broken as never, request() as never, SIZES)).toBe(
      false,
    );
    expect(sent).not.toHaveBeenCalled();
  });
});

// ── Start the plan ──────────────────────────────────────────────────────────────────────────

const start = (env: Env, userId: string) =>
  (startPlanFromRequest as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)(
    { data: { request_id: REQUEST, site_id: SITE }, context: { supabase: env.db, userId } },
  );
const signUps = (env: Env) =>
  env.rpcCalls.filter((c) =>
    ["roof_care_sign_up_await_payment", "roof_care_sign_up_from_request"].includes(c.fn),
  );

describe("Start the plan, at a typed size far under the map's", () => {
  it("somebody in the office: nothing is signed, the managers are told, and the sentence says so", async () => {
    const env = world();
    await expect(start(env, OFFICE)).rejects.toThrow(
      sizeSmallerAtRequest(40_010, 26_000, false, true),
    );
    expect(signUps(env)).toEqual([]);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0]![0]).toEqual([ADMIN, MANAGER]);
    expect(sent.mock.calls[0]![1]).toMatchObject({
      kind: "plan_needs_payment",
      title: "Roof Care request waits for a manager: Pat Smith",
      url: `/opportunities?id=${OPP}`,
    });
  });
  it("pressed again and again: one notice for the request", async () => {
    const env = world();
    for (let i = 0; i < 3; i++)
      await expect(start(env, OFFICE)).rejects.toThrow(/they have been told/);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(signUps(env)).toEqual([]);
  });
  it("a manager or an admin: told where the tick is, and nobody gets a notice", async () => {
    for (const boss of [MANAGER, ADMIN]) {
      const env = world();
      await expect(start(env, boss)).rejects.toThrow(sizeSmallerAtRequest(40_010, 26_000, true));
      expect(signUps(env)).toEqual([]);
      expect(row(env)["size_told_at"] ?? null).toBeNull();
    }
    expect(sent).not.toHaveBeenCalled();
  });
  it("a manager first and the office afterwards: the office's press still tells", async () => {
    const env = world();
    await expect(start(env, MANAGER)).rejects.toThrow();
    await expect(start(env, OFFICE)).rejects.toThrow(/they have been told/);
    expect(sent).toHaveBeenCalledTimes(1);
  });
  it("when the telling fails the sentence does not claim it", async () => {
    const env = world();
    sent.mockRejectedValueOnce(new Error("the notice was not written"));
    await expect(start(env, OFFICE)).rejects.toThrow(sizeSmallerAtRequest(40_010, 26_000, false));
    await expect(start(env, OFFICE)).rejects.toThrow(/they have been told/);
  });
  it("a size the map agrees with, or a property with no map size, starts the plan and tells nobody", async () => {
    for (const s of [site({ map_roof_sqft: 30_000 }), site({ map_roof_sqft: null })]) {
      const env = world({ site: s });
      await start(env, OFFICE);
      expect(signUps(env).map((c) => c.fn)).toEqual(["roof_care_sign_up_from_request"]);
      expect(row(env)["size_told_at"] ?? null).toBeNull();
    }
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("the wiring", () => {
  it("the box shows what a refused start said, beside the link that opens the sign-up", () => {
    const strip = read("src/components/opportunity-request-strip.tsx");
    expect(strip).toContain("else setStartWhy(errText(e));");
    const rule = read("src/lib/public-requests.ts");
    expect(rule).toContain(
      "window: { words: s.startWhy ? CARE_OPEN_SIGN_UP : CARE_CHANGE_FIRST, main: false },",
    );
  });
  it("the stamp is one new column, and told_at is left to the notice of a new request", () => {
    const sql = read("supabase/migrations/20261202920000_public_request_size_told.sql");
    expect(sql).toContain(
      "alter table public.public_requests add column if not exists size_told_at timestamptz;",
    );
    expect(sql).not.toContain("create or replace function");
    expect(sql).not.toContain("drop ");
    const server = read("src/lib/roof-care-notify.server.ts");
    const fn = server.slice(server.indexOf("export async function tellRequestSizeNeedsManager"));
    expect(fn).toContain(
      '.update({ size_told_at: stamp }) .eq("id", r.id) .is("size_told_at", null)',
    );
    expect(fn).not.toContain("{ told_at:");
  });
});
