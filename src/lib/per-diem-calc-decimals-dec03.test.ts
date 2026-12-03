/**
 * The Review's Per Diem Charge calculator (owner, Dec 3, 2026: "if you click to edit the per diem
 * the boxes have a ton of decimal points. we need the calculations to be correct but visually we
 * need to round to two decimal points"). Man Days opened as 95.3700027465820: the estimate's
 * man-days are single precision, as the old program kept them.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/estimate-review-ledger.tsx", "utf8");
const dialog = src.slice(
  src.indexOf("function PerDiemCalcDialog"),
  src.indexOf("function GroupHeader"),
);

describe("the Per Diem Charge calculator shows two decimals", () => {
  it("each box is handed its number rounded to the cent", () => {
    expect(dialog).toContain("const shown2 = (n: number) => Math.round(n * 100) / 100;");
    expect(dialog).toContain("<NumberField value={shown2(days)}");
    expect(dialog).toContain("<NumberField value={shown2(rate)}");
    expect(dialog).toContain("<NumberField value={shown2(total)}");
  });
  it("the arithmetic keeps every digit: Ok stores the rate as worked out, not as shown", () => {
    expect(dialog).toContain("props.onCommit(rate);");
    expect(dialog).toContain("if (days > 0) setRate(f32(f32(t) / f32(days)));");
    expect(Math.round(Math.fround(95.37) * 100) / 100).toBe(95.37);
  });
});
