// @vitest-environment node
/**
 * Roof Care › Measure on the aerial: what the audit of Nov 30, 2026 found in the window. The
 * measured size sets the price of a yearly plan, so a wrong number is wrong money.
 *
 *  2    An area drawn but not finished looked counted (filled, with its sq ft on the picture),
 *       and "Use N sq ft" left it out without a word. Over nothing finished the list said
 *       "Nothing is drawn yet." above a filled, labelled shape.
 *  15b  Leaving the tab for a moment could throw the whole drawing away (the lookup ran again
 *       on coming back, and a failed one replaced the picture), and Close dropped finished
 *       areas without asking.
 *  15d  When the state's picture did not load, the window said nothing and could still be
 *       measured on. (The picture's own tally: service/aerial-picture-load-fix-nov30.test.tsx.)
 *  13   The lookup's answer was kept for five minutes, so a property whose address had just
 *       been corrected still showed the old building. (The save: lib/site-map-point-fix-nov30.)
 *
 * The window still has no arithmetic of its own. Every test fails on the code before, but the
 * ones marked "as before". Sizes are made up.
 */
import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/auth-store", () => ({
  useAuth: () => ({
    session: { user: { id: "m1" } },
    profile: { id: "m1", role: "manager", access: [], technician: false },
  }),
}));

import type { AreaMark } from "@/lib/aerial-markup";
import {
  MEASURE_CLOSE_ASK,
  MEASURE_FINISH_FIRST,
  MEASURE_FLAT_NOTE,
  MEASURE_NOTHING_DRAWN,
  MEASURE_PICTURE_OFF,
  MEASURE_TRY_AGAIN,
  pictureDidNotLoad,
  pictureKey,
} from "@/lib/roof-care-measure";
import { MeasureFoot, MeasuredAreas } from "./measure-roof";

const raw = readFileSync("src/components/roof-care/measure-roof.tsx", "utf8");
const src = raw.replace(/\s+/g, " ");
const html = (el: ReactElement) =>
  renderToString(el)
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'");

type Props = Record<string, unknown> & { children?: unknown };
function elements(node: unknown, out: ReactElement<Props>[] = []): ReactElement<Props>[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (node && typeof node === "object" && "props" in node) {
    const el = node as ReactElement<Props>;
    out.push(el);
    elements(el.props.children, out);
  }
  return out;
}
const find = (tree: unknown, key: string, value: string) => {
  const el = elements(tree).find((e) => e.props[key] === value);
  if (!el) throw new Error(`no element with ${key}="${value}"`);
  return el;
};

const mark = (id: string): AreaMark => ({
  kind: "area",
  id,
  color: "red",
  points: [
    [-84.08, 37.12],
    [-84.0799, 37.12],
    [-84.0799, 37.1201],
  ],
});
const wing1 = [{ mark: mark("a"), n: 1, sqft: 2340 }];

