/**
 * Measuring on a ticket's Aerial and opening it as a takeoff (owner, Dec 2, 2026: "make the
 * tickets aerial more like the takeoff as far as the labeling capabilities go ... allowing it to
 * become imported to a takeoff file", "technicians don't have access to the takeoff tool", "It
 * should be on every tickets, it doesn't need to notify anyone it just needs to be visually seen,
 * the tags and texts should show in the takeoff as they do now. Everything needs to be optimized
 * to work on and iPad and phone as well").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { metresPerPixel, project, unproject, type AerialView, type LngLat } from "@/lib/aerial-geo";
import {
  annotationSchema,
  countRows,
  emptyHistory,
  hasMeasurements,
  legendLines,
  lineTapAt,
  lngLatLengthFt,
  markupReducer,
  markupSummary,
  paintOverlay,
  runPictureLabel,
  runRows,
  serializeMarkup,
  tapsLastPoint,
  type Annotation,
  type Paint2D,
} from "@/lib/aerial-markup";
import { countDetail, measureFields, readInches, runDetail } from "@/lib/aerial-measure";
import {
  TAKEOFF_PICTURE_MAX,
  carriedLine,
  takeoffNameForTicket,
  takeoffObjectsFrom,
  takeoffViewFor,
} from "@/lib/aerial-to-takeoff";
import { feetPerPx } from "@/lib/takeoff/model";
import { aerialPageScale } from "@/lib/takeoff/aerial-scale";

const view: AerialView = { center: [-85.7585, 38.2527], zoom: 20, width: 800, height: 600 };
const ll = (x: number, y: number): LngLat => unproject(view, x, y);
const FT_PER_M = 3.28084;

/** A 200 × 100 px box in the middle of the view. */
const box: LngLat[] = [ll(300, 250), ll(500, 250), ll(500, 350), ll(300, 350)];
const area: Annotation = { id: "a1", kind: "area", color: "green", points: box };
/** A parapet along the box's top side, on its corners exactly. */
const wall: Annotation = {
  id: "r1",
  kind: "run",
  color: "red",
  points: [box[0]!, box[1]!],
  role: "parapet",
  heightIn: 36,
};
const gutter: Annotation = {
  id: "r2",
  kind: "run",
  color: "blue",
  points: [ll(300, 360), ll(500, 360)],
  role: "gutter",
  label: "South gutter",
};
const curb: Annotation = {
  id: "c1",
  kind: "count",
  color: "yellow",
  at: ll(400, 300),
  role: "curb",
  widthIn: 26,
  lengthIn: 26,
  heightIn: 12,
};
const pipe: Annotation = {
  id: "c2",
  kind: "count",
  color: "red",
  at: ll(420, 300),
  role: "pipe",
  sizeIn: 4,
};
const tag: Annotation = {
  id: "t1",
  kind: "pin",
  color: "red",
  at: ll(350, 300),
  label: "Ponding",
  note: "3 in deep",
};
const text: Annotation = { id: "x1", kind: "text", color: "white", at: ll(310, 280), text: "HVAC" };
const all = [area, wall, gutter, curb, pipe, tag, text];

