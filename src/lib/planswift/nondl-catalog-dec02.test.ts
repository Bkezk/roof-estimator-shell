/**
 * A PlanSwift row named as a row of the Non-DL catalog goes on that catalog row (owner, Dec 2,
 * 2026: "when we did a planswift import the flat coping cap was added as a custom item rather
 * than associating it with the proper inventory item.").
 *
 * Three parts: the rule and its words (nondl-catalog.ts), the seed and the new bid built from
 * it (to-seed.ts), priced by the engine's own Non-DL arithmetic, and a reading of the two
 * screens' source for the catalog being handed in. Before this the import made a custom line
 * for every such row, so each test of a row on the catalog fails on the code before, and the
 * rule file did not exist.
 *
 * Every name, quantity, price and rate below is made up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import type { BidSectionInput, CurbInput, ParapetInput } from "@/lib/engine/bid-builder";
import { defaultEdges } from "@/lib/engine/edges";
import {
  computeNonDl,
  normalizeNonDlState,
  type NonDlGeometry,
  type NonDlRefData,
  type NonDlRefRow,
} from "@/lib/engine/nondl";
import { emptyCustomer, type SavedBidState } from "@/lib/proposal-bid";
import { classifyRows, describeTarget, type PlanSwiftTarget } from "./classify";
import { applyMappingMemory } from "./mapping-memory";
import {
  catalogRowUnit,
  cleanCatalogName,
  describePlacement,
  matchNonDlCatalog,
} from "./nondl-catalog";
import type { PlanSwiftRow } from "./parse";
import {
  planSwiftSeed,
  savedFromPlanSwiftSeed,
  type PlanSwiftChoice,
  type PlanSwiftImportInfo,
} from "./to-seed";

const row = (sheetRow: number, name: string, qty: number, units: "SQ FT" | "FT" | "EA") =>
  ({
    sheetRow,
    name,
    description: "",
    qty,
    units,
    unitKind: units === "SQ FT" ? "sqft" : units === "FT" ? "ft" : "ea",
    linearTotal: null,
    wallHeight: null,
    wallArea: null,
  }) satisfies PlanSwiftRow;

/** Catalog rows as the pricing data hands them over: the RefID is the row's place in its list. */
const refRows = (...descriptions: string[]): NonDlRefRow[] =>
  descriptions.map((description, i) => ({
    description,
    unitCost: 3 + i,
    laborPerUnit: 0.5,
    laborRate: 40,
    refId: i + 1,
  }));

/** A made-up office catalog. The first Sheet Metals row is the one the bid fills from the curbs. */
const CATALOG: NonDlRefData = {
  rows: {
    sheetMetal: refRows(
      "Curb Counter Flashing",
      "Flat Coping Cap",
      "Snap Coping Cap",
      "Wall Trim per FT",
      '6" Edge Strip & Cleat',
    ),
    customApps: refRows("Roof Ladder", "Drip Edge", "Snow Rail"),
  },
};

const SHEET = { sheetName: "Sheet1", hasLinearTotal: true, warnings: [] };

/** The import as the review screen runs it: each row on the importer's own guess unless picked. */
function seedOf(
  rows: PlanSwiftRow[],
  opts: {
    catalog?: NonDlRefData | undefined;
    picks?: Record<number, PlanSwiftTarget>;
    memory?: Record<string, PlanSwiftTarget>;
  } = {},
) {
  const classified = applyMappingMemory(classifyRows(rows), opts.memory ?? {});
  const choices: PlanSwiftChoice[] = classified.map((c) => ({
    row: c,
    target: opts.picks?.[c.row.sheetRow] ?? c.target,
  }));
  const seed = planSwiftSeed(SHEET, choices, {
    fileName: "made-up.xlsx",
    ...(opts.catalog ? { nonDlCatalog: opts.catalog } : {}),
  });
  return { seed, choices };
}

const customNames = (seed: ReturnType<typeof seedOf>["seed"], g: "sheetMetal" | "customApps") =>
  (seed.nonDlCustom[g] ?? []).map((l) => [l.description, l.qty]);

