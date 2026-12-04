/**
 * Data adapters (Phase 4g) — transform the seeded Supabase admin shapes into the engine's typed
 * inputs. Pure functions (no I/O), so they unit-test against the real stored shapes; the Supabase
 * server functions just fetch a row's `data` jsonb and pass it here.
 *
 * Covered now: the Duro-Last membrane PRICE MATRIX (from the seeded Duro-Last Membrane pricing
 * screen) and the LABOR MULTIPLIERS for a Roof Deck Labor combo (deck / on-center / tab / sheet-size
 * / thickness). The full legacy tab-multiplier set (mech_tab_multi) and the pull-test→spacing
 * table (mech_fastener_lookup) were later extracted from the shipped binaries and are wired here /
 * in fastener-spacing.ts; the combo screenshots still carry only the selected tab as `base`.
 */

import type { PriceMatrix, PriceTier, FreightStep } from "./pricing";
import type { Band, DualValue } from "./labor";
import type { SetupBandTable, InspectionBandTable } from "./quantities";
import { DURO_BOND_TPO_LABEL, DURO_BOND_TPO_SYSTEM } from "./duro-bond-tpo";
import type { AccessoryRefData, TermColor, EdgeSizeRef } from "./accessories";
import { buildMetalsRefData, type MetalsRefData } from "./metals";
import { buildNonDlRefData, type NonDlRefData } from "./nondl";

// ─────────────────────────────────────────────────────────────────────────────
// Membrane price matrix (from pricing_catalog id "duro_last:duro_last_membrane")
// ─────────────────────────────────────────────────────────────────────────────

export interface MembraneScreen {
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
}

const TIER_BY_LABEL: Record<string, PriceTier> = {
  "Roll Goods": "rollGoods",
  '28" Tabs': "tab28",
  '60" Tabs': "tab60",
  '120" Tabs': "tab120",
  Parapets: "parapet",
};

/** Parse a membrane row Description like `Duro-Last - 40mil Roll Goods` → { thickness, tier }. */
export function parseMembraneRow(
  description: string,
): { thickness: number; tier: PriceTier } | null {
  const m = /^Duro-Last - (\d+)mil (.+)$/.exec(description.trim());
  if (!m) return null; // skip Duro-Fleece / Duro-Bond / Duro-Tuff families
  const thickness = Number(m[1]);
  const tier = TIER_BY_LABEL[m[2]!.trim()];
  if (!tier) return null;
  return { thickness, tier };
}

/**
 * Build the engine PriceMatrix (thickness → tier → color → $/sqft) from the seeded Duro-Last
 * Membrane pricing screen. Non-Duro-Last-family rows and null cells are skipped.
 */
export function buildPriceMatrix(screen: MembraneScreen): PriceMatrix {
  const colors = screen.columns.filter((c) => c !== "Description");
  const matrix: PriceMatrix = {};
  for (const row of screen.rows) {
    const desc = String(row["Description"] ?? "");
    const parsed = parseMembraneRow(desc);
    if (!parsed) continue;
    const { thickness, tier } = parsed;
    const byTier = (matrix[thickness] ??= {});
    const byColor = (byTier[tier] ??= {});
    for (const color of colors) {
      const v = row[color];
      if (typeof v === "number") byColor[color] = v;
    }
  }
  return matrix;
}

/**
 * Non-Duro-Last-family membrane prices from the same seeded membrane screen (parity doc §7.1):
 * rows "Duro-Bond - 40", "Duro-Tuff - 50", "Duro-Fleece - 50mil[ Plus]" carry a single price
 * (first numeric color cell — seeded in the White column). Returns family → variant → $/sqft;
 * the legacy equivalents are the flat lookup_DuroBond/Tuff/FleecePrices tables (no color).
 */
export function buildFamilyMembranePrices(
  screen: MembraneScreen,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [family, variants] of Object.entries(buildFamilyMembranePricesByColor(screen))) {
    for (const [variant, byColor] of Object.entries(variants)) {
      const first = Object.values(byColor)[0];
      if (first !== undefined) (out[family] ??= {})[variant] = first;
    }
  }
  return out;
}

/**
 * The same flat-family rows keyed by colour column too (family → variant → colour → $/sqft),
 * in column order. Duro-Tech TPO prices per colour (owner's guide: "keep color as a separate
 * selectable price field"); the legacy families carry one figure, seeded in White.
 */
export function buildFamilyMembranePricesByColor(
  screen: MembraneScreen,
): Record<string, Record<string, Record<string, number>>> {
  const out: Record<string, Record<string, Record<string, number>>> = {};
  const colorCols = screen.columns.filter((c) => c !== "Description");
  for (const row of screen.rows) {
    const m =
      /^(Duro-Bond|Duro-Tuff|Duro-Fleece|Duro-Tech TPO|Non-DL TPO|EPDM Rubber) - (.+)$/.exec(
        String(row["Description"] ?? "").trim(),
      );
    if (!m) continue;
    for (const col of colorCols) {
      const v = row[col];
      if (typeof v === "number") ((out[m[1]!] ??= {})[m[2]!.trim()] ??= {})[col] = v;
    }
  }
  return out;
}

/**
 * Build the underlayment $/sqft lookup by board name from the seeded Underlayment pricing screen
 * (columns "Name" / "Cost/Sq. Ft.").
 */
export function buildUnderlaymentPrices(screen: MembraneScreen): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const row of screen.rows) {
    const name = String(row["Name"] ?? "");
    const cost = row["Cost/Sq. Ft."];
    if (name && typeof cost === "number") prices[name] = cost;
  }
  return prices;
}

/** One pickable accessory item flattened from the seeded catalog screens. */
export interface AccessoryCatalogItem {
  key: string; // `${screenId}::${description}` (+ `::${variant}` when the screen is variant-priced)
  category: string;
  description: string; // includes the color/variant suffix when the screen is variant-priced
  price: number;
  /** Price-column variant (a color); "" for a plain "Price" or "Price/Box" (per-box) column. */
  variant: string;
  /** Fasteners per box (Fasteners & Bits rows) — used by the needed-quantities netting. */
  fastenersPerBox?: number;
  /** Fastener subtype (Fasteners & Bits rows) — keys the legacy §2.6 deck allow-list. */
  subtype?: string;
}

/** Columns that are never a price (identifiers, counts, sizes) even when they hold numbers. */
const NON_PRICE_COLUMNS = new Set([
  "description",
  "name",
  "part #",
  "size",
  "subtype",
  "open part #",
  "closed part #",
  "fasteners/box",
  "parts/package",
  "parts/bag",
  "multiplier",
]);

/** Bare color-named price columns seen in the seeded catalog. */
const KNOWN_COLORS = new Set([
  "White",
  "Tan",
  "Gray",
  "Dark Gray",
  "Terra Cotta",
  "Rock Ply",
  "Rock-Ply",
]);

/**
 * Derive a price column's variant label from its name, or null if the column isn't a price column.
 * `Price` / `Price/Box` → "" (base, no suffix); `White Price` → "White"; a bare known color → itself.
 * This keys off column NAMES and value types in the seeded admin data — not model/user prose.
 */
function priceColumnVariant(col: string): string | null {
  const c = col.trim();
  if (NON_PRICE_COLUMNS.has(c.toLowerCase())) return null;
  if (c === "Price" || c === "Price/Box" || c === "Price/Package" || c === "Price/Part") return "";
  // Drain Boots: "+ for Color" is the colored variant's FULL price (e.g. $20.90 white /
  // $21.90 color), not an adder — one extra item per row.
  if (c === "+ for Color") return "Color";
  if (/ Price$/i.test(c)) return c.replace(/ Price$/i, "").trim();
  if (KNOWN_COLORS.has(c)) return c;
  return null;
}

/**
 * Flatten seeded pricing_catalog screens into a pickable accessory list. Handles plain single-"Price"
 * screens (sealants, vents, …), color-priced screens (Corners, Drip Edge, Gravel Stops, Pipe Stacks —
 * one item per color column), and box-priced fasteners ("Price/Box", with the "Fasteners/Box" count
 * left out). A screen with no recognizable price column is skipped.
 *
 * NOTE: accessory LABOR is not attached here — that is a separate table (accessory_labor) with its
 * own per-unit / per-foot / drill-variant columns; wiring it is a later pass.
 */
export function buildAccessoryCatalog(
  rows: Array<{ id: string; category: string; data: MembraneScreen }>,
): AccessoryCatalogItem[] {
  const items: AccessoryCatalogItem[] = [];
  for (const row of rows) {
    const cols = row.data?.columns ?? [];
    const priceCols = cols
      .map((c) => ({ col: c, variant: priceColumnVariant(c) }))
      .filter((p): p is { col: string; variant: string } => p.variant !== null);
    if (priceCols.length === 0) continue;
    for (const r of row.data.rows) {
      const baseDesc = String(r["Description"] ?? r["Name"] ?? "");
      if (!baseDesc) continue;
      for (const { col, variant } of priceCols) {
        const price = r[col];
        if (typeof price !== "number") continue; // skip null / N/A cells
        const description = variant ? `${baseDesc} — ${variant}` : baseDesc;
        const key = variant ? `${row.id}::${baseDesc}::${variant}` : `${row.id}::${baseDesc}`;
        const perBox = r["Fasteners/Box"];
        const subtype = r["Subtype"];
        items.push({
          key,
          category: row.category,
          description,
          price,
          variant,
          ...(typeof perBox === "number" && perBox > 0 ? { fastenersPerBox: perBox } : {}),
          ...(typeof subtype === "string" && subtype ? { subtype } : {}),
        });
      }
    }
  }
  return items;
}

/**
 * Build a best-effort accessory install-labor lookup (description → hours per unit) from the
 * accessory_labor screens. DELIBERATELY PARTIAL: only screens whose single labor column is exactly
 * "Labor(Hrs)" / "Labor (Hrs)" are mapped — the multi-column screens (PreDrill/NoDrill, Hr/Ft,
 * Multiplier, Area-Prep/Reinstallation) are left out because which column applies isn't determinable
 * without a captured bid. A description that resolves to two different hour values across screens is
 * dropped (ambiguous → manual entry). This is a UI prefill only; every value stays editable, and it
 * never fabricates a mapping (exact string equality on curated admin data, no fuzzy matching).
 *
 * FLAGGED FOR BID VALIDATION (Phase 6): per-foot / drill-variant / fastener-derived accessory labor,
 * and items whose pricing- and labor-screen descriptions differ, are not prefilled here.
 */
