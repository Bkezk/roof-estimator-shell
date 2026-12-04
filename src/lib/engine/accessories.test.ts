/**
 * §12 Accessories money path — anchored against the captured legacy bid (docs §12.0):
 * Material $264.25 / hours 3.775 (footer 3.78) / labor $169.88 at $45; Drip Edge 1 ft → 10 ft →
 * 21 fasteners → 0.275 h (shown 0.28); Wood Items Required 925/925; Vents White 7 → 3.5 h.
 * Ref rows below mirror the LIVE pricing_catalog / accessory_labor shapes.
 */
import { describe, expect, it } from "vitest";

import {
  computeAccessories,
  parapetEdgeFastenersCount,
  parapetRemainingHeightIn,
  emptyAccessoriesState,
  normalizeAccessoriesState,
  roundToNextTen,
  foldColor,
  F32_SCRAP,
  fastenerKey,
  type AccessoriesState,
} from "./accessories";
import { buildAccessoryRefData, type MembraneScreen } from "./adapters";
import type { BidSectionInput } from "./bid-builder";

const screen = (columns: string[], rows: MembraneScreen["rows"]): MembraneScreen => ({
  columns,
  rows,
});

/** Live-shaped catalog rows for the screens this suite exercises. */
const CATALOG = [
  {
    id: "duro_last:drip_edge",
    category: "Drip Edge",
    data: screen(
      ["Description", "Part #", "White Price", "Tan Price", "Gray Price"],
      [
        {
          Description: 'Drip Edge 2"',
          "Part #": "1220",
          "White Price": 8.4,
          "Tan Price": 9.98,
          "Gray Price": 9.98,
        },
        {
          Description: 'Drip Edge 2" Clip',
          "Part #": "1228",
          "White Price": 0,
          "Tan Price": 0,
          "Gray Price": 0,
        },
        {
          Description: 'Drip Edge 2" Corner',
          "Part #": "1558",
          "White Price": 0,
          "Tan Price": 0,
          "Gray Price": 0,
        },
        {
          Description: 'Drip Edge 4"',
          "Part #": "1583",
          "White Price": 10.08,
          "Tan Price": 11.08,
          "Gray Price": 11.08,
        },
      ],
    ),
  },
  {
    id: "duro_last:vents",
    category: "Vents",
    data: screen(
      ["Description", "Part #", "Price"],
      [
        { Description: "Tan Vent", "Part #": "1231", Price: 25.75 },
        { Description: "White Vent", "Part #": "1231", Price: 25.75 },
        { Description: "Gray Vent", "Part #": "1231", Price: 25.75 },
      ],
    ),
  },
  {
    id: "duro_last:termination_bars",
    category: "Termination Bars",
    data: screen(
      ["Description", "Part #", "Price"],
      [
        { Description: "White", "Part #": "1225", Price: 0.75 },
        { Description: "Tan", "Part #": "1225B", Price: 0.9 },
        { Description: "Gray", "Part #": "1225G", Price: 0.9 },
      ],
    ),
  },
  {
    id: "duro_last:membrane_accs",
    category: "Membrane Accs",
    data: screen(
      ["Description", "Part #", "Parts/Package", "Price/Package"],
      [
        { Description: "ARP (SqFt)", "Part #": "1001", "Parts/Package": 1, "Price/Package": 3 },
        { Description: "T-Patch", "Part #": "8067", "Parts/Package": 50, "Price/Package": 10 },
      ],
    ),
  },
  {
    id: "duro_last:sealants",
    category: "Sealants",
    data: screen(
      ["Description", "Part #", "Price"],
      [
        { Description: "Duro-Caulk Plus - White", "Part #": "1136", Price: 10.2 },
        { Description: "Duro-Caulk Plus - Gray", "Part #": "1134", Price: 10.2 },
        { Description: "Strip Mastic (Pail)", "Part #": "1129", Price: 149.15 },
      ],
    ),
  },
  {
    id: "duro_last:panduit",
    category: "Panduit",
    data: screen(
      ["Description", "Part #", "Parts/Bag", "Price/Part"],
      [
        { Description: '3/8" x 14"', "Part #": "1222", "Parts/Bag": 50, "Price/Part": 0.88 },
        { Description: '3/8" x 20"', "Part #": "1222P", "Parts/Bag": 50, "Price/Part": 1.3 },
      ],
    ),
  },
  {
    id: "duro_last:pipe_stacks",
    category: "Pipe Stacks",
    data: screen(
      ["Description", "Size", "Price", "Tan Price", "Gray Price"],
      [
        {
          Description: '1" Closed Only',
          Size: "1",
          Price: 11.7,
          "Tan Price": 12.7,
          "Gray Price": 12.7,
          "Open Part #": "0",
        },
        {
          Description: '4"',
          Size: "4",
          Price: 20,
          "Tan Price": 21,
          "Gray Price": 21,
          "Open Part #": "1320",
        },
      ],
    ),
  },
  {
    id: "duro_last:exceptional_metals",
    category: "Exceptional Metals",
    // Live shape: the two-piece prices ride the metals subscreens, not a rows/columns screen.
    data: {
      subscreens: {
        two_piece_metals: {
          rows: [
            { description: '3" 2-Piece Compression', part_no: "2597", price: 2.5 },
            { description: "Cover", part_no: "2598", price: 3.7 },
            { description: "Outside Corner", part_no: "2298", price: 30.6 },
            { description: "Inside Corner", part_no: "2299", price: 30.6 },
            { description: '6" 2-Piece Compression', part_no: "2602B", price: 3.25 },
            { description: "Cover", part_no: "2602T", price: 4.7 },
            { description: "Outside Corner", part_no: "2303", price: 33.85 },
            { description: "Inside Corner", part_no: "2302", price: 33.85 },
          ],
        },
      },
    } as unknown as MembraneScreen,
  },
  {
    id: "duro_last:fasteners_and_bits",
    category: "Fasteners & Bits",
    data: screen(
      ["Description", "Part #", "Subtype", "Price/Box", "Fasteners/Box"],
      [
        {
          Description: "Metal Anchors",
          "Part #": "1241",
          Subtype: "",
          "Price/Box": 255,
          "Fasteners/Box": 1000,
        },
        {
          Description: '1 1/2"',
          "Part #": "1442",
          Subtype: "Spade",
          "Price/Box": 208,
          "Fasteners/Box": 2000,
        },
        {
          Description: '2" Poly Plates',
          "Part #": "1305P",
          Subtype: "DL-Plates",
          "Price/Box": 290,
          "Fasteners/Box": 1000,
        },
        {
          Description: '3" Insulation Plates',
          "Part #": "1305I",
          Subtype: "DL-Plates",
          "Price/Box": 240,
          "Fasteners/Box": 1000,
        },
      ],
    ),
  },
];

