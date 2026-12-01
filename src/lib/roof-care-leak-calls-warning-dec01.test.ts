/**
 * The warning beside the Setup box "Roof Guard: leak calls per year" (owner, Dec 1, 2026:
 * "go on 1").
 *
 * That day the refund term stopped naming leak call travel, because Roof Guard has no free leak
 * calls. The refund's arithmetic still takes that travel off when a plan has any. So a number
 * above 0 in the box, with the terms as they are, would take money off a refund that the terms do
 * not name: the page says so under the box, before Save.
 *
 * Nothing here exists in the code before.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { draftFrom, settingsFromDraft } from "@/lib/roof-care-form";
import {
  LEAK_CALLS_TERMS_WARNING,
  leakCallsTermsWarning,
  termsNameLeakCallTravel,
} from "@/lib/roof-care-leak-calls-warning";
import { refundLines, ROOF_CARE_TERMS, type RefundWorked } from "@/lib/roof-care-plan";
import { emptyRoofCareSettings } from "@/lib/roof-care-price";
import { ROOF_CARE_TERMS_PAST } from "@/lib/roof-care-terms-history";

describe("the terms in use", () => {
  it("do not name leak call travel, and the set of the morning did", () => {
    expect(termsNameLeakCallTravel(ROOF_CARE_TERMS)).toBe(false);
    expect(termsNameLeakCallTravel(ROOF_CARE_TERMS_PAST["2026-12-01.1"]!)).toBe(true);
    expect(termsNameLeakCallTravel(ROOF_CARE_TERMS_PAST["2026-11-24.2"]!)).toBe(true);
    // The first set of all was written before Roof Guard's leak calls were counted.
    expect(termsNameLeakCallTravel(ROOF_CARE_TERMS_PAST["2026-11-18"]!)).toBe(false);
  });
});

describe("the warning", () => {
  it("is said for any number of free leak calls above 0", () => {
    expect(leakCallsTermsWarning(1)).toBe(LEAK_CALLS_TERMS_WARNING);
    expect(leakCallsTermsWarning(2)).toBe(LEAK_CALLS_TERMS_WARNING);
    expect(leakCallsTermsWarning(0.5)).toBe(LEAK_CALLS_TERMS_WARNING);
  });
  it("is not said at 0, for an empty box or for a box that is not a number", () => {
    expect(leakCallsTermsWarning(0)).toBeNull();
    expect(leakCallsTermsWarning(null)).toBeNull();
    expect(leakCallsTermsWarning(undefined)).toBeNull();
    expect(leakCallsTermsWarning(Number.NaN)).toBeNull();
    expect(leakCallsTermsWarning(-1)).toBeNull();
  });
  it("is gone by itself once the refund term names the travel again", () => {
    const named = ROOF_CARE_TERMS_PAST["2026-12-01.1"]!;
    expect(leakCallsTermsWarning(2, named)).toBeNull();
    expect(leakCallsTermsWarning(2, ROOF_CARE_TERMS)).toBe(LEAK_CALLS_TERMS_WARNING);
  });
  it("says what happens and what to do, in plain words, with no amount", () => {
    expect(LEAK_CALLS_TERMS_WARNING).toBe(
      "With free leak calls, a refund takes off the travel of the leak calls we did not charge, and the plan's terms no longer say so. Have term 9 of the terms changed before you save this number.",
    );
    expect(LEAK_CALLS_TERMS_WARNING).not.toMatch(/\$|\d{2,}/);
  });
});

describe("why it matters: the refund still takes the travel off", () => {
  it("a refund worked with leak call travel lists it as taken off", () => {
    // Made-up amounts: no real price is written here.
    const worked = {
      paid: 777,
      inspections_done: 1,
      storm_counted: 0,
      share: 388.5,
      repairs: 0,
      travel: 43,
      refund: 345.5,
    } as unknown as RefundWorked;
    expect(refundLines(worked).join(" | ")).toContain("Leak call travel that was not charged");
    expect(refundLines({ ...worked, travel: 0 }).join(" | ")).not.toContain("Leak call travel");
  });
});

describe("the Setup page", () => {
  const page = readFileSync(
    resolve(process.cwd(), "src/components/roof-care-settings.tsx"),
    "utf8",
  ).replace(/\s+/g, " ");
  it("reads the number as typed, before Save", () => {
    const typed = (v: string) => {
      const d = draftFrom(emptyRoofCareSettings());
      return settingsFromDraft({ ...d, values: { ...d.values, guard_leak_calls: v } }).settings
        .guard_leak_calls;
    };
    expect(leakCallsTermsWarning(typed("2"))).toBe(LEAK_CALLS_TERMS_WARNING);
    expect(leakCallsTermsWarning(typed("0"))).toBeNull();
    expect(leakCallsTermsWarning(typed(""))).toBeNull();
    expect(leakCallsTermsWarning(typed("two"))).toBeNull();
    expect(page).toContain("leakCallsTermsWarning(read.settings.guard_leak_calls)");
  });
  it("draws it right under the leak calls box, as an alert", () => {
    expect(page).toContain('{k === "guard_leak_calls" && leakWarning && (');
    expect(page).toMatch(/role="alert"[^>]*data-leak-calls-warning/);
  });
});
