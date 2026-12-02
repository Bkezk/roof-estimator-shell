/**
 * Base & Snap Cover fasteners are one row, 21 per 10 ft, for every size (owner, Dec 2, 2026: the
 * counts came up "almost double what they should", then "The single row"). The old program
 * counted 42 per 10 ft for 3"/4"/5" and 63 for 6"/7"/8".
 */
import { describe, expect, it } from "vitest";

import { SNAP_FASTENERS_PER_10FT, SNAP_SIZES } from "./accessories";

describe("two-piece fasteners per 10 ft", () => {
  it("every size is one row, as term bar, fascia and drip edge", () => {
    for (const size of SNAP_SIZES) expect(SNAP_FASTENERS_PER_10FT[size]).toBe(21);
  });
  it('the job the owner asked about: 1,530 ft of 5" asks 3,213, not 6,426', () => {
    expect(Math.ceil((1530 / 10) * SNAP_FASTENERS_PER_10FT["5"])).toBe(3213);
    expect(Math.ceil((1540 / 10) * SNAP_FASTENERS_PER_10FT["6"])).toBe(3234);
  });
});
