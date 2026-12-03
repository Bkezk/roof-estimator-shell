/**
 * The ticket's Aerial saves by itself (owner, Dec 3, 2026: "the markup should auto save please
 * instead of having to manually save") and its tags, text and counts can be moved ("you cant move
 * the text once you have it on there can you fix that?").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { unproject, type AerialView, type LngLat } from "@/lib/aerial-geo";
import {
  AERIAL_EVENT_QUIET_MIN,
  AUTOSAVE_MS,
  aerialEventDue,
  autosaveDue,
  autosaveLine,
} from "@/lib/aerial-autosave";
import { markAt, movedMark, type Annotation } from "@/lib/aerial-markup";

const view: AerialView = { center: [-85.7585, 38.2527], zoom: 20, width: 800, height: 600 };
const ll = (x: number, y: number): LngLat => unproject(view, x, y);
const text: Annotation = { id: "x", kind: "text", color: "white", at: ll(100, 100), text: "HVAC" };
const pin: Annotation = {
  id: "p",
  kind: "pin",
  color: "red",
  at: ll(300, 300),
  label: "Ponding",
  note: "",
};
const curb: Annotation = { id: "c", kind: "count", color: "red", at: ll(500, 300), role: "curb" };
const area: Annotation = {
  id: "a",
  kind: "area",
  color: "green",
  points: [ll(80, 80), ll(600, 80), ll(600, 400), ll(80, 400)],
};
const all = [area, text, pin, curb];

describe("saving by itself", () => {
  const base = { canEdit: true, dirty: true, saving: false, halfDone: false, noPicture: false };
  it("saves a changed markup once nothing is half done", () => {
    expect(AUTOSAVE_MS).toBeLessThanOrEqual(2000);
    expect(autosaveDue(base)).toBe(true);
    expect(autosaveDue({ ...base, dirty: false })).toBe(false);
    expect(autosaveDue({ ...base, saving: true })).toBe(false);
    expect(autosaveDue({ ...base, halfDone: true })).toBe(false);
    expect(autosaveDue({ ...base, canEdit: false })).toBe(false);
    expect(autosaveDue({ ...base, noPicture: true })).toBe(false);
  });
  it("says where it stands", () => {
    const s = { dirty: false, saving: false, halfDone: false, failed: null, savedWhen: "2:31 PM" };
    expect(autosaveLine(s)).toBe("Saved 2:31 PM");
    expect(autosaveLine({ ...s, saving: true })).toBe("Saving…");
    expect(autosaveLine({ ...s, dirty: true, halfDone: true })).toBe("Saves once this is added");
    expect(autosaveLine({ ...s, failed: "offline" })).toBe("Not saved: offline");
    expect(autosaveLine({ ...s, savedWhen: null })).toBe("Changes save by themselves");
  });
  it("one timeline line per sitting, not one per save", () => {
    const now = new Date("2026-12-03T15:00:00Z");
    const mine = (minAgo: number) => ({
      by_user: "me",
      at: new Date(now.getTime() - minAgo * 60_000).toISOString(),
    });
    expect(aerialEventDue(null, "me", now)).toBe(true);
    expect(aerialEventDue(mine(2), "me", now)).toBe(false);
    expect(aerialEventDue(mine(AERIAL_EVENT_QUIET_MIN + 1), "me", now)).toBe(true);
    expect(aerialEventDue({ ...mine(2), by_user: "someone else" }, "me", now)).toBe(true);
  });
  it("the screen has no Save markup button, and the server keeps the timeline quiet", () => {
    const src = readFileSync("src/components/service/aerial-markup.tsx", "utf8");
    expect(src).not.toContain("Save markup");
    expect(src).toContain("window.setTimeout(() => save.mutate(revRef.current), AUTOSAVE_MS)");
    // Its own saves never start the editor over (the key was the saved photo's id).
    expect(src).toContain("<AerialEditor key={job.id}");
    const server = readFileSync("src/lib/service-aerial.functions.ts", "utf8");
    expect(server).toContain("if (aerialEventDue(lastLine, context.userId, new Date()))");
  });
});

describe("moving a tag, text or count", () => {
  it("a press on the words, the pin or the dot finds it; the roof around them does not", () => {
    expect(markAt(view, [110, 100], all)).toBe("x");
    expect(markAt(view, [140, 104], all)).toBe("x");
    expect(markAt(view, [302, 298], all)).toBe("p");
    expect(markAt(view, [330, 300], all)).toBe("p"); // its label
    expect(markAt(view, [505, 303], all)).toBe("c");
    expect(markAt(view, [400, 200], all)).toBeNull(); // inside the area: the picture moves
    // A finger gets a wider target.
    expect(markAt(view, [500, 322], all)).toBeNull();
    expect(markAt(view, [500, 322], all, 14)).toBe("c");
  });
  it("only the moved mark changes, to the new spot", () => {
    const to = ll(200, 200);
    expect(movedMark(text, to)).toEqual({ ...text, at: to });
    expect(movedMark(area, to)).toBe(area);
  });
  it("the Move tool drags a mark on the ticket, as one undo step", () => {
    const src = readFileSync("src/components/service/aerial-markup.tsx", "utf8");
    expect(src).toContain('markAt(view, p, given, e.pointerType === "touch" ? 14 : 6)');
    expect(src).toContain('if (m) dispatch({ type: "update", annotation: movedMark(m, at) });');
  });
});
