/**
 * A right-button drag pans the takeoff with the Select tool (owner, Dec 4, 2026: "when you right
 * click you can drag the picture").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { selectRightPans } from "./right-pan";

const idle = { tool: "select", drawing: false, draft: 0, edge: false, stamp: false };

describe("when the right button drags the picture", () => {
  it("with the Select tool and nothing in progress", () => {
    expect(selectRightPans(idle)).toBe(true);
  });
  it("never while drawing, mid-outline, picking side roles or stamping: the right button keeps its job", () => {
    expect(selectRightPans({ ...idle, tool: "area", drawing: true })).toBe(false);
    expect(selectRightPans({ ...idle, draft: 2 })).toBe(false);
    expect(selectRightPans({ ...idle, edge: true })).toBe(false);
    expect(selectRightPans({ ...idle, stamp: true })).toBe(false);
  });
  it("the viewer pans on it in the capture phase and shows no browser menu with the Select tool", () => {
    const v = readFileSync("src/components/takeoff/viewer.tsx", "utf8");
    const cap = v.slice(v.indexOf("const onPointerDownCapture"), v.indexOf("const onPointerMove"));
    expect(cap).toContain("(e.button === 2 &&");
    expect(cap).toContain("selectRightPans({");
    expect(cap).toContain(
      "panRef.current = { sx: e.clientX, sy: e.clientY, x: view.x, y: view.y };",
    );
    expect(v).toContain(
      'if (drawing || draft.length || edge || stamp || tool === "select") e.preventDefault();',
    );
  });
});
