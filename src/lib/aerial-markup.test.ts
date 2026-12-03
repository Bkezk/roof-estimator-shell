import { describe, expect, it } from "vitest";

import { stepArea, emptyAreaDraw, type AreaDrawAction, type Pt } from "./aerial-area";
import { project, unproject, type AerialView, type LngLat } from "./aerial-geo";
import {
  AREA_FILL_ALPHA,
  annotationSchema,
  areaCornersLngLat,
  areaLinkPolys,
  areaMarkSqFt,
  areaRows,
  colorFill,
  emptyHistory,
  legendHeight,
  legendLines,
  markupReducer,
  markupSchema,
  markupSummary,
  paintOverlay,
  parseMarkup,
  pathD,
  serializeMarkup,
  simplifyStroke,
  tagNumbers,
  tagRows,
  textRows,
  type AerialMarkup,
  type Annotation,
  type Paint2D,
} from "./aerial-markup";

const at: LngLat = [-85.7585, 38.2527];
const near = (dx: number, dy: number): LngLat => [at[0] + dx * 1e-5, at[1] + dy * 1e-5];

const free: Annotation = {
  id: "f1",
  kind: "free",
  color: "red",
  points: [near(0, 0), near(1, 1), near(2, 1)],
};
const line: Annotation = {
  id: "l1",
  kind: "line",
  color: "blue",
  points: [near(0, 0), near(5, 0)],
};
const pin1: Annotation = {
  id: "p1",
  kind: "pin",
  color: "yellow",
  at: near(3, 3),
  label: "Ponding",
  note: "3 in. deep at the NE drain",
};
const pin2: Annotation = {
  id: "p2",
  kind: "pin",
  color: "red",
  at: near(6, 3),
  label: "Open seam",
  note: "",
};
const text: Annotation = { id: "t1", kind: "text", color: "white", at: near(1, 6), text: "HVAC" };

const markup: AerialMarkup = {
  v: 1,
  center: at,
  zoom: 20,
  building: {
    id: "7c3f8a4e-1b2d-4c5e-8f9a-0b1c2d3e4f5a",
    footprint: {
      type: "Polygon",
      coordinates: [[near(-10, -10), near(10, -10), near(10, 10), near(-10, 10), near(-10, -10)]],
    },
    address: "123 MAIN ST, Louisville",
    state: "KY",
    how: "address",
  },
  annotations: [free, line, pin1, text, pin2],
};

describe("annotation JSON", () => {
  it("accepts each kind and the markup as a whole", () => {
    for (const a of markup.annotations) expect(annotationSchema.safeParse(a).success).toBe(true);
    expect(markupSchema.safeParse(markup).success).toBe(true);
  });
  it("refuses colours outside the set, empty tags, a line of three points, a bad version", () => {
    expect(annotationSchema.safeParse({ ...free, color: "#123456" }).success).toBe(false);
    expect(annotationSchema.safeParse({ ...pin1, label: "  " }).success).toBe(false);
    expect(annotationSchema.safeParse({ ...pin1, label: "x".repeat(41) }).success).toBe(false);
    expect(
      annotationSchema.safeParse({ ...line, points: [near(0, 0), near(1, 1), near(2, 2)] }).success,
    ).toBe(false);
    expect(annotationSchema.safeParse({ ...free, points: [[200, 0], near(1, 1)] }).success).toBe(
      false,
    );
    expect(parseMarkup({ ...markup, v: 2 })).toBeNull();
    expect(parseMarkup(null)).toBeNull();
    expect(parseMarkup("junk")).toBeNull();
  });
  it("round-trips through JSON (what the database stores), rounded to 7 decimals", () => {
    const wobbly: AerialMarkup = {
      ...markup,
      center: [at[0] + 1.23456789e-9, at[1]],
      annotations: [{ ...free, points: [[-85.123456789, 38.1], near(1, 1)] }],
    };
    const stored = JSON.parse(JSON.stringify(serializeMarkup(wobbly))) as unknown;
    const back = parseMarkup(stored)!;
    expect(back).not.toBeNull();
    expect(back.center[0]).toBe(Math.round(at[0] * 1e7) / 1e7);
    const f = back.annotations[0]!;
    expect(f.kind === "free" && f.points[0]![0]).toBe(-85.1234568);
    expect(back.building).toEqual(markup.building);
    // A full markup survives unchanged apart from rounding.
    expect(parseMarkup(JSON.parse(JSON.stringify(serializeMarkup(markup))))).toEqual(
      serializeMarkup(markup),
    );
  });
  it("a tag's note defaults to empty", () => {
    const r = annotationSchema.parse({ id: "p", kind: "pin", color: "red", at, label: "Debris" });
    expect(r.kind === "pin" && r.note).toBe("");
  });
});

