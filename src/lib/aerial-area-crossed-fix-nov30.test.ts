/**
 * An area whose sides cross is turned down (the audit of Nov 30, 2026, fault 15a).
 *
 * Before: corners tapped out of order (1, 2, 4, 3) drew a bow tie. Both halves were filled on
 * the picture, but the size kept was the difference between them: a roof read far too small, and
 * a Roof Care plan is priced from that size. An even bow tie measured nothing and was turned
 * down with "An area needs at least 3 corners", though 4 were tapped.
 *
 * Now the Area tool (the ticket Aerial's own, which the Roof Care measure window draws with)
 * refuses to close such a shape, says why, and leaves it in progress so Undo takes the wrong
 * corner back. Every "now" test fails on the code before: sidesCross and CROSSED_HINT did not
 * exist, and the crossed shapes were kept or turned down for the wrong reason.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CROSSED_HINT,
  TOO_FEW_HINT,
  emptyAreaDraw,
  sidesCross,
  stepArea,
  type AreaDraw,
  type AreaDrawAction,
  type Pt,
} from "./aerial-area";
import { viewAreaSqFt, type AerialView } from "./aerial-geo";

const view: AerialView = { center: [-84.0834, 37.1291], zoom: 20, width: 800, height: 600 };

function run(actions: AreaDrawAction[], start: AreaDraw = { ...emptyAreaDraw(), snap: false }) {
  let d = start;
  const done: Pt[][] = [];
  const hints: string[] = [];
  for (const a of actions) {
    const r = stepArea(d, a);
    d = r.draw;
    if (r.done) done.push(r.done);
    if (r.hint) hints.push(r.hint);
  }
  return { d, done, hints };
}
const tap = (p: Pt): AreaDrawAction[] => [
  { type: "down", p, sx: p[0], sy: p[1] },
  { type: "up", p, scale: 1 },
];
const close: AreaDrawAction = { type: "close" };

/** A roof 400 by 200 on the picture, its corners in order round it. */
const c1: Pt = [200, 200];
const c2: Pt = [600, 200];
const c3: Pt = [600, 400];
const c4: Pt = [200, 400];

describe("do two sides cross?", () => {
  it("corners in order round the roof: no", () => {
    expect(sidesCross([c1, c2, c3, c4])).toBe(false);
    expect(sidesCross([c4, c3, c2, c1])).toBe(false);
  });
  it("corners out of order (1, 2, 4, 3): yes, whichever corner it starts at", () => {
    expect(sidesCross([c1, c2, c4, c3])).toBe(true);
    expect(sidesCross([c2, c4, c3, c1])).toBe(true);
    expect(sidesCross([c3, c1, c2, c4])).toBe(true);
    // The side that closes the shape counts: 1, 3, 2, 4 crosses on its closing side.
    expect(sidesCross([c1, c3, c2, c4])).toBe(true);
  });
  it("an uneven bow tie: yes", () => {
    expect(sidesCross([c1, c2, [230, 380], c3])).toBe(true);
  });
  it("neighbouring sides share a corner, and that is not crossing", () => {
    // A triangle has only neighbouring sides.
    expect(sidesCross([c1, c2, c3])).toBe(false);
    // An L-shaped roof and a roof with a notch: every corner is shared by two sides.
    expect(
      sidesCross([
        [0, 0],
        [300, 0],
        [300, 100],
        [100, 100],
        [100, 300],
        [0, 300],
      ]),
    ).toBe(false);
    expect(
      sidesCross([
        [0, 0],
        [300, 0],
        [300, 300],
        [200, 300],
        [200, 150],
        [100, 150],
        [100, 300],
        [0, 300],
      ]),
    ).toBe(false);
    // A corner placed along a straight side adds nothing and crosses nothing.
    expect(sidesCross([c1, [400, 200], c2, c3, c4])).toBe(false);
  });
  it("two sides in one line that do not reach each other: no", () => {
    // A U shape: its two top sides lie on one line with a gap between them.
    expect(
      sidesCross([
        [0, 0],
        [100, 0],
        [100, 200],
        [200, 200],
        [200, 0],
        [300, 0],
        [300, 300],
        [0, 300],
      ]),
    ).toBe(false);
  });
  it("two sides that only meet at a corner of both: no", () => {
    // Two squares joined at one corner, drawn as one shape.
    expect(
      sidesCross([
        [0, 0],
        [100, 0],
        [100, 100],
        [200, 100],
        [200, 200],
        [100, 200],
        [100, 100],
        [0, 100],
      ]),
    ).toBe(false);
  });
  it("a corner that lands on another side, away from its ends: yes", () => {
    // The outline runs through the side at (150, 0) and comes out the other side of it.
    expect(
      sidesCross([
        [0, 0],
        [300, 0],
        [300, 200],
        [150, 0],
        [0, -200],
      ]),
    ).toBe(true);
  });
  it("the same stretch drawn twice by sides that are not neighbours: yes", () => {
    expect(
      sidesCross([
        [0, 0],
        [100, 0],
        [100, 100],
        [100, 0],
        [0, 0],
        [0, 100],
      ]),
    ).toBe(true);
  });
});

