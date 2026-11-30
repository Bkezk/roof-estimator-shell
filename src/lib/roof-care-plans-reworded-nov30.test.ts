/**
 * What the three Roof Care plans say they include, after the owner's marked-up sheet of
 * Nov 30, 2026: "The line that's crossed through on roof watch change to recommended list of
 * repairs, on roof care change gutters and scuppers cleaned to cleared and get rid of priority
 * scheduling, and on roof guard get rid of next business day leak with no charge on trips",
 * "essentially anywhere it details what the offer is".
 *
 * The lines live in one place (planIncludes). The public page, the sign-up window, the printed
 * sheet, the agreement and receipt emails and the plan's invoice all read it, so they follow.
 * None of the "new words" tests pass on the code before.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { sheetLine, sheetPlans } from "@/lib/leave-behind";
import {
  everythingIncluded,
  PLAN_PITCH,
  planIncludes,
  type BenefitNumbers,
} from "@/lib/roof-care-benefits";
import { CLEANING_LABEL, CLEANING_QUESTION } from "@/lib/roof-care-cleaning";

// Made-up numbers: no real allowance is written here.
const none = { allowance: 0, leak_calls: 0, storm: 0 };
const care = { allowance: 321, leak_calls: 0, storm: 0 };
const guard = { allowance: 987, leak_calls: 0, storm: 1 };
const NUMBERS: BenefitNumbers = { watch: none, care, guard };
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8").replace(/\s+/g, " ");

describe("Roof Watch", () => {
  it("gives a recommended list of repairs, with no quote for each item", () => {
    expect(planIncludes("watch", none)).toEqual([
      "2 inspections a year, spring and fall",
      "A photo report with a condition grade after each one",
      "A recommended list of repairs",
      "Inspection records kept for your warranty",
    ]);
    expect(planIncludes("watch", none).join(" ")).not.toMatch(/quote/i);
  });
  it("its one line no longer promises what things cost", () => {
    expect(PLAN_PITCH.watch).toBe(
      "We find the problems and give you a recommended list of repairs.",
    );
    expect(PLAN_PITCH.watch).not.toMatch(/cost/i);
  });
});

describe("Roof Care", () => {
  it("drains and scuppers are cleared, and there is no priority scheduling line", () => {
    expect(planIncludes("care", care)).toEqual([
      "Everything in Roof Watch",
      "Drains and scuppers cleared at both inspections",
      "$321 of minor repairs included each year",
    ]);
    expect(planIncludes("care", care).join(" ")).not.toMatch(/priority|cleaned/i);
  });
});

describe("Roof Guard", () => {
  it("has no leak response line and no free trips, with the setup's leak calls at 0", () => {
    const lines = planIncludes("guard", guard);
    expect(lines).toEqual([
      "Everything in Roof Care",
      "Gutters cleaned at both inspections*",
      "$987 of minor repairs included each year",
      "1 storm inspection a year, after a major storm†",
      "A yearly roof budget forecast",
    ]);
    expect(lines.join(" ")).not.toMatch(/leak|trip charge|business-day/i);
  });
  it("nor when the numbers could not be read", () => {
    expect(planIncludes("guard", null).join(" ")).not.toMatch(/leak|trip charge|business-day/i);
  });
  it("leak calls typed above 0 in the setup again are said in plain words, and nothing more", () => {
    const two = planIncludes("guard", { ...guard, leak_calls: 2 });
    expect(two).toContain("No trip charge on 2 leak calls a year");
    expect(planIncludes("guard", { ...guard, leak_calls: 1 })).toContain(
      "No trip charge on 1 leak call a year",
    );
    expect(two.join(" ")).not.toMatch(/business-day|leak response/i);
  });
  it("its one line no longer promises a fast response", () => {
    expect(PLAN_PITCH.guard).toBe(
      "Our fullest plan: gutters cleaned, more repairs included and a storm inspection.",
    );
    expect(PLAN_PITCH.guard).not.toMatch(/fast|response/i);
  });
  it("spelled out in full for the emails and the invoice: the same, with the smaller plans'", () => {
    const all = everythingIncluded("guard", guard);
    expect(all).toContain("A recommended list of repairs");
    expect(all).toContain("Drains and scuppers cleared at both inspections");
    expect(all.join(" ")).not.toMatch(/priority|quote for each|leak|business-day/i);
  });
});

describe("everywhere the offer is detailed reads the same lines", () => {
  it("the printed sheet prints them, with the same words in bold", () => {
    const [w, c, g] = sheetPlans(NUMBERS);
    const texts = (p: { lines: { bold: string; rest: string }[] }) =>
      p.lines.map((l) => l.bold + l.rest);
    expect(texts(w!)).toContain("Recommended list of repairs");
    expect(texts(c!)).toContain("Drains and scuppers cleared at both inspections");
    expect(texts(c!).join(" ")).not.toMatch(/Priority/);
    expect(texts(g!).join(" ")).not.toMatch(/leak|trip charge/i);
    expect(sheetLine("Drains and scuppers cleared at both inspections")).toEqual({
      bold: "Drains and scuppers cleared",
      rest: " at both inspections",
    });
  });
  it("the public page, the window, the emails and the invoice take them from the one place", () => {
    for (const f of [
      "src/components/public/care-page.tsx",
      "src/components/roof-care/plan-card.tsx",
      "src/lib/leave-behind.ts",
    ])
      expect(read(f)).toContain("planIncludes");
    for (const f of ["src/lib/roof-care-email.ts", "src/lib/roof-care-plan-invoice.functions.ts"])
      expect(read(f)).toContain("everythingIncluded");
  });
  it("no file of the site still words the old offer", () => {
    for (const f of [
      "src/lib/roof-care-benefits.ts",
      "src/lib/leave-behind.ts",
      "src/components/public/care-page.tsx",
      "src/lib/roof-care-email.ts",
    ]) {
      const s = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(s).not.toMatch(/Priority scheduling|Next-business-day|quote for each item/);
      expect(s).not.toMatch(/scuppers cleaned/);
    }
  });
});

describe("the inspection asks and reports it in the same word", () => {
  it("the technician's question and the line on the report and the plan", () => {
    expect(CLEANING_QUESTION.drains).toBe("Were the drains and scuppers cleared?");
    expect(CLEANING_LABEL.drains).toBe("Drains and scuppers cleared");
    // The gutters are still cleaned: his sheet marks only the drains' line.
    expect(CLEANING_QUESTION.gutters).toBe("Were the gutters cleaned?");
    expect(CLEANING_LABEL.gutters).toBe("Gutters cleaned");
  });
  it("the database's own refusal asks the same question", () => {
    const sql = read("supabase/migrations/20261130800000_drains_cleared_wording.sql");
    expect(sql).toContain(`v_open := v_open || ' ${CLEANING_QUESTION.drains}';`);
    expect(sql).toContain(`v_open := v_open || ' ${CLEANING_QUESTION.gutters}';`);
    // The rest of the rule is as it was: storm inspections are not asked, each plan is asked
    // what it includes, and the sentence around the questions is the same.
    expect(sql).toContain("if v.kind = 'storm' then return new; end if;");
    expect(sql).toContain("if v.plan in ('care', 'guard') and v.drains_cleaned is null then");
    expect(sql).toContain("if v.plan = 'guard' and v.gutters_cleaned is null then");
    expect(sql).toContain(
      "raise exception 'Not answered yet:% This is a Roof Care plan inspection. Press Open ticket, answer Yes or No in the Checklist step, then finish the ticket.', v_open;",
    );
  });
});
