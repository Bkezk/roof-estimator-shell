/**
 * The words on a Roof Care plan's invoice (owner, Nov 30, 2026, reading his test plan's invoice:
 * "the description of the invoice needs to be better it just says 'Roof Care plan RC-1005, for
 * one year, on about 1,700 sq ft of roof. The plan year starts the day this invoice is paid.'
 * it doesnt say which roof care plan they chose and the details dont say whats included").
 *
 * "Roof Care" names one plan and all three together, so the old line did not say which. None of
 * these pass on the code before.
 */
// Nov 30, 2026 (owner's marked-up sheet): the drains and scuppers are "cleared", Roof Watch
// gives "a recommended list of repairs", Roof Care has no "Priority scheduling" line, and Roof
// Guard has no leak response line while its leak calls are 0. The words pinned below follow.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { everythingIncluded } from "@/lib/roof-care-benefits";
import { planInvoiceDescription } from "@/lib/roof-care-plan-invoice.functions";

// Made-up numbers: no real allowance is written here.
const NUMBERS = { allowance: 321, leak_calls: 2, storm: 1 };
const words = (plan: string, more: object = {}) =>
  planInvoiceDescription({ plan, plan_number: 1005, roof_sqft: 1700, ...more });

describe("the plan invoice says which plan was chosen", () => {
  it("each of the three is named as one of the three", () => {
    expect(words("watch").split("\n")[0]).toBe(
      "Plan RC-1005: the Roof Watch plan, one of our three Roof Care plans, for one year, on about 1,700 sq ft of roof. The plan year starts the day this invoice is paid.",
    );
    expect(words("care").split("\n")[0]).toContain("the Roof Care plan, one of our three");
    expect(words("guard").split("\n")[0]).toContain("the Roof Guard plan, one of our three");
  });
  it("the old line, which could be read as any of them, is gone", () => {
    expect(words("care")).not.toContain("Roof Care plan RC-1005");
  });
});

describe("the plan invoice says what the plan includes", () => {
  it("a heading with the plan's name, then a line for each thing", () => {
    const lines = words("care", { benefits: NUMBERS }).split("\n");
    expect(lines[1]).toBe("");
    expect(lines[2]).toBe("What the Roof Care plan includes:");
    expect(lines.slice(3, 3 + everythingIncluded("care", NUMBERS).length)).toEqual(
      everythingIncluded("care", NUMBERS).map((l) => `- ${l}`),
    );
  });
  it("spelled out, never 'Everything in ...': the smaller plan's lines are listed too", () => {
    const w = words("care", { benefits: NUMBERS });
    expect(w).not.toContain("Everything in");
    expect(w).toContain("- 2 inspections a year, spring and fall");
    expect(w).toContain("- Drains and scuppers cleared at both inspections");
  });
  it("the plan's own numbers are in it when they are handed in", () => {
    expect(words("care", { benefits: NUMBERS })).toContain(
      "- $321 of minor repairs included each year",
    );
    const guard = words("guard", { benefits: NUMBERS });
    expect(guard).toContain("No trip charge on 2 leak calls a year");
    expect(guard).toContain("- 1 storm inspection a year, after a major storm**");
  });
  it("without the numbers the lines say it without a number, and nothing is made up", () => {
    const w = words("care");
    expect(w).toContain("- Minor repairs included each year");
    expect(w).not.toMatch(/\$\d/);
  });
  it("the small print that belongs to the lines follows them, and only that", () => {
    const care = words("care", { benefits: NUMBERS });
    expect(care).toContain("Minor repairs are valued at our standard rates.");
    expect(care).not.toContain("* Gutters that can be reached");
    const guard = words("guard", { benefits: NUMBERS });
    expect(guard).toContain("* Gutters that can be reached without a lift");
    expect(guard).toContain("** Call us after the storm to ask for your inspection.");
    // The printed invoice has no dagger: every letter here is one it can draw.
    expect(guard).toMatch(/^[\u0020-\u00ff\n]+$/);
    expect(care).toMatch(/^[\u0020-\u00ff\n]+$/);
    // Roof Watch has no repairs and no marked line: no small print.
    expect(words("watch").split("\n").at(-1)).toMatch(/^- /);
  });
  it("a renewal says when the new year starts, and lists the same", () => {
    const w = words("care", { renews_from: "2028-01-10", benefits: NUMBERS });
    expect(w.split("\n")[0]).toBe(
      "Plan RC-1005: the Roof Care plan, one of our three Roof Care plans, renewed for one year, on about 1,700 sq ft of roof. The new plan year starts Jan 10, 2028, or the day this invoice is paid when that is later.",
    );
    expect(w).toContain("What the Roof Care plan includes:");
  });
  it("a plan that is none of the three still gets its first line, and no list", () => {
    expect(words("mystery").split("\n")).toHaveLength(1);
  });
});

describe("the invoice is made with the plan's own numbers", () => {
  const src = readFileSync(
    resolve(process.cwd(), "src/lib/roof-care-plan-invoice.functions.ts"),
    "utf8",
  ).replace(/\s+/g, " ");
  it("read from the plan as it was signed", () => {
    expect(src).toContain("renewal_owed, repair_allowance, free_travel_calls, storm_included");
    expect(src).toContain("allowance: Math.max(0, Number(plan.repair_allowance) || 0),");
    expect(src).toContain(
      "leak_calls: Math.max(0, Math.round(Number(plan.free_travel_calls) || 0)),",
    );
    expect(src).toContain("storm: Math.max(0, Math.round(Number(plan.storm_included) || 0)),");
  });
  it("the printed invoice keeps the lines apart", () => {
    const pdf = readFileSync(resolve(process.cwd(), "src/lib/invoices.server.ts"), "utf8");
    expect(pdf).toContain("doc.paragraph(invoice.description, M, right - M, 10);");
  });
});
