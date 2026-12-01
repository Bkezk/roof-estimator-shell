/**
 * Menu dots (owner, Dec 1, 2026: "individual users should have the option to customize the nav
 * bar by putting a small colored dot by whichever nav menu option they want, this should be
 * under my account and appearance, this allows for quicker navigation.").
 *
 *   1. the rule: the eight colours, the cleaning of a stored value, the tap that puts a dot on
 *      and takes it off, the words
 *   2. the menu's options: every one has a key of its own, and the list is the menu's own rows
 *      (a new row cannot ship without one)
 *   3. who sees which option, for the choice screen
 *   4. the menu draws the dot, wide and folded
 *   5. the read and the save: the signed-in person's own `nav_dots` and nothing else
 *   6. the migration
 *   7. My account › Appearance
 *
 * Nothing here exists in the code before: the rule file, the two server functions, the read
 * (use-nav-dots.ts), the column and the dot in the menu are all new.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import { shapeForKind } from "@/lib/access";
import { SETTINGS_HOME } from "@/lib/menu-places";
import {
  ESTIMATE_PRICING_KEY,
  MENU_OPTIONS,
  MENU_OPTION_KEYS,
  MENU_OPTION_KEY_SHAPE,
  NAV_DOTS_CLEAR,
  NAV_DOTS_HEADING,
  NAV_DOTS_LINE,
  NAV_DOTS_NOT_READ,
  NAV_DOTS_NOT_READY,
  NAV_DOTS_NOT_SAVED,
  NAV_DOT_BASE,
  NAV_DOT_CLASS,
  NAV_DOT_COLOURS,
  NAV_DOT_NAMES,
  NAV_DOT_PLACE_CLASS,
  cleanNavDots,
  countNavDots,
  isNavDotColour,
  menuGroupsFor,
  navDotSwatchName,
  navDotsCountLine,
  navDotsFailure,
  sameNavDots,
  toggleNavDot,
} from "@/lib/nav-dots";
import { getMyNavDots, setMyNavDots } from "@/lib/nav-dots.functions";
import { fakeSupabase, type FakeRpc } from "@/test/fake-supabase";

const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");
type Row = Record<string, unknown>;

/* ---- 1. the rule ----------------------------------------------------------------------------- */

describe("the colours", () => {
  it("are the eight, with plain names, in the order the swatches are shown", () => {
    expect([...NAV_DOT_COLOURS]).toEqual([
      "red",
      "orange",
      "yellow",
      "green",
      "teal",
      "blue",
      "purple",
      "pink",
    ]);
    expect(NAV_DOT_COLOURS.map((c) => NAV_DOT_NAMES[c])).toEqual([
      "Red",
      "Orange",
      "Yellow",
      "Green",
      "Teal",
      "Blue",
      "Purple",
      "Pink",
    ]);
  });
  it("each has a fill of its own, written whole so the stylesheet is built with it", () => {
    const fills = NAV_DOT_COLOURS.map((c) => NAV_DOT_CLASS[c]);
    expect(new Set(fills).size).toBe(8);
    for (const c of NAV_DOT_COLOURS)
      expect(NAV_DOT_CLASS[c]).toMatch(new RegExp(`^bg-${c}-\\d00$`));
    const src = read("src/lib/nav-dots.ts");
    for (const fill of fills) expect(src).toContain(`"${fill}"`);
  });
  it("a dot is 8 px, round, and never in the way of a press", () => {
    expect(NAV_DOT_BASE).toContain("size-[8px]");
    expect(NAV_DOT_BASE).toContain("rounded-full");
    expect(NAV_DOT_BASE).toContain("shrink-0");
    expect(NAV_DOT_BASE).toContain("pointer-events-none");
    // An edge for the light menu and one for the dark menu.
    expect(NAV_DOT_BASE).toContain("ring-black/15");
    expect(NAV_DOT_BASE).toContain("dark:ring-white/25");
  });
  it("knows a colour from anything else", () => {
    expect(isNavDotColour("teal")).toBe(true);
    for (const v of ["Teal", "grey", "", null, undefined, 3, {}, ["red"]])
      expect(isNavDotColour(v)).toBe(false);
  });
});