describe("cleanCatalogName: what counts as the same name", () => {
  it("case, extra spaces, plain punctuation and one plural s at the end do not count", () => {
    const want = "flat coping cap";
    for (const n of [
      "Flat Coping Cap",
      "FLAT COPING CAP",
      "  flat   coping  cap ",
      "Flat-Coping_Cap.",
      "Flat Coping Cap:",
      "(Flat Coping Cap)",
      "Flat Coping Caps",
      "flat, coping caps",
    ])
      expect(cleanCatalogName(n), n).toBe(want);
  });

  it("nothing looser than that: fewer or more words are another name", () => {
    expect(cleanCatalogName("Coping")).not.toBe(cleanCatalogName("Flat Coping Cap"));
    expect(cleanCatalogName("Coping Cap")).not.toBe(cleanCatalogName("Flat Coping Cap"));
    expect(cleanCatalogName("Flat Coping Cap 24 ga")).not.toBe(cleanCatalogName("Flat Coping Cap"));
    // Only ONE s, only at the end, and never off a word that ends in ss.
    expect(cleanCatalogName("Caps Flat")).toBe("caps flat");
    expect(cleanCatalogName("Brass")).toBe("brass");
    expect(cleanCatalogName("Gas")).toBe("gas");
  });

  it("a size keeps what makes it a size", () => {
    expect(cleanCatalogName('6" Edge Strip')).not.toBe(cleanCatalogName("6' Edge Strip"));
    expect(cleanCatalogName('1/2" Board')).not.toBe(cleanCatalogName('12" Board'));
    expect(cleanCatalogName('2.5" Board')).not.toBe(cleanCatalogName('25" Board'));
    // The same size written another way is the same size.
    expect(cleanCatalogName("6'' Edge Strip & Cleat")).toBe(
      cleanCatalogName('6" edge strip and cleat'),
    );
    expect(cleanCatalogName("½” Board")).toBe(cleanCatalogName('1/2" board'));
    expect(cleanCatalogName("Hub 8x8x14")).toBe(cleanCatalogName("hub 8 X 8 × 14"));
  });
});

describe("catalogRowUnit: only a unit the row's own name says", () => {
  it("reads per foot, square foot and each; says nothing when the name says nothing", () => {
    expect(catalogRowUnit("Wall Trim per FT")).toBe("ft");
    expect(catalogRowUnit("Step Trim per foot")).toBe("ft");
    expect(catalogRowUnit("Deck Board Sq Ft")).toBe("sqft");
    expect(catalogRowUnit("Corner Post (each)")).toBe("ea");
    expect(catalogRowUnit("Flat Coping Cap")).toBeNull();
    expect(catalogRowUnit("Shingle ( Per Bundle )")).toBeNull();
  });
});

