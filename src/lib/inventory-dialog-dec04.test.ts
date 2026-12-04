/**
 * The Inventory dialog (owner, Dec 4, 2026): the material a technician picked "was not selected and
 * he had to search it again"; "when you click put in inventory shop is auto selected all the
 * options should be available"; "on take from inventory changing what is it for deletes the
 * amount of material entered previously"; and the buttons are "Take from inventory/vehicle" and
 * "Put in inventory/vehicle".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  locationKeepsProduct,
  mergeProductOptions,
  stockProductOptions,
  type ProductOption,
} from "./inventory-product-options";
import type { StockRow } from "./inventory.functions";

const row = (over: Partial<StockRow>): StockRow => ({
  location_id: "truck-1",
  screen_id: "accessories",
  category: "Sealants",
  row_label: "Pourable Sealer",
  price_col: "Price",
  unit: "each",
  on_hand: 4,
  last_at: null,
  item_nos: ["1234"],
  piece: null,
  label: null,
  ...over,
});
const page = readFileSync("src/components/inventory-page.tsx", "utf8");

describe("Tyler's bug: the material he tapped was not chosen", () => {
  it("every stocked cell is an option, once, named as the stock list names it", () => {
    const opts = stockProductOptions([
      row({}),
      row({ location_id: "shop" }),
      row({ row_label: "ISO 2in", label: "2in ISO board", price_col: "4x8" }),
    ]);
    expect(opts.map((o) => [o.key, o.name, o.variant, o.itemNos])).toEqual([
      ["accessories|Pourable Sealer|Price", "Pourable Sealer", "", ["1234"]],
      ["accessories|ISO 2in|4x8", "2in ISO board", "4x8", ["1234"]],
    ]);
  });
  it("a technician, who may not read the priced catalog, still finds and keeps what is stocked", () => {
    // The catalog is empty for a technician (listPriceTargets refuses them).
    const opts = mergeProductOptions([], stockProductOptions([row({})]));
    expect(opts.map((o) => o.key)).toEqual(["accessories|Pourable Sealer|Price"]);
  });
  it("the catalog's entry wins for a cell both have; stock adds only what the catalog lacks", () => {
    const catalog: ProductOption[] = [
      {
        ref: { screen_id: "accessories", row_label: "Pourable Sealer", price_col: "Price" },
        key: "accessories|Pourable Sealer|Price",
        name: "Pourable Sealer (catalog)",
        variant: "",
        category: "Sealants",
        itemNos: [],
        unit: "each",
        piece: null,
      },
    ];
    const out = mergeProductOptions(
      catalog,
      stockProductOptions([row({}), row({ row_label: "Caulk" })]),
    );
    expect(out.map((o) => o.name)).toEqual(["Pourable Sealer (catalog)", "Caulk"]);
  });
  it("the page builds its list from both, and asks for the priced catalog only when allowed", () => {
    expect(page).toContain(
      "() => mergeProductOptions(productOptions(targets, itemNumbers), stockProductOptions(stock)),",
    );
    expect(page).toContain(
      'const readsPricing = canAccess(profile, "pricing") || canAccess(profile, "estimate");',
    );
    expect(page.match(/enabled: readsPricing,/g)).toHaveLength(2);
  });
});

describe("Put in: every place is offered", () => {
  it("the place list always shows every place, the chosen one marked, never a lone chip", () => {
    const picker = page.slice(
      page.indexOf("function LocationPicker"),
      page.indexOf("function PurposeList") > 0
        ? page.indexOf("function PurposeList")
        : page.indexOf("function LocationPicker") + 3000,
    );
    expect(picker).not.toContain('onClick={() => props.onChange("")}');
    expect(picker).toContain("aria-pressed={on}");
  });
  it("changing the place keeps the material when the new place can take it", () => {
    const ref = { screen_id: "accessories", row_label: "Pourable Sealer", price_col: "Price" };
    const stock = [row({ location_id: "truck-1" })];
    expect(locationKeepsProduct(false, ref, "shop", stock)).toBe(true);
    expect(locationKeepsProduct(true, ref, "truck-1", stock)).toBe(true);
    expect(locationKeepsProduct(true, ref, "shop", stock)).toBe(false);
    expect(locationKeepsProduct(true, null, "truck-1", stock)).toBe(false);
  });
});

describe("Take: changing what it is for keeps the amount", () => {
  it("no purpose choice clears the amount; a new place or product, and Save, still do", () => {
    const purposes = page.slice(
      page.indexOf("The shop (takes it off the shop's list)"),
      page.indexOf("Coming back off"),
    );
    expect(purposes).not.toContain("clearAmount()");
    expect(page).toContain('() => setPurpose({ kind: "shop" }),');
    expect(page).toContain('() => setPurpose({ kind: "vehicle", id: v.id }),');
  });
});

describe("the buttons' names", () => {
  it("say inventory/vehicle on the page, the rows and the dialog", () => {
    expect(page).toContain("Take from inventory/vehicle");
    expect(page).toContain("Put in inventory/vehicle");
    expect(page).not.toMatch(/"Take from inventory"|"Put in inventory"/);
  });
});