const LABOR = [
  {
    id: "drip_edges",
    category: "Drip Edges",
    data: screen(
      ["Description", "Labor(Hrs)"],
      [
        { Description: 'Drip Edge 2"', "Labor(Hrs)": 0.0275 },
        { Description: 'Drip Edge 2" Corner', "Labor(Hrs)": 0.2 },
        { Description: 'Drip Edge 4"', "Labor(Hrs)": 0.0275 },
      ],
    ),
  },
  {
    id: "vents",
    category: "Vents",
    data: screen(["Description", "Labor(Hrs)"], [{ Description: "Vents", "Labor(Hrs)": 0.5 }]),
  },
  {
    id: "termination_bars",
    category: "Termination Bars",
    data: screen(
      ["Description", "PreDrill Labor(Hrs)", "NoDrill Labor (Hrs)"],
      [{ Description: "Term Bar", "PreDrill Labor(Hrs)": 0.035, "NoDrill Labor (Hrs)": 0.0175 }],
    ),
  },
  {
    id: "two_piece_metals",
    category: "Two Piece Metals",
    data: screen(
      ["Description", "Labor (Hr/Ft)", "Corner Labor(Hr/Piece)"],
      [
        {
          Description: '3" 2-Piece Compression',
          "Labor (Hr/Ft)": 0.043,
          "Corner Labor(Hr/Piece)": 0.2,
        },
        {
          Description: '6" 2-Piece Compression',
          "Labor (Hr/Ft)": 0.043,
          "Corner Labor(Hr/Piece)": 0.2,
        },
      ],
    ),
  },
  {
    id: "pipe_stack_usages",
    category: "Pipe Stack Usages",
    data: screen(
      ["Description", "Multiplier"],
      [
        { Description: "Plumbing", Multiplier: 0.5 },
        { Description: "Hot Stack", Multiplier: 1 },
        { Description: "Pitch Pan", Multiplier: 1.5 },
      ],
    ),
  },
];

const ref = buildAccessoryRefData(CATALOG, LABOR);

const section = (over: Partial<BidSectionInput>): BidSectionInput => ({
  id: "s1",
  name: "A",
  length: 55,
  width: 100,
  deckType: "Wood",
  thickness: 40,
  color: "White",
  fieldLap: 64,
  fastenerOc: 15,
  perimLengthFt: 0,
  cornerLengthFt: 0,
  enhancementWidthFt: 0,
  perimFastenerOc: 0,
  cornerFastenerOc: 0,
  underlaymentBoard: "",
  sheetSizeLabel: "",
  tearOff: false,
  tearOffType: "",
  toThicknessInches: 0,
  ...over,
});

/** The §12.0 anchor bid: section A 55×100 White + section B 1×1 with a 2" Drip Edge side. */
function anchorArgs(state: AccessoriesState = emptyAccessoriesState()) {
  const blankEdge = {
    isPerimeter: false,
    termination: "No Termination",
    blockingFt: 0,
    arpSizeIn: 0,
  };
  return {
    state,
    ref,
    sections: [
      section({}),
      section({
        id: "s2",
        name: "B",
        length: 1,
        width: 1,
        edges: [
          { side: "A", lengthFt: 1, ...blankEdge },
          { side: "B", lengthFt: 1, ...blankEdge, termination: '2" Drip Edge' },
          { side: "C", lengthFt: 1, ...blankEdge },
          { side: "D", lengthFt: 1, ...blankEdge },
        ],
      }),
    ],
    parapets: [] as import("./bid-builder").ParapetInput[],
    curbs: [] as import("./bid-builder").CurbInput[],
    roofSystem: "Duro-Last",
    attachment: "mechanical" as const,
    arpCalcSqFt: 0,
    parapetEdgeFasteners: 0,
  };
}

