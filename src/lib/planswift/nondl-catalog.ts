/**
 * A PlanSwift row that is headed for a Non-DL line, and the office's own Non-DL catalog (pure).
 *
 * Owner, Dec 2, 2026: "when we did a planswift import the flat coping cap was added as a custom
 * item rather than associating it with the proper inventory item." The sheet's row was named
 * exactly as a row of the catalog's Sheet Metals list, and the import still made a custom line
 * with no price beside it. Now a row whose name IS a catalog row puts its quantity on that row,
 * so the bid prices and labors it from the catalog; every other row is a custom line as before.
 *
 * The rule, in one place for the seed (to-seed.ts) and for the review screen's "Reads as":
 *   - Only the three targets that make a Non-DL line are looked up: Coping and Metals line
 *     (Sheet Metals), Non-DL line (Contractor Applications). The row's target is never changed
 *     here, so the person's own pick and the remembered mapping (mapping-memory.ts) still decide
 *     where a row goes: a row they sent anywhere else is not looked up at all.
 *   - The names must be the same once cleaned (`cleanCatalogName`): upper and lower case, extra
 *     spaces, plain punctuation and one plural "s" at the end do not count. Nothing looser:
 *     "Coping" is not "Flat Coping Cap".
 *   - Two catalog rows that clean to the same words: neither is picked (never a guess).
 *   - The row's own list first. A name found only in the OTHER of the two lists is put on the
 *     row where it is: both lists bill the same way (material, and labor at the row's own
 *     rate), and a catalog row's quantity is kept under its own list whatever the target was.
 *     No other Non-DL list is searched: Services and Sub-Contractors bill another way, and the
 *     blocking lists count by themselves.
 *   - A catalog row the bid fills by itself (Curb Counter Flashing, from the curbs) is not
 *     added to: the sheet's feet on top of the bid's own count would be counted twice.
 *   - The catalog has no unit column. Only when a row's own name says one ("… per FT",
 *     "… Sq Ft", "… each") is the sheet's unit held against it.
 */
import { nonDlCalcQuantities, type NonDlGeometry, type NonDlRefData } from "@/lib/engine/nondl";
import { describeTarget, type ClassifiedRow, type PlanSwiftTarget } from "./classify";
import type { PlanSwiftRow, PlanSwiftUnitKind } from "./parse";

/** The two Non-DL lists a PlanSwift row can land in. */
export type NonDlImportGroup = "sheetMetal" | "customApps";

/** Which list each of the three "Non-DL line" targets is headed for. */
export const NONDL_GROUP_FOR_TARGET: Partial<Record<PlanSwiftTarget, NonDlImportGroup>> = {
  coping: "sheetMetal",
  metals: "sheetMetal",
  nondl: "customApps",
};

/** The lists as the review screen already names them ("a Sheet Metals line"). */
export const NONDL_GROUP_WORDS: Record<NonDlImportGroup, string> = {
  sheetMetal: "Sheet Metals",
  customApps: "Contractor Applications",
};

const OTHER_GROUP: Record<NonDlImportGroup, NonDlImportGroup> = {
  sheetMetal: "customApps",
  customApps: "sheetMetal",
};

/**
 * A name as it is compared: lower case, words and numbers only, one space between them, and no
 * plural "s" on the last word. A size keeps what makes it a size: the point or slash inside a
 * number (`1/2`, `2.5`) and the inch or foot mark right after one (`6"` is not `6'`).
 */
