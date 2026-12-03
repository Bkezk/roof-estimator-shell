/**
 * Pinch to zoom on a ticket's Aerial (owner, Dec 3, 2026: "you also need to be able to zoom by
 * pinching on the iphone and ipad"), and a property card with no aerial ("on the properties list
 * for a customer if theres no picture the text that fills the box spills over badly").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MAX_VIEW_ZOOM,
  MIN_VIEW_ZOOM,
  project,
  unproject,
  type AerialView,
} from "@/lib/aerial-geo";
import { pinchCss, pinchLevels, pinchedView } from "@/lib/aerial-pinch";

const view: AerialView = { center: [-85.7585, 38.2527], zoom: 19, width: 800, height: 600 };

describe("a pinch lands on a whole zoom level", () => {
  it("spreading the fingers to about twice as far is one level in; pinching to half is one out", () => {
    expect(pinchLevels(1)).toBe(0);
    expect(pinchLevels(1.3)).toBe(0);
    expect(pinchLevels(1.5)).toBe(1);
    expect(pinchLevels(2)).toBe(1);
    expect(pinchLevels(4.2)).toBe(2);
    expect(pinchLevels(0.5)).toBe(-1);
    expect(pinchLevels(0)).toBe(0);
    expect(pinchLevels(Number.NaN)).toBe(0);
  });
  it("the ground between the fingers stays under them", () => {
    const from: [number, number] = [200, 150];
    const to: [number, number] = [260, 200];
    const ground = unproject(view, ...from);
    const v = pinchedView(view, from, to, 2);
    expect(v.zoom).toBe(20);
    const [x, y] = project(v, ground);
    expect(x).toBeCloseTo(260, 6);
    expect(y).toBeCloseTo(200, 6);
  });
  it("a small pinch only moves the picture, and the zoom stays within the imagery's levels", () => {
    const v = pinchedView(view, [400, 300], [450, 300], 1.1);
    expect(v.zoom).toBe(19);
    expect(project(v, view.center)[0]).toBeCloseTo(450, 6);
    expect(pinchedView({ ...view, zoom: MAX_VIEW_ZOOM }, [400, 300], [400, 300], 8).zoom).toBe(
      MAX_VIEW_ZOOM,
    );
    expect(pinchedView({ ...view, zoom: MIN_VIEW_ZOOM }, [400, 300], [400, 300], 0.1).zoom).toBe(
      MIN_VIEW_ZOOM,
    );
  });
  it("while the fingers are down the picture stretches about where they started", () => {
    expect(pinchCss([100, 80], [120, 90], 1.5)).toEqual({
      transformOrigin: "100px 80px",
      transform: "translate(20px, 10px) scale(1.5)",
    });
  });
  it("the picture reads two fingers, and the first finger's tap waits for its lift", () => {
    const src = readFileSync("src/components/service/aerial-markup.tsx", "utf8");
    expect(src).toContain("if (fingers.current.size === 2) {");
    expect(src).toContain(
      "tapWait.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, p };",
    );
    expect(src).toContain("onView(pinchedView(pc.view, pc.fromView, endMid, pc.scale));");
    expect(src).toContain("...(pinchStyle ?? {}),");
  });
});

describe("a property with no aerial", () => {
  it("the small box says No aerial, and why is a line of its own under the card's row", () => {
    const src = readFileSync("src/components/crm/property-sites.tsx", "utf8");
    expect(src).toContain('{note ? NO_AERIAL_PREFIX : "No cover photo"}');
    expect(src).not.toContain('{note ? `${NO_AERIAL_PREFIX}: ${note}` : "No cover photo"}');
    expect(src).toContain("data-cover-why");
    expect(src).toMatch(/basis-full break-words text-xs text-muted-foreground/);
  });
  it("on a phone the card's details take the whole width and its buttons go under them", () => {
    const page = readFileSync("src/components/customers-page.tsx", "utf8");
    expect(page).toContain('<div className="min-w-0 flex-1 basis-full sm:basis-0">');
    expect(page).toContain('<div className="flex flex-col items-start gap-1.5 sm:items-end">');
  });
});
