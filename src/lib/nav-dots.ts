/**
 * Menu dots (owner, Dec 1, 2026: "individual users should have the option to customize the nav
 * bar by putting a small colored dot by whichever nav menu option they want, this should be
 * under my account and appearance, this allows for quicker navigation.").
 *
 * Pure: the eight colours, the menu's options and their keys, who sees which, and the cleaning
 * of a stored value. The menu draws the dots (components/app-sidebar.tsx, components/nav-dot.tsx;
 * the read is lib/use-nav-dots.ts),
 * My account › Appearance sets them (components/nav-dot-choices.tsx), and they are kept on the
 * person's own profile (`profiles.nav_dots`, nav-dots.functions.ts).
 *
 * A dot is keyed by the option's own address in the menu, never by its name: Bids became
 * Project Bids and kept /bids, so a dot outlasts a new name. The one row with no address, the
 * Estimate Pricing row that opens in place, is "estimate-pricing".
 */
import {
  canAccess,
  hasDocumentsAccess,
  isOffice,
  seesOpportunitiesList,
  type AccessLike,
} from "@/lib/access";

// ---- The colours ----------------------------------------------------------------------------

/** The eight, in the order the swatches are shown. */
export const NAV_DOT_COLOURS = [
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
] as const;
export type NavDotColour = (typeof NAV_DOT_COLOURS)[number];

/** The colour in words, for the choice screen and a screen reader. */
export const NAV_DOT_NAMES: Record<NavDotColour, string> = {
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  teal: "Teal",
  blue: "Blue",
  purple: "Purple",
  pink: "Pink",
};

/**
 * The fill of each colour. Mid tones, so one fill reads on the light menu and on the dark one;
 * the thin edge in NAV_DOT_BASE keeps the yellow from fading into the light menu. Whole class
 * names, so the stylesheet is built with them.
 */
export const NAV_DOT_CLASS: Record<NavDotColour, string> = {
  red: "bg-red-600",
  orange: "bg-orange-500",
  yellow: "bg-yellow-400",
  green: "bg-green-600",
  teal: "bg-teal-400",
  blue: "bg-blue-500",
  purple: "bg-purple-500",
  pink: "bg-pink-400",
};

/** Every dot: 8 px, round, never shrunk by a long name, never in the way of a press. */
export const NAV_DOT_BASE =
  "pointer-events-none size-[8px] shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/25";

/**
 * Where a dot sits.
 * - "after-name": the wide menu and the phone's menu. It is written before the name and shown
 *   after it (`order-last`), so the name stays the row's last child and is still cut short with
 *   three points when it is too long (ui/sidebar.tsx: `[&>span:last-child]:truncate`).
 * - "in-line": the Estimate Pricing row, whose arrow is its last child: the dot is written
 *   between the name and the arrow.
 * - "on-icon": the folded, icons only menu. On the icon's upper right corner, placed from the
 *   row's own box (the menu's row is `relative`), so nothing in the row moves.
 */
export const NAV_DOT_PLACES = ["after-name", "in-line", "on-icon"] as const;
export type NavDotPlace = (typeof NAV_DOT_PLACES)[number];
export const NAV_DOT_PLACE_CLASS: Record<NavDotPlace, string> = {
  "after-name": "order-last",
  "in-line": "",
  "on-icon": "absolute right-[2px] top-[2px]",
};

export const isNavDotColour = (v: unknown): v is NavDotColour =>
  typeof v === "string" && (NAV_DOT_COLOURS as readonly string[]).includes(v);

// ---- The menu's options ---------------------------------------------------------------------

/** The Estimate Pricing row: it opens in place and has no address of its own. */
export const ESTIMATE_PRICING_KEY = "estimate-pricing";

export type MenuOption = {
  /** The option's address in the menu (the dot's key). */
  key: string;
  /** Its name in the menu. */
  title: string;
  /** The key of the row it sits under (the five pages under Estimate Pricing). */
  under?: string;
};
export type MenuGroup = {
  id: "top" | "customers" | "prospecting" | "estimate" | "inventory" | "admin";
  /** The heading over the group in the menu; null for a group with none. */
  label: string | null;
  options: MenuOption[];
};