describe("a sheet row named as a catalog row goes on that catalog row", () => {
  it("the owner's case: no custom line, the quantity on the catalog's row, and it says so", () => {
    const { seed } = seedOf([row(2, "Flat Coping Cap", 41.5, "FT")], { catalog: CATALOG });
    expect(seed.nonDlRows).toEqual({ sheetMetal: { "Flat Coping Cap": 41.5 } });
    expect(seed.nonDlCustom).toEqual({});
    // The record the bid keeps, and the review screen's "Reads as".
    expect(seed.importInfo.mapping[0]).toMatchObject({
      target: "coping",
      detail: "Coping: Flat Coping Cap 41.5 ft (the catalog's Sheet Metals row)",
    });
    expect(seed.warnings).toContain(
      "Flat Coping Cap: 41.5 ft is on the catalog's Sheet Metals row, with the catalog's price and labor. Check it on the Non-DL screen.",
    );
    // Nothing was added with no price, so the "enter their cost" notice is not said.
    expect(seed.warnings.join(" ")).not.toMatch(/no price/);
    expect(seed.summary).toContain("1 Non-DL catalog row");
    expect(seed.summary).not.toMatch(/Non-DL line/);
    expect(seed.unmapped).toEqual([]);
  });

  it("a plural, another case and other spacing are still that row, spelled as the catalog does", () => {
    for (const name of ["Flat Coping Caps", "FLAT COPING CAP", " flat  coping-cap "]) {
      const { seed } = seedOf([row(2, name, 12.25, "FT")], { catalog: CATALOG });
      expect(seed.nonDlRows, name).toEqual({ sheetMetal: { "Flat Coping Cap": 12.25 } });
      expect(seed.nonDlCustom, name).toEqual({});
      expect(seed.importInfo.mapping[0]!.detail, name).toBe(
        "Coping: Flat Coping Cap 12.25 ft (the catalog's Sheet Metals row)",
      );
    }
  });

  it("no row of that name: a custom line with no price, exactly as before", () => {
    const rows = [row(2, "Coping", 30, "FT"), row(3, "Round Coping Cap", 8, "FT")];
    const withCatalog = seedOf(rows, { catalog: CATALOG }).seed;
    const without = seedOf(rows).seed;
    expect(customNames(withCatalog, "sheetMetal")).toEqual([
      ["Coping", 30],
      ["Round Coping Cap", 8],
    ]);
    expect(withCatalog.nonDlRows).toBeUndefined();
    expect(withCatalog.importInfo.mapping.map((m) => m.detail)).toEqual([
      "Coping: coping 30 ft (a Sheet Metals line)",
      "Coping: coping 8 ft (a Sheet Metals line)",
    ]);
    // The whole seed is the one the import made before the catalog reached it.
    expect({ ...withCatalog, importInfo: { ...withCatalog.importInfo, importedAt: "" } }).toEqual({
      ...without,
      importInfo: { ...without.importInfo, importedAt: "" },
    });
  });

  it("two sheet rows of one name add up on the row; a third of another name stays its own", () => {
    const { seed } = seedOf(
      [
        row(2, "Flat Coping Cap", 41.5, "FT"),
        row(3, "flat coping caps", 10.25, "FT"),
        row(4, "Snap Coping Cap", 7, "FT"),
        row(5, "Coping at dock", 5, "FT"),
      ],
      { catalog: CATALOG },
    );
    expect(seed.nonDlRows).toEqual({
      sheetMetal: { "Flat Coping Cap": 51.75, "Snap Coping Cap": 7 },
    });
    expect(customNames(seed, "sheetMetal")).toEqual([["Coping at dock", 5]]);
    expect(seed.warnings).toContain(
      "Flat Coping Cap: 51.75 ft is on the catalog's Sheet Metals row, with the catalog's price and labor. Check it on the Non-DL screen.",
    );
    expect(seed.summary).toContain("1 Non-DL line; 2 Non-DL catalog rows");
  });

  it("two catalog rows that read the same: neither is picked, a custom line, and it says why", () => {
    const twice: NonDlRefData = {
      rows: { sheetMetal: refRows("Flat Coping Cap", "flat coping caps", "Snap Coping Cap") },
    };
    const { seed } = seedOf([row(2, "Flat Coping Cap", 41.5, "FT")], { catalog: twice });
    expect(seed.nonDlRows).toBeUndefined();
    expect(customNames(seed, "sheetMetal")).toEqual([["Flat Coping Cap", 41.5]]);
    expect(seed.importInfo.mapping[0]!.detail).toBe("Coping: coping 41.5 ft (a Sheet Metals line)");
    expect(seed.warnings).toContain(
      'Flat Coping Cap: the catalog has 2 Sheet Metals rows that read the same ("Flat Coping Cap", "flat coping caps"), so it is a line with no price. Type its quantity on the right row on the Non-DL screen.',
    );
    // The row beside them is still found.
    expect(seedOf([row(2, "Snap Coping Cap", 3, "FT")], { catalog: twice }).seed.nonDlRows).toEqual(
      { sheetMetal: { "Snap Coping Cap": 3 } },
    );
  });

  it("with no catalog loaded the import is the one it was", () => {
    const { seed, choices } = seedOf([
      row(2, "Flat Coping Cap", 41.5, "FT"),
      row(3, "Drip Edge", 120, "FT"),
    ]);
    expect(seed.nonDlRows).toBeUndefined();
    expect(customNames(seed, "sheetMetal")).toEqual([
      ["Flat Coping Cap", 41.5],
      ["Drip Edge", 120],
    ]);
    expect(seed.importInfo.mapping.map((m) => m.detail)).toEqual([
      "Coping: coping 41.5 ft (a Sheet Metals line)",
      "Metals line: Drip edge 120 ft (a Sheet Metals line)",
    ]);
    expect(seed.summary).toContain("2 Non-DL lines");
    expect(seed.warnings).toEqual([
      "No row is a roof section — the bid starts with no sections.",
      "Non-DL lines were added with the sheet's quantity and no price — enter their cost and labor on the Non-DL screen.",
    ]);
    // And the review screen's words, with nothing to look a name up in.
    expect(describePlacement(choices[0]!.row, "coping", undefined)).toBe(
      describeTarget(choices[0]!.row, "coping"),
    );
  });
});

