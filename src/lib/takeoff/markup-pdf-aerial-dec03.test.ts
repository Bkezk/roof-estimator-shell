/**
 * Export marked-up PDF on an aerial takeoff printed the picture and none of its marks (found
 * Dec 3, 2026 while proving the ticket's text in a takeoff; the code before that day did the same).
 * The aerial sheet is drawn with a scale, a move to its middle and a turn, and that transform was
 * left on the canvas the marks are then drawn on, so every mark landed off the page. A plan sheet
 * (a PDF) is drawn by pdf.js, which leaves the canvas as it found it, so it never showed.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { drawMarkup } from "./markup-pdf";
import { takeoffQuantities, type TakeoffObject, type TakeoffPage } from "./model";

const page: TakeoffPage = {
  index: 0,
  name: "Aerial",
  rotation: 0,
  width: 800,
  height: 600,
  scale: null,
};
const area: TakeoffObject = {
  id: "a",
  kind: "area",
  page: 0,
  points: [
    [100, 100],
    [300, 100],
    [300, 300],
    [100, 300],
  ],
  attrs: { name: "Section 1" },
};

describe("the marks are drawn in the sheet's own pixels", () => {
  it("drawMarkup clears any transform the sheet's drawing left before it draws", () => {
    const calls: string[] = [];
    const state: Record<string, unknown> = {};
    const ctx = new Proxy(state, {
      get(t, p: string) {
        if (p in t) return t[p];
        if (p === "measureText") return (s: string) => ({ width: s.length * 8 });
        return (...args: unknown[]) => calls.push(`${p}(${args.join(",")})`);
      },
      set(t, p: string, v) {
        t[p] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    drawMarkup(ctx, {
      s: 1,
      canvasWidth: 800,
      canvasHeight: 600,
      page,
      objects: [area],
      quantities: takeoffQuantities([page], [area]),
    });
    const reset = calls.indexOf("setTransform(1,0,0,1,0,0)");
    expect(reset).toBeGreaterThanOrEqual(0);
    expect(reset).toBeLessThan(calls.findIndex((c) => c.startsWith("moveTo")));
  });

  it("an aerial sheet's drawing gives the canvas back as it found it", () => {
    const src = readFileSync("src/components/takeoff/underlay.ts", "utf8");
    const block = src.slice(
      src.indexOf('const ctx = canvas.getContext("2d");'),
      src.indexOf("return { width, height, canvas };"),
    );
    expect(block).toMatch(
      /ctx\.save\(\);[\s\S]*ctx\.setTransform\(s, 0, 0, s, 0, 0\);[\s\S]*ctx\.drawImage[\s\S]*ctx\.restore\(\);/,
    );
  });
});
