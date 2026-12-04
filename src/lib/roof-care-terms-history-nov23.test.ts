/**
 * Nov 23, the owner: "2 go". Every set of Roof Care terms that was ever in use is kept on file
 * under its version, so a plan signed under older terms can still be emailed the words it
 * agreed to. Until now only the set in use was kept, and an older plan's agreement was held
 * with "an older set that cannot be emailed from here".
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { agreementEmail, TERMS_BY_VERSION, type PlanEmailFacts } from "@/lib/roof-care-email";
import { ROOF_CARE_TERMS, ROOF_CARE_TERMS_VERSION } from "@/lib/roof-care-plan";
import { ROOF_CARE_TERMS_PAST } from "@/lib/roof-care-terms-history";

const mark = (terms: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(terms)).digest("hex").slice(0, 16);

/**
 * Every version that has been in use, oldest first, with the fingerprint of its words. The last
 * one is the set in use now.
 *
 * WHEN THIS TEST FAILS because the terms were changed: do not edit a line here. Copy the set
 * that was in use into roof-care-terms-history.ts under its version, give the new set a new
 * version in roof-care-plan.ts, and add one line at the end of this list for the new set.
 */
const EVERY_VERSION: readonly [string, string][] = [
  ["2026-11-18", mark(ROOF_CARE_TERMS_PAST["2026-11-18"] ?? [])],
  ["2026-11-19", mark(ROOF_CARE_TERMS_PAST["2026-11-19"] ?? [])],
  ["2026-11-19.2", mark(ROOF_CARE_TERMS_PAST["2026-11-19.2"] ?? [])],
  ["2026-11-19.3", mark(ROOF_CARE_TERMS_PAST["2026-11-19.3"] ?? [])],
  ["2026-11-19.4", mark(ROOF_CARE_TERMS_PAST["2026-11-19.4"] ?? [])],
  ["2026-11-20.1", mark(ROOF_CARE_TERMS_PAST["2026-11-20.1"] ?? [])],
  ["2026-11-23.1", mark(ROOF_CARE_TERMS_PAST["2026-11-23.1"] ?? [])],
  ["2026-11-24.1", mark(ROOF_CARE_TERMS_PAST["2026-11-24.1"] ?? [])],
  ["2026-11-24.2", mark(ROOF_CARE_TERMS_PAST["2026-11-24.2"] ?? [])],
  ["2026-12-01.1", mark(ROOF_CARE_TERMS_PAST["2026-12-01.1"] ?? [])],
  ["2026-12-01.2", mark(ROOF_CARE_TERMS_PAST["2026-12-01.2"] ?? [])],
  ["2026-12-04.1", "0ed654c167fd740c"],
];

const facts = (terms_version: string): PlanEmailFacts => ({
  plan: "guard",
  plan_number: 1004,
  site: "Main plant",
  address: "120 Mill St, London, KY 40741",
  agreed_by: "Pat Smith",
  signed_on: "2026-11-21",
  price: 2222,
  pay_method: "check",
  first_visit: "window",
  first_days: null,
  terms_version,
  benefits: null,
  company: "JBK Roofing",
  contact: "888-555-0100",
});