describe("undo / clear", () => {
  it("adds, undoes, clears and undoes the clear", () => {
    let h = emptyHistory();
    h = markupReducer(h, { type: "add", annotation: free });
    h = markupReducer(h, { type: "add", annotation: pin1 });
    expect(h.annotations.map((a) => a.id)).toEqual(["f1", "p1"]);
    h = markupReducer(h, { type: "undo" });
    expect(h.annotations.map((a) => a.id)).toEqual(["f1"]);
    h = markupReducer(h, { type: "add", annotation: line });
    h = markupReducer(h, { type: "clear" });
    expect(h.annotations).toEqual([]);
    h = markupReducer(h, { type: "undo" });
    expect(h.annotations.map((a) => a.id)).toEqual(["f1", "l1"]);
    h = markupReducer(h, { type: "remove", id: "f1" });
    expect(h.annotations.map((a) => a.id)).toEqual(["l1"]);
    h = markupReducer(h, { type: "undo" });
    expect(h.annotations.map((a) => a.id)).toEqual(["f1", "l1"]);
    h = markupReducer(h, { type: "undo" });
    expect(h.annotations.map((a) => a.id)).toEqual(["f1"]);
    h = markupReducer(h, { type: "undo" });
    expect(h.annotations).toEqual([]);
    // Nothing more to undo: unchanged.
    expect(markupReducer(h, { type: "undo" })).toBe(h);
  });
  it("loading saved marks starts a fresh history", () => {
    const h = markupReducer(emptyHistory([free]), { type: "load", annotations: [pin1, pin2] });
    expect(h).toEqual({ annotations: [pin1, pin2], past: [] });
  });
});

describe("strokes, tags and the legend", () => {
  it("drops points on a straight run and keeps the corners", () => {
    const pts: [number, number][] = [
      [0, 0],
      [10, 0.3],
      [20, -0.2],
      [30, 0],
      [30, 10],
      [30, 20],
    ];
    expect(simplifyStroke(pts, 1.5)).toEqual([
      [0, 0],
      [30, 0],
      [30, 20],
    ]);
    expect(
      pathD([
        [1, 2],
        [3.25, 4],
      ]),
    ).toBe("M1.0 2.0 L3.3 4.0");
  });
  it("numbers tags in the order placed and lists them with their notes", () => {
    expect([...tagNumbers(markup.annotations).entries()]).toEqual([
      ["p1", 1],
      ["p2", 2],
    ]);
    expect(legendLines(markup.annotations)).toEqual([
      "1. Ponding — 3 in. deep at the NE drain",
      "2. Open seam",
    ]);
    // Dec 3, 2026: a text is said as a text; the old freehand and line marks stay "marks".
    // Dec 3, 2026: Tag is Issue and Count is Penetration on the ticket's Aerial (owner: "go with issue and penetration").
    expect(markupSummary(markup.annotations)).toBe("2 issues, 1 text, 2 marks");
    expect(markupSummary([])).toBe("no marks");
    expect(legendHeight([])).toBe(0);
    expect(legendHeight(markup.annotations)).toBeGreaterThan(40);
  });
});

