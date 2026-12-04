/**
 * The technician's close-out, four changes (owner, Dec 4, 2026: "go on 1, 2, 3, 4, 5"; items 2 to
 * 5 are these):
 *
 *   2. The repair boxes say what is needed. "What was wrong" says optional; "What you did to fix
 *      it" says Required and, while empty on The work, is outlined in amber with "Needed before
 *      the next step." The Before / After photo the step waits for is outlined with "· Required".
 *      The line under Next is a button, "Still needed: … Tap here to go to it.", that opens and
 *      scrolls to the first repair still missing something (firstRepairMissing).
 *   3. The Time step. The travel estimate is no longer a prefilled form whose "Add travel" had to
 *      be pressed: it is a line that saves itself when Next is pressed (or before Complete), with
 *      "Change hours" and "No travel". With the clock used there is no estimate, and a green line
 *      says the clock logs the time (travelOffered, useTravelSuggestion).
 *   4. The closing notes are optional: step 6 is always done, its Skip button is gone.
 *   5. An inspection's findings step is one question, "What does the roof need?", with three
 *      answers: "Nothing right now, it's in good shape", "Repairs", "A new roof". One answer lets
 *      the technician go on; a note or a picture alone does not (pressRoofNeed, roofNeedAnswered).
 *
 * The rules are pure (closeout-steps.ts, travel-suggestion.ts travelOffered); the screens are pinned
 * by their markup, the house style.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import {
  INSPECTION_STEPS,
  ROOF_NEED_LABELS,
  ROOF_NEED_QUESTION,
  firstOpenStep,
  firstRepairMissing,
  pressRoofNeed,
  roofNeedAnswered,
  stepDone,
  stepMissing,
  stepOf,
  stepSummary,
  type RoofNeedState,
  type StepState,
} from "@/lib/closeout-steps";
import { travelOffered } from "@/components/service/travel-suggestion";

const read = (p: string) => readFileSync(p, "utf8");
const closeout = read("src/components/service/closeout.tsx");
const inspection = read("src/components/service/inspection-closeout.tsx");
const shared = read("src/components/service/field-shared.tsx");
const travelHook = read("src/components/service/travel-suggestion.ts");
const steps = read("src/lib/closeout-steps.ts");
const form = closeout.slice(
  closeout.indexOf("function CloseoutForm("),
  closeout.indexOf("// (b) Repairs"),
);
const stepCard = closeout.slice(
  closeout.indexOf("function StepCard("),
  closeout.indexOf("function CloseoutForm("),
);
const repairCard = closeout.slice(
  closeout.indexOf("function RepairCard("),
  closeout.indexOf("function SignatureSection("),
);

/** A repair ticket with everything through step 5 done; the notes blank, unsigned. */
const repair: StepState = {
  finished: false,
  crewAnswered: true,
  serviceType: "repair",
  repairs: [{ id: "r1", resolution_text: "Patched." }],
  photos: [
    { repair_id: "r1", role: "before" },
    { repair_id: "r1", role: "after" },
  ],
  materialsTouched: true,
  timeHours: 1.5,
  onSiteAt: null,
  closingNotes: "",
  notesSkipped: false,
  signaturePath: null,
  crewOthers: 0,
  materialItems: 1,
  signedBy: "",
};
/** An inspection with the checklist saved and time on it; the findings question not answered. */
const insp: StepState = {
  ...repair,
  serviceType: "inspection",
  repairs: [],
  photos: [],
  checklist: [{ status: "ok" }],
  checklistSaved: true,
  recommendRepairs: false,
  recommendNewRoof: false,
};
const none: RoofNeedState = { nothing: false, repairs: false, roof: false };

// ── 5. What does the roof need? ─────────────────────────────────────────────────────────────

