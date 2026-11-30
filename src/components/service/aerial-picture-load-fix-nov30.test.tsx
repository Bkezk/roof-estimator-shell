// @vitest-environment node
/**
 * The ticket Aerial's picture says how its tiles came in (the audit of Nov 30, 2026, fault 15d).
 *
 * Before: the picture drew its tiles with nothing listening. When the state's picture server did
 * not answer, the Roof Care measure window showed a dark box with the dashed outline, and the
 * Area tool and "Use N sq ft" still worked on it. Now the picture (Stage) tells whoever asks how
 * many tiles are in view, how many loaded and how many failed; the measure window asks, and the
 * ticket's Aerial does not.
 *
 * The picture is drawn here for real (to a string) and its tiles' own load and error handlers
 * are pressed, so the tally under test is the one the browser gets. Every test fails on the code
 * before: the tiles had no handlers and Stage took no onPicture.
 */
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Props = Record<string, unknown>;
/** Every <image> the picture made, as it was made: its key and its two handlers. */
const made: { key: string; props: Props }[] = [];
vi.mock("react/jsx-runtime", async (original) => {
  const real = await original<typeof import("react/jsx-runtime")>();
  const spy =
    (fn: (...a: unknown[]) => unknown) =>
    (...a: unknown[]) => {
      if (a[0] === "image") made.push({ key: String(a[2]), props: a[1] as Props });
      return fn(...a);
    };
  return { ...real, jsx: spy(real.jsx as never), jsxs: spy(real.jsxs as never) };
});
vi.mock("react/jsx-dev-runtime", async (original) => {
  const real = await original<typeof import("react/jsx-dev-runtime")>();
  return {
    ...real,
    jsxDEV: (...a: unknown[]) => {
      if (a[0] === "image") made.push({ key: String(a[2]), props: a[1] as Props });
      return (real.jsxDEV as (...x: unknown[]) => unknown)(...a);
    },
  };
});
vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import { emptyAreaDraw } from "@/lib/aerial-area";
import { KY_SOURCE, TN_SOURCE, tilesForView, type AerialView } from "@/lib/aerial-geo";
import { Stage } from "./aerial-markup";

const view: AerialView = { center: [-84.0834, 37.1291], zoom: 19, width: 800, height: 600 };
type Tally = { tiles: number; loaded: number; failed: number };

/** Draw the picture once and hand back its tiles' handlers and what it told. */
function draw(sources = [KY_SOURCE], onPicture?: (t: Tally) => void) {
  made.length = 0;
  const html = renderToString(
    <Stage
      view={view}
      sources={sources}
      annotations={[]}
      tool="area"
      color="red"
      areaDraw={emptyAreaDraw()}
      onArea={() => {}}
      onView={() => {}}
      onPlace={() => {}}
      flash={null}
      draft={null}
      {...(onPicture ? { onPicture } : {})}
    />,
  );
  const tiles = [...made];
  const end = (i: number, how: "onLoad" | "onError") => (tiles[i]!.props[how] as () => void)();
  return { html, tiles, end };
}

beforeEach(() => {
  made.length = 0;
});

describe("the picture tells how its tiles came in", () => {
  it("every tile in view has a load and an error handler", () => {
    const { tiles } = draw();
    const want = tilesForView(view, KY_SOURCE);
    expect(want.length).toBeGreaterThan(3);
    expect(tiles.map((t) => t.key)).toEqual(want.map((t) => t.key));
    for (const t of tiles) {
      expect(typeof t.props["onLoad"]).toBe("function");
      expect(typeof t.props["onError"]).toBe("function");
    }
  });

  it("each answer is told with the count of tiles, of loaded and of failed", () => {
    const told: Tally[] = [];
    const { tiles, end } = draw([KY_SOURCE], (t) => told.push(t));
    const n = tiles.length;
    end(0, "onLoad");
    expect(told.at(-1)).toEqual({ tiles: n, loaded: 1, failed: 0 });
    end(1, "onError");
    expect(told.at(-1)).toEqual({ tiles: n, loaded: 1, failed: 1 });
    for (let i = 2; i < n; i++) end(i, "onError");
    expect(told.at(-1)).toEqual({ tiles: n, loaded: 1, failed: n - 1 });
    // The same tile answering twice is counted once, by its last answer.
    end(1, "onLoad");
    expect(told.at(-1)).toEqual({ tiles: n, loaded: 2, failed: n - 2 });
  });

  it("two states' pictures drawn together are counted together", () => {
    const told: Tally[] = [];
    const { tiles, end } = draw([TN_SOURCE, KY_SOURCE], (t) => told.push(t));
    const tn = tilesForView(view, TN_SOURCE).length;
    expect(tiles.length).toBe(tn + tilesForView(view, KY_SOURCE).length);
    for (let i = 0; i < tn; i++) end(i, "onError");
    expect(told.at(-1)).toEqual({ tiles: tiles.length, loaded: 0, failed: tn });
  });

  it("with nobody asking (the ticket's Aerial) a tile's answer does nothing and breaks nothing", () => {
    const { tiles, end } = draw();
    expect(() => {
      end(0, "onError");
      end(tiles.length - 1, "onLoad");
    }).not.toThrow();
  });
});

describe("how the picture is wired", () => {
  const src = readFileSync("src/components/service/aerial-markup.tsx", "utf8").replace(/\s+/g, " ");
  it("the tally is told again when the view moves onto other tiles", () => {
    expect(src).toContain('const tileKeys = tiles.map((t) => t.key).join(" ");');
    expect(src).toContain("useEffect(() => { tellPicture.current(); }, [tileKeys]);");
  });
  it("a tile that left the view is forgotten, so it is not counted against the new view", () => {
    expect(src).toContain("if (!inView.has(key)) tileEnds.current.delete(key);");
  });
  it("the ticket's own Aerial does not ask", () => {
    expect(src.match(/onPicture=/g)).toBeNull();
    expect(src.match(/<Stage\b/g)).toHaveLength(1);
  });
});