/** A canvas stand-in that records what is drawn. */
function recorder() {
  const calls: string[] = [];
  const texts: string[] = [];
  const ctx: Paint2D = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    lineJoin: "miter",
    lineCap: "butt",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
    beginPath: () => calls.push("beginPath"),
    moveTo: () => calls.push("moveTo"),
    lineTo: () => calls.push("lineTo"),
    closePath: () => calls.push("closePath"),
    arc: () => calls.push("arc"),
    stroke: () => calls.push("stroke"),
    fill: () => calls.push("fill"),
    fillRect: () => calls.push("fillRect"),
    fillText: (t: string) => {
      calls.push("fillText");
      texts.push(t);
    },
    strokeText: () => calls.push("strokeText"),
    measureText: (t: string) => ({ width: t.length * 8 }),
  };
  return { ctx, calls, texts };
}

describe("the PNG painter (smoke)", () => {
  const view: AerialView = { center: at, zoom: 20, width: 800, height: 600 };
  it("draws the outline, every mark, the tag numbers, the caption and the legend", () => {
    const { ctx, calls, texts } = recorder();
    paintOverlay(ctx, view, markup, { caption: "123 Main St, Louisville, KY" });
    expect(calls[0]).toBe("save");
    expect(calls[calls.length - 1]).toBe("restore");
    // The building outline is not drawn (owner, Oct 1: it muddles the picture); with no area
    // marks nothing closes a path. The footprint area still reaches the caption below.
    expect(calls.filter((c) => c === "closePath")).toHaveLength(0);
    // Two pins drawn as circles.
    expect(calls.filter((c) => c === "arc")).toHaveLength(2);
    expect(texts).toContain("1");
    expect(texts).toContain("2");
    expect(texts).toContain("Ponding");
    expect(texts).toContain("HVAC");
    const caption = texts.find((t) => t.startsWith("123 Main St"))!;
    expect(caption).toMatch(/sq ft footprint$/);
    expect(texts).toContain("1. Ponding — 3 in. deep at the NE drain");
    expect(texts).toContain("2. Open seam");
  });
  it("draws nothing when there are no marks and no building (no outline, no caption)", () => {
    const { ctx, texts, calls } = recorder();
    paintOverlay(ctx, view, { annotations: [], building: null });
    expect(texts).toEqual([]);
    expect(calls.filter((c) => c === "stroke")).toHaveLength(0);
  });
});

// ── Owner, Oct 1: the Area tool replaced Draw and Line ─────────────────────────────────────

/** A 200 × 150 view-px box in the middle of a Louisville view at zoom 20: 4,438 sq ft. */
const areaView: AerialView = { center: at, zoom: 20, width: 800, height: 600 };
const boxLL = (
  [
    [300, 225],
    [500, 225],
    [500, 375],
    [300, 375],
  ] as [number, number][]
).map(([x, y]) => unproject(areaView, x, y));
const area1: Annotation = { id: "a1", kind: "area", color: "green", points: boxLL };
const area2: Annotation = {
  id: "a2",
  kind: "area",
  color: "blue",
  points: [near(0, 0), near(4, 0), near(4, 3)],
};

