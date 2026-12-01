/**
 * The words under four of the additional services on the back of the printed sheet, in the
 * owner's own words (Dec 1, 2026): "change the text under reroofs and new roofs to 'A quote for
 * a new roof or a replacement.' under roof inspections replace 'what it needs' with
 * recommendations. under roof care plans change 'the upkeep' to preventative maintance, under
 * gutters and downspouts change 'leaves' to drains from and chang 'the way it should' to as
 * designed."
 *
 * Later that day he asked for the Roof Care plans line to fit on two lines of the sheet and
 * picked "... built in. See the other side." of three shorter versions.
 *
 * None of the "says" tests pass on the code before.
 */
import { describe, expect, it } from "vitest";

import { sheetServices } from "@/lib/leave-behind";

const line = (service: string) => sheetServices([service])[0]!.line;

describe("the back of the sheet: the owner's words", () => {
  it("re-roofs and new roofs", () => {
    expect(line("Roof replacement or new roof quote")).toBe(
      "A quote for a new roof or a replacement.",
    );
  });
  it("roof inspections: a list of recommendations", () => {
    expect(line("Roof inspection")).toBe(
      "A full look at the roof, with a photo report and a list of recommendations.",
    );
  });
  it("Roof Care plans: preventative maintenance", () => {
    expect(line("Roof Care maintenance plan")).toBe(
      "Two inspections a year with preventative maintenance built in. See the other side.",
    );
  });
  it("gutters and downspouts: drains from the roof as designed", () => {
    expect(line("Gutters and downspouts")).toBe(
      "Cleaned, repaired or replaced, so water drains from the roof as designed.",
    );
  });
  it("the other four lines are as they were", () => {
    expect(line("Roof leak or repair")).toBe(
      "Leaks, punctures, open seams and flashing problems, found and fixed.",
    );
    expect(line("Sheet metal and flashing")).toBe(
      "Coping, edge metal, counterflashing and custom metal work.",
    );
    expect(line("Storm damage")).toBe(
      "An inspection after wind or hail, with photos for your records.",
    );
    expect(line("Something else")).toBe(
      "Not sure what it needs? Tell us what you are seeing and we will take a look.",
    );
  });
});