describe("item 5: pressRoofNeed — what a press on one of the three answers does", () => {
  it("the question and its three answers, in the owner's words", () => {
    expect(ROOF_NEED_QUESTION).toBe("What does the roof need?");
    expect(ROOF_NEED_LABELS).toEqual({
      nothing: "Nothing right now, it's in good shape",
      repairs: "Repairs",
      roof: "A new roof",
    });
  });
  it("Nothing right now stands alone: it clears Repairs and A new roof", () => {
    expect(pressRoofNeed(none, "nothing")).toEqual({ nothing: true, repairs: false, roof: false });
    expect(pressRoofNeed({ nothing: false, repairs: true, roof: true }, "nothing")).toEqual({
      nothing: true,
      repairs: false,
      roof: false,
    });
  });
  it("pressing Nothing right now again un-picks it", () => {
    expect(pressRoofNeed({ ...none, nothing: true }, "nothing")).toEqual(none);
  });
  it("Repairs and A new roof toggle, go together, and clear Nothing right now", () => {
    const r = pressRoofNeed(none, "repairs");
    expect(r).toEqual({ nothing: false, repairs: true, roof: false });
    const both = pressRoofNeed(r, "roof");
    expect(both).toEqual({ nothing: false, repairs: true, roof: true });
    expect(pressRoofNeed(both, "repairs")).toEqual({ nothing: false, repairs: false, roof: true });
    expect(pressRoofNeed({ ...none, nothing: true }, "roof")).toEqual({
      nothing: false,
      repairs: false,
      roof: true,
    });
    expect(pressRoofNeed({ ...none, nothing: true }, "repairs")).toEqual({
      nothing: false,
      repairs: true,
      roof: false,
    });
  });
});

describe("item 5: the findings step is done only once the question is answered", () => {
  it("no answer: not answered, the step waits and says so", () => {
    expect(roofNeedAnswered(insp)).toBe(false);
    expect(stepDone("findings", insp)).toBe(false);
    expect(stepMissing("findings", insp)).toBe("Answer what the roof needs");
    expect(firstOpenStep(insp)).toBe("findings");
  });
  it("a note alone does NOT count", () => {
    const noted = { ...insp, closingNotes: "Ponding at the east drain." };
    expect(roofNeedAnswered(noted)).toBe(false);
    expect(stepDone("findings", noted)).toBe(false);
  });
  it("a picture alone does NOT count (StepState has no findingsPhotos any more)", () => {
    // A picture on the findings roll used to count (findingsPhotos); the field is gone.
    const withPicture = { ...insp, photos: [{ repair_id: null, role: "other" }] };
    expect(stepDone("findings", withPicture)).toBe(false);
    expect(steps).not.toContain("findingsPhotos");
    expect(closeout).not.toContain("findingsPhotos");
  });
  it("any one answer counts", () => {
    for (const s of [
      { ...insp, notesSkipped: true },
      { ...insp, recommendRepairs: true },
      { ...insp, recommendNewRoof: true },
    ]) {
      expect(roofNeedAnswered(s)).toBe(true);
      expect(stepDone("findings", s)).toBe(true);
      expect(stepMissing("findings", s)).toBeNull();
    }
    expect(firstOpenStep({ ...insp, notesSkipped: true })).toBeNull();
  });
  it("the Time step unlocks with the answer; the summary leads with it", () => {
    expect(INSPECTION_STEPS.find((s) => s.id === "time")!.unlocks).toBe(
      "What the roof needs, answered",
    );
    expect(stepSummary("findings", { ...insp, recommendRepairs: true })).toBe("Recommends repairs");
    expect(stepSummary("findings", { ...insp, notesSkipped: true, closingNotes: "Fine." })).toBe(
      "In good shape, nothing needed right now",
    );
    expect(stepSummary("findings", insp)).toBe("No additional findings");
  });
});

describe("item 5: the findings step's markup", () => {
  const findings = inspection.slice(
    inspection.indexOf("export function InspectionFindingsStep("),
    inspection.indexOf("const ROOF_NEEDS"),
  );
  it("one fieldset, the question as its legend, the three answers as full-width press buttons", () => {
    expect(findings).toContain('<fieldset className="space-y-2" data-section="roof-need">');
    expect(findings).toContain(
      '<legend className="mb-2 text-base font-semibold">{ROOF_NEED_QUESTION}</legend>',
    );
    expect(findings).toContain("onPress={() => onNeed(pressRoofNeed(need, k))}");
    expect(inspection).toContain(
      'const ROOF_NEEDS: readonly RoofNeed[] = ["nothing", "repairs", "roof"];',
    );
    const button = inspection.slice(inspection.indexOf("function RoofNeedButton("));
    expect(button).toContain("aria-pressed={on}");
    expect(button).toContain("min-h-12 w-full");
    // The question comes before the optional note.
    expect(findings.indexOf('data-section="roof-need"')).toBeLessThan(
      findings.indexOf("<PhotoRoll"),
    );
  });
  it("the note is 'Anything the checklist didn't cover', optional; Nothing to add is gone", () => {
    expect(findings).toMatch(
      /Anything the checklist didn't cover\{" "\}\s*<span className="text-xs font-normal text-muted-foreground">optional<\/span>/,
    );
    expect(inspection).not.toContain('data-section="recommendations"');
    expect(inspection).not.toContain("NothingToAddButton");
    expect(inspection).not.toContain("NothingToAddMark");
    expect(inspection).not.toMatch(/>\s*Nothing to add\s*</);
    expect(closeout).not.toContain("NothingToAdd");
    expect(steps).not.toContain("findingsBlank");
  });
});

