// @vitest-environment node
/**
 * Roof Care › Measure on the aerial: the window (owner, Nov 30, 2026: "a button beside the
 * manager confirm button that pulls up the aerial imagery of the building with the drawing
 * tools so they can get the Sq footage").
 *
 * The parts of the window that hold no picture are rendered here; the picture itself is the
 * ticket Aerial's own, and what the window does with it is read from its source. Every test
 * fails on the code before: there was no such window. The rules are tested in
 * src/lib/roof-care-measure-nov30.test.ts. Sizes are made up.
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
  MEASURE_AREA_HINT,
  MEASURE_FLAT_NOTE,
  MEASURE_NOTHING_DRAWN,
  NO_PICTURE_LINES,
} from "@/lib/roof-care-measure";
import { MeasureFoot, MeasureLead, MeasuredAreas, NoPictureLine } from "./measure-roof";

const src = readFileSync("src/components/roof-care/measure-roof.tsx", "utf8");
const ticket = readFileSync("src/components/service/aerial-markup.tsx", "utf8");
const html = (el: ReactElement) =>
  renderToString(el)
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'");

/** Every element of a tree that was made but not rendered, for pressing its buttons. */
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
const press = (tree: unknown, key: string, value: string) => {
  const el = elements(tree).find((e) => e.props[key] === value);
  if (!el) throw new Error(`no element with ${key}="${value}"`);
  (el.props["onClick"] as () => void)();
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

describe("the two buttons at the bottom", () => {
  it("with nothing drawn Use is off and names no size; Close is there", () => {
    const out = html(<MeasureFoot total={0} onUse={() => {}} onClose={() => {}} />);
    expect(out.match(/<button/g)).toHaveLength(2);
    expect(out).toMatch(/<button[^>]*data-action="roof-care-measure-close"[^>]*>Close<\/button>/);
    expect(out).toMatch(
      /<button[^>]*disabled=""[^>]*data-action="roof-care-measure-use"[^>]*>Use this size<\/button>/,
    );
  });
  it("once something is drawn it reads Use N sq ft and hands N over", () => {
    const out = html(<MeasureFoot total={4680} onUse={() => {}} onClose={() => {}} />);
    expect(out).toMatch(
      /<button[^>]*data-action="roof-care-measure-use"[^>]*>Use 4,680 sq ft<\/button>/,
    );
    expect(out).not.toContain('disabled=""');
    // The press itself: N goes to whoever opened the window, and nothing else happens here.
    const used: number[] = [];
    let closed = 0;
    const foot = MeasureFoot({
      total: 4680,
      onUse: (n) => used.push(n),
      onClose: () => {
        closed++;
      },
    });
    press(foot, "data-action", "roof-care-measure-use");
    expect(used).toEqual([4680]);
    expect(closed).toBe(0);
    press(foot, "data-action", "roof-care-measure-close");
    expect(closed).toBe(1);
    expect(used).toEqual([4680]);
  });
  it("a press on Use with nothing drawn hands nothing over", () => {
    const used: number[] = [];
    const foot = MeasureFoot({ total: 0, onUse: (n) => used.push(n), onClose: () => {} });
    const use = press(foot, "data-action", "roof-care-measure-use");
    expect(use.props["disabled"]).toBe(true);
    expect(used).toEqual([]);
  });
  it("both are thumb-sized on a phone", () => {
    expect(src).toContain('const FOOT_BUTTON = "h-11 sm:h-9";');
    expect(src.match(/className=\{FOOT_BUTTON\}/g)).toHaveLength(3);
  });
});

describe("the areas under the picture", () => {
  it("each area with its size and its own ×, then the total, as on the ticket", () => {
    const out = html(
      <MeasuredAreas
        rows={[
          { mark: mark("a"), n: 1, sqft: 2340 },
          { mark: mark("b"), n: 2, sqft: 2340 },
        ]}
        total={4680}
        onRemove={() => {}}
      />,
    );
    expect(out).toContain("Area 1");
    expect(out).toContain("Area 2");
    expect(out.match(/2,340 sq ft/g)).toHaveLength(2);
    expect(out).toMatch(/Total<\/span><span[^>]*data-measure-total="true"[^>]*>4,680 sq ft/);
    expect(out).toContain('aria-label="Remove area 1"');
    expect(out).toContain('aria-label="Remove area 2"');
    expect(out).toContain(MEASURE_FLAT_NOTE);
    // The ticket's own sentence under its list.
    expect(ticket).toContain(MEASURE_FLAT_NOTE);
  });
  it("the × takes that one area off", () => {
    const gone: string[] = [];
    const list = MeasuredAreas({
      rows: [
        { mark: mark("a"), n: 1, sqft: 2340 },
        { mark: mark("b"), n: 2, sqft: 2340 },
      ],
      total: 4680,
      onRemove: (id) => gone.push(id),
    });
    press(list, "aria-label", "Remove area 2");
    expect(gone).toEqual(["b"]);
    press(list, "aria-label", "Remove area 1");
    expect(gone).toEqual(["b", "a"]);
    // In the window that is one area out of the drawing (Undo brings it back).
    expect(src).toContain('onRemove={(id) => dispatch({ type: "remove", id })}');
  });
  it("with nothing drawn it says so", () => {
    const out = html(<MeasuredAreas rows={[]} total={0} onRemove={() => {}} />);
    expect(out).toContain(MEASURE_NOTHING_DRAWN);
    expect(out).not.toContain("Total");
  });
});

describe("what the window says", () => {
  it("the top line: the plan's size and the map's", () => {
    expect(html(<MeasureLead planSqft={25000} mapSqft={24310} />)).toContain(
      "The plan has 25,000 sq ft. The map shows about 24,300 sq ft.",
    );
    expect(html(<MeasureLead planSqft={25000} mapSqft={null} />)).toContain(
      "The plan has 25,000 sq ft. The map has no size for this roof.",
    );
  });
  it("no picture: one sentence, and only Close under it", () => {
    expect(html(<NoPictureLine why="outside" />)).toContain(NO_PICTURE_LINES.outside);
    expect(html(<NoPictureLine why="not_placed" />)).toContain(NO_PICTURE_LINES.not_placed);
    const none = src.slice(src.indexOf(") : q.data.none ? ("), src.indexOf("<MeasureBody"));
    expect(none).toContain("<NoPictureLine why={q.data.none} />");
    expect(none).toContain("{closeOnly}");
    expect(none).not.toContain("<Button");
    expect(none).not.toContain("MeasureFoot");
    // Close only: the one button of that footer.
    const closeOnly = src.slice(
      src.indexOf("const closeOnly = ("),
      src.indexOf("return (", src.indexOf("const closeOnly = (")),
    );
    expect(closeOnly.match(/<Button/g)).toHaveLength(1);
    expect(closeOnly).toContain("{MEASURE_CLOSE}");
  });
  it("the Area tool's hint is the ticket's own sentence", () => {
    expect(ticket.replace(/\s+/g, " ")).toContain(MEASURE_AREA_HINT);
  });
});

describe("the picture and the drawing are the ticket Aerial's", () => {
  it("the ticket's Stage, loaded when the window opens", () => {
    expect(src).toMatch(
      /const Stage = lazy\(\(\) =>\s*import\("@\/components\/service\/aerial-markup"\)\.then\(\(m\) => \(\{ default: m\.Stage \}\)\),?\s*\);/,
    );
    expect(src.match(/<Stage\b/g)).toHaveLength(1);
    expect(src).toContain("sources={imagery.sources}");
    expect(src).toContain("onArea={areaInput}");
    expect(src).toContain("onView={setView}");
  });
  it("the same step function, the same corners and the same view as the ticket", () => {
    for (const same of [
      "const r = stepArea(areaRef.current, a);",
      "points: areaCornersLngLat(view, r.done, history.annotations),",
      "useReducer(markupReducer, [], emptyHistory)",
      "viewFor(polys, [at.lng, at.lat])",
      'areaInput({ type: "remap", f: ([x, y]) => project(v, unproject(from, x, y)) });',
    ])
      expect(src, same).toContain(same);
    expect(ticket).toContain("const r = stepArea(areaRef.current, a);");
    expect(ticket).toContain("points: areaCornersLngLat(view, r.done, history.annotations),");
  });
  it("only Move and Area: no tags, no text, no colours", () => {
    const tools = src.slice(
      src.indexOf("const TOOLS:"),
      src.indexOf("];", src.indexOf("const TOOLS:")),
    );
    expect(tools.match(/\{ id: "/g)).toHaveLength(2);
    expect(tools).toContain('{ id: "move", label: "Move", icon: Hand }');
    expect(tools).toContain('{ id: "area", label: "Area", icon: Pentagon }');
    expect(src).toContain("onPlace={() => {}}");
    expect(src).toContain("flash={null}");
    expect(src).toContain("draft={null}");
    expect(src).not.toContain("MARKUP_COLORS");
  });
  it("pan, zoom, Undo and Start over are there", () => {
    expect(src).toContain('aria-label="Zoom out"');
    expect(src).toContain('aria-label="Zoom in"');
    expect(src).toContain("onClick={() => setView(viewFor(polys, view.center))}");
    expect(src).toContain("{MEASURE_START_OVER}");
    const startOver = src.slice(
      src.lastIndexOf("<Button", src.indexOf('data-action="roof-care-measure-start-over"')),
      src.indexOf('data-action="roof-care-measure-start-over"'),
    );
    expect(startOver).toContain('areaInput({ type: "cancel" });');
    expect(startOver).toContain('dispatch({ type: "clear" });');
    expect(src).toContain('? areaInput({ type: "undo" })');
    expect(src).toContain(': dispatch({ type: "undo" })');
  });
  it("the stored outline is a faint guide that takes no pointer and is never an area", () => {
    const guide = src.slice(src.indexOf("{polys.length > 0 && ("), src.indexOf("</Stage>"));
    expect(guide).toContain("data-measure-guide");
    expect(guide).toContain('className="pointer-events-none absolute inset-0 h-full w-full"');
    expect(guide).toContain("stroke={FOOTPRINT_STROKE}");
    expect(guide).toContain('strokeDasharray="7 6"');
    expect(guide).toContain('fill="none"');
    // Areas come from the drawing alone: the outline is never put among them.
    expect(src.match(/type: "add"/g)).toHaveLength(1);
    expect(src).not.toMatch(/footprintAreaSqFt|areaLinkPolys/);
  });
});

describe("the window itself", () => {
  it("stores nothing: no write, no save, nothing kept in the browser", () => {
    expect(src).not.toMatch(/useMutation|saveFn|saveTicketAerial|uploadToServiceBucket/);
    expect(src).not.toMatch(/localStorage|sessionStorage|supabase/);
    expect(src.match(/useServerFn\(/g)).toHaveLength(1);
    expect(src).toContain("const fn = useServerFn(roofCareMeasureAerial);");
    expect(src).toContain("NOTHING is stored by this window");
  });
  it("a finger beside the picture does not close it, and Esc first drops a shape in progress", () => {
    expect(src).toContain("onInteractOutside={(e) => e.preventDefault()}");
    expect(src).toMatch(
      /onEscapeKeyDown=\{\(e\) => \{\s*if \(onEsc\.current\(\)\) e\.preventDefault\(\);\s*\}\}/,
    );
    expect(src).toMatch(
      /onEsc\.current = \(\) => \{\s*if \(!drawing\(areaRef\.current\)\) return false;\s*areaInput\(\{ type: "cancel" \}\);\s*return true;\s*\};/,
    );
  });
  it("Enter finishes a shape, though the picture is always inside a window", () => {
    // The takeoff's own check counts every key pressed inside a window as typing, so with it
    // Enter never finished a shape here (seen in the browser, Nov 30, 2026).
    expect(readFileSync("src/components/takeoff/shapes.ts", "utf8")).toContain(
      `'[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"],[role="combobox"]'`,
    );
    expect(src).not.toContain("isTypingTarget(e.target)");
    expect(src).toContain(
      'if (tool !== "area" || typingIn(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;',
    );
    expect(src).toMatch(
      /if \(e\.key === "Enter" && areaRef\.current\.points\.length > 0\) \{\s*e\.preventDefault\(\);\s*areaInput\(\{ type: "close" \}\);/,
    );
  });
  it("fits a phone: no wider than the screen, scrolls inside, the buttons stay at the bottom", () => {
    expect(src).toContain(
      'className="flex max-h-[92dvh] max-w-3xl flex-col gap-0 overflow-hidden p-0"',
    );
    expect(src).toContain('className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3 sm:px-6"');
    expect(src).toContain('<DialogFooter className="shrink-0 gap-2 border-t px-4 py-3 sm:px-6">');
    // The tool buttons are the ticket's height.
    expect(src.match(/className="h-10 px-3"/g)).toHaveLength(2);
    expect(ticket).toContain('className="h-10 px-3"');
  });
  it("a failed read is said, with Try again and Close", () => {
    expect(src).toContain("Could not load the aerial picture: {errText(q.error)}");
    expect(src).toContain("onClick={() => void q.refetch()}");
  });
});
