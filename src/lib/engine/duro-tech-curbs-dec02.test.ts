/**
 * Duro-Tech TPO curbs (owner, Dec 2, 2026: "go with B", then "Scaled"). The old curb wrap table
 * has Duro-Last's 40, 50 and 60 mil only, so a 45 mil Duro-Tech curb billed the base constants
 * and warned "No curb wrap rate for 45mil White". A Duro-Tech curb now takes the Duro-Last 60 mil
 * wrap rate of its colour scaled by the Duro-Tech price at its mil over the Duro-Last 60 mil roll
 * goods price of that colour. Made-up prices only.
 */
import { describe, expect, it } from "vitest";
import { buildEstimateInputs, type BidInput } from "./bid-builder";
import type { EngineAdminData } from "./adapters";
import { curbWrapCost, curbWrapRate, duroTechCurbWrapRate } from "./curb-wrap";

const admin = {
  deckOrder: ["Wood"],
  priceMatrix: { 60: { rollGoods: { White: 1.0 } } },
  familyMembranePricesByColor: { "Duro-Tech TPO": { "45": { White: 0.5 }, "60": { White: 0.6 } } },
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

const curb = (id: string, name: string, quantity: number, side: number) => ({
  id,
  name,
  quantity,
  widthIn: side,
  lengthIn: side,
  curbType: "Open",
  deckType: "Wood",
  styleId: 1,
  dimCIn: 12,
  dimDIn: 6,
});

/** The job's two curbs: ten 26 x 26 x 12 fans and one 42 x 42 x 12 hatch, skirt 6. */
const curbs = [curb("c1", "Exhaust fans", 10, 26), curb("c2", "Roof Hatch", 1, 42)];

const bid = (roofSystem: string, thickness: number): BidInput =>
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
    parapets: [],
    curbs,
    markupMode: 0,
    markup: 0,
    crewLaborRatePerHour: 50,
    commission: 0,
    commissionInMarkup: false,
    perDiem: 0,
  }) as unknown as BidInput;

const total = (rate: number) =>
  curbs.reduce(
    (s, c) =>
      s +
      curbWrapCost({
        styleId: 1,
        dimAIn: c.widthIn,
        dimBIn: c.lengthIn,
        dimCIn: 12,
        dimDIn: 6,
        rate,
        quantity: c.quantity,
      }),
    0,
  );

describe("Duro-Tech curbs are priced from the Duro-Tech membrane, scaled", () => {
  it("the rate is the Duro-Last 60 mil wrap rate times Duro-Tech over Duro-Last 60 mil", () => {
    expect(duroTechCurbWrapRate("White", 0.5, 1.0)).toBeCloseTo(0.5437 * 0.5, 10);
    expect(duroTechCurbWrapRate("Tan", 0.5, 1.0)).toBeCloseTo(0.5625 * 0.5, 10);
    expect(duroTechCurbWrapRate("White", undefined, 1.0)).toBe(0);
    expect(duroTechCurbWrapRate("White", 0.5, null)).toBe(0);
    expect(duroTechCurbWrapRate("Purple", 0.5, 1.0)).toBe(0);
  });

  it("a 45 mil Duro-Tech bid's curbs bill the wrap and do not warn", () => {
    const r = buildEstimateInputs(bid("Duro-Tech TPO", 45), admin);
    // 171 wrap sq ft (15 x 10 + 21) at 0.27185, plus the base constants.
    expect(r.curbMaterial).toBeCloseTo(total(0.5437 * 0.5), 6);
    expect(r.curbMaterial).toBeGreaterThan(total(0) + 100);
    expect(r.warnings.filter((w) => /curb (wrap rate|price)/i.test(w))).toEqual([]);
  });

  it("a 60 mil Duro-Tech bid's curbs use the Duro-Tech 60 price, not Duro-Last's 60 mil rate", () => {
    const r = buildEstimateInputs(bid("Duro-Tech TPO", 60), admin);
    expect(r.curbMaterial).toBeCloseTo(total(0.5437 * 0.6), 6);
  });

  it("a Duro-Tech mil with no price warns in its own words and bills the base constants", () => {
    const r = buildEstimateInputs(bid("Duro-Tech TPO", 80), admin);
    expect(r.curbMaterial).toBeCloseTo(total(0), 6);
    expect(
      r.warnings.filter((w) => w.startsWith("No Duro-Tech curb price for 80mil White")),
    ).toHaveLength(2);
  });

  it("a Duro-Last bid keeps the old table", () => {
    const r = buildEstimateInputs(bid("Duro-Last", 60), admin);
    expect(r.curbMaterial).toBeCloseTo(total(curbWrapRate(60, "White")), 6);
  });
});