describe("the other of the two Non-DL lists", () => {
  it("a name found only in the other list is put on the row where it is", () => {
    // The importer reads "Drip Edge" as sheet metal; this catalog keeps it under Contractor
    // Applications.
    const a = seedOf([row(2, "Drip Edge", 120, "FT")], { catalog: CATALOG }).seed;
    expect(a.nonDlRows).toEqual({ customApps: { "Drip Edge": 120 } });
    expect(a.nonDlCustom).toEqual({});
    expect(a.importInfo.mapping[0]).toMatchObject({
      target: "metals",
      detail: "Metals line: Drip Edge 120 ft (the catalog's Contractor Applications row)",
    });
    // The other way round: the estimator sends a row to "Non-DL line", the catalog has it
    // under Sheet Metals.
    const b = seedOf([row(2, "Snap Coping Cap", 7, "FT")], {
      catalog: CATALOG,
      picks: { 2: "nondl" },
    }).seed;
    expect(b.nonDlRows).toEqual({ sheetMetal: { "Snap Coping Cap": 7 } });
    expect(b.nonDlCustom).toEqual({});
    expect(b.importInfo.mapping[0]).toMatchObject({
      target: "nondl",
      detail: "Non-DL line: Snap Coping Cap 7 ft (the catalog's Sheet Metals row)",
    });
  });

  it("the row's own list comes first when both have the name", () => {
    const both: NonDlRefData = {
      rows: {
        sheetMetal: refRows("Curb Counter Flashing", "Drip Edge"),
        customApps: refRows("Drip Edge"),
      },
    };
    expect(matchNonDlCatalog(row(2, "Drip Edge", 5, "FT"), "metals", both)).toEqual({
      kind: "row",
      group: "sheetMetal",
      description: "Drip Edge",
      otherList: false,
    });
    expect(matchNonDlCatalog(row(2, "Drip Edge", 5, "FT"), "nondl", both)).toEqual({
      kind: "row",
      group: "customApps",
      description: "Drip Edge",
      otherList: false,
    });
  });

  it("no other Non-DL list is searched, and no other target is looked up", () => {
    const elsewhere: NonDlRefData = {
      rows: { masonry: refRows("Flat Coping Cap"), services: refRows("Flat Coping Cap") },
    };
    expect(matchNonDlCatalog(row(2, "Flat Coping Cap", 5, "FT"), "coping", elsewhere)).toEqual({
      kind: "custom",
      group: "sheetMetal",
    });
    for (const t of ["parapet", "gutter", "skip", "unmatched", "accessory"] as const)
      expect(matchNonDlCatalog(row(2, "Flat Coping Cap", 5, "FT"), t, CATALOG), t).toBeNull();
  });
});

