/**
 * The correction's note names the size that was saved, or no size (the audit of Nov 30, 2026,
 * finding 15c; owner: "go on").
 *
 * "Use N sq ft" in Correct the roof size fills the size box and writes a note of its own:
 * "Measured on the aerial picture: 24,310 sq ft." When the person then typed 30,000 over the
 * size and saved, the plan's record read "corrected to 30,000 sq ft" with a note naming 24,310.
 * Now, at Save, the measure's own sentence goes only with the size it names; a note the person
 * typed or edited is theirs and is saved as it is.
 *
 * None of these pass on the code before: there was no such rule, and Save sent the note box as
 * it stood.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { measuredIntoBox, measuredNote, noteForSave } from "@/lib/roof-care-measure";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));

describe("the note that goes to Save", () => {
  it("the fault: measured 24,310, typed 30,000 over it. The sentence naming 24,310 is dropped", () => {
    const box = measuredIntoBox(24310, "");
    expect(box.note).toBe("Measured on the aerial picture: 24,310 sq ft.");
    expect(noteForSave(box.note, 30000)).toBe("");
  });
  it("the size as it was measured: the sentence is saved with it", () => {
    expect(noteForSave(measuredNote(24310), 24310)).toBe(
      "Measured on the aerial picture: 24,310 sq ft.",
    );
    // Spaces around it are not a change of the note.
    expect(noteForSave(`  ${measuredNote(24310)} `, 24310)).toBe(measuredNote(24310));
  });
  it("a note the person typed is theirs, whatever size is in the box", () => {
    expect(noteForSave("Walked it with a wheel on Tuesday", 30000)).toBe(
      "Walked it with a wheel on Tuesday",
    );
    expect(noteForSave("  taped  ", 30000)).toBe("taped");
  });
  it("the measure's sentence once edited is theirs too, and stays", () => {
    const edited = "Measured on the aerial picture: 24,310 sq ft. Added the loading dock by tape.";
    expect(noteForSave(edited, 30000)).toBe(edited);
    expect(noteForSave("Measured on the aerial picture: 24,310 sq ft, plus the dock", 30000)).toBe(
      "Measured on the aerial picture: 24,310 sq ft, plus the dock",
    );
  });
  it("an empty note stays empty, and a box with no number drops the measure's sentence", () => {
    expect(noteForSave("", 30000)).toBe("");
    expect(noteForSave("   ", 30000)).toBe("");
    expect(noteForSave(measuredNote(24310), null)).toBe("");
    expect(noteForSave(measuredNote(24310), Number.NaN)).toBe("");
  });
  it("measured again after typing: the box and the note agree again, and it is saved", () => {
    const second = measuredIntoBox(25100, measuredNote(24310));
    expect(noteForSave(second.note, Number(second.text))).toBe(
      "Measured on the aerial picture: 25,100 sq ft.",
    );
  });
});

describe("the window sends that note, and nothing else changed", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  const box = card.slice(
    card.indexOf("function CorrectSizeDialog("),
    card.indexOf("// ── What the plan includes, and what it has given"),
  );
  it("Save sends the note the rule gives, for the size in the box", () => {
    expect(box).toContain("const savedNote = noteForSave(note, sqft);");
    expect(box).toContain("...(savedNote ? { note: savedNote } : {}),");
    expect(box).not.toContain("note: note.trim()");
  });
  it("the note box itself is the person's to read and change until then", () => {
    expect(box).toContain("onChange={(e) => setNote(e.target.value)}");
    expect(box).toContain("const box = measuredIntoBox(sqft, note);");
  });
  it("the rule is the measure module's own, beside the sentence it reads", () => {
    const lib = read("src/lib/roof-care-measure.ts");
    expect(lib).toContain(
      "export function noteForSave(note: string, sqft: number | null | undefined): string {",
    );
    // The window grows no area arithmetic of its own for it.
    const at = lib.indexOf("export function noteForSave(");
    expect(lib.slice(at)).not.toMatch(/Math\.(abs|round|floor)|\* 43560|\/ 144/);
  });
});