describe("cleaning a stored value", () => {
  it("keeps what the menu has and the eight colours, in the menu's own order", () => {
    const kept = cleanNavDots({ "/bids": "blue", "/service/board": "red", "/my-work": "pink" });
    expect(kept).toEqual({ "/my-work": "pink", "/service/board": "red", "/bids": "blue" });
    expect(Object.keys(kept)).toEqual(["/my-work", "/service/board", "/bids"]);
  });
  it("drops a key the menu does not have, and a colour that is not one of ours", () => {
    expect(
      cleanNavDots({
        "/bids": "blue",
        "/gone-page": "red",
        bids: "red",
        "/customers": "grey",
        "/setup": "Red",
        "/owner": 4,
        "/inventory": null,
        "/takeoff": ["red"],
        "": "red",
      }),
    ).toEqual({ "/bids": "blue" });
  });
  it("anything that is not a map is no dots", () => {
    for (const raw of [null, undefined, "red", 7, true, [], [["/bids", "red"]], "{}"])
      expect(cleanNavDots(raw)).toEqual({});
  });
  it("takes nothing from an object's own machinery", () => {
    const sneaky = JSON.parse('{"__proto__": "red", "constructor": "red", "/bids": "green"}');
    expect(cleanNavDots(sneaky)).toEqual({ "/bids": "green" });
    // A colour that sits only on the prototype is not this person's.
    const inherited = Object.create({ "/bids": "red" }) as object;
    expect(cleanNavDots(inherited)).toEqual({});
  });
  it("can be asked against another list of keys", () => {
    expect(cleanNavDots({ a: "red", b: "blue" }, ["b"])).toEqual({ b: "blue" });
  });
});

describe("one swatch tapped", () => {
  it("puts that colour on the option", () => {
    expect(toggleNavDot({}, "/bids", "blue")).toEqual({ "/bids": "blue" });
  });
  it("changes the colour when another one is tapped", () => {
    expect(toggleNavDot({ "/bids": "blue" }, "/bids", "red")).toEqual({ "/bids": "red" });
  });
  it("takes the dot off when the picked colour is tapped again", () => {
    expect(toggleNavDot({ "/bids": "blue", "/owner": "pink" }, "/bids", "blue")).toEqual({
      "/owner": "pink",
    });
  });
  it("leaves the other dots alone and does not change what it was handed", () => {
    const before = { "/owner": "pink" } as const;
    expect(toggleNavDot(before, "/bids", "teal")).toEqual({ "/bids": "teal", "/owner": "pink" });
    expect(before).toEqual({ "/owner": "pink" });
  });
  it("drops what is no longer in the menu as it goes, and never adds a key the menu lacks", () => {
    expect(toggleNavDot({ "/gone-page": "red", "/bids": "blue" }, "/owner", "green")).toEqual({
      "/bids": "blue",
      "/owner": "green",
    });
    expect(toggleNavDot({}, "/made-up", "green")).toEqual({});
  });
});

describe("the words", () => {
  it("the heading, the one line and the button", () => {
    expect(NAV_DOTS_HEADING).toBe("Menu dots");
    expect(NAV_DOTS_LINE).toBe("Put a coloured dot beside a menu option to find it faster.");
    expect(NAV_DOTS_CLEAR).toBe("Clear all dots");
  });
  it("how many dots there are", () => {
    expect(navDotsCountLine({})).toBe("No dots yet.");
    expect(navDotsCountLine({ "/bids": "red" })).toBe("1 dot on your menu.");
    expect(navDotsCountLine({ "/bids": "red", "/owner": "blue", "/x": "red" })).toBe(
      "2 dots on your menu.",
    );
    expect(countNavDots({ "/bids": "red", "/x": "red" })).toBe(1);
  });
  it("a swatch says its colour in words and the option it is for", () => {
    expect(navDotSwatchName("red", "Project Bids")).toBe("Red dot for Project Bids");
    expect(navDotSwatchName("teal", "Roofs & Storms")).toBe("Teal dot for Roofs & Storms");
  });
  it("a save that failed is said in one of two plain lines, never the browser's own words", () => {
    expect(navDotsFailure(new TypeError("Failed to fetch"))).toBe(NAV_DOTS_NOT_SAVED);
    expect(navDotsFailure("boom")).toBe(NAV_DOTS_NOT_SAVED);
    expect(navDotsFailure(new Error(`Server: ${NAV_DOTS_NOT_READY}`))).toBe(NAV_DOTS_NOT_READY);
    for (const line of [NAV_DOTS_NOT_SAVED, NAV_DOTS_NOT_READY, NAV_DOTS_NOT_READ, NAV_DOTS_LINE])
      expect(line).not.toMatch(/[—–→]|database|migration|column/i);
  });
  it("the same dots, whatever order they were written in", () => {
    expect(
      sameNavDots({ "/bids": "red", "/owner": "blue" }, { "/owner": "blue", "/bids": "red" }),
    ).toBe(true);
    expect(sameNavDots({ "/bids": "red" }, { "/bids": "blue" })).toBe(false);
    expect(sameNavDots({ "/bids": "red" }, {})).toBe(false);
    expect(sameNavDots({}, { "/bids": "red" })).toBe(false);
  });
});