describe("§12.0 anchors (captured legacy bid)", () => {
  it("drip edge: 1 ft of roof edge → 10 ft scrap length, $84.00, 21 fasteners, 0.275 h", () => {
    const r = computeAccessories(anchorArgs());
    expect(r.dripEdge.counts.roofEdgesFt).toBe(1);
    expect(r.dripEdge.sizes["2"].calcByColor.White).toBe(1);
    expect(r.dripEdge.sizes["2"].lengthWithScrapByColor.White).toBe(10);
    expect(r.dripEdge.sizes["2"].adjTotalLengthFt).toBe(10);
    expect(r.dripEdge.cost).toBeCloseTo(84.0, 2);
    expect(r.dripEdge.fastenersNeeded).toBe(21);
    expect(r.dripEdge.billedHours).toBeCloseTo(0.275, 4);
  });

  it("vents derive 1 per 1,000 sq ft of mechanical section by colour: White 7 → $180.25 / 3.5 h", () => {
    const r = computeAccessories(anchorArgs());
    expect(r.vents.calcByColor["White"]).toBe(7); // 6 (5500 sf) + 1 (1 sf)
    expect(r.vents.cost).toBeCloseTo(7 * 25.75, 2);
    expect(r.vents.hours).toBeCloseTo(3.5, 4);
  });

  it("footer: material $264.25, hours 3.775 (bills unrounded; displays 3.78 / $169.88 at $45)", () => {
    const r = computeAccessories(anchorArgs());
    expect(r.totalCost).toBeCloseTo(264.25, 2);
    expect(r.manHours).toBeCloseTo(3.775, 4);
    expect(Math.round(r.manHours * 45 * 100) / 100).toBeCloseTo(169.88, 2);
  });

  it("Wood Items Required: membrane rows 924 + 1 → Fasteners 925 / Poly Plates 925", () => {
    const r = computeAccessories(anchorArgs());
    expect(r.deckNeeds.wood.fasteners).toBe(925);
    expect(r.deckNeeds.wood.polyPlates).toBe(925);
    expect(r.deckNeeds.wood.insulPlates).toBe(0);
    expect(r.deckNeeds.wood.inductionPlates).toBe(0);
  });

  it("Duro-Bond Items Required: induction plates = membrane plates only; a mechanical layer adds none (§22.20)", () => {
    // Knox County CTC section 1: 188 × 182 Steel, 6 plates per 4×8, no perimeter zone, one
    // mechanically-fastened ½" ISO layer. Legacy UnderlaymentFasteners(−1) on durobondmech =
    // DuroBondFastenersField = Round(34,216 / 32 × 6) = 6,416 — the layer loop is skipped.
    const args = anchorArgs();
    const r = computeAccessories({
      ...args,
      roofSystem: "Duro-Bond",
      sections: [
        section({
          length: 188,
          width: 182,
          deckType: "Steel",
          fastenerOc: 6,
          perimFastenerOc: 8,
          cornerFastenerOc: 10,
          enhancementWidthFt: 3,
          layers: [
            {
              board: '1/2" ISO',
              attachment: "mechanical",
              fastenersPerBoard: 0,
              adhesiveName: "",
              substrate: "",
            },
          ],
        }),
      ],
    });
    expect(r.deckNeeds.metal.inductionPlates).toBe(6416);
    expect(r.deckNeeds.metal.fasteners).toBe(6416);
    expect(r.deckNeeds.metal.polyPlates).toBe(0);
    // Duro-Bond: the induction plates hold the boards — no insulation plates (§22.25).
    expect(r.deckNeeds.metal.insulPlates).toBe(0);
  });

  it("Duro-Bond TPO (Dec 4, 2026): a Duro-Tech section welded to plates counts as Duro-Bond: induction plates, no row-style screws or poly plates, no insulation plates", () => {
    const args = anchorArgs();
    const tpo = section({
      length: 188,
      width: 182,
      deckType: "Steel",
      fieldLap: 60,
      fastenerOc: 6,
      perimFastenerOc: 8,
      cornerFastenerOc: 10,
      enhancementWidthFt: 3,
      layers: [
        {
          board: '1/2" ISO',
          attachment: "mechanical",
          fastenersPerBoard: 0,
          adhesiveName: "",
          substrate: "",
        },
      ],
    });
    const r = computeAccessories({
      ...args,
      roofSystem: "Duro-Tech TPO",
      attachment: "mechanical",
      sections: [tpo],
      duroBondSection: () => true,
    });
    expect(r.deckNeeds.metal.inductionPlates).toBe(6416);
    expect(r.deckNeeds.metal.fasteners).toBe(6416);
    expect(r.deckNeeds.metal.polyPlates).toBe(0);
    expect(r.deckNeeds.metal.insulPlates).toBe(0);
    // The same section as plain Duro-Tech TPO fasteners reads 6 as inches: screws and poly
    // plates in rows, no induction plates. That is the count the flag must never reach.
    const plain = computeAccessories({
      ...args,
      roofSystem: "Duro-Tech TPO",
      attachment: "mechanical",
      sections: [tpo],
    });
    expect(plain.deckNeeds.metal.inductionPlates).toBe(0);
    expect(plain.deckNeeds.metal.polyPlates).toBeGreaterThan(0);
  });

  it("entered fasteners net the needs and bill by whole boxes (§12.5 shared box count)", () => {
    const st = emptyAccessoriesState();
    st.fastenerQty = {
      wood: {
        [fastenerKey('1 1/2"', "Spade")]: 900,
        [fastenerKey('2" Poly Plates', "DL-Plates")]: 925,
      },
      dripEdge: { [fastenerKey('1 1/2"', "Spade")]: 21 },
    };
    const r = computeAccessories(anchorArgs(st));
    expect(r.deckNeeds.wood.fasteners).toBe(25); // 925 − 900
    expect(r.deckNeeds.wood.polyPlates).toBe(0);
    expect(r.dripEdge.fastenersNeeded).toBe(0); // 21 − 21
    // Over-ordering shows the excess as a negative need (§22.25): 1000 spades vs 925.
    const over = emptyAccessoriesState();
    over.fastenerQty = {
      wood: { [fastenerKey('1 1/2"', "Spade")]: 1000 },
      dripEdge: { [fastenerKey('1 1/2"', "Spade")]: 30 },
    };
    const o = computeAccessories(anchorArgs(over));
    expect(o.deckNeeds.wood.fasteners).toBe(-75);
    expect(o.dripEdge.fastenersNeeded).toBe(-9);
    // 921 spades across both slots → ONE box count: Ceil(921/2000) = 1 box at $208.
    const spade = r.fasteners.rows.find((x) => x.key === fastenerKey('1 1/2"', "Spade"))!;
    expect(spade.totalQty).toBe(921);
    expect(spade.boxes).toBe(1);
    expect(spade.cost).toBeCloseTo(208, 2);
    const poly = r.fasteners.rows.find(
      (x) => x.key === fastenerKey('2" Poly Plates', "DL-Plates"),
    )!;
    expect(poly.boxes).toBe(1);
    expect(r.fasteners.cost).toBeCloseTo(208 + 290, 2);
  });
});