const WORK_OVERVIEW: MenuOption = { key: "/my-work", title: "Work Overview" };
const MY_TICKETS: MenuOption = { key: "/service/today", title: "My tickets" };
const CUSTOMERS: MenuOption = { key: "/customers", title: "Customers" };
const SERVICE: MenuOption = { key: "/service/board", title: "Service" };
const OPPORTUNITIES: MenuOption = { key: "/opportunities", title: "Opportunities" };
const SETUP: MenuOption = { key: "/setup", title: "Setup" };
const ROOFS_AND_STORMS: MenuOption = { key: "/prospect", title: "Roofs & Storms" };
const BID_BOARD: MenuOption = { key: "/prospect/leads", title: "Bid Board" };
const TAKEOFFS: MenuOption = { key: "/takeoff", title: "Takeoffs" };
const PROJECT_BIDS: MenuOption = { key: "/bids", title: "Project Bids" };
const ESTIMATE_PRICING: MenuOption = { key: ESTIMATE_PRICING_KEY, title: "Estimate Pricing" };
const PRICING_PAGES: MenuOption[] = [
  { key: "/admin/settings", title: "General", under: ESTIMATE_PRICING_KEY },
  { key: "/admin/labor", title: "Advanced Labor", under: ESTIMATE_PRICING_KEY },
  { key: "/admin/duro-last", title: "Duro-Last Pricing", under: ESTIMATE_PRICING_KEY },
  { key: "/admin/non-dl", title: "Non Duro-Last Pricing", under: ESTIMATE_PRICING_KEY },
  { key: "/admin/price-import", title: "Price List Import", under: ESTIMATE_PRICING_KEY },
];
const TRADE_BIDS: MenuOption = { key: "/trade-bids", title: "Trade Bids" };
const INVENTORY: MenuOption = { key: "/inventory", title: "Inventory" };
const OWNER: MenuOption = { key: "/owner", title: "Owner" };
const SETTINGS: MenuOption = { key: "/admin/users", title: "Settings" };

/**
 * Every option of the menu, in the menu's own order. The lists a pricing page opens under its
 * own arrow (Sales Tax, Sealants, …) are tabs of that page and carry no dot: the page does.
 * A test holds this list and the menu's rows together, so a new row cannot ship without a key.
 */
export const MENU_OPTIONS: readonly MenuOption[] = [
  WORK_OVERVIEW,
  MY_TICKETS,
  CUSTOMERS,
  SERVICE,
  OPPORTUNITIES,
  SETUP,
  ROOFS_AND_STORMS,
  BID_BOARD,
  TAKEOFFS,
  PROJECT_BIDS,
  ESTIMATE_PRICING,
  ...PRICING_PAGES,
  TRADE_BIDS,
  INVENTORY,
  OWNER,
  SETTINGS,
];
export const MENU_OPTION_KEYS: readonly string[] = MENU_OPTIONS.map((o) => o.key);

/**
 * What a key may look like. The database's save asks the same of every key
 * (20261201300000_profiles_nav_dots.sql), so a key outside it could never be saved.
 */
export const MENU_OPTION_KEY_SHAPE = /^[a-z0-9/_-]{1,64}$/;

/**
 * The options this person sees, grouped as the menu groups them. The same rules as the menu's
 * own rows (components/app-sidebar.tsx): a group with nothing in it is left out.
 */
export function menuGroupsFor(p: AccessLike | null | undefined): MenuGroup[] {
  if (!p) return [];
  const can = (page: Parameters<typeof canAccess>[1]) => canAccess(p, page);
  // A technician who is neither an admin nor a manager nor office: My tickets first, no Board.
  const isTech = !isOffice(p);
  const groups: MenuGroup[] = [
    {
      id: "top",
      label: null,
      options: [
        ...(!isTech ? [WORK_OVERVIEW] : []),
        ...(can("service") && !!p.technician ? [MY_TICKETS] : []),
      ],
    },
    {
      id: "customers",
      label: can("customers") ? "Customers" : "Service",
      options: [
        ...(can("customers") ? [CUSTOMERS] : []),
        ...(can("service") && !isTech ? [SERVICE] : []),
        ...(seesOpportunitiesList(p) ? [OPPORTUNITIES] : []),
        ...(hasDocumentsAccess(p) ? [SETUP] : []),
      ],
    },
    {
      id: "prospecting",
      label: "Prospecting",
      options: can("prospect") ? [ROOFS_AND_STORMS, BID_BOARD] : [],
    },
    can("estimate") || can("takeoff") || can("pricing")
      ? {
          id: "estimate",
          label: "Estimate",
          options: [
            ...(can("takeoff") ? [TAKEOFFS] : []),
            ...(can("estimate") ? [PROJECT_BIDS] : []),
            ...(can("pricing") ? [ESTIMATE_PRICING, ...PRICING_PAGES] : []),
            ...(can("estimate") ? [TRADE_BIDS] : []),
            ...(can("inventory") ? [INVENTORY] : []),
          ],
        }
      : // Inventory and none of the estimate pages (a technician): a plain row, no heading.
        { id: "inventory", label: null, options: can("inventory") ? [INVENTORY] : [] },
    { id: "admin", label: "Admin", options: p.role === "admin" ? [OWNER, SETTINGS] : [] },
  ];
  return groups.filter((g) => g.options.length > 0);
}

