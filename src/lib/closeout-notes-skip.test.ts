/**
 * Owner, Oct 9: "notes on step 6 should be skippable as it is kind of redundant." Step 6 is done
 * when the closing notes are written OR the tech taps "Skip — nothing to add" (a per-ticket
 * phone mark like "Nothing used": bid-o-matic:closeout-notes-skipped:<id>, cleared on Complete,
 * Undo to unskip, the button only while the notes are blank); the notes are no longer a Complete
 * gap; the folded summary reads "Skipped". Checked in / out with and Recommend a new roof stay
 * as optional boxes. The rules are pure (closeout-steps.ts, closeout-check.ts); the screen is
 * pinned by its markup.
 *
 * Owner, Dec 4, 2026 ("go on 4"): the notes are optional. Step 6 is always done, its Next works
 * with the box empty, the "Skip — nothing to add, next step" button and its "Skipped — nothing to
 * add" line are gone, the label says "optional", and the folded summary is "No notes" (never
 * "Skipped"). The ticket's notes_skipped_at mark now belongs to the inspection's "Nothing right
 * now, it's in good shape" answer (closeout-dec04.test.ts).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { completeGaps, missingForComplete } from "@/lib/closeout-check";
import {
  firstOpenStep,
  notesSkippedKey,
  stepDone,
  stepMissing,
  stepOf,
  stepStatus,
  stepSummary,
  type StepState,
} from "@/lib/closeout-steps";

const src = readFileSync("src/components/service/closeout.tsx", "utf8");
const form = src.slice(src.indexOf("function CloseoutForm("), src.indexOf("// (b) Repairs"));
const notes = form.slice(
  form.indexOf("{/* Step 6 · Notes"),
  form.indexOf("{/* Step 7 · Signature"),
);

/** Everything done through step 5; the notes blank, unsigned. */
const atNotes: StepState = {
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

describe("step 6's notes are optional (Dec 4, 2026; skippable since Oct 9)", () => {
  it("blank: step 6 is done and the Signature is current; written notes are done too", () => {
    expect(stepDone("notes", atNotes)).toBe(true);
    expect(stepMissing("notes", atNotes)).toBeNull();
    expect(firstOpenStep(atNotes)).toBe("signature");
    expect(stepStatus("notes", atNotes)).toBe("done");
    expect(stepStatus("signature", atNotes)).toBe("current");
    // An old skip mark changes nothing.
    expect(stepDone("notes", { ...atNotes, notesSkipped: true })).toBe(true);
    expect(stepDone("notes", { ...atNotes, closingNotes: "Cleared the drain." })).toBe(true);
  });
  it("the summary is No notes with nothing written (never Skipped); the Signature unlocks with the time", () => {
    expect(stepSummary("notes", atNotes)).toBe("No notes");
    expect(stepSummary("notes", { ...atNotes, notesSkipped: true })).toBe("No notes");
    expect(stepSummary("notes", { ...atNotes, notesSkipped: true, closingNotes: "Done." })).toBe(
      "Done.",
    );
    expect(stepOf("signature").unlocks).toBe("Time on the ticket");
  });
  it("the mark's key is per ticket, beside the Nothing used one", () => {
    expect(notesSkippedKey("j1")).toBe("bid-o-matic:closeout-notes-skipped:j1");
  });
});

describe("the closing notes are not a Complete gap any more", () => {
  it("missingForComplete and completeGaps list time and the signature, never 'No closing notes'", () => {
    const base = {
      service_type: "repair",
      repairs: [{ id: "r1", name: "Seam" }],
      photos: [
        { repair_id: "r1", role: "before" },
        { repair_id: "r1", role: "after" },
      ],
      signature_path: null,
      time_hours: 0,
    };
    expect(missingForComplete(base)).toEqual(["No time logged", "No customer signature"]);
    const gaps = completeGaps({
      finished: false,
      service_type: "repair",
      signature_path: null,
      on_site_at: null,
      repairs: { data: base.repairs, error: null },
      photos: { data: base.photos, error: null },
      time: { data: [], error: null },
    });
    expect(gaps).toEqual({ gaps: ["No time logged", "No customer signature"], unread: false });
    expect(readFileSync("src/lib/closeout-check.ts", "utf8")).not.toContain("No closing notes");
  });
  it("the screen no longer hands the draft's notes to the check", () => {
    expect(form).not.toContain("closing_notes: latest.current.closing_notes");
    // (Owner, Oct 15: the stamp's labor is the clock's — "Labor from the clock on this ticket".)
    expect(form).toMatch(
      /signature_path: job\.signature_path,\s*\/\/ Labor from the clock on this ticket/,
    );
  });
});

describe("step 6 on the screen: no Skip button, the box says optional", () => {
  it("the Skip button and its 'Skipped — nothing to add' line are gone; Closing notes says optional", () => {
    expect(notes).not.toContain("Skip — nothing to add, next step");
    expect(notes).not.toContain("Skipped — nothing to add");
    expect(notes).not.toContain("markNotesSkipped(");
    expect(notes).toMatch(
      /<Label htmlFor="co-notes">\s*Closing notes\{" "\}\s*<span className="text-xs font-normal text-muted-foreground">optional<\/span>\s*<\/Label>/,
    );
    // The optional boxes stay in the step.
    for (const s of [
      'htmlFor="co-in">Checked in with',
      'htmlFor="co-out">Checked out with',
      "Recommend a new roof",
    ])
      expect(notes).toContain(s);
  });
  it("the mark still lives on the ticket (notes_skipped_at) through the text draft since Nov 3; an old phone mark is read once and cleared on Complete", () => {
    expect(src).toContain(
      "notes_skipped: !!j.notes_skipped_at || readMark(notesSkippedKey(j.id)),",
    );
    expect(form).toContain("const notesSkipped = draft.notes_skipped;");
    expect(form).toMatch(/closingNotes: draft\.closing_notes,\s*notesSkipped,/);
    expect(form).toMatch(
      /clearDraft\(job\.id\);\s*clearMark\(nothingUsedKey\(job\.id\)\);\s*clearMark\(notesSkippedKey\(job\.id\)\);/,
    );
    // Since Dec 4, 2026 nothing on step 6 sets the mark and moves on; on an inspection the mark
    // is the "Nothing right now" answer (closeout-dec04.test.ts).
    expect(form).not.toMatch(/markNotesSkipped\(true\);\s*goNext\("notes"\);/);
    expect(form).toContain("nothing: notesSkipped,");
    expect(form).not.toContain("leave()");
  });
});
