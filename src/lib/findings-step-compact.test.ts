/**
 * The Findings step on a phone (owner, Oct 28: "the findings tab is a bit awkward as well on
 * mobile, is there a better more efficient layout?"). Nine stacked pieces became one screen:
 *
 *   1. The camera button sits at the right of the "Findings" heading; the notes box is under it,
 *      the thumbnails under that (PhotoRoll `heading` / children). No "Optional" word there.
 *   2. Recommend repairs / Recommend new roof are two press-to-select buttons side by side.
 *   3. Inspected (date, Today) and Grade (A–F) carry their label in the row, not above.
 *   4. "Nothing to add" is a button as big as Next, beside it (owner, later that day: "should be
 *      a noticeable button … skipping would be common"), only while the step is blank — no note,
 *      neither recommendation, no picture (findingsBlank) — then the mark with Undo under them.
 *   5. The Inspection report button is gone from the step: the header's Documents dialog has it
 *      (owner: "why is there an inspection report button even in that step?").
 *
 * Owner, Dec 4, 2026 ("go on 5"): the step is one question first, "What does the roof need?",
 * with three full-width answers ("Nothing right now, it's in good shape", "Repairs", "A new
 * roof"); one answer picked lets the technician go on (roofNeedAnswered). The two side-by-side
 * recommendations (2) became two of the answers, and "Nothing to add" (4) and findingsBlank are
 * gone: "Nothing right now" is that answer. The note is "Anything the checklist didn't cover",
 * optional. Pinned in detail in closeout-dec04.test.ts.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { roofNeedAnswered } from "@/lib/closeout-steps";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const step = read("src/components/service/inspection-closeout.tsx");
const form = read("src/components/service/closeout.tsx");
const section = read("src/components/service/inspection-section.tsx");
const steps = read("src/lib/closeout-steps.ts");

describe("roofNeedAnswered: the step waits for one answer (Dec 4, 2026; findingsBlank before)", () => {
  const blank = { notesSkipped: false, recommendRepairs: false, recommendNewRoof: false };
  it("no answer picked: not answered", () => {
    expect(roofNeedAnswered(blank)).toBe(false);
  });
  it("any one of the three answers is enough", () => {
    expect(roofNeedAnswered({ ...blank, notesSkipped: true })).toBe(true);
    expect(roofNeedAnswered({ ...blank, recommendRepairs: true })).toBe(true);
    expect(roofNeedAnswered({ ...blank, recommendNewRoof: true })).toBe(true);
  });
  it("an unknown recommendation (undefined before the checklist loads) still counts as not given", () => {
    expect(roofNeedAnswered({ ...blank, recommendRepairs: undefined })).toBe(false);
  });
  it("findingsBlank, the old 'Nothing to add' rule, is gone", () => {
    expect(steps).not.toContain("findingsBlank");
    expect(form).not.toContain("findingsBlank");
  });
});

describe("the Findings step's markup", () => {
  const findings = step.slice(
    step.indexOf("export function InspectionFindingsStep("),
    step.indexOf("const ROOF_NEEDS"),
  );
  it("the camera beside the heading, the notes box inside the roll; since Dec 4, 2026 the note says optional", () => {
    expect(findings).toMatch(
      /heading=\{\s*<Label htmlFor="co-findings">\s*Anything the checklist didn't cover\{" "\}\s*<span className="text-xs font-normal text-muted-foreground">optional<\/span>\s*<\/Label>\s*\}/,
    );
    expect(findings).not.toContain(">Additional findings</Label>");
    expect(findings).toMatch(/<PhotoRoll[\s\S]*?>\s*<Textarea[\s\S]*?<\/PhotoRoll>/);
    const roll = step.slice(
      step.indexOf("function PhotoRoll("),
      step.indexOf("// Step 2 · Checklist"),
    );
    expect(roll).toContain('data-line="roll-heading"');
    expect(roll).toMatch(/\{!heading && \(\s*<div className="flex flex-wrap items-center gap-2">/);
    expect(roll).toContain("{children}");
  });
  it("the recommendations are two of the three answers to one question, full width, pressed state spoken (Dec 4, 2026)", () => {
    expect(findings).not.toContain('data-section="recommendations"');
    expect(findings).toContain('<fieldset className="space-y-2" data-section="roof-need">');
    expect(findings).toContain("{ROOF_NEED_QUESTION}</legend>");
    expect(findings).not.toContain("<Switch");
    expect(step).not.toContain("function RecommendButton(");
    expect(step).toMatch(/function RoofNeedButton\([\s\S]*?aria-pressed=\{on\}/);
    expect(step).toMatch(/function RoofNeedButton\([\s\S]*?w-full/);
    expect(findings).toContain("onPress={() => onNeed(pressRoofNeed(need, k))}");
  });
  it("Inspected and Grade carry their labels in the row", () => {
    const details = section.slice(
      section.indexOf("export function InspectionDetails("),
      section.indexOf("function GradeButton("),
    );
    expect(details).toMatch(
      /<Label htmlFor=\{dateId\} className="w-\[4.25rem\] shrink-0 sm:w-auto">\s*Inspected\s*<\/Label>/,
    );
    expect(details).toContain('aria-label="Property inspected"');
    expect(details).toMatch(/aria-label="Property grade"[\s\S]*?>\s*Grade\s*<\/span>/);
    // Blank until chosen (owner: number boxes and dates never pre-filled).
    expect(details).toContain("value={draft.inspectedOn}");
    expect(details).not.toContain("defaultValue");
  });
  it("Nothing to add, its button beside Next and its mark with Undo, are gone (Dec 4, 2026): 'Nothing right now' is an answer", () => {
    expect(step).not.toContain("NothingToAddButton");
    expect(step).not.toContain("NothingToAddMark");
    // (Only the header comment still names the old mark.)
    expect(findings).not.toContain("Nothing to add");
    for (const src of [step, form]) {
      expect(src).not.toContain('data-line="nothing-to-add"');
      expect(src).not.toMatch(/>\s*Nothing to add\s*</);
    }
    expect(form).not.toContain("NothingToAddButton");
    expect(form).not.toContain("NothingToAddMark");
    expect(form).toMatch(/<StepCard \{\.\.\.card\("findings"\)\} icon=\{ClipboardList\}>/);
    // The StepCard keeps its `beside` / `footer` slots for other steps.
    expect(form).toMatch(/<div className="flex gap-2" data-line="step-buttons">\s*\{beside\}/);
    expect(form).toMatch(
      /\{\(missing !== null \|\| footer\) && \(\s*<div[^>]*data-line="step-footer"[\s\S]*?\{footer\}/,
    );
  });
  it("the Inspection report button is not on the step (the header's Documents dialog has it)", () => {
    expect(form).not.toContain("InspectionReportButton");
    expect(read("src/components/service/ticket-header-actions.tsx")).toContain(
      "<InspectionReportButton",
    );
  });
});
