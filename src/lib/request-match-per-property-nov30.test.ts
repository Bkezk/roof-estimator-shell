/**
 * The request box and a customer with several properties at one address (owner, Nov 30, 2026,
 * after his own test: "when i clicked bell county it auto selected the first property which had
 * a care plan and messed it up. i put it on test 5 but no i can only open the sign up").
 *
 *   - The customer was offered once, with the first property found at the address. That one
 *     had a plan in force, so the plan could not start. Now each property at the address is
 *     its own line, the ones with no plan first, and one with a plan says so.
 *   - What the refused start said stayed on the box after he moved the opportunity to another
 *     property, so only the sign-up window was offered. Now the box starts over when the
 *     property changes.
 *
 * None pass on the code before.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { CARE_MATCH_HAS_PLAN, matchPerProperty, type PublicMatch } from "@/lib/public-requests";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8").replace(/\s+/g, " ");
const M: PublicMatch = {
  account_id: "acct",
  account_name: "Made Up County",
  why: ["address"],
  site_id: "first",
  site_name: "First found",
  site_address: "1 Made Up Rd",
  phone: null,
  email: null,
  same_address: false,
};
const site = (id: string) => ({ id });
const words = (s: { id: string }) => ({ name: `Building ${s.id}`, address: "1 Made Up Rd" });

describe("one line for each property at the address", () => {
  it("three properties there: three lines, each its own property, all the same building", () => {
    const out = matchPerProperty(
      M,
      [site("a"), site("b"), site("c")],
      undefined,
      () => false,
      words,
    );
    expect(out.map((m) => m.site_id)).toEqual(["a", "b", "c"]);
    expect(out.every((m) => m.same_address)).toBe(true);
    expect(out.map((m) => m.site_name)).toEqual(["Building a", "Building b", "Building c"]);
    expect(out.every((m) => m.account_id === "acct")).toBe(true);
  });
  it("a property that already has a plan is listed last, and says so", () => {
    const out = matchPerProperty(
      M,
      [site("has-plan"), site("free-1"), site("free-2")],
      undefined,
      (id) => id === "has-plan",
      words,
    );
    expect(out.map((m) => m.site_id)).toEqual(["free-1", "free-2", "has-plan"]);
    expect(out.map((m) => !!m.site_has_plan)).toEqual([false, false, true]);
  });
  it("one property there: one line, as before", () => {
    const out = matchPerProperty(M, [site("only")], site("first"), () => false, words);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ site_id: "only", same_address: true });
    expect(out[0]).not.toHaveProperty("site_has_plan");
  });
  it("none there: the property the database offered, marked as only alike, as before", () => {
    const out = matchPerProperty(M, [], site("first"), () => false, words);
    expect(out).toEqual([
      { ...M, site_id: "first", site_name: "Building first", site_address: "1 Made Up Rd" },
    ]);
    expect(out[0]!.same_address).toBe(false);
  });
  it("no property at all: the match as the database gave it", () => {
    expect(matchPerProperty(M, [], undefined, () => false, words)).toEqual([M]);
  });
  it("the sentence beside a property with a plan", () => {
    expect(CARE_MATCH_HAS_PLAN).toBe(
      "This property already has a Roof Care plan. A new plan cannot start here: pick another property if they mean another building.",
    );
  });
});

describe("the server reads every property and its plan", () => {
  const src = read("src/lib/public-requests.functions.ts");
  it("each match becomes its lines, never the first property found only", () => {
    expect(src).toContain("return matches.flatMap((m) => {");
    expect(src).toContain("own.filter((s) => sameBuilding(asked, siteBuilding(s))),");
    expect(src).not.toContain(
      "const exact = own.find((s) => sameBuilding(asked, siteBuilding(s)));",
    );
  });
  it("a plan waiting or in force counts, and a read that fails stops nothing", () => {
    expect(src).toContain('.in("status", ["awaiting_payment", "active"])');
    expect(src).toContain("for (const p of plans ?? []) if (p.site_id) withPlan.add(p.site_id);");
    expect(src).toContain("(id) => withPlan.has(id),");
  });
});

describe("the box on the opportunity", () => {
  const box = read("src/components/opportunity-request-strip.tsx");
  it("a line for each customer and property pair, with the property on the button", () => {
    expect(box).toContain('key={`${m.account_id}:${m.site_id ?? ""}`}');
    expect(box).toContain("matches.filter((x) => x.account_id === m.account_id).length > 1");
    expect(box).toContain("? `, ${m.site_name}`");
  });
  it("a property with a plan says so, for a Roof Care request", () => {
    expect(box).toContain('{r.kind === "care" && m.site_has_plan && (');
    expect(box).toContain("{CARE_MATCH_HAS_PLAN}");
  });
  it("moved to another property, the box starts over: Start the plan is offered again", () => {
    const at = box.indexOf("const siteWas = useRef(siteNow);");
    expect(at).toBeGreaterThan(-1);
    const effect = box.slice(at, at + 400);
    expect(effect).toContain("if (siteWas.current === siteNow) return;");
    expect(effect).toContain("setStartWhy(null);");
    expect(effect).toContain("setAddressAsked(false);");
    expect(effect).toContain("setPriceAsk(null);");
    expect(effect).toContain("}, [siteNow]);");
  });
});