/* ---- 2. the menu's options ------------------------------------------------------------------- */

describe("every menu option has a key of its own", () => {
  const nav = read("src/components/app-sidebar.tsx");

  it("no two options share a key or a name, and every key is one the database takes", () => {
    expect(new Set(MENU_OPTION_KEYS).size).toBe(MENU_OPTIONS.length);
    expect(new Set(MENU_OPTIONS.map((o) => o.title)).size).toBe(MENU_OPTIONS.length);
    for (const key of MENU_OPTION_KEYS) expect(key, key).toMatch(MENU_OPTION_KEY_SHAPE);
    // An option under a row names a row that is there.
    for (const o of MENU_OPTIONS) if (o.under) expect(MENU_OPTION_KEYS).toContain(o.under);
  });

  it("a key is the option's address, not its name: a new name keeps the dot", () => {
    for (const o of MENU_OPTIONS)
      if (o.key !== ESTIMATE_PRICING_KEY) expect(o.key.startsWith("/"), o.key).toBe(true);
    expect(MENU_OPTIONS.find((o) => o.title === "Project Bids")?.key).toBe("/bids");
    // Settings opens its first tab: that address is its key.
    expect(MENU_OPTIONS.find((o) => o.title === "Settings")?.key).toBe(SETTINGS_HOME);
    expect(SETTINGS_HOME).toBe("/admin/users");
  });

  /**
   * The menu's rows as its file has them: every `{ title, url, icon }` of its lists (the lists a
   * pricing page opens under its own arrow have no icon and are tabs of that page), and the
   * three rows written in place.
   */
  const rowsInTheMenu = (): Map<string, string> => {
    const rows = new Map<string, string>();
    const item = /title: "([^"]+)",\s*url: (?:"([^"]+)"|([A-Z_]+)),\s*icon:/g;
    for (const m of nav.matchAll(item)) {
      const url = m[2] ?? (m[3] === "SETTINGS_HOME" ? SETTINGS_HOME : `?${m[3]}`);
      rows.set(m[1]!, url);
    }
    expect(nav).toContain('const TRADE_BIDS_PATH = "/trade-bids";');
    expect(flat(nav)).toContain("{dotAt(TRADE_BIDS_PATH)} {!collapsed && <span>Trade Bids</span>}");
    rows.set("Trade Bids", "/trade-bids");
    expect(flat(nav)).toContain('{dotAt("/my-work")} {!collapsed && <span>Work Overview</span>}');
    rows.set("Work Overview", "/my-work");
    expect(flat(nav)).toMatch(
      /<span>Estimate Pricing<\/span> \{\/\*[^*]*\*\/\} <NavDot colour=\{dots\[ESTIMATE_PRICING_KEY\]\} place="in-line" \/>/,
    );
    rows.set("Estimate Pricing", ESTIMATE_PRICING_KEY);
    return rows;
  };

  it("the list is the menu's own rows, name for name and address for address", () => {
    const rows = rowsInTheMenu();
    expect(rows.size).toBe(20);
    expect(Object.fromEntries(rows)).toEqual(
      Object.fromEntries(MENU_OPTIONS.map((o) => [o.title, o.key])),
    );
  });

  it("every row of the menu draws its dot: a new row cannot ship without one", () => {
    const body = nav.slice(
      nav.indexOf("export function AppSidebar()"),
      nav.indexOf("<SidebarFooter"),
    );
    const buttons = body.split("<SidebarMenuButton").slice(1);
    expect(buttons).toHaveLength(10);
    for (const b of buttons) {
      const row = b.slice(0, b.indexOf("</SidebarMenuButton>"));
      expect(row, row.slice(0, 120)).toMatch(/\{dotAt\(|<NavDot /);
    }
    // And every dot the menu asks for by a written address is one of the list's keys.
    for (const m of body.matchAll(/dotAt\("([^"]+)"\)/g)) expect(MENU_OPTION_KEYS).toContain(m[1]);
    expect(body.match(/\{dotAt\(item\.url\)\}/g)).toHaveLength(7);
  });
});

/* ---- 3. who sees which ----------------------------------------------------------------------- */

describe("the options a person sees, grouped as the menu groups them", () => {
  const titles = (p: Parameters<typeof menuGroupsFor>[0]) =>
    menuGroupsFor(p).map((g) => [g.label, g.options.map((o) => o.title)]);
  const pricing = [
    "Estimate Pricing",
    "General",
    "Advanced Labor",
    "Duro-Last Pricing",
    "Non Duro-Last Pricing",
    "Price List Import",
  ];

  it("an owner: everything, in the menu's order", () => {
    const owner = shapeForKind("owner", false);
    expect(titles(owner)).toEqual([
      [null, ["Work Overview"]],
      ["Customers", ["Customers", "Service", "Opportunities", "Setup"]],
      ["Prospecting", ["Roofs & Storms", "Bid Board"]],
      ["Estimate", ["Takeoffs", "Project Bids", ...pricing, "Trade Bids", "Inventory"]],
      ["Admin", ["Owner", "Settings"]],
    ]);
    // Every option of the list is somebody's: the owner ticked Technician sees all twenty.
    const all = menuGroupsFor(shapeForKind("owner", true)).flatMap((g) => g.options);
    expect(all.map((o) => o.key)).toEqual([...MENU_OPTION_KEYS]);
  });
  it("a manager: no Admin group", () => {
    const groups = titles(shapeForKind("manager", false));
    expect(groups.map((g) => g[0])).toEqual([null, "Customers", "Prospecting", "Estimate"]);
    expect(groups[3]![1]).toContain("Estimate Pricing");
  });
  it("the office, ticked Technician: My tickets under Work Overview", () => {
    expect(titles(shapeForKind("office", true))[0]).toEqual([
      null,
      ["Work Overview", "My tickets"],
    ]);
  });
  it("a technician: My tickets and Inventory, no headings, nothing else", () => {
    expect(titles(shapeForKind("technician", true))).toEqual([
      [null, ["My tickets"]],
      [null, ["Inventory"]],
    ]);
  });
  it("a user with Service only and no Technician tick: the heading reads Service", () => {
    expect(titles({ role: "user", access: ["service"], technician: false })).toEqual([
      [null, ["Work Overview"]],
      ["Service", ["Service"]],
      [null, ["Inventory"]],
    ]);
  });
  it("a user with Estimate only: no pricing pages, and Setup for its Documents tab", () => {
    expect(titles({ role: "user", access: ["estimate"], technician: false })).toEqual([
      [null, ["Work Overview"]],
      // The heading is the menu's own: "Service" for whoever has no Customers access.
      ["Service", ["Opportunities", "Setup"]],
      ["Estimate", ["Project Bids", "Trade Bids", "Inventory"]],
    ]);
  });
  it("nobody signed in: nothing", () => {
    expect(menuGroupsFor(null)).toEqual([]);
    expect(menuGroupsFor(undefined)).toEqual([]);
  });
  it("the five pricing pages sit under the Estimate Pricing row", () => {
    const under = MENU_OPTIONS.filter((o) => o.under === ESTIMATE_PRICING_KEY).map((o) => o.title);
    expect(under).toEqual(pricing.slice(1));
  });
});

/* ---- 4. the menu draws the dot --------------------------------------------------------------- */

describe("the menu draws the dot, wide and folded", () => {
  const nav = read("src/components/app-sidebar.tsx");
  const dot = read("src/components/nav-dot.tsx");
  const ui = read("src/components/ui/sidebar.tsx");

  it("reads the person's own dots and hands each row its colour by the row's address", () => {
    expect(nav).toContain('import { NavDot } from "@/components/nav-dot";');
    expect(nav).toContain('import { useNavDots } from "@/lib/use-nav-dots";');
    expect(nav).toContain("const { dots } = useNavDots();");
    expect(flat(nav)).toContain(
      'const dotAt = (key: string) => ( <NavDot colour={dots[key]} place={collapsed ? "on-icon" : "after-name"} /> );',
    );
  });
  it("wide and on a phone it follows the name; folded it sits on the icon's corner", () => {
    // The phone's menu is never the folded one, so it shows the dot as the wide menu does.
    expect(nav).toContain('const collapsed = !isMobile && state === "collapsed";');
    expect(NAV_DOT_PLACE_CLASS["after-name"]).toBe("order-last");
    expect(NAV_DOT_PLACE_CLASS["on-icon"]).toContain("absolute");
    expect(NAV_DOT_PLACE_CLASS["on-icon"]).toMatch(/right-\[\d+px\] top-\[\d+px\]/);
    expect(NAV_DOT_PLACE_CLASS["in-line"]).toBe("");
  });
  it("it moves nothing: written before the name, so the name is still the row's last child", () => {
    // Every row keyed by its own address: the icon, the dot, then the name.
    expect(
      flat(nav).match(
        /<item\.icon className="h-4 w-4" \/> \{dotAt\(item\.url\)\} (\{!collapsed && )?<span>\{item\.title\}<\/span>/g,
      ),
    ).toHaveLength(7);
    // What the placing leans on: a long name is cut short as the row's last child, and the row
    // is the box the folded dot is placed from.
    expect(ui).toContain("[&>span:last-child]:truncate");
    expect(ui).toContain('className={cn("group/menu-item relative", className)}');
    // The names themselves are as they were.
    expect(nav).toContain("{!collapsed && <span>{item.title}</span>}");
  });
  it("the dot itself: one small span with its colour, silent to a screen reader", () => {
    expect(dot).toContain("if (!colour) return null;");
    expect(dot).toContain('aria-hidden="true"');
    expect(dot).toContain("data-nav-dot={colour}");
    expect(dot).toContain("data-nav-dot-place={place}");
    expect(dot).toContain(
      "className={cn(NAV_DOT_BASE, NAV_DOT_CLASS[colour], NAV_DOT_PLACE_CLASS[place])}",
    );
  });
  it("no dots until they are read, and none when they cannot be read", () => {
    const hook = read("src/lib/use-nav-dots.ts");
    expect(hook).toContain("dots: read.data?.nav_dots ?? NO_NAV_DOTS");
    expect(hook).toContain("enabled: !!session");
    // A read that did not come back at all is said on My account, where the colours wait for it.
    expect(hook).toContain("failed: read.isError && !read.data,");
    const part = read("src/components/nav-dot-choices.tsx");
    expect(part).toContain("{NAV_DOTS_NOT_READ}");
    expect(part.match(/disabled=\{!ready\}/g)).toHaveLength(2);
  });
});

/* ---- 5. the read and the save ---------------------------------------------------------------- */

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

/** set_my_nav_dots as the migration has it: the caller's own row, that one column. */
const setMyNavDotsRpc =
  (uid: string): FakeRpc =>
  (args, tables) => {
    const dots = args["p_dots"] as Record<string, unknown> | null;
    if (dots === null || typeof dots !== "object" || Array.isArray(dots))
      throw new Error("the dots are required");
    for (const [k, v] of Object.entries(dots))
      if (!MENU_OPTION_KEY_SHAPE.test(k) || !isNavDotColour(v)) throw new Error("not a menu dot");
    const row = (tables["profiles"] ?? []).find((p) => p["id"] === uid);
    if (!row) throw new Error("Your profile was not found");
    row["nav_dots"] = { ...dots };
    return row["nav_dots"];
  };

function env(mine: Row, rpcs: Record<string, FakeRpc> = { set_my_nav_dots: setMyNavDotsRpc(ME) }) {
  const e = fakeSupabase(
    {
      profiles: [
        { id: ME, role: "user", access: ["service"], technician: true, ...mine },
        { id: OTHER, role: "admin", access: [], nav_dots: { "/owner": "purple" } },
      ],
    },
    { rpcs },
  );
  const call = <T>(fn: unknown, data?: unknown, db: unknown = e.db) =>
    (fn as (a: unknown) => Promise<T>)({ data, context: { supabase: db, userId: ME } });
  const row = (id: string) => e.tables["profiles"]!.find((p) => p["id"] === id)!;
  return { ...e, call, row };
}

/** A database that does not have the column yet: a select that names it is an error. */
function withoutNavDots<T extends { from: (t: string) => unknown }>(db: T): T {
  const noColumn = {
    data: null,
    error: { code: "42703", message: "column profiles.nav_dots does not exist" },
  };
  return {
    ...db,
    from: (table: string) => {
      const b = db.from(table) as { select: (c?: string, o?: unknown) => unknown };
      if (table !== "profiles") return b;
      return {
        ...b,
        select: (c?: string, o?: unknown) => {
          if (!(c ?? "").includes("nav_dots")) return b.select(c, o);
          const failed = { eq: () => failed, maybeSingle: async () => noColumn };
          return failed;
        },
      };
    },
  } as T;
}

describe("getMyNavDots", () => {
  it("reads the caller's own dots, cleaned", async () => {
    const e = env({ nav_dots: { "/bids": "blue", "/gone": "red", "/owner": "nope" } });
    await expect(e.call(getMyNavDots)).resolves.toEqual({ nav_dots: { "/bids": "blue" } });
    // Never the other person's.
    expect(JSON.stringify(await e.call(getMyNavDots))).not.toContain("purple");
  });
  it("no value, an empty map, junk: no dots", async () => {
    for (const nav_dots of [undefined, null, {}, "red", []])
      await expect(env({ nav_dots }).call(getMyNavDots)).resolves.toEqual({ nav_dots: {} });
  });
  it("a database without the column yet: no dots, and no error", async () => {
    const e = env({});
    const db = withoutNavDots(e.db as unknown as { from: (t: string) => unknown });
    await expect(e.call(getMyNavDots, undefined, db)).resolves.toEqual({ nav_dots: {} });
  });
  it("the sign-in's own profile read does not name the column, so it never depends on it", () => {
    const auth = read("src/lib/auth.functions.ts");
    expect(auth).toContain(
      'const PROFILE_COLS = "id, email, full_name, role, access, technician, created_at";',
    );
    expect(auth).not.toContain("nav_dots");
    // The generated types are not edited: the column is read through a loose cast.
    expect(read("src/integrations/supabase/types.ts")).not.toContain("nav_dots");
    const rpc = read("src/lib/database-rpc.ts");
    expect(rpc).toContain("export function profilesWithNavDots(client: SupabaseClient<Database>)");
    expect(rpc).toContain("set_my_nav_dots: {");
  });
});

describe("setMyNavDots", () => {
  it("saves through set_my_nav_dots: the caller's own row, nobody else's, no direct write", async () => {
    const e = env({ nav_dots: {} });
    await expect(
      e.call(setMyNavDots, { dots: { "/bids": "blue", "/service/today": "red" } }),
    ).resolves.toEqual({ nav_dots: { "/service/today": "red", "/bids": "blue" } });
    expect(e.rpcCalls).toEqual([
      { fn: "set_my_nav_dots", args: { p_dots: { "/service/today": "red", "/bids": "blue" } } },
    ]);
    expect(e.row(ME)["nav_dots"]).toEqual({ "/service/today": "red", "/bids": "blue" });
    expect(e.row(OTHER)["nav_dots"]).toEqual({ "/owner": "purple" });
    // Only the database function wrote: the server function never updates profiles itself.
    expect(e.writes).toEqual([]);
    // Nothing else on the caller's row moved.
    expect(e.row(ME)).toEqual({
      id: ME,
      role: "user",
      access: ["service"],
      technician: true,
      nav_dots: { "/service/today": "red", "/bids": "blue" },
    });
  });
  it("a key the menu no longer has, and a colour that is not ours, are gone at the save", async () => {
    const e = env({ nav_dots: { "/gone-page": "red", "/bids": "blue" } });
    await expect(
      e.call(setMyNavDots, {
        dots: { "/gone-page": "red", "/bids": "blue", "/owner": "grey", "/takeoff": "teal" },
      }),
    ).resolves.toEqual({ nav_dots: { "/takeoff": "teal", "/bids": "blue" } });
    expect(e.row(ME)["nav_dots"]).toEqual({ "/takeoff": "teal", "/bids": "blue" });
  });
  it("clearing saves an empty map", async () => {
    const e = env({ nav_dots: { "/bids": "blue" } });
    await expect(e.call(setMyNavDots, { dots: {} })).resolves.toEqual({ nav_dots: {} });
    expect(e.row(ME)["nav_dots"]).toEqual({});
  });
  it("what is not a map of dots is refused before the database is asked", async () => {
    const e = env({ nav_dots: { "/bids": "blue" } });
    const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`/k${i}`, "red"]));
    // The check runs before the handler, so it throws rather than answers.
    const send = async (data: unknown) => e.call(setMyNavDots, data);
    for (const data of [undefined, null, {}, { dots: null }, { dots: "red" }, { dots: many }])
      await expect(send(data)).rejects.toThrow();
    await expect(send({ dots: { ["/x".repeat(40)]: "red" } })).rejects.toThrow();
    expect(e.rpcCalls).toEqual([]);
    expect(e.row(ME)["nav_dots"]).toEqual({ "/bids": "blue" });
  });
  it("a database without the function yet: said plainly as not yet", async () => {
    const e = env({}, {});
    const missing = {
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.set_my_nav_dots" },
    };
    const db = {
      ...(e.db as unknown as Row),
      rpc: async () => missing,
    };
    await expect(e.call(setMyNavDots, { dots: { "/bids": "red" } }, db)).rejects.toThrow(
      NAV_DOTS_NOT_READY,
    );
  });
  it("a save the database refused, or one that kept something else, never passes as saved", async () => {
    const refused = env(
      {},
      {
        set_my_nav_dots: () => {
          throw new Error("not a menu dot");
        },
      },
    );
    await expect(refused.call(setMyNavDots, { dots: { "/bids": "red" } })).rejects.toThrow(
      NAV_DOTS_NOT_SAVED,
    );
    for (const answer of [null, {}, { "/bids": "blue" }, "ok", []]) {
      const e = env({}, { set_my_nav_dots: () => answer });
      await expect(e.call(setMyNavDots, { dots: { "/bids": "red" } })).rejects.toThrow(
        NAV_DOTS_NOT_SAVED,
      );
    }
  });
  it("in the source: one setting, no id, no table, the person's own client", () => {
    const src = read("src/lib/nav-dots.functions.ts");
    const fn = src.slice(src.indexOf("export const setMyNavDots"));
    expect(fn).toContain('databaseRpc(context.supabase)("set_my_nav_dots", {');
    expect(fn.match(/p_\w+:/g)).toEqual(["p_dots:"]);
    expect(fn).not.toContain(".from(");
    expect(fn).not.toContain("userId");
    // The whole file: the signed-in person's own client, never the service role's, and no
    // write to the table itself.
    expect(src).not.toMatch(/supabaseAdmin|client\.server/);
    expect(src).not.toMatch(/\.(update|insert|upsert|delete)\(/);
    expect(src.match(/requireSupabaseAuth\]/g)).toHaveLength(2);
    const readFn = src.slice(
      src.indexOf("export const getMyNavDots"),
      src.indexOf("const dotsSchema"),
    );
    expect(readFn).toContain('.select("nav_dots")');
    expect(readFn).toContain('.eq("id", context.userId)');
  });
});

