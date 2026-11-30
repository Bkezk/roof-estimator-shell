/**
 * The opportunity a public Roof Care request made keeps the plan's price (the audit of Nov 30,
 * 2026, 14d). It was left at the price the public page showed: when the plan was signed at
 * another price, or its roof size was corrected while it waited for its payment, the
 * opportunity kept the old amount and was then Won at the wrong number.
 *
 * The sign-up's part is the database's (request-box-fix-nov30.test.ts). Here: a corrected size
 * on a plan that waits carries its new price to that opportunity. None of these pass on the
 * code before: the correction wrote nothing to any opportunity. Amounts are made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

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
vi.mock("@/lib/roof-care-checkout.server", () => ({
  stripeConfigured: () => true,
  expirePlanCardPages: async () => 0,
}));
vi.mock("@/lib/roof-care-plan-invoice.functions", () => ({
  makePlanInvoice: async () => ({ id: "inv-new", made: true }),
  makeSizeInvoice: async () => ({ id: "inv-size", made: true }),
}));
vi.mock("@/lib/roof-care.functions", () => ({
  officeOrigin: async () => ({ line: "1 Office Rd, London, KY", state: "KY" }),
  driveTo: async () => null,
}));

import { amountFollowsSaved } from "@/lib/opportunity-form";
import { correctRoofCareSize, type SizeCorrected } from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SITE = "11111111-1111-4111-8111-111111111111";
const PLAN = "33333333-3333-4333-8333-333333333333";
const OTHER_PLAN = "33333333-3333-4333-8333-444444444444";
const OPP = "88888888-8888-4888-8888-888888888888";
const OTHER_OPP = "88888888-8888-4888-8888-999999999999";
const GONE_OPP = "88888888-8888-4888-8888-aaaaaaaaaaaa";

/** The database's record of one correction: a plan that waits took the new price. */
const waiting = {
  on: "2026-11-30",
  by_name: "Ann Admin",
  from_sqft: 26000,
  to_sqft: 28500,
  from_price: 1040,
  to_price: 1140,
  would_be: 1140,
  repriced: true,
  paid: false,
  note: null,
};
const world = (
  change: Record<string, unknown> = waiting,
  requests: Record<string, unknown>[] = [{ roof_care_plan_id: PLAN, opportunity_id: OPP }],
) =>
  fakeSupabase(
    {
      profiles: [
        { id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin" },
      ],
      roof_care_plans: [
        { id: PLAN, plan: "care", site_id: SITE, status: "awaiting_payment", price: 1140 },
      ],
      public_requests: requests.map((r, i) => ({ id: `req-${i}`, ...r })),
      crm_opportunities: [
        // The page showed them another price, and the opportunity was made at it.
        { id: OPP, est_value: 990, status: "open", deleted_at: null },
        { id: OTHER_OPP, est_value: 777, status: "open", deleted_at: null },
        { id: GONE_OPP, est_value: 555, status: "open", deleted_at: "2026-11-29T10:00:00Z" },
      ],
      invoices: [],
      invoice_lines: [],
    },
    { rpcs: { roof_care_correct_size: () => change } },
  );
type Env = ReturnType<typeof world>;
const correct = (env: Env) =>
  (
    correctRoofCareSize as unknown as (a: {
      data: unknown;
      context: unknown;
    }) => Promise<SizeCorrected>
  )({
    data: { plan_id: PLAN, sqft: 28500, shown_price: 1140 },
    context: { supabase: env.db, userId: ADMIN },
  });
const amount = (env: Env, id: string) =>
  env.tables["crm_opportunities"]!.find((o) => o["id"] === id)!["est_value"];
const oppWrites = (env: Env) => env.writes.filter((w) => w.table === "crm_opportunities");

describe("14d. a corrected size carries the plan's price to its request's opportunity", () => {
  it("a plan that waits: the opportunity says the new price, and no other opportunity is touched", async () => {
    const env = world();
    const out = await correct(env);
    expect(out.change.to_price).toBe(1140);
    expect(amount(env, OPP)).toBe(1140);
    expect(amount(env, OTHER_OPP)).toBe(777);
    expect(oppWrites(env)).toHaveLength(1);
    expect(oppWrites(env)[0]!.payload).toEqual({ est_value: 1140 });
  });
  it("only the request that points at this plan, and never a deleted opportunity", async () => {
    const env = world(waiting, [
      { roof_care_plan_id: OTHER_PLAN, opportunity_id: OTHER_OPP },
      { roof_care_plan_id: PLAN, opportunity_id: GONE_OPP },
    ]);
    await correct(env);
    expect(amount(env, OTHER_OPP)).toBe(777);
    expect(amount(env, GONE_OPP)).toBe(555);
    expect(amount(env, OPP)).toBe(990);
  });
  it("a plan that came from no request has no such opportunity: nothing is written", async () => {
    const env = world(waiting, []);
    await correct(env);
    expect(oppWrites(env)).toEqual([]);
  });
  it("a correction that changed no price writes nothing", async () => {
    const env = world({ ...waiting, to_price: 1040, repriced: false });
    await correct(env);
    expect(oppWrites(env)).toEqual([]);
    expect(amount(env, OPP)).toBe(990);
  });
  it("a plan year already paid is left as it is: its difference is settled on its own invoice", async () => {
    const env = world({ ...waiting, paid: true, owed: 100, covered: 1040 });
    await correct(env);
    expect(oppWrites(env)).toEqual([]);
  });
  it("only the amount is written: the status, the customer and the property are not touched", () => {
    const src = readFileSync("src/lib/roof-care-plan.functions.ts", "utf8").replace(/\s+/g, " ");
    expect(src).toContain(
      "if (!change.paid && change.repriced) await opportunityTakesPlanPrice(sb, data.plan_id, change.to_price);",
    );
    expect(src).toContain(
      '.from("crm_opportunities") .update({ est_value: price }) .in("id", ids) .is("deleted_at", null);',
    );
  });
  it("a fault there never undoes the correction", async () => {
    const env = world();
    const db = env.db as unknown as { from: (t: string) => unknown };
    const from = db.from;
    db.from = (t: string) => {
      if (t === "public_requests") throw new Error("database away");
      return from(t);
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const out = await correct(env);
    errors.mockRestore();
    expect(out.change.to_price).toBe(1140);
    expect(out.invoice_made).toBe(true);
  });
});

describe("14d. the opportunity's open form shows the amount that is saved", () => {
  it("an amount nobody typed over follows the saved one; one somebody typed stays theirs", () => {
    // The page showed 990 and the plan was signed at 1,140 while the form sat open.
    expect(amountFollowsSaved(990, 990, 1140)).toBe(1140);
    // Somebody typed another amount and has not saved yet.
    expect(amountFollowsSaved(1300, 990, 1140)).toBe(1300);
    // A blank box (0) over a saved blank follows too, and a typed one over a blank stays.
    expect(amountFollowsSaved(0, 0, 1140)).toBe(1140);
    expect(amountFollowsSaved(480, 0, 1140)).toBe(480);
  });
  it("the form asks that rule when the saved amount changes, and it is not an unsaved change", () => {
    const page = readFileSync("src/components/opportunities-page.tsx", "utf8").replace(/\s+/g, " ");
    expect(page).toContain("const savedValue = opp?.est_value ?? 0;");
    expect(page).toContain(
      "const est_value = amountFollowsSaved(draft.est_value, was, now); if (est_value === draft.est_value) return; const next = { ...draft, est_value }; if (!dirty) setSavedKey(draftKey(next, !!opp)); setDraft(next);",
    );
    expect(page).toContain("followValue.current(savedValue, was); }, [savedValue]);");
  });
  it("after a plan is started from the box, the opportunity is read again", () => {
    const box = readFileSync("src/components/opportunity-request-strip.tsx", "utf8").replace(
      /\s+/g,
      " ",
    );
    const signed = box.indexOf("setPriceAsk(null); void qc.invalidateQueries({");
    expect(signed).toBeGreaterThan(-1);
    expect(box.slice(signed, signed + 700)).toContain(
      'void qc.invalidateQueries({ queryKey: ["opportunity", opp.id] });',
    );
  });
});