// ── 4. The notes are optional ───────────────────────────────────────────────────────────────

describe("item 4: the closing notes are optional", () => {
  it("stepDone('notes') is always true and stepMissing('notes') null, blank or written", () => {
    for (const s of [
      repair,
      { ...repair, closingNotes: "   " },
      { ...repair, closingNotes: "Cleared the drain." },
      { ...repair, notesSkipped: true },
      { ...repair, crewAnswered: false, timeHours: 0, materialsTouched: false },
    ]) {
      expect(stepDone("notes", s)).toBe(true);
      expect(stepMissing("notes", s)).toBeNull();
    }
    // Blank notes go straight to the Signature, which unlocks with the time.
    expect(firstOpenStep(repair)).toBe("signature");
    expect(stepOf("signature").unlocks).toBe("Time on the ticket");
    expect(stepSummary("notes", { ...repair, notesSkipped: true })).toBe("No notes");
  });
  it("the Skip button and its line are gone; Closing notes says optional", () => {
    expect(closeout).not.toContain("Skip — nothing to add, next step");
    expect(closeout).not.toContain("Skipped — nothing to add");
    expect(form).toMatch(
      /<Label htmlFor="co-notes">\s*Closing notes\{" "\}\s*<span className="text-xs font-normal text-muted-foreground">optional<\/span>\s*<\/Label>/,
    );
  });
});

// ── 3. The Time step ────────────────────────────────────────────────────────────────────────

describe("item 3: the Time step's rule", () => {
  const noTime = { ...repair, timeHours: 0 };
  it("done with hours, an On site stamp, or the travel estimate waiting to save itself", () => {
    expect(stepDone("time", noTime)).toBe(false);
    expect(stepDone("time", { ...noTime, travelReady: false })).toBe(false);
    expect(stepDone("time", { ...noTime, travelReady: true })).toBe(true);
    expect(stepDone("time", { ...noTime, onSiteAt: "2026-12-04T13:00:00Z" })).toBe(true);
    expect(stepDone("time", repair)).toBe(true);
    expect(stepMissing("time", { ...noTime, travelReady: true })).toBeNull();
  });
  it("the missing line asks for the time on site, no longer for Add travel", () => {
    expect(stepMissing("time", noTime)).toBe("Add the time on site (Add time)");
    expect(steps).not.toContain("Add the time (Add travel, or Add time)");
  });
  it("hours changed and not yet added: nothing saves itself over them, and the line says so", () => {
    // Found in review: Change hours, new hours typed, then Next saved the original estimate and
    // the typed hours were lost. While Change hours is open the estimate does not count.
    const changing = { ...noTime, travelReady: false, travelChanging: true };
    expect(stepDone("time", changing)).toBe(false);
    expect(stepMissing("time", changing)).toBe("Press Add travel to save the hours you changed");
    const hook = readFileSync("src/components/service/travel-suggestion.ts", "utf8");
    expect(hook).toContain("if (!estimate || changing) return;");
    const screen = readFileSync("src/components/service/closeout.tsx", "utf8");
    expect(screen).toContain("travelReady: travel.estimate !== null && !travel.changing,");
    const shared = readFileSync("src/components/service/field-shared.tsx", "utf8");
    expect(shared).toContain("const changingTravel = travel?.changing ?? false;");
  });
});