describe("the estimator's own choice and the remembered mapping still decide", () => {
  const sheet = [row(2, "Flat Coping Cap", 41.5, "FT")];

  it("a name remembered as something else is not pulled onto the catalog", () => {
    const skipped = seedOf(sheet, { catalog: CATALOG, memory: { "flat coping cap": "skip" } }).seed;
    expect(skipped.nonDlRows).toBeUndefined();
    expect(skipped.nonDlCustom).toEqual({});
    expect(skipped.importInfo.mapping[0]).toMatchObject({
      target: "skip",
      detail: "Skip: left out of the bid",
    });

    const parapet = seedOf(sheet, {
      catalog: CATALOG,
      memory: { "flat coping cap": "parapet" },
    }).seed;
    expect(parapet.nonDlRows).toBeUndefined();
    expect(parapet.nonDlCustom).toEqual({});
    expect(parapet.parapets.map((p) => p.lengthFt)).toEqual([41.5]);
    expect(parapet.importInfo.mapping[0]!.target).toBe("parapet");
  });

  it("a row the estimator sets to Place by hand on the review screen stays there", () => {
    const { seed } = seedOf(sheet, { catalog: CATALOG, picks: { 2: "unmatched" } });
    expect(seed.nonDlRows).toBeUndefined();
    expect(seed.nonDlCustom).toEqual({});
    expect(seed.unmapped.map((u) => u.label)).toEqual(["Flat Coping Cap: 41.5 ft"]);
  });

  it("a name remembered as a Non-DL line is still looked up, in its own list first", () => {
    const { seed } = seedOf(sheet, { catalog: CATALOG, memory: { "flat coping cap": "metals" } });
    expect(seed.nonDlRows).toEqual({ sheetMetal: { "Flat Coping Cap": 41.5 } });
    expect(seed.importInfo.mapping[0]!.detail).toBe(
      "Metals line: Flat Coping Cap 41.5 ft (the catalog's Sheet Metals row)",
    );
  });
});

describe("a quantity that does not belong on the row is not put on it", () => {
  it("a unit the row's own name rules out: a custom line, and the import says so", () => {
    const { seed } = seedOf([row(2, "Wall Trim per FT", 14, "EA")], {
      catalog: CATALOG,
      picks: { 2: "metals" },
    });
    expect(seed.nonDlRows).toBeUndefined();
    expect(customNames(seed, "sheetMetal")).toEqual([["Wall Trim per FT", 14]]);
    expect(seed.warnings).toContain(
      "Wall Trim per FT: the sheet has 14 EA and the catalog's \"Wall Trim per FT\" row is priced by the foot, so it is a line with no price. Type the right quantity on the catalog's row on the Non-DL screen.",
    );
    // The same row measured in feet goes on it.
    expect(
      seedOf([row(2, "Wall Trim per FT", 14, "FT")], { catalog: CATALOG, picks: { 2: "metals" } })
        .seed.nonDlRows,
    ).toEqual({ sheetMetal: { "Wall Trim per FT": 14 } });
  });

  it("a row the bid counts by itself is not added to (it would be counted twice)", () => {
    const { seed } = seedOf([row(2, "Curb Counter Flashing", 88, "FT")], { catalog: CATALOG });
    expect(seed.nonDlRows).toBeUndefined();
    expect(customNames(seed, "sheetMetal")).toEqual([["Curb Counter Flashing", 88]]);
    expect(seed.warnings).toContain(
      "Curb Counter Flashing: the bid already counts the catalog's \"Curb Counter Flashing\" row by itself, so the sheet's 88 ft was not added to it. It is a line with no price: take it off on the Non-DL screen if the bid's own count covers it.",
    );
  });

  it("a row with no quantity is left as it was", () => {
    expect(matchNonDlCatalog(row(2, "Flat Coping Cap", 0, "FT"), "coping", CATALOG)).toEqual({
      kind: "custom",
      group: "sheetMetal",
    });
  });
});