/* ---- 6. the migration ------------------------------------------------------------------------ */

describe("the migration", () => {
  const sql = read("supabase/migrations/20261201300000_profiles_nav_dots.sql");
  const code = sql
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

  it("adds the one column, with a default, and changes no row", () => {
    expect(code).toContain(
      "alter table public.profiles add column if not exists nav_dots jsonb not null default '{}'::jsonb;",
    );
    expect(code.match(/alter table/g)).toHaveLength(1);
    expect(code).not.toMatch(
      /\bdrop\b|\bdelete\b|\binsert\b|create policy|create trigger|truncate/i,
    );
  });
  it("the save is the caller's own row and that one column", () => {
    expect(code).toContain("create or replace function public.set_my_nav_dots(p_dots jsonb)");
    expect(code).toContain("security definer set search_path = public");
    expect(code).toContain("if auth.uid() is null then");
    expect(code.match(/\bupdate\b/g)).toHaveLength(1);
    expect(flat(code)).toContain(
      "update public.profiles as p set nav_dots = p_dots where p.id = auth.uid() returning p.nav_dots into v_saved;",
    );
    // Nothing but the dots is set, and no id comes in from outside.
    expect(code.match(/\bset \w+ =/g)).toEqual(["set search_path =", "set nav_dots ="]);
    expect(code).not.toMatch(/p_id|p_user|p_profile/);
  });
  it("only a signed-in person may call it", () => {
    expect(code).toContain(
      "revoke all on function public.set_my_nav_dots(jsonb) from public, anon;",
    );
    expect(code).toContain(
      "grant execute on function public.set_my_nav_dots(jsonb) to authenticated;",
    );
  });
  it("it takes the site's eight colours and the site's shape of key, and nothing else", () => {
    const colours = /not in\s*\(([^)]+)\)/.exec(code)![1]!;
    expect(colours.split(",").map((c) => c.trim().replace(/'/g, ""))).toEqual([...NAV_DOT_COLOURS]);
    expect(code).toContain(`d.k !~ '${MENU_OPTION_KEY_SHAPE.source.replace(/\\\//g, "/")}'`);
    expect(code).toContain("jsonb_typeof(p_dots) <> 'object'");
    expect(code).toContain("jsonb_typeof(d.v) <> 'string'");
    expect(code).toContain("> 100 then");
  });
});

/* ---- 7. My account › Appearance -------------------------------------------------------------- */

describe("My account, Appearance", () => {
  const page = read("src/routes/account.tsx");
  const part = read("src/components/nav-dot-choices.tsx");

  it("the dots are set in the Appearance card, under the theme", () => {
    const card = page.slice(
      page.indexOf("<CardTitle>Appearance</CardTitle>"),
      page.indexOf("<CardTitle>Change password</CardTitle>"),
    );
    expect(card.indexOf('<ThemeToggle variant="account" />')).toBeGreaterThan(-1);
    expect(card.indexOf("<NavDotChoices />")).toBeGreaterThan(
      card.indexOf('<ThemeToggle variant="account" />'),
    );
    expect(page.match(/<NavDotChoices \/>/g)).toHaveLength(1);
  });
  it("it lists the options this person sees, under the heading and the one line", () => {
    expect(part).toContain("const groups = menuGroupsFor(profile);");
    expect(part).toContain("{NAV_DOTS_HEADING}");
    expect(part).toContain("{NAV_DOTS_LINE}");
    expect(part).toContain("{group.options.map((option) => (");
    expect(part).toContain("{NAV_DOT_COLOURS.map((colour) => {");
  });
  it("each swatch is a real button that says its colour and its option, and whether it is picked", () => {
    const swatch = part.slice(part.indexOf("{NAV_DOT_COLOURS.map((colour) => {"));
    expect(swatch).toContain('type="button"');
    expect(swatch).toContain("const name = navDotSwatchName(colour, option.title);");
    expect(swatch).toContain("aria-label={name}");
    expect(swatch).toContain("aria-pressed={picked}");
    expect(swatch).toContain("data-dot-pick={`${option.key}:${colour}`}");
    expect(swatch).toContain("onClick={() => press(option.key, colour)}");
    // Not tiny for a thumb, and onto a second row before it would ever scroll sideways.
    expect(swatch).toContain("h-[40px]");
    expect(part).toContain("grid-cols-[repeat(auto-fill,minmax(32px,1fr))]");
    expect(part).not.toMatch(/overflow-x-(auto|scroll)/);
  });
  it("a tap saves at once: the picked colour again takes the dot off", () => {
    expect(flat(part)).toContain(
      "const press = (key: string, colour: NavDotColour) => save.mutate(toggleNavDot(shown(), key, colour));",
    );
    expect(part).toContain(
      "mutationFn: (next: NavDots) => setFn({ data: { dots: { ...next } } }),",
    );
    // The menu reads the same entry, so it shows the dot before the save is back.
    expect(part).toContain("qc.setQueryData<NavDotsRead>(NAV_DOTS_QUERY_KEY, { nav_dots: next });");
  });
  it("a save that failed is said loudly and the dot goes back", () => {
    const onError = part.slice(part.indexOf("onError:"), part.indexOf("onSettled:"));
    expect(onError).toContain("if (ctx?.before) qc.setQueryData(NAV_DOTS_QUERY_KEY, ctx.before);");
    expect(onError).toContain("toast.error(navDotsFailure(e));");
  });
  it("Clear all dots is there only when there is a dot", () => {
    expect(flat(part)).toMatch(/\{count > 0 && \( <button type="button" data-dot-clear=""/);
    expect(part).toContain("onClick={() => save.mutate(NO_NAV_DOTS)}");
    expect(part).toContain("{NAV_DOTS_CLEAR}");
  });
  it("it is the signed-in person's alone: no other profile, no notice", () => {
    expect(part).not.toMatch(/listUsers|updateUser|notify\(|from\("profiles"\)/);
    expect(part).toContain("const { profile } = useAuth();");
  });
});