describe("Accessories Summary lines (frmAccReview)", () => {
  it("every priced / laboured item is listed and the rows reconcile to the footer totals", () => {
    const st = emptyAccessoriesState();
    st.fastenerQty = { dripEdge: { [fastenerKey('1 1/2"', "Spade")]: 21 } };
    const r = computeAccessories(anchorArgs(st));
    expect(r.lines.length).toBeGreaterThan(0);
    const cost = r.lines.reduce((s, l) => s + l.totalCost, 0);
    const hours = r.lines.reduce((s, l) => s + l.hours, 0);
    expect(cost).toBeCloseTo(r.totalCost, 2);
    expect(hours).toBeCloseTo(r.manHours, 2);
    expect(r.lines.map((l) => l.screen)).toContain("Vents");
    expect(r.lines.find((l) => l.screen === "Fasteners")?.qty).toBe(1); // one box of spades
  });
});

describe("term bar (§12.2)", () => {
  it("prices per ten-rounded scrap foot per colour; fasteners at 21/10 ft; labor split by drill", () => {
    const blankEdge = {
      isPerimeter: false,
      termination: "No Termination",
      blockingFt: 0,
      arpSizeIn: 0,
    };
    const args = anchorArgs();
    args.sections = [
      section({
        color: "Dark Gray", // folds to the GRAY bar
        edges: [
          { side: "A", lengthFt: 40, ...blankEdge, termination: "T-Bar" },
          { side: "B", lengthFt: 100, ...blankEdge },
          { side: "C", lengthFt: 55, ...blankEdge },
          { side: "D", lengthFt: 100, ...blankEdge },
        ],
      }),
    ];
    const r = computeAccessories(args);
    expect(r.termBar.counts.roofEdgesFt).toBe(40);
    expect(r.termBar.noDrillByColor.Gray).toBe(40);
    // R10(f32 1.03 × 40) = R10(41.2) = 50 ft × $0.90/ft.
    expect(r.termBar.adjTotalLengthFt).toBe(50);
    expect(r.termBar.cost).toBeCloseTo(50 * 0.9, 2);
    expect(r.termBar.fastenersNeeded).toBe(Math.ceil((50 / 10) * 21));
    // 50 × 0.0175 = 0.875, group-rounded to 2dp (§12.2 OnRecalculate) → 0.88.
    expect(r.termBar.billedHours).toBeCloseTo(0.88, 4);
  });

  it("curbs with T-Bar options add (2A+2B+12)/12 × qty ft; parapet WallType 4 rides pre-drill", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    args.curbs = [
      {
        id: "c1",
        name: "curb",
        quantity: 2,
        widthIn: 24,
        lengthIn: 36,
        curbType: "Open",
        deckType: "Wood",
        termOption: 3,
      },
    ];
    args.parapets = [
      {
        id: "p1",
        name: "wall",
        lengthFt: 20,
        heightBand: "",
        deckType: "Wood",
        predrill: false,
        canted: false,
        girthInches: 24,
        termOptionId: 2,
        wallType: 4,
        color: "White",
      },
    ];
    const r = computeAccessories(args);
    // Curb: (48 + 72 + 12)/12 × 2 = 22 ft (White, no-drill). Parapet: 20 ft pre-drill.
    expect(r.termBar.counts.curbsFt).toBeCloseTo(22, 4);
    expect(r.termBar.noDrillByColor.White).toBeCloseTo(22, 4);
    expect(r.termBar.preDrillByColor.White).toBe(20);
    // R10(1.03f×22)=30 × 0.0175 + R10(1.03f×20)=30 × 0.035 = 0.525 + 1.05 = 1.575 → 1.58 (2dp).
    expect(roundToNextTen(F32_SCRAP * 22)).toBe(30);
    expect(r.termBar.billedHours).toBeCloseTo(1.58, 4);
  });

  it("Knox County Parapet 2 (160 ft T-Bar, Brick/Concrete, 2 pieces): 170 ft pre-drill, 5.95 h, one summary row", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    const wall = (
      over: Partial<import("./bid-builder").ParapetInput>,
    ): import("./bid-builder").ParapetInput => ({
      id: "p",
      name: "wall",
      lengthFt: 750,
      heightBand: "",
      deckType: "Retrofit",
      predrill: false,
      canted: false,
      girthInches: 60,
      wallType: 4,
      color: "White",
      pieces: 1,
      ...over,
    });
    args.parapets = [
      wall({ id: "p1" }),
      wall({
        id: "p2",
        lengthFt: 160,
        girthInches: 24,
        pieces: 2,
        termOptionId: 2,
        termLengthFt: 160,
      }),
      wall({ id: "p3", lengthFt: 35, girthInches: 126 }),
    ];
    const r = computeAccessories(args);
    // Legacy TermBar.GetParapetLength (0x253fc): TermLength of the id-2 wall, WallType ≠ 1 → pre-drill;
    // pieces never enter. Both apps' Term Bar screens: Parapets 160, Sub-Total 170, 5.95 h (100%).
    expect(r.termBar.counts.parapetsFt).toBe(160);
    expect(r.termBar.preDrillByColor.White).toBe(160);
    expect(r.termBar.noDrillByColor.White).toBe(0);
    expect(r.termBar.subTotalPreDrill).toBe(170);
    expect(r.termBar.billedHours).toBeCloseTo(5.95, 4);
    expect(r.termBar.linkBaseHours.preDrill).toBeCloseTo(5.95, 4);
    expect(r.termBar.fastenersNeeded).toBe(357);
    const tbLines = r.lines.filter((l) => l.screen === "Term Bar");
    expect(tbLines).toHaveLength(1);
    expect(tbLines[0]!.hours).toBeCloseTo(5.95, 4);
    // Only the auto vents (3 h) sit beside it in this fixture: no second term bar contribution.
    expect(r.manHours - r.termBar.billedHours).toBeCloseTo(3, 4);
  });

  it("base term bar (UseTermBarOnBase) joins Cost but not Fasteners nor billed hours (quirk)", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    args.parapets = [
      {
        id: "p1",
        name: "wall",
        lengthFt: 30,
        heightBand: "",
        deckType: "Wood",
        predrill: false,
        canted: false,
        girthInches: 24,
        useTermBarOnBase: true,
        wallType: 1,
      },
    ];
    const r = computeAccessories(args);
    expect(r.termBar.baseNoDrillFt).toBe(30);
    // Cost: R10(1.03f × 30) = 40 ft on the WHITE bar; fasteners/billed hours exclude the base.
    expect(r.termBar.cost).toBeCloseTo(40 * 0.75, 2);
    expect(r.termBar.fastenersNeeded).toBe(0);
    expect(r.termBar.billedHours).toBe(0);
    expect(r.termBar.linkBaseHours.noDrill).toBeCloseTo(40 * 0.0175, 4);
  });
});