// ---- A person's dots ------------------------------------------------------------------------

/** A person's dots: a menu option's key to its colour. No entry, no dot. */
export type NavDots = Readonly<Record<string, NavDotColour>>;
export const NO_NAV_DOTS: NavDots = Object.freeze({});

/**
 * A stored value made safe: only keys the menu has today and only the eight colours, in the
 * menu's own order. Anything else (a key of a row that is gone, a colour that is not one of
 * ours, a value that is not a map at all) is dropped, and so is not written at the next save.
 */
export function cleanNavDots(raw: unknown, keys: readonly string[] = MENU_OPTION_KEYS): NavDots {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return NO_NAV_DOTS;
  const out: Record<string, NavDotColour> = {};
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const colour = (raw as Record<string, unknown>)[key];
    if (isNavDotColour(colour)) out[key] = colour;
  }
  return out;
}

/** One swatch tapped: that colour on that option, or the dot off when it was already picked. */
export function toggleNavDot(dots: unknown, key: string, colour: NavDotColour): NavDots {
  const now = { ...cleanNavDots(dots) };
  if (now[key] === colour) delete now[key];
  else now[key] = colour;
  return cleanNavDots(now);
}

export const countNavDots = (dots: unknown): number => Object.keys(cleanNavDots(dots)).length;

/** The same dots? (What was saved against what was asked for.) */
export function sameNavDots(a: unknown, b: unknown): boolean {
  const x = cleanNavDots(a);
  const y = cleanNavDots(b);
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
}

// ---- The words on My account ------------------------------------------------------------------

export const NAV_DOTS_HEADING = "Menu dots";
export const NAV_DOTS_LINE = "Put a coloured dot beside a menu option to find it faster.";
export const NAV_DOTS_OPEN = "Choose dots";
export const NAV_DOTS_CLEAR = "Clear all dots";

/** Beside the button that opens the list: how many dots there are. */
export function navDotsCountLine(dots: unknown): string {
  const n = countNavDots(dots);
  if (n === 0) return "No dots yet.";
  return n === 1 ? "1 dot on your menu." : `${n} dots on your menu.`;
}

/** A swatch's name for a screen reader: the colour in words and the option it is for. */
export const navDotSwatchName = (colour: NavDotColour, title: string): string =>
  `${NAV_DOT_NAMES[colour]} dot for ${title}`;

/** Said on My account when the dots could not be read at all (no connection). */
export const NAV_DOTS_NOT_READ = "Your menu dots could not be read. Reload the page and try again.";
/** Said when a dot could not be saved; the dot goes back to what it was. */
export const NAV_DOTS_NOT_SAVED = "Your menu dot was not saved. Please try again.";
/** Said when the database does not have the dots yet (the change is still being put in). */
export const NAV_DOTS_NOT_READY =
  "Menu dots cannot be saved yet. Nothing was changed. Please try again later.";

/**
 * What the page says when a dot could not be saved: one of the two lines above, never a
 * browser's or a server's own words (a dropped connection reads "Failed to fetch").
 */
export const navDotsFailure = (e: unknown): string =>
  e instanceof Error && e.message.includes(NAV_DOTS_NOT_READY)
    ? NAV_DOTS_NOT_READY
    : NAV_DOTS_NOT_SAVED;