describe("2: an area still being drawn is not handed over as if it were counted", () => {
  it("the sentence: finish it or drop it", () => {
    expect(MEASURE_FINISH_FIRST).toBe(
      "Finish the area you are drawing before you use the size: tap its first corner. To drop it, press Undo until it is gone.",
    );
  });
  it("wing 1 finished, wing 2 in progress: Use is off and names no size", () => {
    const out = html(<MeasureFoot total={2340} onUse={() => {}} onClose={() => {}} held />);
    expect(out).toMatch(
      /<button[^>]*disabled=""[^>]*data-action="roof-care-measure-use"[^>]*>Use this size<\/button>/,
    );
    expect(out).not.toContain("2,340");
    // A press that reached it anyway hands nothing over.
    const used: number[] = [];
    const foot = MeasureFoot({
      total: 2340,
      onUse: (n) => used.push(n),
      onClose: () => {},
      held: true,
    });
    const use = find(foot, "data-action", "roof-care-measure-use");
    expect(use.props["disabled"]).toBe(true);
    (use.props["onClick"] as () => void)();
    expect(used).toEqual([]);
  });
  it("Close still works while Use is held", () => {
    let closed = 0;
    const foot = MeasureFoot({
      total: 2340,
      onUse: () => {},
      onClose: () => {
        closed++;
      },
      held: true,
    });
    (find(foot, "data-action", "roof-care-measure-close").props["onClick"] as () => void)();
    expect(closed).toBe(1);
  });
  it("as before: with no shape in progress Use reads Use N sq ft and hands N over", () => {
    const out = html(<MeasureFoot total={2340} onUse={() => {}} onClose={() => {}} />);
    expect(out).toMatch(/data-action="roof-care-measure-use"[^>]*>Use 2,340 sq ft<\/button>/);
    expect(out).not.toContain('disabled=""');
  });
  it("under the list of finished areas, the sentence says to finish the one being drawn", () => {
    const out = html(<MeasuredAreas rows={wing1} total={2340} onRemove={() => {}} drawingNow />);
    expect(out).toContain("Area 1");
    expect(out).toMatch(/data-measure-total="true"[^>]*>2,340 sq ft/);
    expect(out).toContain(MEASURE_FINISH_FIRST);
    // After the list and its own note: the last thing said.
    expect(out.indexOf(MEASURE_FINISH_FIRST)).toBeGreaterThan(out.indexOf(MEASURE_FLAT_NOTE));
    expect(out).toMatch(/role="status"[^>]*data-measure-finish-first/);
  });
  it("with nothing finished it does not say Nothing is drawn yet over a shape in progress", () => {
    const out = html(<MeasuredAreas rows={[]} total={0} onRemove={() => {}} drawingNow />);
    expect(out).toContain(MEASURE_FINISH_FIRST);
    expect(out).not.toContain(MEASURE_NOTHING_DRAWN);
  });
  it("as before: nothing in progress, the list says nothing of finishing", () => {
    expect(html(<MeasuredAreas rows={wing1} total={2340} onRemove={() => {}} />)).not.toContain(
      MEASURE_FINISH_FIRST,
    );
    const none = html(<MeasuredAreas rows={[]} total={0} onRemove={() => {}} />);
    expect(none).toContain(MEASURE_NOTHING_DRAWN);
    expect(none).not.toContain(MEASURE_FINISH_FIRST);
  });
  it("the window asks the Area tool's own question, and holds Use while it is yes", () => {
    expect(src).toContain("const drawingNow = drawing(areaDraw);");
    expect(src).toContain("drawingNow={drawingNow}");
    expect(src).toContain("held={drawingNow || pictureOff}");
    expect(raw).toMatch(/import \{[^}]*\bdrawing,[^}]*\} from "@\/lib\/aerial-area";/);
  });
  it("no arithmetic of its own was added: the total is still the Area tool's", () => {
    expect(src).toContain("const areas = areaRows(history.annotations, view.zoom);");
    expect(src).not.toMatch(
      /polygonArea|signedArea|viewAreaSqFt|pixelAreaSqFt|lngLatAreaSqFt|areaMarkSqFt|sidesCross|Math\.(abs|hypot|sqrt)/,
    );
  });
});

