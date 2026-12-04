/**
 * The plan's terms, changed at the owner's word on Dec 1, 2026: "lets update the terms of the
 * plan. for number 9 'either of us' should be replaced with Either Party. on number 11 figure
 * out a way to add there is no guarantee every problem will be found and we are not responsible
 * for leaks or consequential damage from leaks from a condition that we did not discover."
 *
 * Later that day he was shown both terms and two things to decide, and said "go on 1 and 2":
 * 1. the last term also names a leak from a condition we reported and the customer chose not to
 * repair; 2. term 9 no longer takes "any leak call travel we did not charge" off a refund (Roof
 * Guard has had no free leak calls since Nov 30).
 *
 * A change of words is a new version (2026-12-01.1, then 2026-12-01.2): a plan signed under a
 * set before keeps that set, word for word, in its agreement email.
 *
 * None of the "new words" tests pass on the code before.
 *
 * Dec 4, 2026: the terms moved on to 2026-12-04.1 (automatic renewal: term 10's first sentence
 * and a twelfth term; roof-care-auto-renew-dec04.test.ts). The set of Dec 1 is filed word for
 * word as 2026-12-01.2, and is what "the Dec 1 words" below are read from; terms 9 and 11 are
 * still the words in use.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { agreementEmail, TERMS_BY_VERSION, type PlanEmailFacts } from "@/lib/roof-care-email";
import { ROOF_CARE_TERMS, ROOF_CARE_TERMS_VERSION } from "@/lib/roof-care-plan";
import { ROOF_CARE_TERMS_PAST } from "@/lib/roof-care-terms-history";
import { careStartsItself, type CareSignUpPrefill } from "@/lib/public-requests";

const TERM_9 =
  "Either party can end the plan in writing. We refund the share for inspections not yet done, less any minor repairs the plan has already covered. A storm inspection counts as an inspection done. A year paid by card is refunded less the card processing fee on the amount refunded.";
const TERM_11 =
  "The plan is not a warranty or insurance and does not cover replacing the roof. An inspection is a visual check on the day of the visit, and there is no guarantee that every problem will be found. We are not responsible for leaks, or for consequential damage from leaks, from a condition that we did not discover. We are also not responsible for leaks from a condition we reported and you chose not to repair.";

// Made-up numbers and names: no real price or customer is written here.
const facts = (terms_version: string): PlanEmailFacts => ({
  plan: "care",
  plan_number: 1007,
  site: "Main plant",
  address: "120 Mill St, London, KY 40741",
  agreed_by: "Pat Smith",
  signed_on: "2026-12-01",
  price: 1111,
  pay_method: "check",
  first_visit: "window",
  first_days: null,
  terms_version,
  benefits: null,
  company: "JBK Roofing",
  contact: "888-555-0100",
});

describe("the new words", () => {
  it("term 9 says either party", () => {
    expect(ROOF_CARE_TERMS[8]).toBe(TERM_9);
    expect(ROOF_CARE_TERMS.join(" ")).not.toMatch(/Either of us/i);
  });
  it("term 9 takes no leak call travel off a refund (go on 2)", () => {
    expect(ROOF_CARE_TERMS.join(" ")).not.toMatch(/leak call/i);
    // What a refund is still less: the minor repairs covered, and the card fee on a card year.
    expect(TERM_9).toContain(
      "We refund the share for inspections not yet done, less any minor repairs the plan has already covered.",
    );
    expect(TERM_9).toContain("A storm inspection counts as an inspection done.");
    expect(TERM_9).toContain("less the card processing fee on the amount refunded");
  });
  it("term 11 names a leak from a condition we reported and they did not repair (go on 1)", () => {
    expect(
      TERM_11.endsWith(
        " We are also not responsible for leaks from a condition we reported and you chose not to repair.",
      ),
    ).toBe(true);
  });
  it("term 11: no guarantee every problem is found, and leaks from a condition not discovered", () => {
    expect(ROOF_CARE_TERMS[10]).toBe(TERM_11);
    expect(TERM_11).toContain("there is no guarantee that every problem will be found");
    expect(TERM_11).toContain(
      "We are not responsible for leaks, or for consequential damage from leaks, from a condition that we did not discover.",
    );
    // What the term already said is kept: not a warranty, a visual check on the day.
    expect(TERM_11).toContain("The plan is not a warranty or insurance");
    expect(TERM_11).toContain("An inspection is a visual check on the day of the visit");
  });
  it("it is a new version, and still eleven terms with no amount in them", () => {
    // Dec 4, 2026: the set of Dec 1 is filed as 2026-12-01.2, eleven terms; the set in use is
    // 2026-12-04.1 with a twelfth.
    const dec1 = ROOF_CARE_TERMS_PAST["2026-12-01.2"]!;
    expect(dec1).toHaveLength(11);
    expect(dec1.join(" ")).not.toMatch(/\$\s?\d/);
    expect(ROOF_CARE_TERMS_VERSION).toBe("2026-12-04.1");
    expect(ROOF_CARE_TERMS).toHaveLength(12);
    expect(ROOF_CARE_TERMS.join(" ")).not.toMatch(/\$\s?\d/);
  });
  it("only terms 9 and 11 changed", () => {
    const before = ROOF_CARE_TERMS_PAST["2026-11-24.2"]!;
    const dec1 = ROOF_CARE_TERMS_PAST["2026-12-01.2"]!;
    expect(before).toHaveLength(11);
    dec1.forEach((line, i) => {
      if (i !== 8 && i !== 10) expect(line, `term ${i + 1}`).toBe(before[i]);
    });
    expect(dec1[8]).toBe(TERM_9);
    expect(dec1[10]).toBe(TERM_11);
    // Dec 4, 2026: of the Dec 1 set, only term 10 moved since, and a twelfth was added.
    ROOF_CARE_TERMS.slice(0, 11).forEach((line, i) => {
      if (i !== 9) expect(line, `term ${i + 1}`).toBe(dec1[i]);
    });
  });
});

describe("a plan signed before keeps the words it agreed to", () => {
  it("the set before is filed word for word under its version", () => {
    const before = ROOF_CARE_TERMS_PAST["2026-11-24.2"]!;
    expect(before[8]).toMatch(/^Either of us can end the plan in writing\. /);
    // The first Dec 1 set changed two words of it; the second took the leak call travel out.
    const mid = ROOF_CARE_TERMS_PAST["2026-12-01.1"]!;
    expect(before[8]!.replace("Either of us", "Either party")).toBe(mid[8]);
    expect(mid[8]!.replace(" and any leak call travel we did not charge", "")).toBe(TERM_9);
    expect(
      mid[10] +
        " We are also not responsible for leaks from a condition we reported and you chose not to repair.",
    ).toBe(TERM_11);
    ROOF_CARE_TERMS_PAST["2026-12-01.2"]!.forEach((line, i) => {
      if (i !== 8 && i !== 10) expect(line, `term ${i + 1}`).toBe(mid[i]);
    });
    expect(before[10]).toBe(
      "The plan is not a warranty or insurance and does not cover replacing the roof. An inspection is a visual check on the day of the visit and cannot find every problem. We are not responsible for leaks or for damage from a leak or from a condition we did not find.",
    );
  });
  it("its agreement email prints the old words, and a new plan's prints the new ones", () => {
    const old = agreementEmail(facts("2026-11-24.2"))!;
    expect(old.text).toContain("Terms version 2026-11-24.2.");
    expect(old.text).toContain("Either of us can end the plan in writing.");
    expect(old.text).not.toContain("Either party");
    expect(old.text).not.toContain("no guarantee that every problem");

    // A plan signed under the first Dec 1 set, if one ever was, keeps the leak call travel.
    const mid = agreementEmail(facts("2026-12-01.1"))!;
    expect(mid.text).toContain("Terms version 2026-12-01.1.");
    expect(mid.text).toContain("any leak call travel we did not charge");
    expect(mid.text).not.toContain("you chose not to repair");

    // Dec 4, 2026: a plan signed under the Dec 1 words keeps them, with no automatic renewal
    // term; a new plan's agreement prints the set in use.
    const dec1 = agreementEmail(facts("2026-12-01.2"))!;
    expect(dec1.text).toContain("Terms version 2026-12-01.2.");
    expect(dec1.text).toContain(TERM_9);
    expect(dec1.text).toContain(TERM_11);
    expect(dec1.text).not.toContain("Automatic renewal is your choice");

    const now = agreementEmail(facts(ROOF_CARE_TERMS_VERSION))!;
    expect(now.text).toContain("Terms version 2026-12-04.1.");
    expect(now.text).not.toContain("leak call");
    expect(now.text).toContain(TERM_9);
    expect(now.text).toContain(TERM_11);
    expect(now.html).toContain("Either party can end the plan in writing.");
    expect(now.text).not.toContain("Either of us");
    expect(TERMS_BY_VERSION[ROOF_CARE_TERMS_VERSION]).toBe(ROOF_CARE_TERMS);
  });
});

describe("everywhere the terms are shown reads the one list", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
  it("the public page and the sign-up window print ROOF_CARE_TERMS, and type no term of their own", () => {
    for (const f of [
      "src/components/public/care-page.tsx",
      "src/components/roof-care/plan-card.tsx",
    ]) {
      const s = read(f);
      expect(s, f).toContain("ROOF_CARE_TERMS.map(");
      expect(s, f).not.toMatch(/Either of us|Either party|not a warranty or insurance/);
    }
  });
  it("the public page sends the version in use, and the server turns down an older one", () => {
    expect(read("src/components/public/care-page.tsx")).toContain(
      "terms_version: ROOF_CARE_TERMS_VERSION",
    );
    expect(read("src/lib/public-forms.functions.ts")).toContain(
      "if (d.terms_version !== ROOF_CARE_TERMS_VERSION) throw new Error(PUBLIC_TERMS_MOVED);",
    );
  });
  it("a request ticked under the terms before does not start a plan by itself", () => {
    const p = {
      plan: "care",
      sqft: 12345,
      agreed_by: "Pat Smith",
      terms_version: "2026-11-24.2",
    } as unknown as CareSignUpPrefill;
    expect(careStartsItself(p, ROOF_CARE_TERMS_VERSION).ok).toBe(false);
    expect(
      careStartsItself({ ...p, terms_version: ROOF_CARE_TERMS_VERSION }, "2026-11-24.2").ok,
    ).toBe(false);
  });
});