describe("Lines and Counts are marks of the ticket's Aerial", () => {
  it("are read and saved like every mark; a bad role is refused", () => {
    for (const a of [wall, gutter, curb, pipe]) expect(annotationSchema.parse(a)).toEqual(a);
    expect(annotationSchema.safeParse({ ...wall, role: "deficiency" }).success).toBe(false);
    expect(annotationSchema.safeParse({ ...curb, role: "deficiency" }).success).toBe(false);
    expect(annotationSchema.safeParse({ ...curb, heightIn: 0 }).success).toBe(false);
    const saved = serializeMarkup({
      v: 1,
      center: view.center,
      zoom: 20,
      building: null,
      annotations: all,
    });
    expect(saved.annotations.map((a) => a.kind)).toEqual([
      "area",
      "run",
      "run",
      "count",
      "count",
      "pin",
      "text",
    ]);
  });

  it("a Line's feet are the imagery's own scale", () => {
    const ft = 200 * metresPerPixel(view.center[1], 20) * FT_PER_M;
    expect(lngLatLengthFt(wall.kind === "run" ? wall.points : [])).toBeCloseTo(ft, 1);
    // The same at any zoom.
    expect(lngLatLengthFt(wall.kind === "run" ? wall.points : [], 18)).toBeCloseTo(ft, 1);
  });

  it("are named, numbered and sized in words", () => {
    const runs = runRows(all);
    expect(runs.map((r) => r.name)).toEqual(["Parapet wall 1", "South gutter"]);
    expect(runs[0]!.detail).toMatch(/^\d+ ft, 36 in high$/);
    expect(runDetail({ role: "parapet" }, 120)).toBe("120 ft, height not measured");
    expect(countRows(all).map((r) => [r.name, r.letter, r.detail])).toEqual([
      ["Curb 1", "C", "26 × 26 in, 12 in high"],
      ["Pipe stack 1", "P", "4 in"],
    ]);
    expect(countDetail({ role: "curb" })).toBe("size not measured");
    expect(runPictureLabel(wall as Extract<Annotation, { kind: "run" }>)).toMatch(
      /^Parapet \d+ ft · 36 in$/,
    );
  });

  it("show on the ticket without opening the box, and in the saved picture's legend", () => {
    expect(markupSummary(all)).toBe("1 issue, 1 area, 2 lines, 2 penetrations, 1 text");
    expect(hasMeasurements([tag, text])).toBe(false);
    expect(hasMeasurements([pipe])).toBe(true);
    const legend = legendLines(all);
    expect(legend).toContain("Curb 1 — 26 × 26 in, 12 in high");
    expect(legend.some((l) => /^Parapet wall 1 — \d+ ft, 36 in high$/.test(l))).toBe(true);
  });

  it("are painted into the saved picture: the Line's words and the Count's letter", () => {
    const texts: string[] = [];
    const noop = () => {};
    const ctx = {
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 1,
      lineJoin: "miter",
      lineCap: "butt",
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
      save: noop,
      restore: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      closePath: noop,
      arc: noop,
      stroke: noop,
      fill: noop,
      fillRect: noop,
      fillText: (t: string) => texts.push(t),
      strokeText: noop,
      measureText: (t: string) => ({ width: t.length * 8 }),
    } as unknown as Paint2D;
    paintOverlay(ctx, view, { annotations: all, building: null });
    expect(texts).toContain("C");
    expect(texts).toContain("P");
    expect(texts.some((t) => /^Parapet \d+ ft · 36 in$/.test(t))).toBe(true);
    expect(texts.some((t) => /^South gutter \d+ ft$/.test(t))).toBe(true);
  });

  it("a changed Line or Count keeps its place in the list, and Undo brings the old one back", () => {
    const h1 = markupReducer(emptyHistory([wall, curb]), {
      type: "update",
      annotation: { ...curb, heightIn: 18 } as Annotation,
    });
    expect(h1.annotations.map((a) => a.id)).toEqual(["r1", "c1"]);
    expect((h1.annotations[1] as { heightIn?: number }).heightIn).toBe(18);
    expect(markupReducer(h1, { type: "undo" }).annotations[1]).toEqual(curb);
  });
});

describe("the form's numbers", () => {
  it("blank is not measured, a bad number is said, only the role's boxes are kept", () => {
    expect(readInches("")).toBeUndefined();
    expect(readInches(" 26.5 ")).toBe(26.5);
    expect(readInches("0")).toEqual({ problem: "Type a size above 0, or leave it blank." });
    expect(readInches("abc")).toEqual({ problem: "Type a size above 0, or leave it blank." });
    expect(readInches("700")).toEqual({ problem: "Sizes go up to 600 in." });
    expect(
      measureFields("count", {
        role: "curb",
        boxes: { widthIn: "26", lengthIn: "", heightIn: "12", sizeIn: "4" },
        label: "",
      }),
    ).toEqual({ fields: { widthIn: 26, heightIn: 12 }, problem: null });
    expect(
      measureFields("run", { role: "gutter", boxes: { heightIn: "36" }, label: " East " }),
    ).toEqual({
      fields: { label: "East" },
      problem: null,
    });
    expect(
      measureFields("run", { role: "parapet", boxes: { heightIn: "-3" }, label: "" }).problem,
    ).toBe("Type a size above 0, or leave it blank.");
  });
});

