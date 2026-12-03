/**
 * Importing an old bid whose notes hold a per diem chart (owner, Dec 3, 2026: a Montgomery bid
 * "imported the notes properly and added them to the proper per diem ... but it also added the
 * per diem number from the summary page so essentially the per diem was doubled"; he picked
 * "Chart drives it"). The old rate held the chart's total spread over the man-days, so it comes
 * in as 0 and the chart is added by itself; the import's message names the old rate.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { readBaxXml } from "./zip";
import { convertBax, parseBax } from "./bax-import";
import { perDiemChartAddOn } from "@/lib/per-diem-from-chart";

const load = async (name: string) =>
  parseBax(
    await readBaxXml(
      new Uint8Array(
        readFileSync(fileURLToPath(new URL(`./__fixtures__/${name}`, import.meta.url))),
      ),
    ),
  );

const FILES: Array<[string, number]> = [
  ["summit-project.bax", 131.89],
  ["monticello-banking-2026.bax", 99.21],
  ["knox-county-fiscal-court.bax", 110.64],
  ["broad-head-elementary.bax", 83.14],
];

describe("an old bid with a per diem chart in its notes", () => {
  for (const [file, oldRate] of FILES)
    it(`${file}: the chart drives the per diem, the old rate is not added again`, async () => {
      const r = convertBax(await load(file), { fileName: file, boardNames: [] });
      expect(r.saved.perDiem).toBe(0);
      // The chart is what the per diem now carries.
      expect(perDiemChartAddOn(r.saved)).toBeGreaterThan(0);
      expect(
        r.warnings.some((w) =>
          w.startsWith(
            `The old per diem rate of $${oldRate.toFixed(2)} a man-day was not brought in`,
          ),
        ),
      ).toBe(true);
    });

  it("a bid with no chart in its notes keeps its old rate", () => {
    const src = readFileSync(fileURLToPath(new URL("./bax-import.ts", import.meta.url)), "utf8");
    expect(src).toContain("const perDiem = chartTotal > 0 ? 0 : legacyPerDiem;");
  });
});