describe("closing a shape whose sides cross", () => {
  const order = [...tap(c1), ...tap(c2), ...tap(c3), ...tap(c4)];
  const crossed = [...tap(c1), ...tap(c2), ...tap(c4), ...tap(c3)];

  it("in order it is an area, as before", () => {
    const { done, hints, d } = run([...order, close]);
    expect(hints).toEqual([]);
    expect(done).toEqual([[c1, c2, c3, c4]]);
    expect(d.points).toEqual([]);
  });

  it("before: the even bow tie measured nothing, and the 3-corner sentence was wrong for it", () => {
    // The arithmetic the old code kept: one half taken away from the other.
    expect(viewAreaSqFt(view, [c1, c2, c4, c3])).toBe(0);
    expect(viewAreaSqFt(view, [c1, c2, c3, c4])).toBeGreaterThan(8000);
    expect(TOO_FEW_HINT).toContain("at least 3 corners");
  });

  it("out of order it is refused with one plain sentence, by Enter or right-click", () => {
    const { done, hints, d } = run([...crossed, close]);
    expect(done).toEqual([]);
    expect(hints).toEqual([CROSSED_HINT]);
    expect(CROSSED_HINT).toBe(
      "The sides of this area cross. Undo the last corner and tap the corners in order round the roof.",
    );
    // It stays in progress, with every corner.
    expect(d.points).toEqual([c1, c2, c4, c3]);
  });

  it("the same refusal for a tap on the first corner and for a double-tap on the last", () => {
    const first = run([...crossed, ...tap([203, 202])]);
    expect(first.done).toEqual([]);
    expect(first.hints).toEqual([CROSSED_HINT]);
    expect(first.d.points).toEqual([c1, c2, c4, c3]);
    const dbl = run([...crossed, ...tap(c3)]);
    expect(dbl.done).toEqual([]);
    expect(dbl.hints).toEqual([CROSSED_HINT]);
    expect(dbl.d.points).toEqual([c1, c2, c4, c3]);
  });

  it("an uneven bow tie was kept at a fraction of the roof: now it is refused", () => {
    const off: Pt = [230, 380];
    const uneven = [...tap(c1), ...tap(c2), ...tap(off), ...tap(c3)];
    // What it would have been kept at: under a tenth of the roof.
    expect(viewAreaSqFt(view, [c1, c2, off, c3])).toBeLessThan(
      viewAreaSqFt(view, [c1, c2, c3, c4]) / 10,
    );
    const { done, hints } = run([...uneven, close]);
    expect(done).toEqual([]);
    expect(hints).toEqual([CROSSED_HINT]);
  });

  it("Undo takes the wrong corner back, and the roof then closes in order", () => {
    const stuck = run([...crossed, close]).d;
    // Two corners back (4 and 3 were swapped), then 3 and 4 in order.
    const fixed = run([{ type: "undo" }, { type: "undo" }, ...tap(c3), ...tap(c4), close], stuck);
    expect(fixed.hints).toEqual([]);
    expect(fixed.done).toEqual([[c1, c2, c3, c4]]);
  });

  it("too few corners still says so", () => {
    const { hints, d } = run([...tap(c1), ...tap(c2), close]);
    expect(hints).toEqual([TOO_FEW_HINT]);
    expect(d.points).toHaveLength(2);
  });

  it("a rectangle dragged in one motion is never crossed", () => {
    const { done, hints } = run([
      { type: "down", p: c1, sx: c1[0], sy: c1[1] },
      { type: "move", p: c3, sx: c3[0], sy: c3[1] },
      { type: "up", p: c3, scale: 1 },
    ]);
    expect(hints).toEqual([]);
    expect(done).toHaveLength(1);
    expect(sidesCross(done[0]!)).toBe(false);
  });
});

describe("both pictures say it the same way", () => {
  const flat = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");
  it("the ticket's Aerial and the Roof Care measure window show the tool's own sentence", () => {
    // One step function, and whatever it says is shown as a short notice: no second wording.
    for (const file of [
      "src/components/service/aerial-markup.tsx",
      "src/components/roof-care/measure-roof.tsx",
    ]) {
      const src = flat(file);
      expect(src, file).toContain("const r = stepArea(areaRef.current, a);");
      expect(src, file).toContain("if (r.hint) toast.info(r.hint);");
      expect(src, file).not.toContain("sidesCross");
    }
  });
  it("the check is made before the shape is measured, in the tool's own file", () => {
    const src = flat("src/lib/aerial-area.ts");
    const finish = src.slice(src.indexOf("function finish(d: AreaDraw): AreaStep {"));
    expect(finish.indexOf("if (sidesCross(d.points))")).toBeGreaterThan(-1);
    expect(finish.indexOf("if (sidesCross(d.points))")).toBeLessThan(
      finish.indexOf("if (!isArea(d.points))"),
    );
  });
});