describe("the new bid: the quantity is the catalog row's own, priced by the catalog", () => {
  const newSection = (d: Partial<BidSectionInput> = {}): BidSectionInput => ({
    id: "s1",
    name: "Section",
    length: 0,
    width: 0,
    thickness: 40,
    color: "White",
    deckType: "Wood",
    fieldLap: 60,
    fastenerOc: 18,
    perimLengthFt: 0,
    cornerLengthFt: 0,
    enhancementWidthFt: 3,
    perimFastenerOc: 12,
    cornerFastenerOc: 6,
    underlaymentBoard: "",
    layers: [],
    sheetSizeLabel: "1500 sf",
    tearOff: false,
    tearOffType: "",
    toThicknessInches: 0,
    pullTest: 350,
    designTable: 60,
    edges: defaultEdges(0, 0),
    perimCorners: [false, false, false, false],
    isQuickBid: true,
    complexity: 2,
    ...d,
  });
  const newParapet = (d: Partial<ParapetInput> = {}): ParapetInput => ({
    id: "p1",
    name: "Parapet",
    lengthFt: 1,
    heightBand: "",
    deckType: "Wood",
    predrill: false,
    canted: false,
    skirtInches: 6,
    cantInches: 0,
    verticalInches: 0,
    wallTopInches: 0,
    dropInches: 0,
    girthInches: 6,
    wallType: 4,
    pieces: 1,
    ...d,
  });
  const newCurb = (d: Partial<CurbInput> = {}): CurbInput => ({
    id: "c1",
    name: "Curb",
    quantity: 1,
    widthIn: 1,
    lengthIn: 1,
    curbType: "Open",
    deckType: "Wood",
    styleId: 1,
    dimCIn: 12,
    dimDIn: 6,
    ...d,
  });
  const make = { newSection, newParapet, newCurb };
  const blank: SavedBidState & { sectionDefaults: NonNullable<SavedBidState["sectionDefaults"]> } =
    {
      roofSystem: "Duro-Last",
      attachment: "mechanical",
      membraneAdhesiveName: "Water Based Adhesive",
      sections: [],
      accessories: [],
      nonDlLines: [],
      metals: [],
      parapets: [],
      curbs: [],
      customer: emptyCustomer(),
      markupMode: 2,
      markup: 35,
      laborRate: 52,
      commission: 0,
      taxExempt: true,
      sectionDefaults: {
        deckType: "Wood",
        thickness: 40,
        color: "White",
        sheetSizeLabel: "1500 sf",
        designTable: 60,
      },
      parapetDefaults: { wallType: 4 },
    };
  const NO_AUTO: NonDlGeometry = {
    sections: [],
    parapetBlockingLinealFt: 0,
    curbCounterflashFt: 0,
    capstoneRemoveLf: 0,
    capstoneReplaceLf: 0,
    disposalUnits: 0,
    polyethyleneSqFt: 0,
    curbIsoSqFt: 0,
  };
  const sheet = [
    row(2, "Flat Coping Cap", 41.5, "FT"),
    row(3, "Flat Coping Caps", 10.25, "FT"),
    row(4, "Coping at dock", 5, "FT"),
  ];

  it("lands under the row's description, in the shape the Non-DL screen and the engine read", () => {
    const { seed } = seedOf(sheet, { catalog: CATALOG });
    const bid = savedFromPlanSwiftSeed(blank, seed, make, CATALOG);
    expect(bid.nonDlCalc!.rows).toEqual({ sheetMetal: { "Flat Coping Cap": { extra: 51.75 } } });
    expect(bid.nonDlCalc!.custom!.sheetMetal!.map((l) => l.description)).toEqual([
      "Coping at dock",
    ]);
    expect(bid.importInfo).toBe(seed.importInfo);

    const priced = computeNonDl({
      state: normalizeNonDlState(bid.nonDlCalc),
      ref: CATALOG,
      geometry: NO_AUTO,
      crewRate: 52,
    });
    const line = priced.lines.find((l) => l.item === "Flat Coping Cap")!;
    // The second Sheet Metals row of the made-up catalog: 4 a foot, half an hour a foot at 40.
    expect(line).toMatchObject({
      group: "sheetMetal",
      isCustom: false,
      qty: 51.75,
      unitCost: 4,
      materialCost: 207,
      laborRate: 40,
      hours: 25.875,
      laborCost: 1035,
    });
    // The custom line beside it has the sheet's quantity and no price, as before.
    expect(priced.lines.find((l) => l.item === "Coping at dock")).toMatchObject({
      isCustom: true,
      qty: 5,
      materialCost: 0,
    });
  });

  it("adds to a quantity the bid already has on that row and keeps its typed figures", () => {
    const { seed } = seedOf(sheet, { catalog: CATALOG });
    const bid = savedFromPlanSwiftSeed(
      {
        ...blank,
        nonDlCalc: {
          rows: {
            sheetMetal: { "Flat Coping Cap": { extra: 8, unitCost: 9 } },
            masonry: { "Made-up Row": { extra: 2 } },
          },
          custom: {},
        },
      },
      seed,
      make,
      CATALOG,
    );
    expect(bid.nonDlCalc!.rows).toEqual({
      sheetMetal: { "Flat Coping Cap": { extra: 59.75, unitCost: 9 } },
      masonry: { "Made-up Row": { extra: 2 } },
    });
  });

  it("a row the bid's catalog no longer has is a custom line with a note, never lost", () => {
    const { seed } = seedOf(sheet, { catalog: CATALOG });
    const renamed: NonDlRefData = { rows: { sheetMetal: refRows("Flat Coping Cap 24 ga") } };
    const bid = savedFromPlanSwiftSeed(blank, seed, make, renamed);
    expect(bid.nonDlCalc!.rows).toEqual({});
    expect(
      bid.nonDlCalc!.custom!.sheetMetal!.map((l) => [
        l.description,
        l.qty,
        l.unitCost,
        l.laborRate,
      ]),
    ).toEqual([
      ["Coping at dock", 5, 0, 52],
      ["Flat Coping Cap", 51.75, 0, 52],
    ]);
    expect((bid.importInfo as PlanSwiftImportInfo).warnings.at(-1)).toBe(
      "Flat Coping Cap: the catalog no longer has this Sheet Metals row, so it is a line with no price. Enter its cost and labor on the Non-DL screen.",
    );
    // The catalog not loaded yet where the bid is made: the seed's rows are kept as they are.
    expect(savedFromPlanSwiftSeed(blank, seed, make).nonDlCalc!.rows).toEqual({
      sheetMetal: { "Flat Coping Cap": { extra: 51.75 } },
    });
  });

  it("a seed stashed before this existed still makes its bid", () => {
    const { seed } = seedOf(sheet);
    const { nonDlRows: _none, ...old } = seed;
    const bid = savedFromPlanSwiftSeed(blank, old, make, CATALOG);
    expect(bid.nonDlCalc!.rows).toEqual({});
    expect(bid.nonDlCalc!.custom!.sheetMetal!.map((l) => l.description)).toEqual([
      "Flat Coping Cap",
      "Flat Coping Caps",
      "Coping at dock",
    ]);
  });
});

describe("the catalog reaches the import from data the screens already load", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

  it("the import screen hands the pricing data's Non-DL catalog to the seed and to Reads as", () => {
    const src = read("src/components/import-planswift-dialog.tsx");
    expect(src).toMatch(/const nonDlCatalog = liveAdmin\?\.nonDl;/);
    expect(src).toMatch(/\.\.\.\(nonDlCatalog \? \{ nonDlCatalog \} : \{\}\)/);
    expect(src).toMatch(/describePlacement\(c, r\.target \?\? c\.target, nonDlCatalog\)/);
    // No server call was added for it: the three it had.
    expect(src.match(/useServerFn\(/g)).toHaveLength(3);
  });

  it("the estimator checks the seed's catalog rows against the catalog the bid prices from", () => {
    const src = read("src/routes/estimate.tsx");
    expect(src).toMatch(/savedFromPlanSwiftSeed\([^;]*?liveAdmin\?\.nonDl,?\s*\)/s);
  });
});