export function buildAccessoryLaborLookup(
  rows: Array<{ id: string; category: string; data: MembraneScreen }>,
): Record<string, number> {
  const HOURS_COLS = ["Labor(Hrs)", "Labor (Hrs)"];
  const seen: Record<string, number | null> = {}; // null marks an ambiguous (conflicting) key
  for (const row of rows) {
    const cols = row.data?.columns ?? [];
    const hoursCol = HOURS_COLS.find((c) => cols.includes(c));
    if (!hoursCol) continue; // skip multi-column / non-simple labor screens
    for (const r of row.data.rows ?? []) {
      const desc = String(r["Description"] ?? "");
      const h = r[hoursCol];
      if (!desc || typeof h !== "number") continue;
      if (desc in seen) {
        if (seen[desc] !== h) seen[desc] = null; // conflict → drop
      } else {
        seen[desc] = h;
      }
    }
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(seen)) if (v !== null) out[k] = v;
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Accessories ref data (§12) — the calculated screens' price/labor tables
// ─────────────────────────────────────────────────────────────────────────────

type CatalogRow = { id: string; category: string; data: MembraneScreen };

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Assemble the §12 accessories ref data from the seeded pricing_catalog accessory screens +
 * accessory_labor rows. Exact-Description joins on curated admin data throughout (the same
 * convention as buildNdlAutoRates); a missing screen leaves its slice empty and the engine
 * bills that screen at $0 with a warning rather than fabricating a rate.
 *
 * KNOWN CAPTURE GAPS (docs §12.7): Two-Piece Metal PRICES (labor is captured) — those rows get
 * priced:false; the DL-stripping price table (lookup category 5).
 */
export function buildAccessoryRefData(
  catalogRows: CatalogRow[],
  laborRows: CatalogRow[],
): AccessoryRefData {
  const cat = (id: string): MembraneScreen | undefined =>
    catalogRows.find((r) => r.id === `duro_last:${id}`)?.data;
  const lab = (id: string): MembraneScreen | undefined => laborRows.find((r) => r.id === id)?.data;
  const labHours = (id: string, desc: string, col = "Labor(Hrs)"): number => {
    for (const r of lab(id)?.rows ?? []) {
      if (str(r["Description"]) === desc) return num(r[col] ?? r["Labor (Hrs)"]);
    }
    return 0;
  };

  // Term bars: per-colour $/ft + the single Term Bar drill-rate pair.
  const termBars: Record<TermColor, { pricePerFt: number }> = {
    White: { pricePerFt: 0 },
    Tan: { pricePerFt: 0 },
    Gray: { pricePerFt: 0 },
  };
  for (const r of cat("termination_bars")?.rows ?? []) {
    const c = str(r["Description"]) as TermColor;
    if (c === "White" || c === "Tan" || c === "Gray") termBars[c] = { pricePerFt: num(r["Price"]) };
  }
  const tbLabRow = (lab("termination_bars")?.rows ?? [])[0] ?? {};
  const termBarLabor = {
    preDrillPerFt: num(tbLabRow["PreDrill Labor(Hrs)"]),
    noDrillPerFt: num(tbLabRow["NoDrill Labor (Hrs)"]),
  };

  // Fascia: the catalog interleaves both sizes (bar row starts each size's group).
  const fasciaEmpty = () => ({
    barPricePerFt: 0,
    vinylCoverPrice: { White: 0, Tan: 0, Gray: 0 } as Record<TermColor, number>,
    metalCoverPrice: 0,
    insideCornerPrice: 0,
    outsideCornerPrice: 0,
    preDrillLaborPerFt: 0,
    noDrillLaborPerFt: 0,
  });
  const fascia = { "3": fasciaEmpty(), "4": fasciaEmpty() };
  {
    let size: "3" | "4" | null = null;
    for (const r of cat("facia_bars_vinyl_covers")?.rows ?? []) {
      const d = str(r["Description"]);
      const price = num(r["Price"]);
      if (/Fascia Bar/i.test(d)) {
        size = d.startsWith("1 3/4") ? "3" : "4";
        fascia[size].barPricePerFt = price;
      } else if (size && /^(White|Tan|Gray) Vinyl Cover$/i.test(d)) {
        fascia[size].vinylCoverPrice[d.split(" ")[0] as TermColor] = price;
      } else if (size && d === "Metal Cover") {
        fascia[size].metalCoverPrice = price;
      } else if (size && d === "Metal Outside Corner") {
        fascia[size].outsideCornerPrice = price;
      } else if (size && d === "Metal Inside Corner") {
        fascia[size].insideCornerPrice = price;
      }
    }
    for (const r of lab("fascia_bars")?.rows ?? []) {
      const d = str(r["Description"]);
      const size2: "3" | "4" | null =
        d.startsWith("1¾") || d.startsWith("1 3/4") ? "3" : d.startsWith('4"') ? "4" : null;
      if (!size2) continue;
      fascia[size2].preDrillLaborPerFt = num(r["PreDrill Labor(Hrs)"]);
      fascia[size2].noDrillLaborPerFt = num(r["NoDrill Labor (Hrs)"]);
    }
  }

  // Drip edge / gravel stops: parts per size keyed off the row Description suffix.
  const edgeColors = (r: Record<string, string | number | null>): Record<TermColor, number> => ({
    White: num(r["White Price"]),
    Tan: num(r["Tan Price"]),
    Gray: num(r["Gray Price"]),
  });
  const buildEdgeGroup = (
    id: "drip_edge" | "gravel_stops",
    baseName: string,
    laborId: string,
  ): Record<"2" | "4", EdgeSizeRef> => {
    const empty = (): EdgeSizeRef => ({
      bar: { priceByColor: { White: 0, Tan: 0, Gray: 0 }, laborFactor: 0 },
    });
    const group: Record<"2" | "4", EdgeSizeRef> = {
      "2": empty(),
      "4": empty(),
    };
    for (const r of cat(id)?.rows ?? []) {
      const d = str(r["Description"]);
      const m = new RegExp(`^${baseName} (2|4)"(?: (.+))?$`).exec(d);
      if (!m) continue;
      const size = m[1] as "2" | "4";
      const part = m[2] ?? "";
      const prices = edgeColors(r);
      const barLabor =
        labHours(laborId, `${baseName} ${size}"`, "Labor(Hrs)") ||
        labHours(laborId, `${baseName} ${size}"`, "NoDrill Labor (Hrs)");
      const cornerLabor =
        labHours(laborId, `${baseName} ${size}" Corner`, "Labor(Hrs)") ||
        labHours(laborId, `${baseName} ${size}" Corner`, "NoDrill Labor (Hrs)");
      if (part === "") group[size].bar = { priceByColor: prices, laborFactor: barLabor };
      else if (part === "Clip") group[size].clip = { priceByColor: prices, laborFactor: barLabor };
      else if (part === "Corner")
        group[size].corner = { priceByColor: prices, laborFactor: cornerLabor };
      else if (part === "Cover")
        group[size].cover = { priceByColor: prices, laborFactor: barLabor };
      else if (part === "Inside Corner")
        group[size].insideCorner = { priceByColor: prices, laborFactor: cornerLabor };
      else if (part === "Outside Corner")
        group[size].outsideCorner = { priceByColor: prices, laborFactor: cornerLabor };
    }
    return group;
  };
  const dripEdge = buildEdgeGroup("drip_edge", "Drip Edge", "drip_edges");
  const gravelStop = buildEdgeGroup("gravel_stops", "Gravel Stop", "gravel_stops");

  // Two-piece metals: labor from accessory_labor; PRICES from the captured Exceptional Metals
  // admin grid (pricing_catalog duro_last:exceptional_metals → subscreens.two_piece_metals —
  // the legacy Base & Snap bar/cover/corner rows live on that admin screen). Row order groups
  // by size: an `N" 2-Piece Compression` row starts a group; its Cover / Outside Corner /
  // Inside Corner rows follow.
  const twoPiece = {} as AccessoryRefData["twoPiece"];
  {
    const metalsData = catalogRows.find((r) => r.id === "duro_last:exceptional_metals")?.data as
      { subscreens?: { two_piece_metals?: { rows?: Array<Record<string, unknown>> } } } | undefined;
    const tpRows = metalsData?.subscreens?.two_piece_metals?.rows ?? [];
    const priceBySize: Record<
      string,
      { bar: number; cover: number; inside: number; outside: number }
    > = {};
    let current: { bar: number; cover: number; inside: number; outside: number } | null = null;
    for (const r of tpRows) {
      const d = str(r["description"]);
      const price = num(r["price"]);
      const m = /^(\d)" 2-Piece Compression$/.exec(d);
      if (m) {
        current = { bar: price, cover: 0, inside: 0, outside: 0 };
        priceBySize[m[1]!] = current;
      } else if (current && d === "Cover") current.cover = price;
      else if (current && d === "Inside Corner") current.inside = price;
      else if (current && d === "Outside Corner") current.outside = price;
    }
    for (const size of ["3", "4", "5", "6", "7", "8"] as const) {
      let laborPerFt = 0;
      let cornerLabor = 0;
      for (const r of lab("two_piece_metals")?.rows ?? []) {
        if (str(r["Description"]).startsWith(`${size}"`)) {
          laborPerFt = num(r["Labor (Hr/Ft)"]);
          cornerLabor = num(r["Corner Labor(Hr/Piece)"]);
        }
      }
      const p = priceBySize[size];
      twoPiece[size] = {
        pricePerFt: p?.bar ?? 0,
        coverPrice: p?.cover ?? 0,
        insideCornerPrice: p?.inside ?? 0,
        outsideCornerPrice: p?.outside ?? 0,
        laborPerFt,
        cornerLaborPerPiece: cornerLabor,
        priced: (p?.bar ?? 0) > 0,
      };
    }
  }

  // Corners: 6 rows × 6 colour columns + per-row hours.
  const corners: AccessoryRefData["corners"] = [];
  for (const r of cat("corners")?.rows ?? []) {
    const d = str(r["Description"]);
    if (!d) continue;
    const priceByColor: Record<string, number> = {};
    for (const col of [
      "White",
      "Tan",
      "Gray",
      "Dark Gray",
      "Terra Cotta",
      "Rock-Ply",
      "Rock Ply",
    ]) {
      if (typeof r[col] === "number")
        priceByColor[col === "Rock-Ply" ? "Rock Ply" : col] = num(r[col]);
    }
    corners.push({ description: d, priceByColor, hours: labHours("corners", d) });
  }

  // Pipe stacks: sizes with colour prices; usages with labor multipliers.
  const pipeStackSizes: AccessoryRefData["pipeStackSizes"] = [];
  for (const r of cat("pipe_stacks")?.rows ?? []) {
    const size = Number(r["Size"]);
    if (!Number.isFinite(size) || size <= 0) continue;
    pipeStackSizes.push({
      size,
      label: str(r["Description"]) || `${size}"`,
      priceByColor: {
        White: num(r["Price"]),
        Tan: num(r["Tan Price"]),
        Gray: num(r["Gray Price"]),
        "Dark Gray": num(r["Dark Gray"]),
        "Terra Cotta": num(r["Terra Cotta"]),
        "Rock Ply": num(r["Rock Ply"] ?? r["Rock-Ply"]),
      },
      closedOnly: /Closed Only/i.test(str(r["Description"])) || str(r["Open Part #"]) === "0",
    });
  }
  const pipeStackUsages: AccessoryRefData["pipeStackUsages"] = (
    lab("pipe_stack_usages")?.rows ?? []
  ).map((r) => ({ name: str(r["Description"]), laborFactor: num(r["Multiplier"]) }));

  // Washers / drains / strainers / walk pads.
  const washers = (cat("conduit_washers")?.rows ?? []).map((r) => ({
    description: str(r["Description"]),
    price: num(r["Price"]),
    hours: labHours("washers", str(r["Description"])),
  }));
  const drainBoots = (cat("drain_boots")?.rows ?? []).map((r) => {
    const d = str(r["Description"]);
    // accessory_labor spells the halves "2½"; the catalog spells "2 1/2" — normalize to match.
    const labD = d.replace(/(\d) 1\/2"/, '$1½"');
    return {
      description: d,
      price: num(r["Price"]),
      hours: labHours("drain_boots", labD) || labHours("drain_boots", d),
    };
  });
  const drainRings = (cat("cdr_rings")?.rows ?? []).map((r) => ({
    description: str(r["Description"]),
    price: num(r["Price"]),
  }));
  const drainRoofTypes = (lab("drain_roof_types")?.rows ?? []).map((r) => ({
    name: str(r["Description"]),
    cleanupHours: num(r["Area Prep Labor(Hrs)"]),
    reinstallHours: num(r["Reinstallation Labor (Hrs)"]),
  }));
  const strainers = (cat("drain_boot_accessories")?.rows ?? []).map((r) => ({
    description: str(r["Description"]),
    price: num(r["Price"]),
    hours: labHours("strainers", str(r["Description"])),
  }));
  const walkPads = (cat("walk_pads_wall_vents")?.rows ?? []).map((r) => ({
    description: str(r["Description"]),
    price: num(r["Price"]),
    hours: labHours("accessory_others", str(r["Description"])),
  }));

  // Panduit / sealants / membrane accs / vents.
  const panduit = (cat("panduit")?.rows ?? []).map((r) => {
    const d = str(r["Description"]);
    const m = /x (\d+)"/.exec(d);
    return {
      description: d,
      pricePerPart: num(r["Price/Part"]),
      partsPerBag: num(r["Parts/Bag"]) || 1,
      lengthIn: m ? Number(m[1]) : null,
    };
  });
  const sealants = (cat("sealants")?.rows ?? []).map((r) => ({
    description: str(r["Description"]),
    part: str(r["Part #"]),
    price: num(r["Price"]),
  }));
  const membraneAccsRows = cat("membrane_accs")?.rows ?? [];
  const maRow = (name: string) => membraneAccsRows.find((r) => str(r["Description"]) === name);
  const arpRow = maRow("ARP (SqFt)");
  const tpRow = maRow("T-Patch");
  const membraneAccs: AccessoryRefData["membraneAccs"] = {
    ...(arpRow
      ? {
          arp: {
            pricePerPack: num(arpRow["Price/Package"]),
            partsPerPack: num(arpRow["Parts/Package"]) || 1,
          },
        }
      : {}),
    ...(tpRow
      ? {
          tPatch: {
            pricePerPack: num(tpRow["Price/Package"]),
            partsPerPack: num(tpRow["Parts/Package"]) || 1,
          },
        }
      : {}),
    arpHours: labHours("membrane_accs", "ARP (SqFt)", "Labor (Hrs)"),
    tPatchHours: labHours("membrane_accs", "T-Patch", "Labor (Hrs)"),
    strippingHoursPerFt: labHours(
      "membrane_accs",
      `1' of Stripping w/ 6"oc Fasteners`,
      "Labor (Hrs)",
    ),
  };
  const vents = (cat("vents")?.rows ?? []).map((r) => ({
    color: str(r["Description"]),
    price: num(r["Price"]),
  }));
  const ventRow = (lab("vents")?.rows ?? [])[0];
  const ventLaborHours = ventRow ? num(ventRow["Labor(Hrs)"]) : 0;

  // Fasteners & bits: the full catalog, keyed `${Description}|${Subtype}`.
  const fasteners = (cat("fasteners_and_bits")?.rows ?? [])
    .filter((r) => str(r["Description"]))
    .map((r) => ({
      key: `${str(r["Description"])}|${str(r["Subtype"])}`,
      description: str(r["Description"]),
      subtype: str(r["Subtype"]),
      part: str(r["Part #"]),
      boxPrice: num(r["Price/Box"]),
      perBox: num(r["Fasteners/Box"]),
    }));

  return {
    termBars,
    termBarLabor,
    fascia,
    dripEdge,
    gravelStop,
    twoPiece,
    corners,
    pipeStackSizes,
    pipeStackUsages,
    washers,
    drainBoots,
    drainRings,
    drainRoofTypes,
    strainers,
    walkPads,
    panduit,
    sealants,
    membraneAccs,
    vents,
    ventLaborHours,
    fasteners,
  };
}

/** One pickable non-Duro-Last catalog line (material Price + a labor component at its own rate). */
export interface NonDlCatalogItem {
  key: string; // `${screenId}::${description}`
  category: string;
  description: string;
  price: number; // material $/unit
  laborPerUnit: number; // labor hours/unit
  laborRate: number; // $/hr for this line's labor
}

/**
 * Flatten the non-DL pricing screens (uniform Description / Price / LaborPerUnit / Labor Rate shape:
 * Roof Edge Blocking, Sheet Metal Work, Masonry, Subcontractors, 3rd Party Services, …) into a
 * pickable list. Missing numeric cells default to 0.
 */
export function buildNonDlCatalog(
  rows: Array<{ id: string; category: string; data: MembraneScreen }>,
): NonDlCatalogItem[] {
  const num = (v: string | number | null | undefined): number => (typeof v === "number" ? v : 0);
  const items: NonDlCatalogItem[] = [];
  for (const row of rows) {
    for (const r of row.data?.rows ?? []) {
      const description = String(r["Description"] ?? r["Name"] ?? "");
      if (!description) continue;
      items.push({
        key: `${row.id}::${description}`,
        category: row.category,
        description,
        price: num(r["Price"]),
        laborPerUnit: num(r["LaborPerUnit"]),
        laborRate: num(r["Labor Rate"]),
      });
    }
  }
  return items;
}

/** A seeded underlayment_group row (legacy parent insulation types, verbatim). */
export interface RawUnderlaymentGroupRow {
  underlayment_group_id: number;
  description: string;
  sort_option: number;
}

/** A seeded underlayment_board_group row (priced board → adhesive group + live tile). */
export interface RawUnderlaymentBoardGroupRow {
  board_name: string;
  /** AdhesiveGroupID — the adhered-eligibility/coverage axis (docs §10.4). */
  underlayment_group_id: number;
  sort: number;
  /** Live SubType 1..8 — WHICH "Select Insulation Type" tile holds the board (docs §10.1). */
  subtype?: number | null;
  subtype_sort?: number | null;
  /** Legacy NeedQuote — the entry opens the quote flow instead of pricing (docs §10.5). */
  need_quote?: boolean | null;
}

/**
 * The legacy "Select Insulation Type" tiles (SubType 1..8) in panel order, labeled as the live
 * app labels them (captured 2026-08-31). SubTypes 4 (Flute Filler) and 6 (Tapered/Other) hold
 * quote-only entries, not priced boards, so they never surface from buildUnderlaymentGroups.
 */
const UNDERLAYMENT_TILES: Array<{ id: number; name: string }> = [
  { id: 1, name: "Slip Sheets" },
  { id: 2, name: "8' x 4' ISO" },
  { id: 3, name: "Other Rigid 8' x 4'" },
  { id: 5, name: "Fire Rated" },
  { id: 4, name: "Flute Filler" },
  { id: 7, name: "4' x 4' ISO" },
  { id: 8, name: "Other Rigid 4' x 4'" },
  { id: 6, name: "Tapered/Other" },
];

/**
 * The legacy Underlayment "Select Insulation Type" structure: tiles → that tile's priced
 * boards. When the seeded rows carry the captured live SubType, tiles ARE the legacy panel
 * (board→tile = SubType, docs §10.1 — note Fire Rated holds the DensDeck/Securock/gypsum
 * families); an older snapshot without subtypes falls back to grouping by adhesive group.
 * Only tiles with at least one priced board are listed.
 */
export interface UnderlaymentGroupsData {
  /** Picker tiles WITH at least one entry, in legacy panel order. */
  groups: Array<{ id: number; name: string; boards: string[] }>;
  /** Board name → its picker tile id (name-exact against the price screen). */
  groupIdByBoard: Record<string, number>;
  /** Entries that open the legacy quote flow instead of pricing (NeedQuote, docs §10.5). */
  needQuoteByBoard: Record<string, boolean>;
  /**
   * Board name → AdhesiveGroupID (the adhered-eligibility/coverage axis, docs §10.4) — distinct
   * from the picker tile. Drives the §10.7 QuoteAdhesiveUnits path (groups 16/18/19).
   */
  adhesiveGroupIdByBoard: Record<string, number>;
  /**
   * AdhesiveGroupID → the Adhesive Times substrate row name (legacy underlayment_group
   * description without its "N" prefix, e.g. "ISO 4'x8'") — derives the substrate an adhered
   * layer sits on from the layer below (docs §18).
   */
  adhesiveGroupNameById: Record<number, string>;
}

export function buildUnderlaymentGroups(
  groupRows: RawUnderlaymentGroupRow[],
  boardRows: RawUnderlaymentBoardGroupRow[],
): UnderlaymentGroupsData {
  const groupIdByBoard: Record<string, number> = {};
  const needQuoteByBoard: Record<string, boolean> = {};
  const adhesiveGroupIdByBoard: Record<string, number> = {};
  for (const b of boardRows) {
    if (b.need_quote) needQuoteByBoard[b.board_name] = true;
    adhesiveGroupIdByBoard[b.board_name] = b.underlayment_group_id;
  }
  const adhesiveGroupNameById: Record<number, string> = {};
  for (const g of groupRows)
    adhesiveGroupNameById[g.underlayment_group_id] = g.description.replace(/^N/, "");
  const hasSubtypes = boardRows.some((b) => typeof b.subtype === "number");
  if (hasSubtypes) {
    const boardsByTile = new Map<number, RawUnderlaymentBoardGroupRow[]>();
    for (const b of boardRows) {
      if (typeof b.subtype !== "number") continue;
      groupIdByBoard[b.board_name] = b.subtype;
      const list = boardsByTile.get(b.subtype) ?? [];
      list.push(b);
      boardsByTile.set(b.subtype, list);
    }
    const groups = UNDERLAYMENT_TILES.filter((t) => (boardsByTile.get(t.id)?.length ?? 0) > 0).map(
      (t) => ({
        id: t.id,
        name: t.name,
        boards: (boardsByTile.get(t.id) ?? [])
          .sort((a, b) => (a.subtype_sort ?? 0) - (b.subtype_sort ?? 0))
          .map((b) => b.board_name),
      }),
    );
    return {
      groups,
      groupIdByBoard,
      needQuoteByBoard,
      adhesiveGroupIdByBoard,
      adhesiveGroupNameById,
    };
  }
  // Fallback (pre-subtype snapshot): tiles from the adhesive-group axis.
  const boardsByGroup = new Map<number, RawUnderlaymentBoardGroupRow[]>();
  for (const b of boardRows) {
    groupIdByBoard[b.board_name] = b.underlayment_group_id;
    const list = boardsByGroup.get(b.underlayment_group_id) ?? [];
    list.push(b);
    boardsByGroup.set(b.underlayment_group_id, list);
  }
  const groups = [...groupRows]
    .sort((a, b) => a.sort_option - b.sort_option)
    .filter((g) => (boardsByGroup.get(g.underlayment_group_id)?.length ?? 0) > 0)
    .map((g) => ({
      id: g.underlayment_group_id,
      name: g.description,
      boards: (boardsByGroup.get(g.underlayment_group_id) ?? [])
        .sort((a, b) => a.sort - b.sort)
        .map((b) => b.board_name),
    }));
  return {
    groups,
    groupIdByBoard,
    needQuoteByBoard,
    adhesiveGroupIdByBoard,
    adhesiveGroupNameById,
  };
}

/**
 * Forward-compatibility for FROZEN admin snapshots (saved bids): a snapshot taken before a
 * field existed must never crash a newer build (the "test 1" class of bug — its
 * underlaymentGroups predated needQuoteByBoard/adhesiveGroupIdByBoard). Fills every
 * later-added sub-field with a safe default; never changes captured VALUES.
 */
export function normalizeAdminSnapshot(admin: EngineAdminData): EngineAdminData {
  const ug = admin.underlaymentGroups;
  if (!ug) return admin;
  return {
    ...admin,
    underlaymentGroups: {
      groups: ug.groups ?? [],
      groupIdByBoard: ug.groupIdByBoard ?? {},
      needQuoteByBoard: ug.needQuoteByBoard ?? {},
      adhesiveGroupIdByBoard: ug.adhesiveGroupIdByBoard ?? {},
      adhesiveGroupNameById: ug.adhesiveGroupNameById ?? {},
    },
  };
}

/** One auto-priced NDL rate row (material $/unit + labor hrs/unit at its own $/hr rate). */
export interface NdlAutoRateItem {
  price: number;
  laborPerUnit: number;
  laborRate: number;
}

/**
 * The specific seeded rate rows the engine auto-prices from bid geometry (docs
 * legacy-money-parity.md §8.3/§8.4/§8.6 + §9.1 — these are the legacy `ref_ndl`-driven items whose
 * CalcQty the app computed itself). Resolved by EXACT Description within their captured admin
 * screens (curated data; the same exact-name join the rest of the admin uses). A missing row leaves
 * its slot undefined — the engine warns instead of auto-pricing.
 */
export interface NdlAutoRates {
  /** "Curb Counter Flashing" (Sheet Metal Work) — curb termination option 5 footage. */
  counterflash?: NdlAutoRateItem;
  /** '2" x 4" W/ 8" ISO' (Parapet Wall Blocking) — the legacy TopOfParapet item (LABOR-ONLY). */
  parapetBlocking?: NdlAutoRateItem;
  /** "Remove Only" (Masonry) — capstone removal per 2 LF. */
  masonryRemove?: NdlAutoRateItem;
  /** "Replace Capstones" (Masonry) — capstone reinstallation per 2 LF. */
  masonryReplace?: NdlAutoRateItem;
  /** "ARP (SqFt)" (Membrane Accs): $/sq ft = Price/Package ÷ Parts/Package. */
  arpPricePerSqFt?: number;
}

/**
 * Pull the auto-priced rows out of the seeded screens. Exact-description matching only — no fuzzy
 * fallback (a renamed row degrades to a warned, unpriced quantity rather than a wrong price).
 */
export function buildNdlAutoRates(args: {
  sheetMetalScreen?: MembraneScreen | null;
  blockingScreen?: MembraneScreen | null;
  masonryScreen?: MembraneScreen | null;
  membraneAccsScreen?: MembraneScreen | null;
}): NdlAutoRates {
  const num = (v: string | number | null | undefined): number => (typeof v === "number" ? v : 0);
  const rateRow = (
    screen: MembraneScreen | null | undefined,
    description: string,
  ): NdlAutoRateItem | undefined => {
    const r = screen?.rows?.find((row) => String(row["Description"] ?? "") === description);
    if (!r) return undefined;
    return {
      price: num(r["Price"]),
      laborPerUnit: num(r["LaborPerUnit"]),
      laborRate: num(r["Labor Rate"]),
    };
  };
  const out: NdlAutoRates = {};
  const cf = rateRow(args.sheetMetalScreen, "Curb Counter Flashing");
  if (cf) out.counterflash = cf;
  const blk = rateRow(args.blockingScreen, '2" x 4" W/ 8" ISO');
  if (blk) out.parapetBlocking = blk;
  const rem = rateRow(args.masonryScreen, "Remove Only");
  if (rem) out.masonryRemove = rem;
  const rep = rateRow(args.masonryScreen, "Replace Capstones");
  if (rep) out.masonryReplace = rep;
  const arp = args.membraneAccsScreen?.rows?.find(
    (row) => String(row["Description"] ?? "") === "ARP (SqFt)",
  );
  if (arp) {
    const parts = num(arp["Parts/Package"]);
    out.arpPricePerSqFt = num(arp["Price/Package"]) / (parts > 0 ? parts : 1);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Labor multipliers (from a Roof Deck Labor "Membrane Labor" combo)
// ─────────────────────────────────────────────────────────────────────────────

export interface LaborCombo {
  roof_system: string;
  attachment: string;
  base?: { tab_value: number; tab_multiplier: number } | null;
  /** Mechanical base hours per 2,500 sq ft when the combo departs from the legacy 10 (TPO: 27). */
  base_hours_per_2500?: number | string | null;
  /** The combo's Complexity list (legacy RSComplexityFactor rows; Duro-Tuff / Fleece / TPO). */
  complexity_factors?: Array<{ label: string; value: number | string }> | null;
  deck_multipliers?: Record<string, number> | null;
  fastener_spacing_multipliers?: Array<{ spacing_in: number; multiplier: number }> | null;
  sheet_size_multipliers?: Array<{
    label: string;
    roof_section: number;
    underlayment: number;
  }> | null;
  thickness_multipliers?: Array<{ mil: number; multiplier: number }> | null;
  /**
   * Duro-Bond mechanical combo (legacy `DuroBondSystem.RoofSectionLaborHours_4_0_237`):
   * `RoofSystem.LayoutTime` (hours per 2,500 sq ft) and `cMechanicalSystem.
   * SingleFastenerTimeByDT` (minutes per induction-welded plate, by deck name).
   */
  duro_bond_base_labor?: {
    sheet_layout_hr: number | string;
    single_fastener_time_min_per_fastener_by_deck: Record<string, number | string>;
  } | null;
  /**
   * Adhered combos: legacy AdhesiveCoverage.DefaultLabor / `RSAdhesiveCoverage.HoursPerKSqFt` —
   * install labor HOURS PER 1,000 SQ FT keyed by the adhesive's long name (the "substrate" key
   * is the captured screen's column caption).
   */
  adhesive?: {
    base_hours_per_1000_sqft_by_substrate: Array<{
      substrate: string;
      labor_per_1000_sqft: number | string | null;
    }>;
  } | null;
}

export interface LaborTables {
  /** SmartDeckTypeMultiplier / DefaultDeckTypeMultiplier keyed by deck id (column-order index). */
  deckTypeMulti: Record<number, DualValue>;
  /** Deck name → id, so a section can reference the right column. */
  deckTypeIds: Record<string, number>;
  onCenterBands: Band[];
  /**
   * Tab-spacing → labor multiplier bands. buildLaborTables seeds only the captured (selected)
   * tab option; assembleEngineAdminData expands mechanical combos to the full legacy
   * mech_tab_multi set when those rows are provided.
   */
  tabBands: Band[];
  sheetSizeMultiByLabel: Record<string, number>;
  thicknessLaborByMil: Record<number, number>;
  /** Mechanical base hours per 2,500 sq ft (legacy 10; a combo may override — docs §22.34). */
  baseHoursPer2500: number;
  /**
   * The combo's six Complexity values (Open … Extreme) when the admin screen carries them; the
   * engine falls back to the hard-coded legacy RSComplexityFactor table per system id.
   */
  complexityFactors?: number[];
  /**
   * The combo's FIRST sheet-size label (legacy RoofSystem.SheetSizeList[0] — "Roll Good" in the
   * seeded data): sections on this sheet price membrane at the roll-goods tier; other sheets
   * price by zone at tab tiers ("" when the combo has no sheet list → treat as roll goods).
   */
  rollGoodsSheetLabel: string;
  /**
   * Adhered combos: `GetAdhesiveBaseHours(adhesive).SmartValue` — hours per 1,000 sq ft by
   * adhesive long name (legacy AdhesiveCoverage.DefaultLabor). Empty on mechanical combos.
   */
  adhesiveBaseHoursByName: Record<string, number>;
  /**
   * Duro-Bond mechanical: the "genuinely different" section labor model (docs §22.14) —
   * layout hours per 2,500 sq ft and the per-plate fastening MINUTES by deck name.
   */
  duroBondBase?: { layoutHoursPer2500: number; fastenerMinutesByDeck: Record<string, number> };
}

/**
 * Build the engine labor lookups from one Roof Deck Labor combo. Deck ids come from `deckOrder`
 * (the standard column order), so `RoofSection.deckTypeId` = the deck's index in that order.
 */
export function buildLaborTables(combo: LaborCombo, deckOrder: string[]): LaborTables {
  const deckTypeIds: Record<string, number> = {};
  deckOrder.forEach((name, i) => (deckTypeIds[name] = i));

  const deckTypeMulti: Record<number, DualValue> = {};
  for (const [name, value] of Object.entries(combo.deck_multipliers ?? {})) {
    const id = deckTypeIds[name];
    if (id !== undefined) deckTypeMulti[id] = { default: value };
  }

  const onCenterBands: Band[] = (combo.fastener_spacing_multipliers ?? []).map((r) => ({
    key: r.spacing_in,
    value: r.multiplier,
  }));

  const tabBands: Band[] = combo.base
    ? [{ key: combo.base.tab_value, value: combo.base.tab_multiplier }]
    : [];

  const sheetSizeMultiByLabel: Record<string, number> = {};
  for (const s of combo.sheet_size_multipliers ?? []) {
    // Blank cells (the captured adhesive combo leaves 1500 sf+ empty) carry no multiplier: the
    // section builder warns and uses 1 rather than legacy's -1 (which zeroes the hours).
    const v = Number(s.roof_section);
    if (s.roof_section !== null && s.roof_section !== undefined && Number.isFinite(v))
      sheetSizeMultiByLabel[s.label] = v;
  }
  const rollGoodsSheetLabel = combo.sheet_size_multipliers?.[0]?.label ?? "";

  const thicknessLaborByMil: Record<number, number> = {};
  for (const t of combo.thickness_multipliers ?? []) thicknessLaborByMil[t.mil] = t.multiplier;

  const adhesiveBaseHoursByName: Record<string, number> = {};
  for (const a of combo.adhesive?.base_hours_per_1000_sqft_by_substrate ?? []) {
    const v = Number(a.labor_per_1000_sqft);
    if (a.substrate && Number.isFinite(v) && v > 0) adhesiveBaseHoursByName[a.substrate] = v;
  }

  let duroBondBase: LaborTables["duroBondBase"];
  if (combo.duro_bond_base_labor) {
    const fastenerMinutesByDeck: Record<string, number> = {};
    for (const [deck, v] of Object.entries(
      combo.duro_bond_base_labor.single_fastener_time_min_per_fastener_by_deck ?? {},
    )) {
      const n = Number(v);
      if (Number.isFinite(n)) fastenerMinutesByDeck[deck] = n;
    }
    duroBondBase = {
      layoutHoursPer2500: Number(combo.duro_bond_base_labor.sheet_layout_hr) || 0,
      fastenerMinutesByDeck,
    };
  }

  const baseRaw = Number(combo.base_hours_per_2500);
  const baseHoursPer2500 =
    combo.base_hours_per_2500 != null && Number.isFinite(baseRaw) && baseRaw > 0 ? baseRaw : 10;

  const complexityFactors = (combo.complexity_factors ?? [])
    .map((c) => Number(c.value))
    .filter((v) => Number.isFinite(v) && v > 0);

  return {
    deckTypeMulti,
    deckTypeIds,
    onCenterBands,
    tabBands,
    sheetSizeMultiByLabel,
    thicknessLaborByMil,
    baseHoursPer2500,
    ...(complexityFactors.length === 6 ? { complexityFactors } : {}),
    rollGoodsSheetLabel,
    adhesiveBaseHoursByName,
    ...(duroBondBase ? { duroBondBase } : {}),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Parapet labor (labor_parapet: deck × wall-height band × drill/cant → hrs per 50 LF)
// ─────────────────────────────────────────────────────────────────────────────

/** A seeded labor_parapet row (numerics arrive from Supabase as strings). */
export interface RawParapetRow {
  deck_type: string;
  wall_height_band: string;
  no_drill_no_cant: number | string;
  no_drill_canted: number | string;
  predrill_no_cant: number | string;
  predrill_canted: number | string;
  sort: number;
}

export interface ParapetModeRates {
  noDrillNoCant: number;
  noDrillCanted: number;
  predrillNoCant: number;
  predrillCanted: number;
}

export interface ParapetLaborTables {
  /** Wall-height band labels in sort order (e.g. 0"-30", 31"-48", …) — picked, not parsed. */
  bands: string[];
  /** lookup[tearoffDeckName][band] → hrs per 50 lineal ft by install mode. */
  lookup: Record<string, Record<string, ParapetModeRates>>;
}

/** Build the parapet labor lookup. Deck names use the tear-off taxonomy (TEAROFF_DECK_BY_LABOR_DECK). */
export function buildParapetLabor(rows: RawParapetRow[]): ParapetLaborTables {
  const bands: string[] = [];
  const lookup: ParapetLaborTables["lookup"] = {};
  for (const r of [...rows].sort((a, b) => a.sort - b.sort)) {
    if (!bands.includes(r.wall_height_band)) bands.push(r.wall_height_band);
    (lookup[r.deck_type] ??= {})[r.wall_height_band] = {
      noDrillNoCant: Number(r.no_drill_no_cant),
      noDrillCanted: Number(r.no_drill_canted),
      predrillNoCant: Number(r.predrill_no_cant),
      predrillCanted: Number(r.predrill_canted),
    };
  }
  return { bands, lookup };
}

/**
 * Legacy `LookupParapetTimes.DataTableLookup` keys the wall-height BAND from the parapet's
 * Vertical dimension (inches) with breaks at 31 / 49 / 73 / 100 (docs §19). The seeded band
 * labels carry those ranges ('0"-30"', '31"-48"', '49"-72"', '73"-99"', '100"+'); this parses
 * them so the rule stays data-driven. undefined = no band covers the value.
 */
export function parapetBandForVertical(bands: string[], verticalIn: number): string | undefined {
  const v = Math.max(0, verticalIn);
  for (const b of bands) {
    const range = /^(\d+)"?\s*-\s*(\d+)"?$/.exec(b.trim());
    if (range) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      if (v >= lo && v <= hi) return b;
      // Legacy compares the raw double: 30.5" falls between the integer bands → the lower one.
      if (v > hi && v < hi + 1) return b;
      continue;
    }
    const open = /^(\d+)"?\s*\+$/.exec(b.trim());
    if (open && v >= Number(open[1])) return b;
  }
  return undefined;
}

/** Pick the install-mode rate (hrs per 50 LF) from a parapet matrix entry. */
export function parapetModeRate(e: ParapetModeRates, predrill: boolean, canted: boolean): number {
  if (predrill) return canted ? e.predrillCanted : e.predrillNoCant;
  return canted ? e.noDrillCanted : e.noDrillNoCant;
}

// ─────────────────────────────────────────────────────────────────────────────
// Underlayment labor (Layout & Mechanical + Adhesive Times) and adhesive prices
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The Layout & Mechanical tab uses its own deck-name variant ("Steel", "LWC / Steel", …).
 * Map the estimator's labor deck names onto it (a third taxonomy beside labor and tear-off).
 */
export const UNDERLAYMENT_DECK_BY_LABOR_DECK: Record<string, string> = {
  Wood: "Wood",
  Steel: "Steel",
  Retrofit: "Metal Retrofit",
  Concrete: "Concrete",
  Gypsum: "Gypsum",
  "LWC/Steel": "LWC / Steel",
  "LWC/Concrete": "LWC / Concrete",
  "LWC/Other": "LWC / Other",
  Tectum: "Tectum",
  Purlin: "Purlin Fastened",
};

/** Seeded rdl_labor_tables id "underlayment_layout_mechanical". */
export interface RawUnderlaymentLayoutData {
  rows: Array<{ underlayment: string; layout_hours_per_2500sqft: number }>;
  fasteners_per_4x8_options?: Array<{ count: number; per_sqft: number; selected?: boolean }>;
  fastening_times_min_per_fastener_by_deck?: Record<string, number>;
}

export interface UnderlaymentLaborTables {
  /** Product name → layout hours per 2,500 sq ft. */
  layoutHoursByProduct: Record<string, number>;
  /** Fasteners-per-4×8-board options (5..20), first = the app's selected default. */
  fastenerCounts: number[];
  /** Minutes per fastener by (underlayment-taxonomy) deck name. */
  fastenerMinutesByDeck: Record<string, number>;
}

export function buildUnderlaymentLabor(data: RawUnderlaymentLayoutData): UnderlaymentLaborTables {
  const layoutHoursByProduct: Record<string, number> = {};
  for (const r of data.rows ?? [])
    layoutHoursByProduct[r.underlayment] = Number(r.layout_hours_per_2500sqft);
  const opts = data.fasteners_per_4x8_options ?? [];
  const selected = opts.find((o) => o.selected);
  const fastenerCounts = [
    ...(selected ? [selected.count] : []),
    ...opts.filter((o) => !o.selected).map((o) => o.count),
  ];
  return {
    layoutHoursByProduct,
    fastenerCounts,
    fastenerMinutesByDeck: { ...(data.fastening_times_min_per_fastener_by_deck ?? {}) },
  };
}

/**
 * Mechanical underlayment labor for one layer (legacy `RoofSection.UnderlaymentBaseHours`,
 * docs §18): hours = AreaTotal / 2500 × LayoutTime + SingleFastenerTimeByDT × fastener count,
 * where the count comes from the legacy per-layer rule (`underlaymentLayerFasteners`). The
 * per-fastener time is the admin "Fastening Times" figure captured as MINUTES (÷ 60 here).
 */
export function underlaymentMechanicalHours(i: {
  areaTotal: number;
  layoutHoursPer2500: number;
  minutesPerFastener: number;
  fasteners: number;
}): number {
  return (i.areaTotal / 2500) * i.layoutHoursPer2500 + (i.minutesPerFastener / 60) * i.fasteners;
}

/** Seeded rdl_labor_tables id "underlayment_adhesive_times". */
export interface RawAdhesiveTimesData {
  adhesives: Array<{
    adhesive: string;
    unit_type?: string;
    rows: Array<{ substrate: string; coverage_sqft: number; labor: number }>;
  }>;
}

export interface AdhesiveTimesTables {
  /** Adhesive names in table order. */
  adhesives: string[];
  /** bySubstrate[adhesive][substrate] = { coverageSqFt, labor } (0/0 rows = not applicable). */
  bySubstrate: Record<string, Record<string, { coverageSqFt: number; labor: number }>>;
}

export function buildAdhesiveTimes(data: RawAdhesiveTimesData): AdhesiveTimesTables {
  const adhesives: string[] = [];
  const bySubstrate: AdhesiveTimesTables["bySubstrate"] = {};
  for (const a of data.adhesives ?? []) {
    adhesives.push(a.adhesive);
    const subs: Record<string, { coverageSqFt: number; labor: number }> = {};
    for (const r of a.rows ?? [])
      subs[r.substrate] = { coverageSqFt: Number(r.coverage_sqft), labor: Number(r.labor) };
    bySubstrate[a.adhesive] = subs;
  }
  return { adhesives, bySubstrate };
}

/**
 * Adhesive underlayment attachment (legacy `RoofSection.UnderlaymentAdhesive` 0x4d470 +
 * `UnderlaymentBaseHours` 0x4c284, docs §18): units = area ÷ coverage (sq ft per unit, by the
 * substrate the layer sits on); labor hours = area × labor ÷ 2500 — the Adhesive Times "Labor"
 * figure is hours per 2,500 sq ft (the IL divides by 2500; the earlier ÷ 1000 over-billed 2.5×).
 * The legacy area basis is AreaField + AreaPerimeter (corner squares excluded) — pass that.
 * Units are NOT rounded here (whole-unit rounding happens once per adhesive across the bid).
 * Zero coverage (not-applicable row) → 0 units/hours.
 */
export function underlaymentAdhesive(i: {
  areaSqFt: number;
  coverageSqFt: number;
  laborPer2500SqFt: number;
}): { units: number; hours: number } {
  if (i.coverageSqFt <= 0) return { units: 0, hours: 0 };
  return {
    units: i.areaSqFt / i.coverageSqFt,
    hours: (i.areaSqFt * i.laborPer2500SqFt) / 2500,
  };
}

/**
 * Labor deck name → the Adhesive Times grid's deck substrate row (legacy
 * `RSAdhesiveCoverage.DeckTypesCoverage / DeckTypesAdhesiveLabor` keyed by DeckType). Retrofit and
 * Purlin are labor-only deck multipliers with no adhesive row (undefined → not derivable).
 */
export const ADHESIVE_SUBSTRATE_BY_LABOR_DECK: Record<string, string> = {
  Wood: "Wood",
  Steel: "Structural Metal",
  Concrete: "Concrete",
  Gypsum: "Gypsum",
  "LWC/Steel": "Lightweight Concrete/Corrugated Metal",
  "LWC/Concrete": "Lightweight Concrete/Concrete",
  "LWC/Other": "Lightweight Concrete/Other",
  Tectum: "Tectum",
};

/** The seeded Adhesives master-detail (pricing_catalog kind "adhesives"), trimmed to what we read. */
export interface AdhesivesScreenData {
  kind: string;
  products?: Array<{
    name: string;
    price?: number | null;
    /**
     * The legacy Manager Adhesives grid: membrane group ("Duro-Last" / "Duro-Tuff" / "Duro-Fleece"
     * = AdhesiveCoverage rows of that roof system; "Insulations" = roof system 0, the coverage
     * `RoofSection.UnderlaymentAdhesive` reads) × substrate (a deck name, an insulation group
     * description, or "Walls") → sq ft per unit. null = not captured (seed value stands).
     */
    coverage?: Array<{ group: string; substrate: string; field_coverage?: number | null }>;
  }>;
}

/** Adhesive product name → price per unit (exact-name join; all 6 Times-table names match). */
export function buildAdhesivePrices(data: AdhesivesScreenData | null): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const p of data?.products ?? [])
    if (p.name && typeof p.price === "number") prices[p.name] = p.price;
  return prices;
}

// ─────────────────────────────────────────────────────────────────────────────
// Exceptional Metals catalog (master-detail screen → flat pickable list)
// ─────────────────────────────────────────────────────────────────────────────

interface MetalRow {
  description?: string | null;
  unit_cost?: number | null;
  labor_per_unit_lf?: number | null;
  labor_rate?: number | null;
  price?: number | null; // two_piece_metals rows use `price`
}

/** The seeded Exceptional Metals master-detail data (pricing_catalog kind: "metals"). */
export interface MetalsScreenData {
  kind: string;
  subscreens?: {
    gutters?: {
      rows?: MetalRow[];
      styles?: string[];
      sizes_by_style?: Record<string, string[]>;
      captured_for?: { style?: string; size?: string };
    };
    downspouts?: {
      sizes?: string[];
      size_grid?: { rows_by_size?: Record<string, MetalRow[]> };
      general_downspout?: { rows?: MetalRow[] };
    };
    pitch_pans?: { rows?: MetalRow[] };
    collection_boxes?: { options?: string[]; rows_by_option?: Record<string, MetalRow[]> };
    two_piece_metals?: { rows?: MetalRow[] };
  };
}

/** One pickable Exceptional Metals line (unit cost + labor/unit at the line's own rate). */
export interface MetalsCatalogItem {
  key: string;
  category: string;
  description: string;
  unitCost: number;
  laborPerUnit: number; // hours per unit / LF
  laborRate: number; // $/hr for this line's labor
}

/**
 * Flatten the Exceptional Metals subscreens (gutters, downspouts by size + general accessories,
 * pitch pans, collection boxes by scupper option, two-piece metals) into a pickable list. Gutter
 * rows are mostly $0 in the source (capture-live gap — real prices pending); they're included since
 * the values are editable in admin. Two-piece rows are price-only (their per-foot labor lives in
 * the accessory_labor "Two Piece Metals" screen — flagged, entered manually for now).
 */
export function buildMetalsCatalog(data: MetalsScreenData | null): MetalsCatalogItem[] {
  const items: MetalsCatalogItem[] = [];
  const num = (v: number | null | undefined): number => (typeof v === "number" ? v : 0);
  const push = (category: string, r: MetalRow) => {
    if (!r.description) return;
    items.push({
      key: `metals::${category}::${r.description}`,
      category,
      description: r.description,
      unitCost: num(r.unit_cost) || num(r.price),
      laborPerUnit: num(r.labor_per_unit_lf),
      laborRate: num(r.labor_rate),
    });
  };
  const s = data?.subscreens;
  if (!s) return items;

  const gutterFor = s.gutters?.captured_for;
  const gutterCat = gutterFor?.style
    ? `Gutters — ${gutterFor.style}${gutterFor.size ? ` (${gutterFor.size})` : ""}`
    : "Gutters";
  for (const r of s.gutters?.rows ?? []) push(gutterCat, r);

  const bySize = s.downspouts?.size_grid?.rows_by_size ?? {};
  for (const [size, rows] of Object.entries(bySize))
    for (const r of rows) push(`Downspouts ${size}`, r);
  for (const r of s.downspouts?.general_downspout?.rows ?? []) push("Downspout accessories", r);

  for (const r of s.pitch_pans?.rows ?? []) push("Pitch Pans", r);

  const byOption = s.collection_boxes?.rows_by_option ?? {};
  for (const [option, rows] of Object.entries(byOption))
    for (const r of rows) push(`Collection Boxes — ${option}`, r);

  // Two-piece compression: the capture lists each size's base row followed by its
  // "Cover" / "Outside Corner" / "Inside Corner" rows. Prefix the sub-rows with the
  // base size so the picker offers distinct base metal + cover metal choices (legacy
  // selects base and cover separately) and catalog keys stay unique.
  let twoPieceBase = "";
  for (const r of s.two_piece_metals?.rows ?? []) {
    const isSub = ["Cover", "Outside Corner", "Inside Corner"].includes(r.description ?? "");
    if (!isSub) twoPieceBase = r.description ?? "";
    push(
      "Two-Piece Metals",
      isSub && twoPieceBase ? { ...r, description: `${twoPieceBase} — ${r.description}` } : r,
    );
  }

  return items;
}

// ─────────────────────────────────────────────────────────────────────────────
// Curb labor (labor_curb setup minutes + labor_curb_deck min/LF × labor_curb_type multiplier)
// ─────────────────────────────────────────────────────────────────────────────

export interface RawCurbDeckRow {
  deck_type: string;
  minutes: number | string;
  /** Per-deck setup override (legacy lookup_CurbTimes.Base is keyed by deck); null = global. */
  setup_minutes?: number | string | null;
}
export interface RawCurbTypeRow {
  curb_type: string;
  multiplier: number | string;
}

export interface CurbLaborTables {
  /** Default setup minutes per curb (labor_curb.setup_minutes) — used when the deck has no override. */
  setupMinutes: number;
  /** Minutes per lineal foot by tear-off-taxonomy deck name. */
  minutesByDeck: Record<string, number>;
  /**
   * Setup minutes by deck (labor_curb_deck.setup_minutes). Legacy `lookup_CurbTimes` carries the
   * base/setup time PER DECK ROW (col 3, read by Curb.BaseHours for the curb's own deck), so a
   * single global value cannot reproduce it — docs §22.19 (Structural Metal 7.5 vs default 8).
   */
  setupMinutesByDeck?: Record<string, number>;
  /** Curb-type multiplier (Open 1.1, Closed 1, Scupper 4, …). */
  multiplierByType: Record<string, number>;
  /** Curb type names in sort order, for the picker. */
  curbTypes: string[];
}

/** Build the curb labor tables. Deck names use the tear-off taxonomy (TEAROFF_DECK_BY_LABOR_DECK). */
export function buildCurbLabor(
  setupMinutes: number | string | null | undefined,
  deckRows: RawCurbDeckRow[],
  typeRows: RawCurbTypeRow[],
): CurbLaborTables {
  const minutesByDeck: Record<string, number> = {};
  const setupMinutesByDeck: Record<string, number> = {};
  for (const d of deckRows) {
    minutesByDeck[d.deck_type] = Number(d.minutes);
    if (d.setup_minutes !== undefined && d.setup_minutes !== null && d.setup_minutes !== "") {
      const v = Number(d.setup_minutes);
      if (Number.isFinite(v)) setupMinutesByDeck[d.deck_type] = v;
    }
  }
  const multiplierByType: Record<string, number> = {};
  const curbTypes: string[] = [];
  for (const t of typeRows) {
    multiplierByType[t.curb_type] = Number(t.multiplier);
    curbTypes.push(t.curb_type);
  }
  return {
    setupMinutes: Number(setupMinutes ?? 0),
    minutesByDeck,
    setupMinutesByDeck,
    multiplierByType,
    curbTypes,
  };
}

/**
 * Curb type labor hours — legacy `Curb.BaseHours` (rva 0x333a4, docs §8.2) type term, IL-exact
 * order: `(perLF × perimeter × qty + base × qty) × styleMultiplier`. The style multiplier wraps
 * the SETUP/base term too (an earlier web transcription applied it to the per-LF term only —
 * corrected 2026-09-10). The seeded tables carry minutes; the legacy lookups are hours, hence
 * the ÷60. ISO / polyethylene / lift labor are added by the caller AFTER this (not multiplied).
 */
export function curbLaborHours(i: {
  quantity: number;
  setupMinutes: number;
  minutesPerLF: number;
  typeMultiplier: number;
  perimeterFt: number;
}): number {
  const minutes = i.minutesPerLF * i.perimeterFt * i.quantity + i.setupMinutes * i.quantity;
  return (minutes / 60) * i.typeMultiplier;
}

// ─────────────────────────────────────────────────────────────────────────────
// Labor templates (per-category % adjustments; 0 = use default = 100)
// ─────────────────────────────────────────────────────────────────────────────

export interface RawLaborTemplate {
  id: string;
  name: string;
  sort?: number;
  is_default?: boolean | null;
}
export interface RawLaborTemplateAdjustment {
  template_id: string;
  area: string;
  value: number | string;
  sort?: number;
}

export interface LaborTemplates {
  /** Template names in sort order. */
  names: string[];
  /**
   * byName[template][area] = the stored PERCENT ADJUSTMENT (legacy Template fields, written
   * straight into each item's AdjustLabor by frmHome.updateTemplate: 0 = no change, 10 = +10%,
   * -10 = 10% less). NOT 100-based.
   */
  byName: Record<string, Record<string, number>>;
  /** The template new estimates start on (legacy Estimate ctor: oRefTemplates default). */
  defaultName?: string;
}

export function buildLaborTemplates(
  templates: RawLaborTemplate[],
  adjustments: RawLaborTemplateAdjustment[],
): LaborTemplates {
  const names: string[] = [];
  const byId: Record<string, string> = {};
  const byName: LaborTemplates["byName"] = {};
  let defaultName: string | undefined;
  for (const tpl of [...templates].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) {
    names.push(tpl.name);
    byId[tpl.id] = tpl.name;
    byName[tpl.name] = {};
    if (tpl.is_default && defaultName === undefined) defaultName = tpl.name;
  }
  for (const a of adjustments) {
    const name = byId[a.template_id];
    if (name) byName[name]![a.area] = Number(a.value);
  }
  return {
    names,
    byName,
    ...((defaultName ?? names[0]) !== undefined ? { defaultName: defaultName ?? names[0]! } : {}),
  };
}

/**
 * Template multiplier for one area: the stored value is a percent ADJUSTMENT (legacy writes it
 * into AdjustLabor, where ManHours = Base × (1 + AdjustLabor/100)) → 1 + value/100; missing = ×1.
 */
export function laborTemplateFactor(
  areas: Record<string, number> | undefined,
  area: string,
): number {
  const v = areas?.[area];
  return v === undefined || !Number.isFinite(v) ? 1 : 1 + v / 100;
}

// ─────────────────────────────────────────────────────────────────────────────
// Whole-catalog assembly (pure) — used by the Supabase server fn
// ─────────────────────────────────────────────────────────────────────────────

/** The standard Roof Deck Labor deck-type column order; a deck's index in it is its id. */
export const STANDARD_DECK_ORDER = [
  "Wood",
  "Steel",
  "Retrofit",
  "Concrete",
  "Gypsum",
  "LWC/Steel",
  "LWC/Concrete",
  "LWC/Other",
  "Tectum",
  "Purlin",
] as const;

export interface RawCompanySettings {
  hours_per_man_day?: number | null;
  master_elite?: boolean | null;
  sales_tax_rate?: number | null;
  only_tax_material?: boolean | null;
  shipping_method?: string | null;
  shipping_percent?: number | null;
}

/** Seeded Tearoff Times (rdl_labor_tables id "tearoff_times"): types × deck grid, Hours/100SqFt. */
export interface TearOffTimesData {
  deck_columns: string[];
  rows: Array<{ tearoff_type: string; by_deck: Record<string, number> }>;
}

export interface TearOffTables {
  deckColumns: string[];
  tearoffTypes: string[];
  /** Per-sqft labor: lookup[tearoffDeckName][tearoffType] = grid Hours/100SqFt ÷ 100. */
  lookup: Record<string, Record<string, number>>;
}

/** Map a labor deck-type name to the Tearoff Times table's deck column name (different taxonomy). */
export const TEAROFF_DECK_BY_LABOR_DECK: Record<string, string> = {
  Wood: "Wood",
  Steel: "Structural Metal",
  Retrofit: "Metal Retrofit",
  Concrete: "Concrete",
  Gypsum: "Gypsum",
  "LWC/Steel": "LWC over Steel",
  "LWC/Concrete": "LWC over Concrete",
  "LWC/Other": "LWC over Other",
  Tectum: "Tectum",
  Purlin: "Purlin Fastened",
};

/**
 * Build the per-sqft tear-off labor lookup. The seeded grid is entered as Hours/100SqFt, and the
 * engine multiplies raw area with no ÷100, so we divide by 100 here (scale flagged in the checklist
 * for confirmation against a real bid).
 */
export function buildTearOffLookup(data: TearOffTimesData): TearOffTables {
  const lookup: Record<string, Record<string, number>> = {};
  for (const deck of data.deck_columns) lookup[deck] = {};
  for (const row of data.rows) {
    for (const [deck, v] of Object.entries(row.by_deck)) {
      (lookup[deck] ??= {})[row.tearoff_type] = v / 100;
    }
  }
  return {
    deckColumns: data.deck_columns,
    tearoffTypes: data.rows.map((r) => r.tearoff_type),
    lookup,
  };
}

/** A seeded shipping_steps row (numeric columns arrive from Supabase as strings). */
export interface RawShippingStep {
  material_threshold: number | string;
  shipping_cost: number | string;
}

/**
 * Build the stepped freight table from the seeded shipping_steps rows. Thresholds are lower-bound
 * "from" edges (row 0 = Minimum); sorted ascending for the lower-bound lookup in `freightStepped`.
 */
export function buildShippingSteps(rows: RawShippingStep[]): FreightStep[] {
  return rows
    .map((r) => ({ fromThreshold: Number(r.material_threshold), cost: Number(r.shipping_cost) }))
    .sort((a, b) => a.fromThreshold - b.fromThreshold);
}

// ─────────────────────────────────────────────────────────────────────────────
// Setup / inspection band tables (§2.4 / §2.5)
// ─────────────────────────────────────────────────────────────────────────────

/** labor_setup: the Minimum-row hours the base setup time is floored to. */
export interface RawSetup {
  minimum_hours?: number | string | null;
}
/** labor_setup_steps: a setup band (sqft edge × multiplier). Mode-1 (×Ceiling(sqft)) throughout. */
export interface RawSetupStep {
  sqft: number | string;
  multiplier: number | string;
}
/** labor_inspection_steps: a flat-hours inspection band keyed by its lower-bound sqft edge. */
export interface RawInspectionStep {
  sqft: number | string;
  hours: number | string;
}

/**
 * Build the setup band table (§2.4). Seeded steps are all mode-1 multiplier bands
 * (BaseSetup = Ceiling(sqft) × multiplier), floored to labor_setup.minimum_hours.
 */
export function buildSetupTable(setup: RawSetup | null, steps: RawSetupStep[]): SetupBandTable {
  const bands = steps
    .map((s) => ({ upTo: Number(s.sqft), value: Number(s.multiplier), multiply: true }))
    .sort((a, b) => a.upTo - b.upTo);
  return { minimum: Number(setup?.minimum_hours ?? 0), bands };
}

/**
 * Build the inspection band table (§2.5) — flat hours per lower-bound sqft band. The lowest-edge
 * row's hours double as the Minimum (value for sqft below the first band edge).
 */
export function buildInspectionTable(steps: RawInspectionStep[]): InspectionBandTable {
  const bands = steps
    .map((s) => ({ edge: Number(s.sqft), value: Number(s.hours) }))
    .sort((a, b) => a.edge - b.edge);
  return { minimum: bands[0]?.value ?? 0, bands };
}

// ─────────────────────────────────────────────────────────────────────────────
// Membrane / parapet-wall adhesive coverage (legacy AdhesiveCoverage tables, extracted
// verbatim from the shipped bootstrap script — docs/legacy-consumption-rules.md §2.4)
// ─────────────────────────────────────────────────────────────────────────────

export interface RawAdhesiveCoverageRow {
  roof_system_id: number;
  adhesive_id: number;
  coverage_sqft: number | string;
  deck_type_id?: number;
  underlayment_group_id?: number;
}
export interface RawLegacyAdhesiveRow {
  adhesive_id: number;
  long_name: string;
  /** Legacy Adhesive.ShortName (e.g. "durogrip") — the adhered perimeter labor bump key. */
  short_name?: string | null;
  /** Legacy Adhesive.PerimeterSpacing (-1 = none). */
  perim_spacing_in?: number | null;
}

/** A seeded rdl_adhered_sheet_multi row (legacy SSAdheredMulti: sheet × adhesive labor multi). */
export interface RawAdheredSheetMultiRow {
  roof_system_id: number;
  sheet_label: string;
  adhesive_id: number;
  multiplier: number | string;
  custom_multiplier?: number | string | null;
}

/** A seeded rdl_roll_good_width row (legacy RSRollGoodWidth: adhered roll-goods labor multi). */
export interface RawRollGoodWidthRow {
  roof_system_id: number;
  width_in: number;
  multiplier: number | string;
  custom_multiplier?: number | string | null;
}

/** global_DeckType id → our labor-deck name. */
export const LEGACY_DECK_NAME_BY_ID: Record<number, string> = {
  1: "Wood",
  2: "Steel",
  3: "Retrofit",
  4: "Concrete",
  5: "Gypsum",
  6: "LWC/Steel",
  7: "LWC/Concrete",
  8: "LWC/Other",
  9: "Tectum",
  10: "Purlin",
};

export interface MembraneAdhesiveCoverage {
  /** Bare-deck coverage (sq ft/unit) by our deck name — membrane adhered straight to the deck. */
  byDeckName: Record<string, number>;
  /**
   * Coverage when adhering over insulation. The captured tables are UNIFORM across board groups
   * per (system, adhesive) — e.g. Water Based 700 everywhere, Solvent 300 — so a single value is
   * exposed; null when the source rows disagree (then the caller warns instead of guessing,
   * because the board→group mapping itself lives in uncaptured MySQL).
   */
  underlaymentUniform: number | null;
  /** Parapet wall coverage; null when absent or the source rows are ambiguous (RS3 duplicates). */
  wallCoverage: number | null;
  /**
   * Coverage over insulation BY underlayment group id (legacy `UnderlaymentCoverage[groupId]`,
   * keyed by the section's AdheredTo group). Filled from the admin Adhesives grid; the caller
   * prefers the top board's group here and falls back to `underlaymentUniform`.
   */
  byUnderlaymentGroup?: Record<number, number>;
}

export function buildMembraneAdhesives(raw: {
  adhesives: RawLegacyAdhesiveRow[];
  deckRows: RawAdhesiveCoverageRow[];
  underlaymentRows: RawAdhesiveCoverageRow[];
  wallRows: RawAdhesiveCoverageRow[];
}): Record<number, Record<string, MembraneAdhesiveCoverage>> {
  const nameById = new Map(raw.adhesives.map((a) => [a.adhesive_id, a.long_name]));
  const out: Record<number, Record<string, MembraneAdhesiveCoverage>> = {};
  const ensure = (rs: number, name: string): MembraneAdhesiveCoverage =>
    ((out[rs] ??= {})[name] ??= {
      byDeckName: {},
      underlaymentUniform: null,
      wallCoverage: null,
    });

  for (const r of raw.deckRows) {
    const name = nameById.get(r.adhesive_id);
    const deck = LEGACY_DECK_NAME_BY_ID[r.deck_type_id ?? -1];
    const cov = Number(r.coverage_sqft);
    if (name && deck && cov > 0) ensure(r.roof_system_id, name).byDeckName[deck] = cov;
  }

  const uniq = (rows: RawAdhesiveCoverageRow[], positiveOnly: boolean) => {
    const map = new Map<string, Set<number>>();
    for (const r of rows) {
      const name = nameById.get(r.adhesive_id);
      if (!name) continue;
      const cov = Number(r.coverage_sqft);
      if (positiveOnly && cov <= 0) continue; // 0 rows = "needs quote" (tapered/crickets)
      const key = `${r.roof_system_id}|${name}`;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(cov);
    }
    return map;
  };

  for (const [key, vals] of uniq(raw.underlaymentRows, true)) {
    const rs = Number(key.slice(0, key.indexOf("|")));
    const name = key.slice(key.indexOf("|") + 1);
    ensure(rs, name).underlaymentUniform = vals.size === 1 ? [...vals][0]! : null;
  }
  for (const [key, vals] of uniq(raw.wallRows, false)) {
    const rs = Number(key.slice(0, key.indexOf("|")));
    const name = key.slice(key.indexOf("|") + 1);
    const only = vals.size === 1 ? [...vals][0]! : null;
    ensure(rs, name).wallCoverage = only !== null && only > 0 ? only : null;
  }
  return out;
}

/** Adhesives-grid deck substrate name → our labor deck name (inverse of ADHESIVE_SUBSTRATE_BY_LABOR_DECK). */
const LABOR_DECK_BY_ADHESIVE_SUBSTRATE: Record<string, string> = Object.fromEntries(
  Object.entries(ADHESIVE_SUBSTRATE_BY_LABOR_DECK).map(([deck, sub]) => [sub, deck]),
);

/**
 * Wire the admin Adhesives screen's coverage grid into the engine tables — the legacy Manager's
 * Adhesives screen edits the very `AdhesiveCoverage` rows `RoofSystem.LookupCoverageRate` reads
 * (docs §22.9). The captured screen WINS over the installer-seeded tables cell by cell; a null
 * (uncaptured) cell leaves the seed value. Groups: a membrane family name → that roof system's
 * membrane / wall coverage; "Insulations" → roof system 0 = the Adhesive Times coverage the
 * underlayment layers use (labor there is untouched). 0 = "needs quote" (tapered / crickets).
 */
export function applyAdhesivesScreenCoverage(i: {
  screen: AdhesivesScreenData | null | undefined;
  membraneAdhesives: Record<number, Record<string, MembraneAdhesiveCoverage>>;
  adhesiveTimes: AdhesiveTimesTables | undefined;
  /** Underlayment group description → id (for the board-group substrates). */
  groupIdByName: Record<string, number>;
}): {
  membraneAdhesives: Record<number, Record<string, MembraneAdhesiveCoverage>>;
  adhesiveTimes: AdhesiveTimesTables | undefined;
  applied: number;
} {
  const membrane: Record<number, Record<string, MembraneAdhesiveCoverage>> = {};
  for (const [rs, byName] of Object.entries(i.membraneAdhesives)) {
    membrane[Number(rs)] = Object.fromEntries(
      Object.entries(byName).map(([n, c]) => [
        n,
        {
          ...c,
          byDeckName: { ...c.byDeckName },
          ...(c.byUnderlaymentGroup ? { byUnderlaymentGroup: { ...c.byUnderlaymentGroup } } : {}),
        },
      ]),
    );
  }
  const times: AdhesiveTimesTables | undefined = i.adhesiveTimes
    ? {
        adhesives: [...i.adhesiveTimes.adhesives],
        bySubstrate: Object.fromEntries(
          Object.entries(i.adhesiveTimes.bySubstrate).map(([a, subs]) => [
            a,
            Object.fromEntries(Object.entries(subs).map(([k, v]) => [k, { ...v }])),
          ]),
        ),
      }
    : undefined;
  let applied = 0;
  const ensure = (rs: number, name: string): MembraneAdhesiveCoverage =>
    ((membrane[rs] ??= {})[name] ??= {
      byDeckName: {},
      underlaymentUniform: null,
      wallCoverage: null,
    });
  for (const product of i.screen?.products ?? []) {
    for (const row of product.coverage ?? []) {
      if (typeof row.field_coverage !== "number") continue;
      const cov = row.field_coverage;
      const group = row.group.trim();
      const substrate = row.substrate.trim();
      if (group === "Insulations") {
        if (!times) continue;
        const subs = (times.bySubstrate[product.name] ??= {});
        const cell = subs[substrate];
        if (cell) cell.coverageSqFt = cov;
        else subs[substrate] = { coverageSqFt: cov, labor: 0 };
        if (!times.adhesives.includes(product.name)) times.adhesives.push(product.name);
        applied++;
        continue;
      }
      const rs = LEGACY_RS_ID_BY_NAME[group];
      if (rs === undefined) continue;
      const entry = ensure(rs, product.name);
      if (substrate === "Walls") {
        entry.wallCoverage = cov > 0 ? cov : null;
        applied++;
        continue;
      }
      const deck = LABOR_DECK_BY_ADHESIVE_SUBSTRATE[substrate];
      if (deck) {
        if (cov > 0) entry.byDeckName[deck] = cov;
        else delete entry.byDeckName[deck];
        applied++;
        continue;
      }
      const gid = i.groupIdByName[substrate];
      if (gid !== undefined) {
        (entry.byUnderlaymentGroup ??= {})[gid] = cov;
        applied++;
      }
    }
  }
  // Recompute the uniform insulation coverage from the positive per-group cells (legacy tables
  // are uniform per (system, adhesive); a disagreement → null, the caller then needs the group).
  for (const byName of Object.values(membrane)) {
    for (const c of Object.values(byName)) {
      if (!c.byUnderlaymentGroup) continue;
      const vals = new Set(Object.values(c.byUnderlaymentGroup).filter((v) => v > 0));
      c.underlaymentUniform =
        vals.size === 1 ? [...vals][0]! : vals.size === 0 ? c.underlaymentUniform : null;
    }
  }
  return { membraneAdhesives: membrane, adhesiveTimes: times, applied };
}

/**
 * A seeded mech_tab_multi row (legacy MechTabMulti, extracted verbatim from the shipped
 * Bid-Advantage bootstrap script): per roof system, tab spacing (inches) → labor multiplier.
 */
export interface RawTabMultiRow {
  roof_system_id: number;
  tab_spacing: number;
  multiplier: number | string;
}

/**
 * Legacy RoofSystemID by our rdl_combos roof-system name (exact-name join on curated admin data;
 * ids per the seeded legacy_roof_system table). Duro-Fleece (5) has no MechTabMulti rows — its
 * combos keep the captured base band.
 */
export const LEGACY_RS_ID_BY_NAME: Record<string, number> = {
  "Duro-Last": 1,
  "Duro-Bond": 2,
  "Duro-Tuff": 3,
  "Duro-Roof": 4,
  "Duro-Fleece": 5,
  // No legacy ids — the web's own systems (docs §22.34 / §22.35).
  "Duro-Tech TPO": 6,
  "Non-DL TPO": 7,
  "EPDM Rubber": 8,
};

/** The two vendor-seeded Duro-Last adhesives — the picker fallback when no coverage data is loaded. */
const DEFAULT_ADHESIVE_OPTIONS = ["Water Based Adhesive", "Solvent Based Adhesive"];

/**
 * The adhesives a roof system may be attached with — legacy `frmHome.LoadAttachmentSystem` /
 * `frmRoofSection` list every adhered system that has an AdhesiveCoverage row for the roof
 * system (`RoofSystem.AcceptableAdhesives` = all coverage rows' AdhesiveIDs); the parapet combo
 * (`frmHome.LoadParapetAttachmentSystem`, `frmParapets`) lists `RoofSystem.WallAdhesives` = the
 * rows whose WallCoverage is neither −1 nor 0. Both read the same table the admin Adhesives grid
 * edits, so adding a wall coverage for an adhesive there adds it to the parapet pickers.
 * Falls back to the two seeded Duro-Last adhesives when no coverage data is loaded.
 */
export function adhesiveOptionsForSystem(
  admin: Pick<EngineAdminData, "membraneAdhesives"> | null | undefined,
  roofSystem: string,
  scope: "roof" | "wall",
): string[] {
  const rsId = LEGACY_RS_ID_BY_NAME[roofSystem];
  const byName = rsId !== undefined ? admin?.membraneAdhesives?.[rsId] : undefined;
  if (!byName) return [...DEFAULT_ADHESIVE_OPTIONS];
  const names = adhesiveNamesWithCoverage(byName, scope);
  return names.length ? names : [...DEFAULT_ADHESIVE_OPTIONS];
}

function adhesiveNamesWithCoverage(
  byName: Record<string, MembraneAdhesiveCoverage>,
  scope: "roof" | "wall",
): string[] {
  return Object.entries(byName)
    .filter(([, cov]) =>
      scope === "wall"
        ? cov.wallCoverage !== null && cov.wallCoverage > 0
        : Object.keys(cov.byDeckName).length > 0 ||
          cov.underlaymentUniform !== null ||
          (cov.byUnderlaymentGroup !== undefined &&
            Object.keys(cov.byUnderlaymentGroup).length > 0) ||
          cov.wallCoverage !== null,
    )
    .map(([name]) => name);
}

/**
 * Legacy `MechanicalSystem.LongName` by RoofSystemID (installer seed): the one mechanical entry
 * each system offers in its "Attached With" combo. Duro-Fleece (5) has no mechanical system.
 */
export const LEGACY_MECH_SYSTEM_LONG_NAME: Record<number, string> = {
  1: "Duro-Last Fasteners",
  2: "Duro-Bond Plates/Fasteners",
  3: "Duro-Tuff Fasteners",
  4: "Duro-Roof Fasteners",
  6: "Duro-Tech TPO Fasteners",
  7: "Non-DL TPO Fasteners/Plates",
  8: "EPDM Fasteners/Plates",
};

export interface AttachedWithOption {
  label: string;
  attachment: "mechanical" | "adhered";
  /** The adhesive LongName for an adhered entry; "" for the mechanical one. */
  adhesiveName: string;
  /** Duro-Bond TPO (Dec 4, 2026; duro-bond-tpo.ts): mechanical, welded to induction plates. */
  duroBondTpo?: true;
}

/**
 * The legacy "Attached With" list (`frmHome.LoadAttachmentSystem` 0x57eec, `frmRoofSection.
 * LoadAttachmentSystem` 0x94348, `frmHome.LoadParapetAttachmentSystem`): the roof system's ONE
 * mechanical system (its LongName), then every `AdheredSystem` whose ShortName has an
 * `RSAdhesiveCoverage` row for that system (wall coverage for parapets, §22.23). Duro-Bond and
 * Duro-Roof have no coverage rows, so they list only their fasteners; Duro-Fleece lists
 * adhesives only. With no adhesive tables in the snapshot at all, the legacy default pair is
 * offered for the systems that carry it (1 / 3 / 5) so an old bid still has a choice.
 */
export function attachedWithOptions(
  admin: Pick<EngineAdminData, "membraneAdhesives"> | null | undefined,
  roofSystem: string,
  scope: "roof" | "wall",
): AttachedWithOption[] {
  const rsId = LEGACY_RS_ID_BY_NAME[roofSystem];
  const out: AttachedWithOption[] = [];
  const mech = rsId !== undefined ? LEGACY_MECH_SYSTEM_LONG_NAME[rsId] : undefined;
  if (mech) out.push({ label: mech, attachment: "mechanical", adhesiveName: "" });
  // Duro-Bond TPO, a roof's choice only (owner, Dec 4, 2026; duro-bond-tpo.ts): walls keep
  // Duro-Tech's own attachments.
  if (roofSystem === DURO_BOND_TPO_SYSTEM && scope === "roof")
    out.push({
      label: DURO_BOND_TPO_LABEL,
      attachment: "mechanical",
      adhesiveName: "",
      duroBondTpo: true,
    });
  const tables = admin?.membraneAdhesives;
  const byName = rsId !== undefined ? tables?.[rsId] : undefined;
  const names = byName
    ? adhesiveNamesWithCoverage(byName, scope)
    : tables === undefined && (rsId === 1 || rsId === 3 || rsId === 5)
      ? [...DEFAULT_ADHESIVE_OPTIONS]
      : [];
  for (const name of names) out.push({ label: name, attachment: "adhered", adhesiveName: name });
  if (out.length === 0) {
    out.push({ label: "Mechanically Fastened", attachment: "mechanical", adhesiveName: "" });
  }
  return out;
}

/** The combo text for a (attachment, adhesive) pair — the saved adhesive even when unlisted. */
export function attachedWithLabel(
  options: AttachedWithOption[],
  attachment: "mechanical" | "adhered",
  adhesiveName: string,
  duroBondTpo = false,
): string {
  if (attachment === "mechanical") {
    if (duroBondTpo) {
      const bond = options.find((o) => o.duroBondTpo);
      if (bond) return bond.label;
    }
    return (
      options.find((o) => o.attachment === "mechanical" && !o.duroBondTpo)?.label ??
      "Mechanically Fastened"
    );
  }
  return adhesiveName || options.find((o) => o.attachment === "adhered")?.label || "Adhered";
}

export interface RawAdminData {
  membraneScreen: MembraneScreen | null;
  combos: Array<{ roof_system: string; attachment: string; data: LaborCombo }>;
  settings: RawCompanySettings | null;
  tearOffTimes?: TearOffTimesData | null;
  underlaymentScreen?: MembraneScreen | null;
  shippingSteps?: RawShippingStep[] | null;
  setup?: RawSetup | null;
  setupSteps?: RawSetupStep[] | null;
  inspectionSteps?: RawInspectionStep[] | null;
  parapetRows?: RawParapetRow[] | null;
  curbSetupMinutes?: number | string | null;
  curbDeckRows?: RawCurbDeckRow[] | null;
  curbTypeRows?: RawCurbTypeRow[] | null;
  underlaymentLayout?: RawUnderlaymentLayoutData | null;
  adhesiveTimes?: RawAdhesiveTimesData | null;
  adhesivesScreen?: AdhesivesScreenData | null;
  laborTemplateRows?: RawLaborTemplate[] | null;
  laborTemplateAdjustments?: RawLaborTemplateAdjustment[] | null;
  /** Legacy mech_tab_multi rows; when present, mechanical combos get their FULL tab-band set. */
  tabMultiRows?: RawTabMultiRow[] | null;
  /** Legacy mech_sheet_tab_spacing rows (selectable tab pitches per roof system). */
  sheetTabRows?: Array<{ roof_system_id: number; spacing: number }> | null;
  /** Legacy adhesive-coverage tables (membrane/wall adhesive units for adhered systems). */
  legacyAdhesiveRows?: RawLegacyAdhesiveRow[] | null;
  /** Legacy RSRollGoodWidth rows (adhered roll-goods width → labor multiplier, by system). */
  rollGoodWidthRows?: RawRollGoodWidthRow[] | null;
  /** Legacy SSAdheredMulti rows (adhered sheet-size labor multiplier by system × sheet × adhesive). */
  adheredSheetMultiRows?: RawAdheredSheetMultiRow[] | null;
  adhesiveCoverageDeck?: RawAdhesiveCoverageRow[] | null;
  adhesiveCoverageUnderlayment?: RawAdhesiveCoverageRow[] | null;
  adhesiveWallCoverage?: RawAdhesiveCoverageRow[] | null;
  /** Screens holding the engine's auto-priced NDL rate rows (buildNdlAutoRates). */
  nonDlSheetMetalScreen?: MembraneScreen | null;
  nonDlBlockingScreen?: MembraneScreen | null;
  nonDlMasonryScreen?: MembraneScreen | null;
  membraneAccsScreen?: MembraneScreen | null;
  /** Legacy underlayment parent groups + board→group mapping (Select Insulation Type panel). */
  underlaymentGroupRows?: RawUnderlaymentGroupRow[] | null;
  underlaymentBoardGroupRows?: RawUnderlaymentBoardGroupRow[] | null;
  /** Accessory pricing screens (duro_last:*) + accessory_labor rows for the §12 calculated tab. */
  accessoryCatalogRows?: Array<{ id: string; category: string; data: MembraneScreen }> | null;
  accessoryLaborRows?: Array<{ id: string; category: string; data: MembraneScreen }> | null;
  /** Every non_dl pricing screen (the §14 Non-Duro-Last Items collections). */
  nonDlScreens?: Array<{ id: string; category: string; data: MembraneScreen }> | null;
}

export interface EngineSettings {
  hoursPerDay: number;
  masterEliteCont: boolean;
  salesTax: number;
  taxMaterialOnly: boolean;
  shippingMode: string;
  shippingPercent: number;
}

export interface EngineAdminData {
  deckOrder: string[];
  priceMatrix: PriceMatrix;
  /** Labor tables keyed by `${roof_system}|${attachment}` (e.g. "Duro-Last|mechanical"). */
  labor: Record<string, LaborTables>;
  settings: EngineSettings;
  /** Tear-off labor lookup (absent if the Tearoff Times table wasn't fetched). */
  tearOff?: TearOffTables;
  /** Underlayment $/sqft by board name (absent if the Underlayment screen wasn't fetched). */
  underlaymentPrices?: Record<string, number>;
  /** Stepped freight table (absent if shipping_steps wasn't fetched); used in stepped mode. */
  shippingSteps?: FreightStep[];
  /** Setup-time band table (absent if labor_setup wasn't fetched). */
  setupTable?: SetupBandTable;
  /** Inspection-time band table (absent if labor_inspection_steps wasn't fetched). */
  inspectionTable?: InspectionBandTable;
  /** Parapet labor matrix (absent if labor_parapet wasn't fetched). */
  parapetLabor?: ParapetLaborTables;
  /** Curb labor tables (absent if the labor_curb tables weren't fetched). */
  curbLabor?: CurbLaborTables;
  /** Underlayment Layout & Mechanical labor tables (absent if not fetched). */
  underlaymentLabor?: UnderlaymentLaborTables;
  /** Adhesive Times (coverage + labor per substrate per adhesive; absent if not fetched). */
  adhesiveTimes?: AdhesiveTimesTables;
  /** Adhesive product name → price per unit (absent if the Adhesives screen wasn't fetched). */
  adhesivePrices?: Record<string, number>;
  /** Membrane/wall adhesive coverage by legacy roof-system id → adhesive name (§2.4). */
  membraneAdhesives?: Record<number, Record<string, MembraneAdhesiveCoverage>>;
  /** Per-category labor templates (absent if labor_templates wasn't fetched). */
  laborTemplates?: LaborTemplates;
  /** Selectable tab pitches by legacy roof-system id (mech_sheet_tab_spacing; absent if unfetched). */
  sheetTabSpacings?: Record<number, number[]>;
  /** Duro-Bond / Duro-Tuff / Duro-Fleece flat membrane prices (family → variant → $/sqft). */
  familyMembranePrices?: Record<string, Record<string, number>>;
  /** Flat families by colour column (family → variant → colour → $/sqft); TPO prices per colour. */
  familyMembranePricesByColor?: Record<string, Record<string, Record<string, number>>>;
  /** Auto-priced NDL rate rows (counterflash / parapet blocking / masonry / ARP — §8.3/§8.4). */
  autoRates?: NdlAutoRates;
  /** Legacy Underlayment parent-type structure (Select Insulation Type tiles → options). */
  underlaymentGroups?: UnderlaymentGroupsData;
  /** §12 Accessories calculated-screen ref data (absent on older frozen snapshots). */
  accessories?: AccessoryRefData;
  /** §13 EXCEPTIONAL Metals ref data (gutters/downspouts/pitch pans/collection boxes). */
  metals?: MetalsRefData;
  /** §14 Non-Duro-Last Items ref data (the nine legacy NDL collections). */
  nonDl?: NonDlRefData;
  /**
   * Adhered roll-goods labor multiplier by legacy roof-system id → roll width (in) (legacy
   * `RoofSystem.RollGoodWidthAdhesiveMulti(FieldLap)`, table RSRollGoodWidth; docs §20.1).
   */
  rollGoodWidthMulti?: Record<number, Record<number, number>>;
  /**
   * Adhered sheet-size labor multiplier by legacy roof-system id → sheet label → adhesive long
   * name (legacy SSAdheredMulti via SheetSize.SmartSheetMulti's per-adhesive table; docs §21).
   */
  adheredSheetMulti?: Record<number, Record<string, Record<string, number>>>;
  /**
   * Legacy adhesive flags by long name: `AdheredPerimLaborRate` bumps the perimeter/corner rate
   * ×1.2 only for ShortName "durogrip" with PerimeterSpacing ≠ -1 (docs §20.1).
   */
  adhesiveFlags?: Record<string, { shortName: string; perimSpacingIn: number }>;
}

/** Assemble the engine's admin inputs from the raw fetched rows (pure; no I/O). */
export function assembleEngineAdminData(raw: RawAdminData): EngineAdminData {
  const deckOrder = [...STANDARD_DECK_ORDER];
  const priceMatrix = raw.membraneScreen ? buildPriceMatrix(raw.membraneScreen) : {};
  const familyMembranePrices = raw.membraneScreen
    ? buildFamilyMembranePrices(raw.membraneScreen)
    : {};
  const familyMembranePricesByColor = raw.membraneScreen
    ? buildFamilyMembranePricesByColor(raw.membraneScreen)
    : {};

  // Full tab-band sets per legacy roof-system id (mech_tab_multi). The screenshot-captured combos
  // carry only the SELECTED tab row (e.g. Duro-Last 28 → 1.5125); the legacy table also defines
  // the other selectable pitches (60/64 → 1.0, 120 → 0.8, …). Legacy MechTabMulti belongs to the
  // mechanical system, so only mechanical-attachment combos are expanded; adhered combos (and
  // systems with no rows) keep the captured base band. bandLookup on the full set returns the
  // exact row for every legal Field Tab Spacing value, matching CustomTabSpacingMultiplier's
  // exact-key dictionary get.
  const sheetTabSpacings: Record<number, number[]> = {};
  for (const r of raw.sheetTabRows ?? []) {
    (sheetTabSpacings[r.roof_system_id] ??= []).push(r.spacing);
  }

  const tabBandsByRs = new Map<number, Band[]>();
  for (const r of raw.tabMultiRows ?? []) {
    const bands = tabBandsByRs.get(r.roof_system_id) ?? [];
    bands.push({ key: r.tab_spacing, value: Number(r.multiplier) });
    tabBandsByRs.set(r.roof_system_id, bands);
  }

  const labor: Record<string, LaborTables> = {};
  for (const c of raw.combos) {
    const tables = buildLaborTables(c.data, deckOrder);
    if (c.attachment === "mechanical") {
      const bands = tabBandsByRs.get(LEGACY_RS_ID_BY_NAME[c.roof_system] ?? -1);
      if (bands && bands.length > 0) tables.tabBands = bands;
    }
    labor[`${c.roof_system}|${c.attachment}`] = tables;
  }

  const s = raw.settings;
  const settings: EngineSettings = {
    hoursPerDay: s?.hours_per_man_day ?? 9,
    masterEliteCont: s?.master_elite ?? true,
    salesTax: s?.sales_tax_rate ?? 0,
    taxMaterialOnly: s?.only_tax_material ?? false,
    shippingMode: s?.shipping_method ?? "stepped",
    shippingPercent: s?.shipping_percent ?? 0,
  };

  const tearOff = raw.tearOffTimes ? buildTearOffLookup(raw.tearOffTimes) : undefined;
  const underlaymentPrices = raw.underlaymentScreen
    ? buildUnderlaymentPrices(raw.underlaymentScreen)
    : undefined;
  const shippingSteps = raw.shippingSteps ? buildShippingSteps(raw.shippingSteps) : undefined;
  const setupTable = raw.setupSteps
    ? buildSetupTable(raw.setup ?? null, raw.setupSteps)
    : undefined;
  const inspectionTable = raw.inspectionSteps
    ? buildInspectionTable(raw.inspectionSteps)
    : undefined;
  const parapetLabor = raw.parapetRows?.length ? buildParapetLabor(raw.parapetRows) : undefined;
  const curbLabor = raw.curbDeckRows?.length
    ? buildCurbLabor(raw.curbSetupMinutes, raw.curbDeckRows, raw.curbTypeRows ?? [])
    : undefined;
  const underlaymentLabor = raw.underlaymentLayout
    ? buildUnderlaymentLabor(raw.underlaymentLayout)
    : undefined;
  const adhesiveTimes = raw.adhesiveTimes ? buildAdhesiveTimes(raw.adhesiveTimes) : undefined;
  const adhesivePrices = raw.adhesivesScreen ? buildAdhesivePrices(raw.adhesivesScreen) : undefined;
  const membraneAdhesives = raw.legacyAdhesiveRows?.length
    ? buildMembraneAdhesives({
        adhesives: raw.legacyAdhesiveRows,
        deckRows: raw.adhesiveCoverageDeck ?? [],
        underlaymentRows: raw.adhesiveCoverageUnderlayment ?? [],
        wallRows: raw.adhesiveWallCoverage ?? [],
      })
    : undefined;
  const laborTemplates = raw.laborTemplateRows?.length
    ? buildLaborTemplates(raw.laborTemplateRows, raw.laborTemplateAdjustments ?? [])
    : undefined;
  const rollGoodWidthMulti: Record<number, Record<number, number>> = {};
  for (const r of raw.rollGoodWidthRows ?? []) {
    const custom = Number(r.custom_multiplier ?? 0);
    const v = custom > 0 ? custom : Number(r.multiplier);
    if (Number.isFinite(v)) (rollGoodWidthMulti[r.roof_system_id] ??= {})[r.width_in] = v;
  }
  const adhesiveNameById: Record<number, string> = {};
  for (const a of raw.legacyAdhesiveRows ?? []) adhesiveNameById[a.adhesive_id] = a.long_name;
  const adheredSheetMulti: Record<number, Record<string, Record<string, number>>> = {};
  for (const r of raw.adheredSheetMultiRows ?? []) {
    const name = adhesiveNameById[r.adhesive_id];
    if (!name) continue;
    const custom = Number(r.custom_multiplier ?? 0);
    const v = custom > 0 ? custom : Number(r.multiplier);
    if (!Number.isFinite(v)) continue;
    ((adheredSheetMulti[r.roof_system_id] ??= {})[r.sheet_label.trim()] ??= {})[name] = v;
  }
  const adhesiveFlags: Record<string, { shortName: string; perimSpacingIn: number }> = {};
  for (const a of raw.legacyAdhesiveRows ?? []) {
    if (a.short_name)
      adhesiveFlags[a.long_name] = {
        shortName: a.short_name,
        perimSpacingIn: Number(a.perim_spacing_in ?? -1),
      };
  }
  const underlaymentGroups = raw.underlaymentBoardGroupRows?.length
    ? buildUnderlaymentGroups(raw.underlaymentGroupRows ?? [], raw.underlaymentBoardGroupRows)
    : undefined;
  // Admin Adhesives grid → coverage tables (docs §22.9). The screen's cells win over the seed.
  const groupIdByName: Record<string, number> = {};
  for (const [gid, name] of Object.entries(underlaymentGroups?.adhesiveGroupNameById ?? {}))
    groupIdByName[name] = Number(gid);
  const wired = applyAdhesivesScreenCoverage({
    screen: raw.adhesivesScreen,
    membraneAdhesives: membraneAdhesives ?? {},
    adhesiveTimes,
    groupIdByName,
  });
  const membraneAdhesivesWired =
    membraneAdhesives || wired.applied > 0 ? wired.membraneAdhesives : undefined;
  const adhesiveTimesWired = wired.adhesiveTimes;
  const autoRates = buildNdlAutoRates({
    sheetMetalScreen: raw.nonDlSheetMetalScreen ?? null,
    blockingScreen: raw.nonDlBlockingScreen ?? null,
    masonryScreen: raw.nonDlMasonryScreen ?? null,
    membraneAccsScreen: raw.membraneAccsScreen ?? null,
  });
  const accessories = raw.accessoryCatalogRows?.length
    ? buildAccessoryRefData(raw.accessoryCatalogRows, raw.accessoryLaborRows ?? [])
    : undefined;
  const metalsScreenRow = raw.accessoryCatalogRows?.find(
    (r) => r.id === "duro_last:exceptional_metals",
  );
  const metals = metalsScreenRow
    ? buildMetalsRefData(metalsScreenRow.data as unknown as MetalsScreenData)
    : undefined;
  const nonDl = raw.nonDlScreens?.length ? buildNonDlRefData(raw.nonDlScreens) : undefined;

  return {
    deckOrder,
    priceMatrix,
    labor,
    settings,
    ...(tearOff ? { tearOff } : {}),
    ...(underlaymentPrices ? { underlaymentPrices } : {}),
    ...(shippingSteps ? { shippingSteps } : {}),
    ...(setupTable ? { setupTable } : {}),
    ...(inspectionTable ? { inspectionTable } : {}),
    ...(parapetLabor ? { parapetLabor } : {}),
    ...(curbLabor ? { curbLabor } : {}),
    ...(underlaymentLabor ? { underlaymentLabor } : {}),
    ...(adhesiveTimesWired ? { adhesiveTimes: adhesiveTimesWired } : {}),
    ...(adhesivePrices ? { adhesivePrices } : {}),
    ...(membraneAdhesivesWired ? { membraneAdhesives: membraneAdhesivesWired } : {}),
    ...(laborTemplates ? { laborTemplates } : {}),
    ...(raw.sheetTabRows?.length ? { sheetTabSpacings } : {}),
    ...(Object.keys(familyMembranePrices).length ? { familyMembranePrices } : {}),
    ...(Object.keys(familyMembranePricesByColor).length ? { familyMembranePricesByColor } : {}),
    ...(Object.keys(autoRates).length ? { autoRates } : {}),
    ...(underlaymentGroups ? { underlaymentGroups } : {}),
    ...(accessories ? { accessories } : {}),
    ...(metals ? { metals } : {}),
    ...(nonDl ? { nonDl } : {}),
    ...(Object.keys(rollGoodWidthMulti).length ? { rollGoodWidthMulti } : {}),
    ...(Object.keys(adheredSheetMulti).length ? { adheredSheetMulti } : {}),
    ...(Object.keys(adhesiveFlags).length ? { adhesiveFlags } : {}),
  };
}

/**
 * The substrate an adhered underlayment layer sits on, the way the legacy IL derives it
 * (`UnderlaymentBaseHours` / `UnderlaymentAdhesive`, docs §18): the layer below's AdhesiveGroup
 * (→ the Adhesive Times row of that name) or, for the bottom layer, the deck type. `source`
 * says which; `undefined` substrate = not derivable (unknown board group / labor-only deck) —
 * callers fall back to the layer's stored substrate.
 */
export function deriveAdhesiveSubstrate(
  admin: Pick<EngineAdminData, "underlaymentGroups">,
  deckType: string,
  layers: ReadonlyArray<{ board: string }>,
  layerIndex: number,
): { substrate: string | undefined; source: "deck" | "layer" } {
  if (layerIndex <= 0) {
    return { substrate: ADHESIVE_SUBSTRATE_BY_LABOR_DECK[deckType], source: "deck" };
  }
  const lower = layers[layerIndex - 1];
  const gid = lower ? admin.underlaymentGroups?.adhesiveGroupIdByBoard?.[lower.board] : undefined;
  const name =
    gid !== undefined ? admin.underlaymentGroups?.adhesiveGroupNameById?.[gid] : undefined;
  return { substrate: name, source: "layer" };
}
