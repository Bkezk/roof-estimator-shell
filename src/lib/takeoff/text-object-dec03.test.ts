/**
 * Text on a takeoff (owner, Dec 3, 2026: "build the text too ... just be thorough and ensure
 * it's done properly", and "Everything needs to be optimized to work on an iPad and phone as
 * well"). A text object is words on the plan: one anchor, never a quantity, made by the Text
 * tool or by `buildObject("text", …, { text })`, edited, moved, copied, rotated, saved, locked
 * and printed like the other objects.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { saveTakeoffInput } from "@/lib/takeoff.functions";
import {
  OBJECT_COLORS,
  rotatePoints,
  takeoffQuantities,
  type TakeoffObject,
  type TakeoffPage,
} from "./model";
import { toolAllowed } from "./lock";
import { settleEdit, syncSideTags } from "./side-tags";
import { drawMarkup, layoutLabels, objectLabelText, labelAnchor } from "./markup-pdf";
import {
  TEXT_DEFAULT_SIZE,
  TEXT_MAX,
  TEXT_MAX_SIZE,
  TEXT_MIN_SIZE,
  TEXT_SCREEN_PX,
  cleanText,
  inlineFontPx,
  stepTextSize,
  textBox,
  textFinish,
  textObjectBox,
  textPreview,
  textSize,
  textSizeForZoom,
  type TextObject,
} from "./text";
import {
  DRAFT_COLOR,
  KEY_TOOLS,
  TOOL_KEYS,
  buildObject,
  copyName,
  defaultBaseName,
  duplicateObject,
  snapCandidates,
  stampPoints,
  stampReference,
  translateObject,
} from "@/components/takeoff/shapes";
import { HINTS, statusLine } from "@/components/takeoff/hints";
import { touchDrawBar } from "@/components/takeoff/touch";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

// 10 page px per foot.
const page = (index: number, scaled = true): TakeoffPage => ({
  index,
  name: `A${index + 1}`,
  rotation: 0,
  width: 1200,
  height: 800,
  scale: scaled ? { ax: 0, ay: 0, bx: 1000, by: 0, feet: 100 } : null,
});

const area: TakeoffObject = {
  id: "a",
  kind: "area",
  page: 0,
  points: [
    [100, 100],
    [500, 100],
    [500, 300],
    [100, 300],
  ],
  attrs: { name: "Section 1" },
};
const drain: TakeoffObject = {
  id: "d",
  kind: "count",
  page: 0,
  points: [
    [200, 200],
    [300, 200],
  ],
  attrs: { name: "Drain 1", role: "drain" },
};
const wall: TakeoffObject = {
  id: "w",
  kind: "linear",
  page: 0,
  points: [
    [100, 100],
    [500, 100],
  ],
  attrs: { name: "Parapet 1", role: "parapet", heightIn: 24 },
};
const hvac = (over: Partial<TextObject> = {}): TextObject => ({
  id: "t",
  kind: "text",
  page: 0,
  points: [[150, 150]],
  color: "#facc15",
  attrs: { name: "Text 1", text: "HVAC" },
  ...over,
});

describe("buildObject makes a text object (the main session's import calls it)", () => {
  it("is 'Text N' with the words, one anchor and the text palette's colour; no size saved", () => {
    const o = buildObject("text", "t1", 0, [[40, 60]], [], {}, null, { text: "HVAC" });
    expect(o).toEqual({
      id: "t1",
      kind: "text",
      page: 0,
      points: [[40, 60]],
      color: OBJECT_COLORS.text[0],
      attrs: { name: "Text 1", text: "HVAC" },
    });
    const second = buildObject("text", "t2", 0, [[0, 0]], [o], {}, null, { text: "Leak" });
    expect(second.attrs.name).toBe("Text 2");
    expect(second.color).toBe(OBJECT_COLORS.text[1]);
  });

  it("cleans the words, keeps one point and takes a size when one is given", () => {
    const o = buildObject(
      "text",
      "t",
      1,
      [
        [5, 6],
        [7, 8],
      ],
      [],
      {},
      null,
      { text: "  Roof\nhatch  ", textSize: 36 },
    );
    expect(o.kind).toBe("text");
    if (o.kind !== "text") return;
    expect(o.points).toEqual([[5, 6]]);
    expect(o.attrs).toEqual({ name: "Text 1", text: "Roof hatch", size: 36 });
    expect(o.page).toBe(1);
  });

  it("never takes a count's role or a drain's picks", () => {
    const o = buildObject("text", "t", 0, [[1, 1]], [], { drain: { bootSize: "4in" } }, null, {
      text: "X",
      count: "drain",
      linear: "parapet",
    });
    expect(o.attrs).toEqual({ name: "Text 1", text: "X" });
  });
});

describe("text is never a quantity", () => {
  it("leaves the quantities exactly as they are without it, scaled page or not", () => {
    const pages = [page(0), page(1, false)];
    const without = [area, drain, wall];
    const withText = [
      ...without,
      hvac(),
      hvac({ id: "t2", page: 1, attrs: { name: "Text 2", text: "No scale here" } }),
    ];
    const a = takeoffQuantities(pages, without);
    const b = takeoffQuantities(pages, withText);
    expect(b).toEqual(a);
    expect(b.unscaled).toEqual([]);
    expect(b.counts.map((c) => c.name)).toEqual(["Drain 1"]);
    expect(b.sections).toHaveLength(1);
  });

  it("a takeoff of text alone has no sections, lines, counts or totals", () => {
    const q = takeoffQuantities([page(0)], [hvac()]);
    expect(q.sections).toEqual([]);
    expect(q.linears).toEqual([]);
    expect(q.counts).toEqual([]);
    expect(q.deficiencies).toEqual([]);
    expect(q.unscaled).toEqual([]);
    expect(q.totals.roofAreaSqFt).toBe(0);
  });

  it("side tags and edge edits pass a text through untouched", () => {
    const objs = [area, wall, hvac()];
    const synced = syncSideTags(objs);
    expect(synced[2]).toBe(objs[2]);
    const moved = objs.map((o) => (o.id === "t" ? translateObject(o, 10, 0) : o));
    const settled = settleEdit(objs, moved, () => 0.1);
    expect(settled.objects.find((o) => o.id === "t")?.points).toEqual([[160, 150]]);
    expect(settled.stale).toEqual([]);
  });

  it("nothing snaps to a text's anchor", () => {
    const pts = snapCandidates([hvac(), drain], null, null);
    expect(pts).not.toContainEqual([150, 150]);
    expect(pts).toContainEqual([200, 200]);
  });
});

describe("moving, copying and rotating a text", () => {
  it("moves its anchor", () => {
    expect(translateObject(hvac(), 5, -5).points).toEqual([[155, 145]]);
  });

  it("duplicates with the same words, size and colour, a fresh name, on the cursor", () => {
    const src = hvac({ attrs: { name: "Text 1", text: "HVAC", size: 30 } });
    expect(defaultBaseName(src)).toBe("Text");
    expect(stampReference(src)).toEqual([150, 150]);
    expect(stampPoints(src)).toEqual([[150, 150]]);
    const copy = duplicateObject(src, 20, 10, "t2", [src]);
    expect(copy).toEqual({
      ...src,
      id: "t2",
      points: [[170, 160]],
      attrs: { name: "Text 2", text: "HVAC", size: 30 },
    });
    // A text the user named takes "<name> copy".
    const named = hvac({ attrs: { name: "Unit note", text: "HVAC" } });
    expect(copyName(named, [named])).toBe("Unit note copy");
    // The copy shares nothing with the source.
    if (copy.kind === "text") copy.attrs.text = "changed";
    expect(src.attrs.text).toBe("HVAC");
  });

  it("turns its anchor with the page like any other point", () => {
    expect(rotatePoints(hvac().points, 1200, 800, 1)).toEqual([[650, 150]]);
  });
});

describe("the words: cleaning, finishing, size and box", () => {
  it("keeps one trimmed line, at most TEXT_MAX characters", () => {
    expect(cleanText("  a\tb\r\nc  ")).toBe("a b c");
    expect(cleanText("x".repeat(TEXT_MAX + 50))).toHaveLength(TEXT_MAX);
    expect(TEXT_MAX).toBeGreaterThanOrEqual(80); // a ticket's text is up to 80
  });

  it("an empty new box makes nothing; an emptied text is removed; the same words do nothing", () => {
    expect(textFinish({ id: null, value: "   " })).toEqual({ kind: "none" });
    expect(textFinish({ id: null, value: " HVAC " })).toEqual({ kind: "create", text: "HVAC" });
    expect(textFinish({ id: "t", value: "" }, "HVAC")).toEqual({ kind: "remove", id: "t" });
    expect(textFinish({ id: "t", value: "HVAC " }, "HVAC")).toEqual({ kind: "none" });
    expect(textFinish({ id: "t", value: "RTU 2" }, "HVAC")).toEqual({
      kind: "update",
      id: "t",
      text: "RTU 2",
    });
  });

  it("sizes: the default, the zoom it is placed at, Smaller / Bigger within limits", () => {
    expect(textSize({})).toBe(TEXT_DEFAULT_SIZE);
    expect(textSize({ size: -3 })).toBe(TEXT_DEFAULT_SIZE);
    expect(textSize({ size: 31 })).toBe(31);
    expect(textSizeForZoom(1)).toBe(TEXT_SCREEN_PX);
    expect(textSizeForZoom(0.25)).toBe(TEXT_SCREEN_PX * 4);
    expect(textSizeForZoom(0)).toBe(TEXT_DEFAULT_SIZE);
    expect(stepTextSize(20, 1)).toBe(25);
    expect(stepTextSize(25, -1)).toBe(20);
    expect(stepTextSize(TEXT_MAX_SIZE, 1)).toBe(TEXT_MAX_SIZE);
    expect(stepTextSize(TEXT_MIN_SIZE, -1)).toBe(TEXT_MIN_SIZE);
    expect(inlineFontPx(20, 0.1)).toBe(14);
    expect(inlineFontPx(20, 1.5)).toBe(30);
  });

  it("the box starts at the anchor and is centred on its height", () => {
    const b = textBox([100, 50], "HVAC", 20);
    expect(b.x).toBe(100);
    expect(b.y + b.h / 2).toBe(50);
    expect(b.w).toBeGreaterThan(40);
    expect(textObjectBox(hvac())).toEqual(textBox([150, 150], "HVAC", TEXT_DEFAULT_SIZE));
    expect(textPreview("A very long note about the roof", 10)).toBe("A very lo…");
  });
});

describe("saving a takeoff with text", () => {
  it("the server takes a text object with its words and size", () => {
    const out = saveTakeoffInput.parse({
      id: "0f8fad5b-d9cb-469f-a165-70867728950e",
      objects: [
        { ...hvac(), attrs: { name: "Text 1", text: "HVAC", size: 24 } },
        { ...hvac({ id: "t2" }), attrs: { name: "Text 2", text: "Leak" } },
      ],
    });
    expect(out.objects?.map((o) => o.kind)).toEqual(["text", "text"]);
    expect(out.objects?.[0]?.attrs).toEqual({ name: "Text 1", text: "HVAC", size: 24 });
  });

  it("refuses a text without words, with more than one point or a bad size", () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const bad = [
      { ...hvac(), attrs: { name: "Text 1" } },
      {
        ...hvac(),
        points: [
          [1, 1],
          [2, 2],
        ],
      },
      { ...hvac(), attrs: { name: "Text 1", text: "x", size: 0 } },
    ];
    for (const o of bad) expect(() => saveTakeoffInput.parse({ id, objects: [o] })).toThrow();
  });
});

describe("the Text tool", () => {
  it("is T, has a draft colour and a plain tip with no dash", () => {
    expect(TOOL_KEYS.text).toBe("T");
    expect(KEY_TOOLS["t"]).toBe("text");
    expect(DRAFT_COLOR.text).toMatch(/^#[0-9a-f]{6}$/);
    expect(HINTS.text).toContain("Enter");
    expect(HINTS.text).not.toMatch(/[—–]/);
    expect(HINTS.select).toContain("selected text to change its words");
  });

  it("is refused on a locked takeoff (it built a bid), like the other drawing tools", () => {
    expect(toolAllowed("text", true)).toBe(false);
    expect(toolAllowed("text", false)).toBe(true);
  });

  it("has no draw bar or status chip of its own (its box has its own buttons)", () => {
    const bar = touchDrawBar({
      touch: true,
      tool: "text",
      draftPoints: 0,
      countSession: false,
      busy: false,
      scaled: true,
    });
    expect(bar).toBeNull();
    expect(
      statusLine({
        tool: "text",
        edge: false,
        stamp: null,
        draftPoints: 0,
        countSession: false,
        typing: false,
      }),
    ).toBeNull();
  });

  it("is on the toolbar and the viewer places, retypes and moves text", () => {
    const toolbar = read("src/components/takeoff/toolbar.tsx");
    expect(toolbar).toMatch(/tool: "text",\s*label: "Text"/);
    const viewer = read("src/components/takeoff/viewer.tsx");
    expect(viewer).toContain('if (tool === "text")');
    expect(viewer).toContain("startRetype(move.id)");
    expect(viewer).toContain('props.onCreate("text", [d.at]');
    // A phone or an iPad types the words in a sheet that rides on the keyboard.
    expect(viewer).toContain("useKeyboardInset(textSheet)");
    expect(viewer).toContain("<TextEntrySheet");
    const entry = read("src/components/takeoff/text-entry.tsx");
    expect(entry).toContain("sheetStyleFor(props.keyboard)");
    expect((entry.match(/h-\[44px\]/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(entry).not.toMatch(/"[^"]*[—–][^"]*"/);
    const editor = read("src/components/takeoff/editor.tsx");
    expect(editor).toContain("onEditText={editText}");
  });

  it("the Objects tab lists text in its own section with a card for its words and size", () => {
    const tab = read("src/components/takeoff/objects-tab.tsx");
    expect(tab).toMatch(/OBJECT_LIST_KINDS = \["area", "linear", "count", "text"\]/);
    expect(tab).toContain('text: "Text"');
    expect(tab).toContain('{o.kind === "text" && <TextFields');
    expect(tab).toContain("Words on the plan");
    expect(tab).toContain('"Smaller"');
    expect(tab).toContain('"Bigger"');
  });

  it("the plan draws text with its halo and no corner handle", () => {
    const overlay = read("src/components/takeoff/overlay.tsx");
    expect(overlay).toContain('if (o.kind === "text") {');
    expect(overlay).toContain('o.kind !== "count" && o.kind !== "text"');
    expect(overlay).toContain('paintOrder="stroke"');
  });
});

/** A canvas context that records what is drawn (enough of the 2D API for drawMarkup). */
function recordingContext() {
  const calls: Array<{ fn: string; args: unknown[]; font: string; fillStyle: unknown }> = [];
  const state: Record<string, unknown> = { font: "10px sans-serif", fillStyle: "#000" };
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === "measureText")
        return (t: string) => ({ width: t.length * 8 }) as unknown as TextMetrics;
      return (...args: unknown[]) => {
        calls.push({
          fn: prop,
          args,
          font: String(target["font"]),
          fillStyle: target["fillStyle"],
        });
      };
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe("Export marked-up PDF prints text where it is", () => {
  it("draws the words bold, in their colour over a dark halo, scaled with the sheet", () => {
    const { ctx, calls } = recordingContext();
    const objects = [
      area,
      hvac({ color: "#ef4444", attrs: { name: "Text 1", text: "HVAC", size: 30 } }),
    ];
    drawMarkup(ctx, {
      s: 2,
      canvasWidth: 2400,
      canvasHeight: 1600,
      page: page(0),
      objects,
      quantities: takeoffQuantities([page(0)], objects),
    });
    const stroke = calls.find((c) => c.fn === "strokeText" && c.args[0] === "HVAC");
    const fill = calls.find((c) => c.fn === "fillText" && c.args[0] === "HVAC");
    expect(stroke?.args.slice(1)).toEqual([300, 300]);
    expect(fill?.args.slice(1)).toEqual([300, 300]);
    expect(fill?.font).toBe("bold 60px sans-serif");
    expect(fill?.fillStyle).toBe("#ef4444");
    // The words are not also printed as a label ("Text 1: …"), and the area keeps its label.
    expect(calls.some((c) => c.fn === "fillText" && String(c.args[0]).startsWith("Text 1"))).toBe(
      false,
    );
    expect(
      calls.some((c) => c.fn === "fillText" && String(c.args[0]).startsWith("Section 1")),
    ).toBe(true);
  });

  it("labels keep off the words; a text's label text is its words, at its anchor", () => {
    const words = { id: "t", x: 90, y: 90, w: 40, h: 20 };
    const [label] = layoutLabels(
      [{ id: "a", x: 100, y: 100, w: 30, h: 10 }],
      {
        width: 1000,
        height: 1000,
      },
      2,
      [words],
    );
    const clear =
      label!.x >= words.x + words.w ||
      label!.x + label!.w <= words.x ||
      label!.y >= words.y + words.h ||
      label!.y + label!.h <= words.y;
    expect(clear).toBe(true);
    const q = takeoffQuantities([page(0)], [hvac()]);
    expect(objectLabelText(hvac(), q)).toBe("HVAC");
    expect(labelAnchor(hvac())).toEqual([150, 150]);
  });
});