describe("pipe stacks & panduit (§12.3/§12.4)", () => {
  it("labor multiplies open ×1.25 and size >12 ×1.5 / >18 ×2; straps derive from circumference", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    const st = emptyAccessoriesState();
    st.pipeStacks = [
      {
        id: "ps1",
        usage: "Plumbing",
        color: "White",
        open: true,
        size: 4,
        quantity: 2,
        adjustPct: 0,
      },
    ];
    args.state = st;
    const r = computeAccessories(args);
    expect(r.pipeStacks.cost).toBeCloseTo(2 * 20, 2);
    expect(r.pipeStacks.hours).toBeCloseTo(2 * 1.25 * 0.5, 4);
    // c = Ceil((4 + 0.25)π) = 14 in → no 20" strap band, 14" straps = Ceil(14/11) = 2 × qty 2.
    expect(r.pipeStacks.panduit20).toBe(0);
    expect(r.pipeStacks.panduit14).toBe(4);
    // Sealant: 14/12 × 2 = 2.33 ft → Ceil(2.33 × 2 / 10) = 1 White tube.
    expect(r.pipeStacks.sealantTubesByColor["White"]).toBe(1);
    expect(r.sealants.calcByPart["1136"]).toBe(1);
    // Panduit boxes: 4 × 14" straps → Ceil(4/50) = 1 bag = 50 × $0.88.
    expect(r.panduit.boxesByRow['3/8" x 14"']).toBe(1);
    expect(r.panduit.cost).toBeCloseTo(50 * 0.88, 2);
  });
});

describe("state normalization (snapshot drift)", () => {
  it("fills later-added fields on a partial saved state", () => {
    const st = normalizeAccessoriesState({ pipeStacks: [] } as Partial<AccessoriesState>);
    expect(st.fascia["3"].vinylCovers.on).toBe(false);
    expect(st.snapCover["8"].adjustPct).toBe(0);
    expect(st.adhesivesExtra).toEqual({});
    expect(st.sealants.showDiscontinued).toBe(false);
  });

  it("colour fold: Dark Gray/Rock Ply buy gray, Terra Cotta buys tan", () => {
    expect(foldColor("Dark Gray")).toBe("Gray");
    expect(foldColor("Rock Ply")).toBe("Gray");
    expect(foldColor("Terra Cotta")).toBe("Tan");
    expect(foldColor("White")).toBe("White");
  });
});

