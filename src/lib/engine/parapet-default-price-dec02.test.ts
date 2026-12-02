/**
 * The wall false alarm (owner, Dec 2, 2026: "go on the false alarm fix"). A 45 mil Duro-Tech bid
 * with Duro-Tech walls said "No membrane price for the parapet material (bid-default
 * thickness/color)": the bid-default price is looked up in the Duro-Last price list, which has
 * no 45 mil, though none of its walls read that price. It is now said only when a real wall bills
 * it. Made-up prices only.
 */
import { describe, expect, it } from "vitest";
import { buildEstimateInputs, type BidInput, type ParapetInput } from "./bid-builder";
import type { EngineAdminData } from "./adapters";

const admin = {
  deckOrder: ["Wood"],
  priceMatrix: { 60: { rollGoods: { White: 1.0 }, parapet: { White: 1.2 } } },
  familyMembranePricesByColor: { "Duro-Tech TPO": { "45": { White: 0.5 } } },
  labor: {},
  settings: {
    hoursPerDay: 9,
    masterEliteCont: true,
    salesTax: 0,
    taxMaterialOnly: true,
    shippingMode: "stepped",
    shippingPercent: 0,
  },
} as unknown as EngineAdminData;

const wall = (over: Partial<ParapetInput> = {}): ParapetInput =>
  ({
    id: "p1",
    name: "Parapet 01",
    lengthFt: 100,
    heightBand: '0"-30"',
    deckType: "Wood",
    predrill: false,
    canted: false,
    girthInches: 30,
    ...over,
  }) as ParapetInput;

const bid = (roofSystem: string, thickness: number, parapets: ParapetInput[]): BidInput =>
  ({
    roofSystem,
    attachment: "mechanical",
    sections: [
      {
        id: "s1",
        name: "Main",
        length: 50,
        width: 50,
        deckType: "Wood",
        thickness,
        color: "White",
        fieldLap: 28,
        fastenerOc: 18,
        perimLengthFt: 0,
        cornerLengthFt: 0,
        enhancementWidthFt: 3,
        perimFastenerOc: 18,
        cornerFastenerOc: 18,
        underlaymentBoard: "",
        sheetSizeLabel: "1500 sf",
        tearOff: false,
        tearOffType: "",
        toThicknessInches: 0,
      },
    ],
    accessories: [],
    nonDlLines: [],
    metals: [],
    parapets,
    curbs: [],
    markupMode: 0,
    markup: 0,
    crewLaborRatePerHour: 50,
    commission: 0,
    commissionInMarkup: false,
    perDiem: 0,
  }) as unknown as BidInput;

const DEFAULT_LINE = "No membrane price for the parapet material (bid-default thickness/color).";
const wallLines = (w: string[]) => w.filter((x) => /parapet material|Parapets-tier/.test(x));

describe("the bid-default wall price is said missing only when a wall bills it", () => {
  it("a 45 mil Duro-Tech bid with Duro-Tech walls of their own: no warning, walls still priced", () => {
    const r = buildEstimateInputs(
      bid("Duro-Tech TPO", 45, [wall({ roofSystem: "Duro-Tech TPO", thicknessMil: 45 })]),
      admin,
    );
    expect(wallLines(r.warnings)).toEqual([]);
    expect(r.parapetMaterial).toBeGreaterThan(0);
  });

  it("a 45 mil Duro-Tech bid whose walls follow the bid: no warning", () => {
    const r = buildEstimateInputs(bid("Duro-Tech TPO", 45, [wall()]), admin);
    expect(wallLines(r.warnings)).toEqual([]);
  });

  it("a Duro-Last wall with no mil of its own on a 45 mil bid still warns", () => {
    const r = buildEstimateInputs(
      bid("Duro-Tech TPO", 45, [wall({ roofSystem: "Duro-Last" })]),
      admin,
    );
    expect(wallLines(r.warnings)).toEqual([DEFAULT_LINE]);
  });

  it("a Duro-Last bid whose default has no price still warns", () => {
    const r = buildEstimateInputs(bid("Duro-Last", 45, [wall()]), admin);
    expect(wallLines(r.warnings)).toEqual([DEFAULT_LINE]);
  });

  it("a Duro-Last bid whose default is priced: no warning", () => {
    const r = buildEstimateInputs(bid("Duro-Last", 60, [wall()]), admin);
    expect(wallLines(r.warnings)).toEqual([]);
  });
});