export function cleanCatalogName(name: string): string {
  const t = name
    .toLowerCase()
    .replace(/[“”″]/g, '"')
    .replace(/[‘’′`]/g, "'")
    .replace(/''/g, '"')
    .replace(/½/g, " 1/2")
    .replace(/¼/g, " 1/4")
    .replace(/¾/g, " 3/4")
    .replace(/×/g, "x")
    .replace(/&/g, " and ");
  const words = t.match(/\p{N}+(?:[./]\p{N}+)*["']?|\p{L}+/gu) ?? [];
  const last = words[words.length - 1];
  if (last && /^\p{L}{4,}$/u.test(last) && last.endsWith("s") && !last.endsWith("ss"))
    words[words.length - 1] = last.slice(0, -1);
  return words.join(" ");
}

/** The unit a catalog row's own name says it is priced by; null when it says none. */
export function catalogRowUnit(description: string): Exclude<PlanSwiftUnitKind, "other"> | null {
  const d = description.toLowerCase();
  if (/\b(?:sq\.?\s*f(?:ee)?t|sqft|square\s*f(?:oo|ee)t)\b/.test(d)) return "sqft";
  if (/\bper\s*(?:lin(?:eal|ear)?\.?\s*)?(?:ft|foot)\b|\blin(?:eal|ear)?\.?\s*ft\b|\blf\b/.test(d))
    return "ft";
  if (/\b(?:per\s*)?each\b|\bper\s*ea\b|\(\s*ea\s*\)/.test(d)) return "ea";
  return null;
}

/** Every auto quantity switched on, to ask the engine which catalog rows it fills by itself. */
const EVERY_AUTO_QTY: NonDlGeometry = {
  sections: [{ blockingLinealFt: 1, underlaymentThicknessIn: 4 }],
  parapetBlockingLinealFt: 1,
  curbCounterflashFt: 1,
  capstoneRemoveLf: 2,
  capstoneReplaceLf: 2,
  disposalUnits: 1,
  polyethyleneSqFt: 1,
  curbIsoSqFt: 1,
};

const UNIT_WORDS: Record<Exclude<PlanSwiftUnitKind, "other">, string> = {
  ft: "by the foot",
  sqft: "by the square foot",
  ea: "by the piece",
};

export type NonDlCatalogMatch =
  /** The quantity goes on this catalog row. `otherList`: found in the other of the two lists. */
  | { kind: "row"; group: NonDlImportGroup; description: string; otherList: boolean }
  /** A custom line, as before. `note`: why a row of that name was not used, for the estimator. */
  | { kind: "custom"; group: NonDlImportGroup; note?: string };

const qtyWords = (r: Pick<PlanSwiftRow, "qty" | "units" | "unitKind">) => {
  const unit = r.unitKind === "sqft" ? "sq ft" : r.unitKind === "ft" ? "ft" : r.units || "";
  const n = r.qty.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return `${n} ${unit}`.trim();
};
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Where a row headed for a Non-DL line goes: a catalog row, or a custom line. `target` is the
 * row's final target (the person's pick, the memory or the importer's guess); any target that
 * does not make a Non-DL line returns null. With no catalog loaded every row is a custom line.
 */
export function matchNonDlCatalog(
  row: Pick<PlanSwiftRow, "name" | "qty" | "units" | "unitKind">,
  target: PlanSwiftTarget,
  catalog: NonDlRefData | undefined,
): NonDlCatalogMatch | null {
  const group = NONDL_GROUP_FOR_TARGET[target];
  if (!group) return null;
  const custom = (note?: string): NonDlCatalogMatch => ({
    kind: "custom",
    group,
    ...(note ? { note } : {}),
  });
  if (!catalog) return custom();
  const want = cleanCatalogName(row.name);
  if (!want || !(row.qty > 0)) return custom();
  const name = tidy(row.name);
  const sameIn = (g: NonDlImportGroup) =>
    (catalog.rows[g] ?? []).filter((r) => cleanCatalogName(r.description) === want);

  const own = sameIn(group);
  const other = own.length ? [] : sameIn(OTHER_GROUP[group]);
  const found = own.length ? own : other;
  const at: NonDlImportGroup = own.length ? group : OTHER_GROUP[group];
  if (found.length === 0) return custom();
  if (found.length > 1)
    return custom(
      `${name}: the catalog has ${found.length} ${NONDL_GROUP_WORDS[at]} rows that read the same (${found
        .map((r) => `"${r.description}"`)
        .join(
          ", ",
        )}), so it is a line with no price. Type its quantity on the right row on the Non-DL screen.`,
    );
  const hit = found[0]!;
  // A row the bid counts by itself: the sheet's quantity on top would be counted twice.
  const rows = catalog.rows[at] ?? [];
  const auto = nonDlCalcQuantities(catalog, EVERY_AUTO_QTY)[at] ?? [];
  if ((auto[rows.indexOf(hit)] ?? 0) > 0)
    return custom(
      `${name}: the bid already counts the catalog's "${hit.description}" row by itself, so the sheet's ${qtyWords(row)} was not added to it. It is a line with no price: take it off on the Non-DL screen if the bid's own count covers it.`,
    );
  const unit = catalogRowUnit(hit.description);
  if (unit && row.unitKind !== unit)
    return custom(
      `${name}: the sheet has ${qtyWords(row)} and the catalog's "${hit.description}" row is priced ${UNIT_WORDS[unit]}, so it is a line with no price. Type the right quantity on the catalog's row on the Non-DL screen.`,
    );
  return { kind: "row", group: at, description: hit.description, otherList: at !== group };
}

/**
 * What the row becomes, in the review screen's and the import record's words. A row tied to the
 * catalog says so: "Flat Coping Cap 39.02 ft (the catalog's Sheet Metals row)" against
 * "coping 39.02 ft (a Sheet Metals line)" for a custom line. Every other target reads as before.
 */
export function describePlacement(
  c: ClassifiedRow,
  target: PlanSwiftTarget,
  catalog: NonDlRefData | undefined,
): string {
  const m = matchNonDlCatalog(c.row, target, catalog);
  if (m?.kind === "row")
    return `${m.description} ${qtyWords(c.row)} (the catalog's ${NONDL_GROUP_WORDS[m.group]} row)`;
  return describeTarget(c, target);
}

/** The note the import leaves for a quantity it put on a catalog row (after adding up). */
export function catalogRowNote(group: NonDlImportGroup, description: string, qty: string): string {
  return `${description}: ${qty} is on the catalog's ${NONDL_GROUP_WORDS[group]} row, with the catalog's price and labor. Check it on the Non-DL screen.`;
}