describe("§12.9 corrections", () => {
  it("Duro-Caulk tubes = ToInt32(Ceil(feet)/12) banker's: 6→0, 13→1, 18→2, 30→2", () => {
    // Drive the footage through fascia vinyl covers (raw feet, no scrap).
    const tubesFor = (ft: number) => {
      const st = emptyAccessoriesState();
      st.fascia["3"].vinylCovers = { on: true, qty: { White: ft } };
      const r = computeAccessories(anchorArgs(st));
      return r.sealants.calcByPart["1136"];
    };
    expect(tubesFor(6)).toBe(0);
    expect(tubesFor(13)).toBe(1);
    expect(tubesFor(18)).toBe(2);
    expect(tubesFor(30)).toBe(2);
    expect(tubesFor(42)).toBe(4);
  });

  it("caulk colour buckets: term-bar footage is the TEN-ROUNDED scrap length per colour", () => {
    const blankEdge = {
      isPerimeter: false,
      termination: "No Termination",
      blockingFt: 0,
      arpSizeIn: 0,
    };
    const args = anchorArgs();
    args.sections = [
      section({
        color: "Terra Cotta", // folds to the TAN bar; caulk lands on the Tan row (1138)
        edges: [
          { side: "A", lengthFt: 40, ...blankEdge, termination: "T-Bar" },
          { side: "B", lengthFt: 100, ...blankEdge },
          { side: "C", lengthFt: 55, ...blankEdge },
          { side: "D", lengthFt: 100, ...blankEdge },
        ],
      }),
    ];
    const r = computeAccessories(args);
    // Bar length R10(1.03f × 40) = 50 → ToInt32(Ceil(50)/12) = ToInt32(4.1667) = 4 tubes (Tan).
    expect(r.sealants.calcByPart["1138"]).toBe(4);
    expect(r.sealants.calcByPart["1136"]).toBe(0);
  });

  it("drains/washers/capstone tubes land on WHITE (RefID 13 → part 1136)", () => {
    const st = emptyAccessoriesState();
    st.drains = [
      {
        id: "d1",
        quantity: 2,
        roofType: "None",
        reuseRings: false,
        bootSize: "",
        ringSize: "",
        adjustPct: 0,
      },
    ];
    const args = anchorArgs(st);
    args.parapets = [
      {
        id: "p1",
        name: "w",
        lengthFt: 45,
        heightBand: "",
        deckType: "Wood",
        predrill: false,
        canted: false,
        girthInches: 24,
        capstoneOption: 2,
      },
    ];
    const r = computeAccessories(args);
    // 2 drains + Ceil(Ceil(45)/40) = 2 capstone tubes → 4 on White (washer tubes ride the
    // same bucket via washersQtyTotal; this suite's mini-catalog has no washer rows).
    expect(r.sealants.calcByPart["1136"]).toBe(4);
    expect(r.sealants.calcByPart["1134"]).toBe(0);
  });

  it("T-Patch counts DURO-TUFF sections only: Round(L×W/250)", () => {
    const dl = computeAccessories(anchorArgs());
    expect(dl.membraneAccs.tPatchCalc).toBe(0); // Duro-Last → 0 (the §12.0 anchor)
    const args = anchorArgs();
    args.roofSystem = "Duro-Tuff";
    const dt = computeAccessories(args);
    expect(dt.membraneAccs.tPatchCalc).toBe(22); // Round(5500/250) + Round(1/250) = 22 + 0
  });

  it("pitch-pocket filler: CLOSED pitch-pan stacks add one; rate by size (→ part 1121)", () => {
    const st = emptyAccessoriesState();
    st.pipeStacks = [
      {
        id: "a",
        usage: "Pitch Pan",
        color: "White",
        open: false,
        size: 4,
        quantity: 2,
        adjustPct: 0,
      },
      {
        id: "b",
        usage: "Pitch Pan",
        color: "White",
        open: true,
        size: 16,
        quantity: 1,
        adjustPct: 0,
      },
      {
        id: "c",
        usage: "Plumbing",
        color: "White",
        open: false,
        size: 4,
        quantity: 3,
        adjustPct: 0,
      },
    ];
    const r = computeAccessories(anchorArgs(st));
    // (2 + 1) × 1  +  (1 + 0) × 4  = 7; the Plumbing stack contributes nothing.
    expect(r.sealants.calcByPart["1121"]).toBe(7);
  });

  it('EdgeFasteners (§12.9 worked values): Duro-Last 40 ft adjusted, 36" vertical', () => {
    const wall = (over: object) => ({
      id: "p1",
      name: "w",
      lengthFt: 38,
      pieces: 1,
      heightBand: "",
      deckType: "Wood",
      predrill: false,
      canted: false,
      girthInches: 60,
      verticalInches: 36,
      ...over,
    });
    // AdjustedLength = 38 + 1 + 1 = 40. Mechanical, no cant → CalcTabCount 1 → 40.
    expect(parapetEdgeFastenersCount([wall({}) as never], "Duro-Last", "mechanical")).toBe(40);
    // With a cant → 2 tabs → 80.
    expect(
      parapetEdgeFastenersCount(
        [wall({ canted: true, cantInches: 4 }) as never],
        "Duro-Last",
        "mechanical",
      ),
    ).toBe(80);
    // Adhered, no cant → TabCount 1 → Round(40 / 1.25 × 1) = 32.
    expect(parapetEdgeFastenersCount([wall({}) as never], "Duro-Last", "adhered")).toBe(32);
    // Vertical ≤ 30 → 0 regardless.
    expect(
      parapetEdgeFastenersCount([wall({ verticalInches: 30 }) as never], "Duro-Last", "mechanical"),
    ).toBe(0);
  });
});

describe("parapet wall-tab fasteners by system (legacy Parapet.EdgeFasteners, §8.5)", () => {
  type ParapetInput = import("./bid-builder").ParapetInput;
  // The owner's Sep 28 wall: 80 ft, one piece, 6" skirt + 36" vertical (42" girth).
  const wall: ParapetInput = {
    id: "p1",
    name: "Parapet 1",
    lengthFt: 80,
    pieces: 1,
    heightBand: "",
    deckType: "Steel",
    predrill: false,
    canted: false,
    girthInches: 42,
    skirtInches: 6,
    cantInches: 0,
    verticalInches: 36,
    wallTopInches: 0,
    dropInches: 0,
  };
  it('Duro-Last mechanical: one tab row at 36" → one fastener per adjusted foot = 82 (matches Bid-Advantage)', () => {
    expect(parapetEdgeFastenersCount([wall], "Duro-Last", "mechanical")).toBe(82);
  });
  it("Duro-Bond: AdjustedHeight is feet — Round(82 / 1.5 × 3.5 / 2) = 96, not the 1,148 the inch port drew", () => {
    expect(parapetEdgeFastenersCount([wall], "Duro-Bond", "mechanical")).toBe(96);
  });
});