describe("area marks", () => {
  it("the schema takes an area of 3+ lng/lat corners and refuses fewer or bad ones", () => {
    expect(annotationSchema.safeParse(area1).success).toBe(true);
    expect(annotationSchema.safeParse({ ...area1, points: boxLL.slice(0, 2) }).success).toBe(false);
    expect(annotationSchema.safeParse({ ...area1, points: [[0, 95], ...boxLL] }).success).toBe(
      false,
    );
    expect(annotationSchema.safeParse({ ...area1, color: "purple" }).success).toBe(false);
  });

  it("round-trips through the stored JSON beside old freehand / line marks", () => {
    const m: AerialMarkup = { ...markup, annotations: [free, line, area1, pin1, area2] };
    const back = parseMarkup(JSON.parse(JSON.stringify(serializeMarkup(m))))!;
    expect(back).not.toBeNull();
    expect(back.annotations.map((a) => a.kind)).toEqual(["free", "line", "area", "pin", "area"]);
    const a = back.annotations[2]!;
    expect(a.kind === "area" && a.points.length).toBe(4);
    // Corners rounded to 1 mm (8 decimals), so the sq ft is the same after the round trip.
    expect(a.kind === "area" && a.points[0]![0]).toBe(Math.round(boxLL[0]![0] * 1e8) / 1e8);
    expect(a.kind === "area" && areaMarkSqFt(a, 20)).toBe(4438);
  });

  it("measures each area, numbers them in the order drawn and totals them", () => {
    expect(area1.kind === "area" && areaMarkSqFt(area1, 20)).toBe(4438);
    // The zoom cancels out: the same figure at any zoom.
    expect(area1.kind === "area" && areaMarkSqFt(area1, 17)).toBe(4438);
    const { rows, total } = areaRows([pin1, area1, free, area2], 20);
    expect(rows.map((r) => [r.mark.id, r.n])).toEqual([
      ["a1", 1],
      ["a2", 2],
    ]);
    expect(total).toBe(rows[0]!.sqft + rows[1]!.sqft);
    expect(areaRows([free, pin1]).rows).toEqual([]);
  });

  it("the legend lists the areas with the total, after the tags", () => {
    const lines = legendLines([pin1, area1, area2], 20);
    const { rows, total } = areaRows([area1, area2], 20);
    expect(lines).toEqual([
      "1. Ponding — 3 in. deep at the NE drain",
      "Area 1 — 4,438 sq ft",
      `Area 2 — ${rows[1]!.sqft.toLocaleString("en-US")} sq ft`,
      `Areas total — ${total.toLocaleString("en-US")} sq ft`,
    ]);
    expect(legendHeight([area1])).toBeGreaterThan(0);
    expect(markupSummary([pin1, area1, area2, free])).toBe("1 issue, 2 areas, 1 mark");
  });

  it("the PNG draws the area filled, outlined and labelled with its sq ft", () => {
    const { ctx, calls, texts } = recorder();
    const fills: unknown[] = [];
    const rec = new Proxy(ctx, {
      set(t, k, v) {
        if (k === "fillStyle") fills.push(v);
        return Reflect.set(t, k, v);
      },
    });
    paintOverlay(rec, areaView, { annotations: [area1], building: null });
    // One closed outline, filled semi-transparent in its colour, stroked twice (halo + colour).
    expect(calls.filter((c) => c === "closePath")).toHaveLength(1);
    expect(calls.filter((c) => c === "fill")).toHaveLength(1);
    expect(calls.filter((c) => c === "stroke")).toHaveLength(2);
    expect(fills).toContain(colorFill("green", AREA_FILL_ALPHA));
    expect(colorFill("green", AREA_FILL_ALPHA)).toBe("rgba(34,197,94,0.25)");
    expect(texts).toContain("4,438 sq ft");
    expect(texts).toContain("Area 1 — 4,438 sq ft");
    expect(texts).toContain("Areas total — 4,438 sq ft");
  });
});

// ── Owner, Oct 1: tags and text listed under the picture; linked areas ─────────────────────

