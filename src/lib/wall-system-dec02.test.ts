/**
 * A wall on another roof system than its roof (owner, Dec 2, 2026: "go ahead and build the wall
 * system warning"). Nothing here exists in the code before.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { bidSanityWarnings, sanityFactsFromSaved, unacknowledged } from "@/lib/bid-sanity";
import {
  WALL_SYSTEM_FIX,
  WALL_SYSTEM_WHY,
  wallFitsRoof,
  wallOffLine,
  wallsOffLine,
  wallsOffSystem,
} from "@/lib/wall-system";

const walls = (sys?: string) =>
  ["Parapet 01", "Parapet 02", "Parapet 03"].map((name) => ({
    name,
    ...(sys ? { roofSystem: sys } : {}),
  }));

describe("which walls are said", () => {
  it("Duro-Last walls on a Duro-Tech TPO roof: all three", () => {
    expect(wallsOffSystem({ roofSystem: "Duro-Tech TPO" }, walls("Duro-Last"))).toEqual([
      { name: "Parapet 01", wallSystem: "Duro-Last" },
      { name: "Parapet 02", wallSystem: "Duro-Last" },
      { name: "Parapet 03", wallSystem: "Duro-Last" },
    ]);
  });
  it("Duro-Last walls on a Duro-Bond roof are not said: the old program's five mix freely", () => {
    expect(wallsOffSystem({ roofSystem: "Duro-Bond" }, walls("Duro-Last"))).toEqual([]);
    for (const a of ["Duro-Last", "Duro-Bond", "Duro-Tuff", "Duro-Roof", "Duro-Fleece"])
      for (const b of ["Duro-Last", "Duro-Bond", "Duro-Tuff", "Duro-Roof", "Duro-Fleece"])
        expect(wallFitsRoof(a, b)).toBe(true);
  });
  it("the web systems are said against anything but themselves", () => {
    expect(wallFitsRoof("Duro-Tech TPO", "Duro-Last")).toBe(false);
    expect(wallFitsRoof("Non-DL TPO", "Duro-Tech TPO")).toBe(false);
    expect(wallFitsRoof("EPDM Rubber", "Duro-Bond")).toBe(false);
    expect(wallFitsRoof("Duro-Tech TPO", "Duro-Tech TPO")).toBe(true);
  });
  it("a wall with no roof system of its own follows the bid and is never said", () => {
    expect(wallsOffSystem({ roofSystem: "Duro-Tech TPO" }, walls())).toEqual([]);
  });
  it("a wall that matches a section's own roof system is not said", () => {
    expect(
      wallsOffSystem(
        { roofSystem: "Duro-Tech TPO", sections: [{ roofSystem: "Duro-Last" }] },
        walls("Duro-Last"),
      ),
    ).toEqual([]);
  });
  it("a wall with no name is named by its place", () => {
    expect(
      wallsOffSystem({ roofSystem: "Duro-Last" }, [{}, { roofSystem: "EPDM Rubber" }]),
    ).toEqual([{ name: "Parapet 2", wallSystem: "EPDM Rubber" }]);
  });
});

describe("the words", () => {
  it("one line for the screen and the save", () => {
    const off = wallsOffSystem({ roofSystem: "Duro-Tech TPO" }, walls("Duro-Last"));
    expect(wallsOffLine("Duro-Tech TPO", off)).toBe(
      "Parapet 01, Parapet 02 and Parapet 03 are set to Duro-Last. This bid is Duro-Tech TPO.",
    );
    expect(wallsOffLine("Duro-Tech TPO", off.slice(0, 1))).toBe(
      "Parapet 01 is set to Duro-Last. This bid is Duro-Tech TPO.",
    );
    expect(
      wallsOffLine("Duro-Last", [
        { name: "A", wallSystem: "EPDM Rubber" },
        { name: "B", wallSystem: "Non-DL TPO" },
        { name: "C", wallSystem: "EPDM Rubber" },
      ]),
    ).toBe("A and C are set to EPDM Rubber and B is set to Non-DL TPO. This bid is Duro-Last.");
    expect(wallOffLine("Duro-Last", "Duro-Tech TPO")).toBe(
      "This wall is Duro-Last. The bid is Duro-Tech TPO.",
    );
    expect(WALL_SYSTEM_WHY).toBe(
      "Each wall prices its membrane and its wall fasteners by its own roof system.",
    );
    expect(WALL_SYSTEM_FIX).toContain("Use bid defaults");
  });
});

describe("the save asks once", () => {
  const saved = (roofSystem: string, wallSystem: string) => ({
    roofSystem,
    sections: [{ name: "Roof 1", length: 100, width: 100 }],
    parapets: walls(wallSystem).map((w) => ({ ...w, lengthFt: 100, verticalInches: 36 })),
  });
  it("a Duro-Tech bid with Duro-Last walls is asked about, with the walls named", () => {
    const w = bidSanityWarnings(sanityFactsFromSaved(saved("Duro-Tech TPO", "Duro-Last"), null));
    const ws = w.find((x) => x.id === "wall-system");
    expect(ws?.title).toBe(
      "Parapet 01, Parapet 02 and Parapet 03 are set to Duro-Last. This bid is Duro-Tech TPO.",
    );
    expect(ws?.detail).toBe(`${WALL_SYSTEM_WHY} ${WALL_SYSTEM_FIX}`);
    // Waved through once, it is not asked again for the same walls on the same roof.
    expect(unacknowledged(w, [ws!.key]).some((x) => x.id === "wall-system")).toBe(false);
    // A change of the roof asks again.
    const again = bidSanityWarnings(sanityFactsFromSaved(saved("Non-DL TPO", "Duro-Last"), null));
    expect(unacknowledged(again, [ws!.key]).some((x) => x.id === "wall-system")).toBe(true);
  });
  it("a Duro-Bond bid with Duro-Last walls is not asked", () => {
    const w = bidSanityWarnings(sanityFactsFromSaved(saved("Duro-Bond", "Duro-Last"), null));
    expect(w.some((x) => x.id === "wall-system")).toBe(false);
  });
});

describe("the Parapets screen", () => {
  it("says it at the top and on the wall", () => {
    const screen = readFileSync(
      resolve(process.cwd(), "src/components/parapets-screen.tsx"),
      "utf8",
    );
    expect(screen).toContain("data-walls-off-system");
    expect(screen).toContain("{wallsOffLine(p.bidDefaults.roofSystem, wallsOff)}");
    expect(screen).toContain("data-wall-off-system");
    expect(screen).toContain("{wallOffLine(thisWallOff.wallSystem, p.bidDefaults.roofSystem)}");
  });
});