describe("every set of terms that was in use is kept", () => {
  it("the set in use has the version and the words this test knows", () => {
    const last = EVERY_VERSION[EVERY_VERSION.length - 1]!;
    // Changed words under the same version would rewrite what earlier customers agreed to.
    expect([ROOF_CARE_TERMS_VERSION, mark(ROOF_CARE_TERMS)]).toEqual(last);
  });
  it("the Nov 23 set was filed word for word when the Nov 24 set took its place", () => {
    // Its fingerprint as this test knew it while it was the set in use.
    expect(mark(ROOF_CARE_TERMS_PAST["2026-11-23.1"] ?? [])).toBe("733b0dca9d3ea3f0");
    // Nov 24 (owner: "the shorter version looks fine"): the last term alone changed.
    const before = ROOF_CARE_TERMS_PAST["2026-11-23.1"]!;
    expect(ROOF_CARE_TERMS_PAST["2026-11-24.1"]!.slice(0, -1)).toEqual(before.slice(0, -1));
    expect(before[before.length - 1]).toBe(
      "The plan is not a warranty and does not cover replacing the roof.",
    );
    // (Dec 1: read from the filed Nov 24 set. The set in use words this term anew.)
    const nov24 = ROOF_CARE_TERMS_PAST["2026-11-24.2"]!;
    expect(nov24[nov24.length - 1]).toBe(
      "The plan is not a warranty or insurance and does not cover replacing the roof. An inspection is a visual check on the day of the visit and cannot find every problem. We are not responsible for leaks or for damage from a leak or from a condition we did not find.",
    );
  });
  it("the first Nov 24 set was filed word for word when the word once was dropped", () => {
    // Its fingerprint as this test knew it while it was the set in use.
    const before = ROOF_CARE_TERMS_PAST["2026-11-24.1"]!;
    expect(mark(before)).toBe("4696c80dfb0d5de4");
    // Nov 24, later (owner: "more than once but recorded and remove that line"; asked which
    // line, he chose to drop only the word "once"): the fourth term alone changed.
    // (Dec 1: the set that dropped the word is itself filed now, as 2026-11-24.2.)
    const after = ROOF_CARE_TERMS_PAST["2026-11-24.2"]!;
    expect(after).toHaveLength(before.length);
    after.forEach((line, i) => {
      if (i !== 3) expect(line).toBe(before[i]);
    });
    expect(before[3]).toBe(
      "The price is an estimate until we measure the roof. If the roof's size is different, the price is corrected once.",
    );
    expect(after[3]).toBe(
      "The price is an estimate until we measure the roof. If the roof's size is different, the price is corrected.",
    );
    expect(ROOF_CARE_TERMS[3]).toBe(after[3]);
  });
  it("the second Nov 24 set was filed word for word when terms 9 and 11 were reworded", () => {
    // Its fingerprint as this test knew it while it was the set in use.
    const before = ROOF_CARE_TERMS_PAST["2026-11-24.2"]!;
    expect(mark(before)).toBe("f1d3af5d6c50850d");
    // Dec 1 (owner: "for number 9 'either of us' should be replaced with Either Party. on
    // number 11 figure out a way to add there is no guarantee every problem will be found
    // ..."): terms 9 and 11 alone changed.
    // (Dec 1, later: the set that reworded them is itself filed now, as 2026-12-01.1.)
    const after = ROOF_CARE_TERMS_PAST["2026-12-01.1"]!;
    expect(after).toHaveLength(before.length);
    after.forEach((line, i) => {
      if (i !== 8 && i !== 10) expect(line).toBe(before[i]);
    });
    expect(after[8]).not.toBe(before[8]);
    expect(after[10]).not.toBe(before[10]);
  });
  it("the first Dec 1 set was filed word for word when terms 9 and 11 changed again", () => {
    // Its fingerprint as this test knew it while it was the set in use.
    const before = ROOF_CARE_TERMS_PAST["2026-12-01.1"]!;
    expect(mark(before)).toBe("29bf829b4dc43f6e");
    // Dec 1, later (owner: "go on 1 and 2"): terms 9 and 11 alone changed.
    // (Dec 4: the set that changed them again is itself filed now, as 2026-12-01.2.)
    const after = ROOF_CARE_TERMS_PAST["2026-12-01.2"]!;
    expect(after).toHaveLength(before.length);
    after.forEach((line, i) => {
      if (i !== 8 && i !== 10) expect(line).toBe(before[i]);
    });
    expect(after[8]).not.toBe(before[8]);
    expect(after[10]).not.toBe(before[10]);
  });
  it("the second Dec 1 set was filed word for word when automatic renewal was added", () => {
    // Its fingerprint as this test knew it while it was the set in use.
    const before = ROOF_CARE_TERMS_PAST["2026-12-01.2"]!;
    expect(mark(before)).toBe("02a5ac595275bf31");
    // Dec 4 (owner: "go with option A", "ensure the terms meet the tn and ky requirements"):
    // term 10 names automatic renewal and a twelfth term is its terms. Nothing else moved.
    expect(ROOF_CARE_TERMS).toHaveLength(before.length + 1);
    before.forEach((line, i) => {
      if (i !== 9) expect(ROOF_CARE_TERMS[i]).toBe(line);
    });
    expect(ROOF_CARE_TERMS[9]).not.toBe(before[9]);
    expect(before[9]).toMatch(/^The plan ends after its twelve months unless it is renewed\. /);
    expect(before.join(" ")).not.toMatch(/automatic renewal/i);
    expect(ROOF_CARE_TERMS[11]).toMatch(/^Automatic renewal is your choice/);
  });
  it("each earlier version is on file, with words, and none has been dropped", () => {
    const past = EVERY_VERSION.slice(0, -1).map(([v]) => v);
    expect(Object.keys(ROOF_CARE_TERMS_PAST)).toEqual(past);
    for (const v of past) {
      expect(ROOF_CARE_TERMS_PAST[v]!.length, v).toBeGreaterThanOrEqual(10);
      for (const line of ROOF_CARE_TERMS_PAST[v]!)
        expect(line.trim().length, v).toBeGreaterThan(20);
    }
    // The set in use is not also filed as a past one.
    expect(ROOF_CARE_TERMS_PAST[ROOF_CARE_TERMS_VERSION]).toBeUndefined();
  });
  it("an earlier set keeps its own words: the Nov 20 set does not carry the Nov 23 sentence", () => {
    const nov23 = "Work done before the plan starts is not covered.";
    expect(ROOF_CARE_TERMS.join(" ")).toContain(nov23);
    expect(ROOF_CARE_TERMS_PAST["2026-11-20.1"]!.join(" ")).not.toContain(nov23);
    expect(ROOF_CARE_TERMS_PAST["2026-11-18"]!).toHaveLength(10);
    expect(ROOF_CARE_TERMS_PAST["2026-11-20.1"]!).toHaveLength(11);
  });
  it("every version can be emailed, each with the words it had", () => {
    for (const [v] of EVERY_VERSION) {
      expect(TERMS_BY_VERSION[v], v).toBeDefined();
      const mail = agreementEmail(facts(v));
      expect(mail, v).not.toBeNull();
      expect(mail!.text, v).toContain(`Terms version ${v}.`);
      for (const line of TERMS_BY_VERSION[v]!) expect(mail!.text, v).toContain(line);
    }
    expect(TERMS_BY_VERSION[ROOF_CARE_TERMS_VERSION]).toBe(ROOF_CARE_TERMS);
    // An older plan's agreement prints its own term 3, not today's.
    expect(agreementEmail(facts("2026-11-20.1"))!.text).not.toContain(
      "Work done before the plan starts is not covered.",
    );
  });
  it("a version nobody ever used is still not emailed", () => {
    expect(agreementEmail(facts("2025-01-01"))).toBeNull();
    expect(agreementEmail(facts(""))).toBeNull();
  });
});