describe("the Tags and Text lists under the picture", () => {
  it("lists tags numbered as on the picture, with label and note", () => {
    const rows = tagRows(markup.annotations);
    expect(rows.map((r) => [r.mark.id, r.n, r.line])).toEqual([
      ["p1", 1, "1. Ponding — 3 in. deep at the NE drain"],
      ["p2", 2, "2. Open seam"],
    ]);
    // The same numbers the picture draws on the pins.
    const n = tagNumbers(markup.annotations);
    for (const r of rows) expect(r.n).toBe(n.get(r.mark.id));
    // The PNG legend keeps reading the same lines.
    expect(legendLines(markup.annotations)).toEqual(rows.map((r) => r.line));
    expect(tagRows([free, text, area1])).toEqual([]);
  });

  it("lists text marks' words in drawing order, unnumbered", () => {
    const text2: Annotation = {
      id: "t2",
      kind: "text",
      color: "red",
      at: near(2, 2),
      text: "Skylight",
    };
    const rows = textRows([text2, pin1, free, text]);
    expect(rows.map((r) => [r.mark.id, r.text])).toEqual([
      ["t2", "Skylight"],
      ["t1", "HVAC"],
    ]);
    expect(rows[0]!.mark).toBe(text2);
    expect(textRows([pin1, area1])).toEqual([]);
  });

  it("removing a row's mark goes through the history (Undo brings it back)", () => {
    let s = emptyHistory([pin1, text, pin2]);
    s = markupReducer(s, { type: "remove", id: "t1" });
    expect(textRows(s.annotations)).toEqual([]);
    s = markupReducer(s, { type: "remove", id: "p1" });
    expect(tagRows(s.annotations).map((r) => r.line)).toEqual(["1. Open seam"]);
    s = markupReducer(s, { type: "undo" });
    s = markupReducer(s, { type: "undo" });
    expect(s.annotations).toEqual([pin1, text, pin2]);
  });
});

describe("linked areas share corners to the last digit", () => {
  it("projects the saved areas onto the view as the Area tool's links", () => {
    const [poly] = areaLinkPolys([pin1, area1, text], areaView);
    expect(areaLinkPolys([pin1, text], areaView)).toEqual([]);
    expect(poly!.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6])).toEqual([
      [300, 225],
      [500, 225],
      [500, 375],
      [300, 375],
    ]);
  });

  it("a second area drawn on the first's right side keeps the first's stored lng/lat exactly", () => {
    const links = areaLinkPolys([area1], areaView);
    const t = (p: Pt): AreaDrawAction[] => [
      { type: "down", p, sx: p[0], sy: p[1] },
      { type: "up", p, scale: 1, links },
    ];
    let d = emptyAreaDraw();
    let done: Pt[] | null = null;
    for (const a of [...t([504, 228]), ...t([497, 371]), ...t([650, 375]), ...t([650, 225])])
      d = stepArea(d, a).draw;
    done = stepArea(d, { type: "close" }).done;
    const ll = areaCornersLngLat(areaView, done!, [area1]);
    // The shared side: the same two lng/lat pairs as the first area's right side.
    expect(ll[0]).toBe(boxLL[1]);
    expect(ll[1]).toBe(boxLL[2]);
    expect(ll[0]![0]).toBe(boxLL[1]![0]);
    expect(ll[1]![1]).toBe(boxLL[2]![1]);
    // An unlinked corner is read off the view as before.
    expect(ll[2]).toEqual(unproject(areaView, done![2]![0], done![2]![1]));
    expect(project(areaView, ll[2]!)[0]).toBeCloseTo(650, 6);
  });

  it("a saved (rounded) area, re-opened on another view: the linked corners are its own values", () => {
    const saved = serializeMarkup({ ...markup, annotations: [area1] }).annotations[0]!;
    const stored = saved.kind === "area" ? saved.points : [];
    const v: AerialView = { ...areaView, zoom: 21, center: near(3, -2) };
    const links = areaLinkPolys([saved], v);
    const p = links[0]![1]!;
    let d = emptyAreaDraw();
    for (const a of [
      { type: "down", p: [p[0] + 3, p[1] + 2], sx: 0, sy: 0 },
      { type: "up", p: [p[0] + 3, p[1] + 2], scale: 1, links },
    ] as AreaDrawAction[])
      d = stepArea(d, a).draw;
    const ll = areaCornersLngLat(v, d.points, [saved]);
    expect(ll[0]).toEqual(stored[1]);
    expect(ll[0]![0]).toBe(stored[1]![0]);
    expect(ll[0]![1]).toBe(stored[1]![1]);
  });
});