describe("15b: a drawing is not lost by leaving the tab, or by a slip on Close", () => {
  const query = src.slice(
    src.indexOf("const q = useQuery({"),
    src.indexOf("});", src.indexOf("const q = useQuery({")),
  );
  it("the lookup is not run again behind an open window", () => {
    expect(query).toContain("refetchOnWindowFocus: false,");
    expect(query).toContain("refetchOnReconnect: false,");
    expect(query).toContain("retry: false,");
  });
  it("a failed read is said only when there is no picture to show", () => {
    expect(src).toContain("{q.error && !q.data ? (");
    expect(src).not.toContain("{q.error ? (");
    // The order under it: no answer yet, then no picture, then the picture.
    const at = src.indexOf("{q.error && !q.data ? (");
    expect(src.indexOf(") : !q.data ? (", at)).toBeGreaterThan(at);
    expect(src.indexOf(") : q.data.none ? (", at)).toBeGreaterThan(
      src.indexOf(") : !q.data ? (", at),
    );
  });
  it("Close, the × and Esc ask first when finished areas would be lost", () => {
    expect(MEASURE_CLOSE_ASK).toBe(
      "Close without using this size? The areas you drew are not kept.",
    );
    expect(src).toContain(
      "const close = () => { if (hasAreas.current() && !window.confirm(MEASURE_CLOSE_ASK)) return; onClose(); };",
    );
    // The × and Esc come through the window's own close; the Close button under the picture too.
    expect(src).toContain("<Dialog open onOpenChange={(o) => !o && close()}>");
    expect(src).not.toContain("onOpenChange={(o) => !o && onClose()}");
    const body = src.slice(
      src.indexOf("<MeasureBody"),
      src.indexOf("/>", src.indexOf("<MeasureBody")),
    );
    expect(body).toContain("onClose={close}");
    expect(body).toContain("hasAreas={hasAreas}");
    // Finished areas only: a shape in progress is Esc's to drop, as before.
    expect(src).toContain("hasAreas.current = () => history.annotations.length > 0;");
  });
  it("it is the site's own plain question, not a new kind of window", () => {
    expect(raw.match(/window\.confirm\(/g)).toHaveLength(1);
    expect(raw).not.toMatch(/AlertDialog/);
    expect(readFileSync("src/components/service/aerial-markup.tsx", "utf8")).toContain(
      "window.confirm(",
    );
  });
  it("Use N sq ft is not asked about: it hands the size over", () => {
    const foot = src.slice(
      src.indexOf("<MeasureFoot"),
      src.indexOf("/>", src.indexOf("<MeasureFoot")),
    );
    expect(foot).toContain("onUse={onUse}");
  });
  it("as before: Esc with a shape in progress drops only the shape", () => {
    expect(src).toContain("onEscapeKeyDown={(e) => { if (onEsc.current()) e.preventDefault(); }}");
    expect(src).toContain(
      'onEsc.current = () => { if (!drawing(areaRef.current)) return false; areaInput({ type: "cancel" }); return true; };',
    );
  });
  it("with no picture on the screen nothing is asked", () => {
    expect(src).toContain(
      "if (!q.data || q.data.none) { onEsc.current = () => false; hasAreas.current = () => false; }",
    );
  });
});

describe("15d: a picture that did not load is said, and is not measured on", () => {
  it("the rule: more than half of the tiles in view failed", () => {
    expect(pictureDidNotLoad({ tiles: 12, failed: 12 })).toBe(true);
    expect(pictureDidNotLoad({ tiles: 12, failed: 7 })).toBe(true);
    // One tile missing at an edge, or a few, does not stop a measurement.
    expect(pictureDidNotLoad({ tiles: 12, failed: 1 })).toBe(false);
    expect(pictureDidNotLoad({ tiles: 12, failed: 5 })).toBe(false);
    // Near the state line two states' pictures are drawn: one state's all missing is half.
    expect(pictureDidNotLoad({ tiles: 24, failed: 12 })).toBe(false);
    expect(pictureDidNotLoad({ tiles: 24, failed: 13 })).toBe(true);
    // Nothing failed yet, or nothing to draw.
    expect(pictureDidNotLoad({ tiles: 12, failed: 0 })).toBe(false);
    expect(pictureDidNotLoad({ tiles: 0, failed: 0 })).toBe(false);
  });
  it("the words, and the way to try again", () => {
    expect(MEASURE_PICTURE_OFF).toBe("The aerial picture did not load. Try again.");
    expect(MEASURE_TRY_AGAIN).toBe("Try again");
    const at = src.indexOf("{pictureOff && (");
    expect(at).toBeGreaterThan(-1);
    const box = src.slice(at, src.indexOf(")}", at));
    expect(box).toContain('role="alert"');
    expect(box).toContain("<span>{MEASURE_PICTURE_OFF}</span>");
    expect(box).toContain("{MEASURE_TRY_AGAIN}");
    expect(box).toContain("setPictureOff(false); setPictureTry((n) => n + 1);");
    // Said above the picture, where it is seen.
    expect(at).toBeLessThan(src.indexOf("data-measure-stage"));
  });
  it("the window asks the picture how its tiles came in, and draws it afresh on Try again", () => {
    const stage = src.slice(src.indexOf("<Stage "), src.indexOf("{polys.length > 0 && ("));
    expect(stage).toContain("key={pictureTry}");
    expect(stage).toContain("onPicture={(t) => setPictureOff(pictureDidNotLoad(t))}");
    expect(src.match(/<Stage\b/g)).toHaveLength(1);
  });
  it("Use is off while it is so", () => {
    expect(src).toContain("held={drawingNow || pictureOff}");
  });
  it("the areas already drawn are kept through Try again: they live in the window, not the picture", () => {
    expect(src).toContain(
      "const [history, dispatch] = useReducer(markupReducer, [], emptyHistory);",
    );
    const again = src.slice(src.indexOf("{pictureOff && ("), src.indexOf("data-measure-stage"));
    expect(again).not.toContain("dispatch(");
    expect(again).not.toContain("areaInput(");
  });
});

describe("13: the window never shows an old answer for a corrected property", () => {
  const query = src.slice(
    src.indexOf("const q = useQuery({"),
    src.indexOf("});", src.indexOf("const q = useQuery({")),
  );
  it("the lookup is asked afresh each time the window opens, and not kept", () => {
    expect(query).toContain("staleTime: 0,");
    expect(query).toContain("gcTime: 0,");
    expect(query).not.toContain("5 * 60_000");
  });
  it("a new answer with another point frames the picture again; the same point keeps the drawing", () => {
    const body = src.slice(
      src.indexOf("<MeasureBody"),
      src.indexOf("/>", src.indexOf("<MeasureBody")),
    );
    expect(body).toContain("key={pictureKey(q.data.at)}");
    expect(pictureKey({ lat: 37.1291, lng: -84.0834 })).toBe(
      pictureKey({ lat: 37.1291, lng: -84.0834 }),
    );
    expect(pictureKey({ lat: 37.1291, lng: -84.0834 })).not.toBe(
      pictureKey({ lat: 37.2, lng: -84.1 }),
    );
    expect(pictureKey({ lat: 37.1291, lng: -84.0834 })).not.toBe(
      pictureKey({ lat: 37.1291, lng: -84.1 }),
    );
    expect(pictureKey(null)).toBe("none");
  });
});