describe("drawing a Line", () => {
  it("a tap near an Area's corner takes that corner exactly; elsewhere it lands where tapped", () => {
    const [cx, cy] = project(view, box[0]!);
    const near = lineTapAt(view, [cx + 5, cy - 4], 18, [area], []);
    expect(near).toEqual({ at: box[0], joined: true });
    const far = lineTapAt(view, [cx + 60, cy], 18, [area], []);
    expect(far.joined).toBe(false);
  });

  it("a tap on the last point ends it, once it has two points", () => {
    const [x, y] = project(view, box[1]!);
    expect(tapsLastPoint(view, [x + 3, y], 18, [box[0]!, box[1]!])).toBe(true);
    expect(tapsLastPoint(view, [x + 3, y], 18, [box[1]!])).toBe(false);
    expect(tapsLastPoint(view, [x + 40, y], 18, [box[0]!, box[1]!])).toBe(false);
  });
});

describe("Open as takeoff", () => {
  it("the picture takes in every mark at the ticket's zoom", () => {
    const off: Annotation = { ...pipe, id: "c9", at: ll(1100, 300) };
    const tv = takeoffViewFor(view, [off]);
    expect(tv.zoom).toBe(20);
    expect(tv.width).toBeGreaterThan(800);
    const [x] = project(tv, off.kind === "count" ? off.at : [0, 0]);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(tv.width);
    // Marks already on the picture leave it as it was (to the pixel).
    const same = takeoffViewFor(view, all);
    expect([same.width, same.height, same.zoom]).toEqual([800, 600, 20]);
    // A picture past the limit steps out a zoom level.
    const wide = takeoffViewFor(view, [{ ...pipe, id: "c8", at: ll(6000, 300) }]);
    expect(wide.zoom).toBeLessThan(20);
    expect(wide.width).toBeLessThanOrEqual(TAKEOFF_PICTURE_MAX);
  });

  it("every Area, Line and Count becomes the takeoff's own object, sizes kept", () => {
    const { objects, carried } = takeoffObjectsFrom(view, all);
    expect(carried).toEqual({ areas: 1, lines: 2, counts: 2, tags: 1, texts: 1 });
    expect(objects.map((o) => [o.id, o.kind])).toEqual([
      ["ticket-a1", "area"],
      ["ticket-r1", "linear"],
      ["ticket-r2", "linear"],
      ["ticket-c1", "count"],
      ["ticket-c2", "count"],
      ["ticket-t1", "count"],
      ["ticket-x1", "text"],
    ]);
    const [a, w, g, c, p, d, x] = objects;
    // Text is the takeoff's own Text object (owner, Dec 3: "build the text too"): the same words,
    // colour and size, where the ticket shows it.
    expect(x!.kind === "text" && x!.attrs).toMatchObject({ text: "HVAC", size: 20 });
    expect(x!.color).toBe("#ffffff");
    expect(x!.points[0]![0]).toBeCloseTo(310, 2);
    expect(x!.points[0]![1]).toBeCloseTo(280, 2);
    // A tag is the takeoff's Deficiency pin (owner, Dec 3: "go with deficiency"): its label the
    // name, its note kept, never a quantity.
    expect(d!.kind === "count" && d!.attrs).toMatchObject({
      role: "deficiency",
      name: "Ponding",
      note: "3 in deep",
    });
    expect(a!.kind === "area" && a!.attrs.edges?.length).toBe(4);
    expect(w!.kind === "linear" && w!.attrs).toMatchObject({ role: "parapet", heightIn: 36 });
    expect(g!.kind === "linear" && g!.attrs).toMatchObject({
      role: "gutter",
      name: "South gutter",
    });
    expect(c!.kind === "count" && c!.attrs).toMatchObject({
      role: "curb",
      widthIn: 26,
      lengthIn: 26,
      heightIn: 12,
    });
    expect(p!.kind === "count" && p!.attrs).toMatchObject({ role: "pipe", sizeIn: 4 });
    // The points are the picture's pixels.
    expect(w!.points[0]![0]).toBeCloseTo(300, 2);
    expect(w!.points[0]![1]).toBeCloseTo(250, 2);
  });

  it("measures in the takeoff as it did on the ticket", () => {
    const { objects } = takeoffObjectsFrom(view, all);
    const w = objects[1]!;
    const fpp = feetPerPx(aerialPageScale(view))!;
    const px = Math.hypot(w.points[1]![0] - w.points[0]![0], w.points[1]![1] - w.points[0]![1]);
    const ticketFt = lngLatLengthFt(wall.kind === "run" ? wall.points : []);
    expect(Math.abs(px * fpp - ticketFt) / ticketFt).toBeLessThan(0.001);
  });

  it("a wall drawn on an Area's corners tags that Area's side in the takeoff", () => {
    const { objects } = takeoffObjectsFrom(view, [area, wall]);
    const a = objects[0]!;
    expect(a.kind === "area" && a.attrs.edges?.[0]?.alongRole).toBe("parapet");
  });

  it("is named after the ticket and says what came across", () => {
    expect(
      takeoffNameForTicket({
        number: 6061,
        customer_name: "Acme Plaza",
        site_address: "1 Main St",
      }),
    ).toBe("Ticket #6061 · Acme Plaza");
    expect(
      takeoffNameForTicket({ number: 6061, customer_name: "", site_address: "1 Main St" }),
    ).toBe("Ticket #6061 · 1 Main St");
    expect(carriedLine({ areas: 1, lines: 2, counts: 2, tags: 1, texts: 1 })).toBe(
      "1 area, 2 lines, 2 penetrations, 1 issue and 1 text came from the ticket.",
    );
    expect(carriedLine({ areas: 0, lines: 0, counts: 0, tags: 0, texts: 0 })).toBe(
      "The ticket's picture is in the takeoff. Nothing was measured on it.",
    );
  });
});