describe("parapet Height after tabs (legacy frmParapets.Recalculate RemainingHeight, §19)", () => {
  type ParapetInput = import("./bid-builder").ParapetInput;
  const wall = (over: Partial<ParapetInput>): ParapetInput => ({
    id: "p1",
    name: "P1",
    lengthFt: 38,
    pieces: 1,
    heightBand: "",
    deckType: "Wood",
    predrill: false,
    canted: false,
    girthInches: 60,
    verticalInches: 36,
    ...over,
  });
  it('mechanical: 25 above 30", then 28/23 above 59/53, then 28/23 above 89/83', () => {
    expect(parapetRemainingHeightIn(wall({ verticalInches: 30 }), "Duro-Last", "mechanical")).toBe(
      30,
    );
    expect(parapetRemainingHeightIn(wall({ verticalInches: 36 }), "Duro-Last", "mechanical")).toBe(
      11,
    );
    // 54" → Round6Inch 54 > 53 → 25 + 23 = 48 → 6.
    expect(parapetRemainingHeightIn(wall({ verticalInches: 54 }), "Duro-Last", "mechanical")).toBe(
      6,
    );
    // 60" → 25 + 28 = 53 → 7.
    expect(parapetRemainingHeightIn(wall({ verticalInches: 60 }), "Duro-Last", "mechanical")).toBe(
      7,
    );
    // 96" → 25 + 28 + 28 = 81 → 15.
    expect(parapetRemainingHeightIn(wall({ verticalInches: 96 }), "Duro-Last", "mechanical")).toBe(
      15,
    );
    // Never below 0.
    expect(parapetRemainingHeightIn(wall({ verticalInches: 31 }), "Duro-Last", "mechanical")).toBe(
      6,
    );
  });
  it('adhered: one 60" tab above 59"; Duro-Bond never tabs; no vertical → 0', () => {
    expect(parapetRemainingHeightIn(wall({ verticalInches: 48 }), "Duro-Last", "adhered")).toBe(48);
    expect(parapetRemainingHeightIn(wall({ verticalInches: 72 }), "Duro-Last", "adhered")).toBe(12);
    expect(parapetRemainingHeightIn(wall({ verticalInches: 72 }), "Duro-Bond", "mechanical")).toBe(
      72,
    );
    expect(parapetRemainingHeightIn(wall({ verticalInches: 0 }), "Duro-Last", "mechanical")).toBe(
      0,
    );
  });
});

describe("Base & Snap Cover pricing (Exceptional Metals two-piece grid)", () => {
  it('prices bar/cover/corners from the captured admin subscreen; 3" at 21 fasteners/10 ft', () => {
    expect(ref.twoPiece["3"].priced).toBe(true);
    expect(ref.twoPiece["6"].pricePerFt).toBeCloseTo(3.25, 2);
    const blankEdge = {
      isPerimeter: false,
      termination: "No Termination",
      blockingFt: 0,
      arpSizeIn: 0,
    };
    const st = emptyAccessoriesState();
    st.snapCover["3"].coversOn = true;
    st.snapCover["3"].insideCorners = 2;
    const args = anchorArgs(st);
    args.sections = [
      section({
        edges: [
          { side: "A", lengthFt: 25, ...blankEdge, termination: '3" 2-pc Metal' },
          { side: "B", lengthFt: 100, ...blankEdge },
          { side: "C", lengthFt: 55, ...blankEdge },
          { side: "D", lengthFt: 100, ...blankEdge },
        ],
      }),
    ];
    const r = computeAccessories(args);
    const s3 = r.snapCover.sizes["3"];
    // 25 ft → R10(1.03f × 25) = 30 ft; covers prefill the total length.
    expect(s3.totalLengthFt).toBe(30);
    expect(s3.coversQty).toBe(30);
    expect(s3.cost).toBeCloseTo(30 * 2.5 + 30 * 3.7 + 2 * 30.6, 2);
    // One row since Dec 2, 2026 (owner: "The single row"); the old program counted 42.
    expect(s3.fastenersNeeded).toBe(Math.ceil((30 / 10) * 21));
    // Labor: Round(30 × 0.043 + 2 × 0.2, 4) = 1.69 h.
    expect(s3.hours).toBeCloseTo(1.69, 4);
    expect(r.warnings.length).toBe(0);
  });
});

