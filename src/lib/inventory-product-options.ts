/**
 * The products the Inventory dialog's search offers (owner, Dec 4, 2026: "i had tyler mitchell try
 * to either add or take inventory out, he selected a type of material then a pop up happened and
 * the material he selected was not selected and he had to search it again. this was on his
 * phone").
 *
 * The cause: the list was built only from the pricing catalog (listPriceTargets), which a
 * technician is not allowed to read (assertPricingRead; prices stay office-only). For Tyler the
 * list held only service materials with no catalog twin, so the material he tapped on a stock
 * card opened the dialog with nothing chosen and the search could not find it. The same happened
 * to anyone whose phone opened the dialog before the catalog arrived.
 *
 * Now every stock row is an option too (stock rows carry no prices), merged with the catalog's
 * options where the person may read them: the catalog's entry wins for a cell both have. Pure.
 */
import { priceColLabel, type StockRow } from "@/lib/inventory.functions";
import type { TargetRef } from "@/lib/item-number-targets";
import type { PieceDef } from "@/lib/stock-units";

/** Every product the search box offers, flattened. */
export interface ProductOption {
  ref: TargetRef;
  key: string;
  name: string;
  variant: string; // colour / size, "" for single-price products
  category: string;
  itemNos: string[];
  /** The stock unit and pieces per pack, so "on hand" reads "2 boxes" / "10 cartridges". */
  unit: string;
  piece: PieceDef | null;
}

export const cellKey = (c: { screen_id: string; row_label: string; price_col: string }) =>
  `${c.screen_id}|${c.row_label}|${c.price_col}`;

/** One option per stocked cell (any location), named as the stock list names it. */
export function stockProductOptions(stock: readonly StockRow[]): ProductOption[] {
  const out = new Map<string, ProductOption>();
  for (const r of stock) {
    const key = cellKey(r);
    if (out.has(key)) continue;
    out.set(key, {
      ref: { screen_id: r.screen_id, row_label: r.row_label, price_col: r.price_col },
      key,
      name: r.label?.trim() || r.row_label,
      variant: priceColLabel(r.price_col) === "—" ? "" : r.price_col,
      category: r.category,
      itemNos: r.item_nos ?? [],
      unit: r.unit,
      piece: r.piece,
    });
  }
  return [...out.values()];
}

/** The catalog's options, then every stocked cell the catalog did not list. */
export function mergeProductOptions(
  catalog: readonly ProductOption[],
  fromStock: readonly ProductOption[],
): ProductOption[] {
  const seen = new Set(catalog.map((o) => o.key));
  return [...catalog, ...fromStock.filter((o) => !seen.has(o.key))];
}

/**
 * Whether the chosen product stays when the place changes (Dec 4, 2026: the Inventory dialog now
 * lists every place every time). Putting in: always, anything can go anywhere. Taking: only when
 * the new place has some of it.
 */
export function locationKeepsProduct(
  taking: boolean,
  ref: TargetRef | null,
  locationId: string,
  stock: readonly StockRow[],
): boolean {
  if (!ref) return false;
  if (!taking) return true;
  const key = cellKey(ref);
  return stock.some((r) => r.location_id === locationId && cellKey(r) === key && r.on_hand > 0);
}
