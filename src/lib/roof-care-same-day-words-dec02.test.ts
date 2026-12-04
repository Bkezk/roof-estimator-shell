/**
 * The same day inspection's words (owner, Dec 2, 2026: "go on 1"; the words he approved: "the
 * same day when we receive your payment that day before noon, otherwise in the inspection
 * window").
 *
 * Since that day the same day inspection stands only when the plan is paid on the day it was
 * signed and not past noon; any other payment puts the first inspection in the inspection
 * window (roof_care_start, 20261202600000). Three places still promised the same day whatever
 * happened: the waiting plan and the agreement email ("First inspection: as soon as the payment
 * is received."), the choice on the sign-up ("As soon as your payment is received") and the
 * dates line under it ("Inspection 1: Due <today> … counted from the day it is received").
 *
 * None of these pass on the code before: the two words of the choice and the dates line did
 * not exist, and the sentence read "as soon as the payment is received". The plan's terms are
 * not touched: none of them promises a same day inspection, and a test here says so.
 *
 * Every name and number below is made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { agreementEmail, type PlanEmailFacts } from "@/lib/roof-care-email";
import {
  DATES_FROM_PAYMENT,
  DATES_SAME_DAY,
  datesFromPayment,
  firstVisitWords,
  planDates,
  ROOF_CARE_TERMS,
  ROOF_CARE_TERMS_VERSION,
} from "@/lib/roof-care-plan";
import { SAME_DAY_CHOICE, SAME_DAY_OTHERWISE } from "@/lib/roof-care-same-day";
import { ROOF_CARE_TERMS_PAST } from "@/lib/roof-care-terms-history";

const flat = (s: string) => s.replace(/\s+/g, " ");
const CARD = flat(readFileSync("src/components/roof-care/plan-card.tsx", "utf8"));
const EMAIL = flat(readFileSync("src/lib/roof-care-email.ts", "utf8"));

describe("what a waiting plan and the agreement say of a same day inspection", () => {
  it("names the day it was signed, noon, and the inspection window", () => {
    expect(firstVisitWords("now", null, "2026-12-02")).toBe(
      "First inspection: the same day when the payment is received on Dec 2, 2026 before noon, otherwise in the inspection window.",
    );
  });
  it("with no day handed in it still says that day, before noon, otherwise the window", () => {
    expect(firstVisitWords("now", null)).toBe(
      "First inspection: the same day when the payment is received that day before noon, otherwise in the inspection window.",
    );
  });
  it("no longer promises the same day whatever happens", () => {
    for (const s of [firstVisitWords("now", null), firstVisitWords("now", null, "2026-12-02")]) {
      expect(s.toLowerCase()).not.toContain("as soon as");
      expect(s).toContain("before noon");
      expect(s).toContain("otherwise in the inspection window");
    }
  });
  it("the other two choices read as they did, whether a day is handed in or not", () => {
    for (const day of [undefined, "2026-12-02"]) {
      expect(firstVisitWords("days", 10, day)).toBe(
        "First inspection: 10 days after the payment is received. We will do our best to come on that day, but we cannot guarantee the date.",
      );
      expect(firstVisitWords("window", null, day)).toBe(
        "First inspection: in the inspection window open when the payment is received, if two weeks of it are left. Otherwise in the next one.",
      );
    }
  });
  it("the waiting plan and the agreement email hand in the day the plan was signed", () => {
    expect(CARD).toContain("{firstVisitWords(plan.first_visit, plan.first_days, plan.signed_on)}");
    expect(EMAIL).toContain("firstVisitWords(f.first_visit, f.first_days, f.signed_on)");
  });
});

describe("the agreement email of a plan signed with the same day inspection", () => {
  const facts: PlanEmailFacts = {
    plan: "care",
    plan_number: 1234,
    site: "Plant 2",
    address: "200 S Main St, London, KY 40741",
    agreed_by: "Pat Smith",
    signed_on: "2026-12-02",
    price: 210,
    pay_method: "check",
    first_visit: "now",
    first_days: null,
    terms_version: ROOF_CARE_TERMS_VERSION,
    benefits: null,
    company: "Made Up Roofing",
    contact: "",
  };
  const email = agreementEmail(facts)!;
  it("says when the same day stands, in both copies", () => {
    const words =
      "the same day when the payment is received on Dec 2, 2026 before noon, otherwise in the inspection window.";
    expect(email.text).toContain(`First inspection: ${words}`);
    expect(email.html).toContain(words);
  });
  it("and nowhere says as soon as the payment is received", () => {
    expect(email.text.toLowerCase()).not.toContain("as soon as");
    expect(email.html.toLowerCase()).not.toContain("as soon as");
  });
});

describe("the choice on the sign-up", () => {
  it("is short, and says today before noon", () => {
    expect(SAME_DAY_CHOICE).toBe("The same day, if your payment is received today before noon");
    expect(SAME_DAY_OTHERWISE).toBe("Otherwise your first inspection is in the inspection window.");
  });
  it("is the label of the first choice, with the otherwise part in a muted line under it", () => {
    expect(CARD).toContain("now: SAME_DAY_CHOICE,");
    expect(CARD).not.toContain("As soon as your payment is received");
    expect(CARD).toContain(
      '{c === "now" && ( <p className="pl-6 text-sm text-muted-foreground" data-sign-line="same-day-otherwise" > {SAME_DAY_OTHERWISE} </p> )}',
    );
  });
});

describe("the dates line under the choices", () => {
  it("with the same day picked, the dates are said to hold for a payment today before noon", () => {
    expect(DATES_SAME_DAY).toBe(
      "These dates are for a payment received today before noon. Otherwise your first inspection is in the inspection window, and the dates are counted from the day your payment is received.",
    );
    expect(datesFromPayment("now")).toBe(DATES_SAME_DAY);
  });
  it("with a set number of days or the window picked, it reads as it did", () => {
    expect(DATES_FROM_PAYMENT).toBe(
      "These dates are for a payment received today. They are counted from the day it is received.",
    );
    expect(datesFromPayment("days")).toBe(DATES_FROM_PAYMENT);
    expect(datesFromPayment("window")).toBe(DATES_FROM_PAYMENT);
    expect(datesFromPayment(null)).toBe(DATES_FROM_PAYMENT);
  });
  it("the sign-up draws the line the picked choice calls for", () => {
    expect(CARD).toContain("{datesFromPayment(first)}");
    expect(CARD).not.toContain("{DATES_FROM_PAYMENT}");
  });
  it("only the words changed: the dates are still worked for a payment received today", () => {
    expect(planDates("2026-12-02", "now", null)?.first).toEqual({
      from: "2026-12-02",
      to: "2026-12-02",
    });
  });
});

describe("what was left alone", () => {
  it("nothing shown has a dash, an arrow, or sends anybody to the office", () => {
    for (const s of [
      SAME_DAY_CHOICE,
      SAME_DAY_OTHERWISE,
      DATES_SAME_DAY,
      firstVisitWords("now", null, "2026-12-02"),
    ]) {
      expect(s).not.toMatch(/[—–→]|->/);
      expect(s.toLowerCase()).not.toContain("office");
    }
  });
  it("no term of the plan promises a same day inspection, and the terms are as they were", () => {
    // Dec 4, 2026: version 2026-12-04.1 (automatic renewal) came after; it promises no same
    // day inspection either. The Dec 2 work changed no term: the set of that day is filed.
    expect(ROOF_CARE_TERMS_VERSION).toBe("2026-12-04.1");
    expect(ROOF_CARE_TERMS_PAST["2026-12-01.2"]).toBeDefined();
    for (const t of [...ROOF_CARE_TERMS, ...ROOF_CARE_TERMS_PAST["2026-12-01.2"]!]) {
      expect(t.toLowerCase()).not.toContain("same day");
      expect(t.toLowerCase()).not.toContain("as soon as");
    }
  });
});