describe("parapet canted / pre-drill derivation (§8.5)", () => {
  it("cant column follows the Cant dimension when dims are present; toggle only for girth-only walls", async () => {
    const { parapetEffectiveCanted, parapetEffectivePredrill } = await import("./bid-builder");
    const base = {
      id: "p",
      name: "w",
      lengthFt: 50,
      heightBand: "",
      deckType: "Wood",
      predrill: false,
      canted: false,
      girthInches: 36,
    };
    // Dims present: the toggle is ignored — Cant > 0 decides.
    expect(parapetEffectiveCanted({ ...base, verticalInches: 24, canted: true })).toBe(false);
    expect(parapetEffectiveCanted({ ...base, verticalInches: 24, cantInches: 4 })).toBe(true);
    // Girth-only wall (no dims): the manual toggle drives.
    expect(parapetEffectiveCanted({ ...base, canted: true })).toBe(true);
    // WallType present: mech pre-drills only Brick/Concrete (4); adhered always pre-drills.
    expect(parapetEffectivePredrill({ ...base, wallType: 1 }, "mechanical")).toBe(false);
    expect(parapetEffectivePredrill({ ...base, wallType: 4 }, "mechanical")).toBe(true);
    expect(parapetEffectivePredrill({ ...base, wallType: 1 }, "adhered")).toBe(true);
    // No WallType saved: the manual toggle drives.
    expect(parapetEffectivePredrill({ ...base, predrill: true }, "mechanical")).toBe(true);
  });
});

describe("§22.5 IL-exact corrections (2026-09-18)", () => {
  it("RoundToNextTen adds a full ten when Ceil(x) already lands on a multiple of ten", () => {
    expect(roundToNextTen(0)).toBe(0);
    expect(roundToNextTen(20)).toBe(20); // exact multiple passes through
    expect(roundToNextTen(9.27)).toBe(20); // Ceil 10 → 10 + 10 − 0
    expect(roundToNextTen(19.57)).toBe(30);
    expect(roundToNextTen(11)).toBe(20);
    expect(roundToNextTen(1.03)).toBe(10);
    expect(roundToNextTen(F32_SCRAP * 9)).toBe(20); // 9 ft of term bar buys 20 ft in legacy
    expect(roundToNextTen(F32_SCRAP * 22)).toBe(30);
  });

  it("curb footage is Convert.ToInt32'd PER CURB before summing (m_iCurbEdgeLen is an Integer)", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    args.curbs = [
      {
        id: "c1",
        name: "curb",
        quantity: 1,
        widthIn: 20,
        lengthIn: 15,
        curbType: "Open",
        deckType: "Wood",
        termOption: 3,
      },
    ];
    const r = computeAccessories(args);
    // (40 + 30 + 12)/12 = 6.8333 → 7 ft (banker's to a whole foot)
    expect(r.termBar.counts.curbsFt).toBe(7);
  });

  it("Panduit bills ONE box per present row (Accessories.TotalCost adds Panduits.TotalBoxCost) + warns", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    const st = emptyAccessoriesState();
    st.pipeStacks = [
      {
        id: "ps1",
        usage: "Plumbing",
        color: "White",
        open: true,
        size: 4,
        quantity: 30,
        adjustPct: 0,
      },
    ];
    args.state = st;
    const r = computeAccessories(args);
    // 14" straps = Ceil(14/11) = 2 × 30 = 60 → 2 bags of 50. Legacy bills one bag (quirk);
    // the web bills both (§22.27), with no warning.
    expect(r.pipeStacks.panduit14).toBe(60);
    expect(r.panduit.boxesByRow['3/8" x 14"']).toBe(2);
    expect(r.panduit.cost).toBeCloseTo(2 * 50 * 0.88, 2);
    expect(r.warnings.some((w) => w.includes("legacy bills ONE box"))).toBe(false);
  });
});

describe("§22.9 stripping rows and the Dark Gray / Terra Cotta Additional boxes", () => {
  it("stripping bills the section's roll-goods $/sqft PER FOOT, Round(price × Ceil(Σ ft), 2) per part", () => {
    const args = anchorArgs();
    args.sections = [section({}), section({ id: "s2", name: "B" })];
    const st = emptyAccessoriesState();
    st.membraneAccs.strippingFtBySection = { s1: 12.5, s2: 7 };
    args.state = st;
    // Both sections share the (system, colour, mil) part → one legacy row: Ceil(19.5) = 20 ft.
    const r = computeAccessories({
      ...args,
      strippingBySection: {
        s1: { pricePerFt: 1.23, deckMulti: 1, partKey: "baswf1|White|40" },
        s2: { pricePerFt: 1.23, deckMulti: 1.2, partKey: "baswf1|White|40" },
      },
    });
    expect(r.membraneAccs.strippingCost).toBeCloseTo(1.23 * 20, 2);
    expect(r.membraneAccs.strippingPriceBySection["s1"]).toBe(1.23);
    // Labor: feet × item-3 rate × the section's deck multiplier (s2 ×1.2).
    expect(r.membraneAccs.hours).toBeCloseTo(
      12.5 * ref.membraneAccs.strippingHoursPerFt + 7 * ref.membraneAccs.strippingHoursPerFt * 1.2,
      6,
    );
    expect(r.warnings.some((w) => w.includes("Stripping"))).toBe(false);
    // Without a price the row warns and bills labor only.
    const none = computeAccessories(args);
    expect(none.membraneAccs.strippingCost).toBe(0);
    expect(none.warnings.some((w) => w.includes("Stripping"))).toBe(true);
  });

  it("Dark Gray / Terra Cotta Additional feet price on the WHITE bar (legacy ItemByColor fallback)", () => {
    const args = anchorArgs();
    args.sections = [section({})];
    const white = emptyAccessoriesState();
    white.termBar.additionalNoDrill = { White: 30 };
    const other = emptyAccessoriesState();
    other.termBar.additionalNoDrillOther = { "Dark Gray": 10, "Terra Cotta": 20 };
    const a = computeAccessories({ ...args, state: white });
    const b = computeAccessories({ ...args, state: other });
    expect(b.termBar.cost).toBeCloseTo(a.termBar.cost, 6);
    expect(b.termBar.fastenersNeeded).toBe(a.termBar.fastenersNeeded);
  });
});