describe("item 3: travelOffered — when the estimate is on the Time step", () => {
  const base = { editable: true, clockUsed: false, dismissed: false, rows: [] };
  it("offered on an editable ticket with no time, no clock, not put away", () => {
    expect(travelOffered(base)).toBe(true);
  });
  it("labor lines the clock did not write keep it (manual, or the older On site buttons)", () => {
    expect(
      travelOffered({
        ...base,
        rows: [
          { kind: "labor", source: "manual" },
          { kind: "labor", source: "buttons" },
        ],
      }),
    ).toBe(true);
  });
  it("a Travel line hides it", () => {
    expect(travelOffered({ ...base, rows: [{ kind: "travel", source: "manual" }] })).toBe(false);
  });
  it("a line the clock wrote hides it, as does the clock used anywhere on the ticket", () => {
    expect(travelOffered({ ...base, rows: [{ kind: "labor", source: "clock" }] })).toBe(false);
    expect(travelOffered({ ...base, clockUsed: true })).toBe(false);
  });
  it("No travel (dismissed) hides it", () => {
    expect(travelOffered({ ...base, dismissed: true })).toBe(false);
  });
  it("not editable hides it", () => {
    expect(travelOffered({ ...base, editable: false })).toBe(false);
  });
});

describe("item 3: the Time step's markup", () => {
  it("TimeEntries takes the close-out's `travel` hook, no suggestTravel", () => {
    expect(shared).not.toContain("suggestTravel");
    expect(closeout).not.toContain("suggestTravel");
    expect(shared).toContain("travel?: TravelSuggestion | undefined;");
    expect(shared).toContain('data-line="travel-estimate"');
    expect(shared).toContain("<span>Travel, estimated round trip</span>");
    expect(form).toMatch(/<TimeEntries[^>]*travel=\{travel\}\s*\/>/);
    // The hook and its rule live in travel-suggestion.ts; the close-out holds the hook.
    expect(closeout).toContain(
      'import { useTravelSuggestion } from "@/components/service/travel-suggestion";',
    );
    expect(travelHook).toContain("export function useTravelSuggestion(");
    expect(travelHook).toMatch(/const offered =\s*q\.isSuccess &&\s*travelOffered\(/);
    expect(travelHook).toMatch(
      /saveIfPending: async \(\) => \{\s*if \(!estimate \|\| changing\) return;\s*await save\.mutateAsync\(estimate\);/,
    );
  });
  it("Next on Time saves the estimate before going on; every other step goes straight on", () => {
    expect(form).toMatch(
      /onNext: \(\) => \{[\s\S]*?if \(id !== "time" \|\| travel\.estimate === null\) return goNext\(id\);\s*travel\.saveIfPending\(\)\.then\(\s*\(\) => goNext\(id\),\s*\(e: unknown\) => loudError\("Could not save the travel", e\),\s*\);/,
    );
    expect(form).toContain("travelReady: travel.estimate !== null && !travel.changing,");
  });
  it("Complete saves a waiting estimate first (Next was never pressed on Time)", () => {
    expect(form).toMatch(
      /await travel\.saveIfPending\(\);\s*const row = await saveFn\(\{ data: input\(latest\.current\) \}\);/,
    );
  });
  it("the clock used: no estimate, and a green line says the clock logs it", () => {
    expect(form).toMatch(
      /const clockUsed =\s*!!clockHere \|\| !!onSiteAt \|\| \(timeQ\.data \?\? \[\]\)\.some\(\(r\) => r\.source === "clock"\);/,
    );
    expect(form).toContain('data-line="time-by-clock"');
    expect(form).toContain("Done: your clock is logging this. Nothing to press.");
    expect(form).toContain("Done: your clock logged this. Nothing to press.");
  });
  it("no clock and no labor line: the labor hint", () => {
    expect(form).toMatch(
      /\{!clockUsed &&\s*!finished &&\s*!\(timeQ\.data \?\? \[\]\)\.some\(\(r\) => r\.kind === "labor"\) && \(\s*<p className="text-sm text-muted-foreground" data-line="labor-hint">\s*Labor: press Add time for the hours on site\./,
    );
  });
});

// ── 2. The repair boxes ─────────────────────────────────────────────────────────────────────

describe("item 2: firstRepairMissing — where the tappable line under Next goes", () => {
  const two: StepState = {
    ...repair,
    repairs: [
      { id: "r1", resolution_text: "Patched." },
      { id: "r2", resolution_text: null },
    ],
    photos: [
      { repair_id: "r1", role: "before" },
      { repair_id: "r1", role: "after" },
    ],
  };
  it("Before: the first repair without its Before photo", () => {
    expect(firstRepairMissing("before", two)).toBe("r2");
    expect(
      firstRepairMissing("before", {
        ...two,
        photos: [
          { repair_id: "r2", role: "before" },
          { repair_id: "r1", role: "after" },
        ],
      }),
    ).toBe("r1");
    expect(
      firstRepairMissing("before", {
        ...two,
        photos: [...two.photos, { repair_id: "r2", role: "before" }],
      }),
    ).toBeNull();
  });
  it("The work: the first repair without what was done or its After photo", () => {
    expect(firstRepairMissing("work", two)).toBe("r2");
    // What was done, but no After photo.
    expect(
      firstRepairMissing("work", {
        ...two,
        repairs: [two.repairs[0]!, { id: "r2", resolution_text: "Resealed." }],
      }),
    ).toBe("r2");
    // Blank text counts as none.
    expect(
      firstRepairMissing("work", {
        ...two,
        repairs: [{ id: "r1", resolution_text: "  " }, two.repairs[1]!],
      }),
    ).toBe("r1");
    expect(firstRepairMissing("work", repair)).toBeNull();
  });
  it("any other step: null", () => {
    for (const id of ["crew", "materials", "time", "notes", "signature"] as const)
      expect(firstRepairMissing(id, { ...two, crewAnswered: false, timeHours: 0 })).toBeNull();
  });
});

describe("item 2: the repair card and the line under Next", () => {
  it("'What was wrong' says optional; 'What you did to fix it' says Required", () => {
    expect(repairCard).toMatch(/What was wrong\s*<span[^>]*>optional<\/span>/);
    expect(repairCard).toMatch(/What you did to fix it\s*<RequiredTag \/>/);
    expect(closeout).toMatch(/function RequiredTag\(\)[\s\S]*?Required\s*<\/span>/);
  });
  it("while empty on The work: the amber outline, data-required='missing' and 'Needed before the next step.'", () => {
    expect(repairCard).toContain(
      'const resolutionMissing = phase === "work" && !vals.resolution_text.trim();',
    );
    expect(repairCard).toContain('data-required={resolutionMissing ? "missing" : "given"}');
    expect(repairCard).toContain(
      'className={`text-base ${resolutionMissing ? REQUIRED_OUTLINE : ""}`}',
    );
    expect(repairCard).toMatch(/\{resolutionMissing && \([\s\S]*?Needed before the next step\./);
    expect(closeout).toContain(
      'const REQUIRED_OUTLINE = "border-2 border-amber-500 dark:border-amber-400";',
    );
  });
  it("the photo the step waits for is outlined with '· Required'", () => {
    expect(repairCard).toContain(
      "<PhotoButtons photos={photos} camera={camera} roles={roles} needed={neededRoles} />",
    );
    expect(closeout).toMatch(/needed\.includes\(role\) && \([\s\S]*?· Required/);
  });
  it("the missing line is a button, 'Still needed: … Tap here to go to it.', when the step can point at a repair", () => {
    expect(stepCard).toContain("onMissing?: (() => void) | undefined;");
    expect(stepCard).toMatch(
      /<button\s+type="button"\s+id=\{`\$\{stepAnchor\(id\)\}-missing`\}\s+data-action="go-to-missing"[\s\S]*?onClick=\{onMissing\}\s*>\s*Still needed: \{missing\}\. Tap here to go to it\.\s*<\/button>/,
    );
    expect(form).toMatch(
      /onMissing: \(\(\) => \{\s*const repairId = firstRepairMissing\(id, stepState\);/,
    );
    // Both repair steps are handed the focus; each card has its own id per step.
    expect(form.match(/focus=\{repairFocus\}/g)).toHaveLength(2);
    expect(closeout).toContain(
      "const repairCardId = (phase: RepairPhase, repairId: string) => `repair-${phase}-${repairId}`;",
    );
    expect(repairCard).toContain("id={repairCardId(phase, repair.id)}");
  });
});

describe("item 3: the estimate line shows the hours it saves", () => {
  it("to the quarter hour, as the saved line (0.67 h estimated shows and saves 0.75 h)", () => {
    const shared = readFileSync("src/components/service/field-shared.tsx", "utf8");
    expect(shared).toContain("{fmtHours(quarter(suggested.hours))}");
    const hook = readFileSync("src/components/service/travel-suggestion.ts", "utf8");
    expect(hook).toContain("hours: Math.round(e.hours * 4) / 4,");
  });
});