describe("the screen", () => {
  const src = readFileSync("src/components/service/aerial-markup.tsx", "utf8");
  const ui = readFileSync("src/components/service/aerial-measure-ui.tsx", "utf8");
  it("Line and Count are tools on every ticket's Aerial", () => {
    expect(src).toContain('{ id: "line", label: "Line", icon: Ruler }');
    expect(src).toContain('{ id: "count", label: "Penetration", icon: CircleDot }');
    // Dec 3, 2026: the owner's names for the two buttons ("go with issue and penetration").
    expect(src).toContain('{ id: "pin", label: "Issue", icon: MapPin }');
  });
  it("Open as takeoff is only for people with the takeoff", () => {
    expect(src).toContain('const mayTakeoff = canAccess(profile, "takeoff");');
    expect(src).toMatch(/\{mayTakeoff && \(\s*<OpenAsTakeoff/);
  });
  it("on a phone the form is the bottom sheet with thumb-sized buttons; numbers get the number keys", () => {
    expect(src).toContain('data-sheet="measure"');
    expect(ui).toContain('inputMode="decimal"');
    expect(ui).toContain('"h-[44px] px-3 text-sm"');
    expect(src).toContain('data-action="finish-line"');
  });
  it("the ticket's Aerial box says what was measured without opening it, and nobody is told", () => {
    expect(src).toContain("`${markupSummary(savedMarks)} · saved ${whenShort(saved.created_at)}`");
    expect(ui).not.toMatch(/notify|sendNotice|bell/i);
  });
});
