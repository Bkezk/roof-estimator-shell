/**
 * Duro-Tech walls count their wall-tab fasteners as Duro-Last walls do (owner, Dec 2, 2026:
 * "Duro tech should mirror durolast for those fasteners counts"). Until then a Duro-Tech wall
 * borrowed the Duro-Tuff rule, a row every 24" of girth at 15", and the three walls of one job
 * asked for 3,607 where Duro-Last asked for 2,643.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { parapetEdgeFasteners, parapetEdgeFastenersCount, wallTabsAsDuroLast } from "./accessories";

// The three walls of the job the owner asked about: length, pieces, 6" skirt, vertical.
const wall = (lengthFt: number, pieces: number, verticalInches: number) =>
  ({
    id: `w${lengthFt}`,
    name: "Wall",
    lengthFt,
    pieces,
    skirtInches: 6,
    cantInches: 0,
    verticalInches,
    wallTopInches: 0,
    dropInches: 0,
    girthInches: 6,
  }) as never;
const walls = [wall(630, 10, 102), wall(430, 15, 36), wall(130, 6, 66)];

describe("a Duro-Tech wall counts as a Duro-Last wall", () => {
  it("mechanical: the same count, wall by wall", () => {
    const each = (sys: string) => walls.map((w) => parapetEdgeFasteners(w, sys, "mechanical"));
    expect(each("Duro-Last")).toEqual([1923, 446, 274]);
    expect(each("Duro-Tech TPO")).toEqual([1923, 446, 274]);
    expect(parapetEdgeFastenersCount(walls, "Duro-Tech TPO", "mechanical")).toBe(2643);
  });
  it("adhered: the same count", () => {
    expect(parapetEdgeFastenersCount(walls, "Duro-Tech TPO", "adhered")).toBe(
      parapetEdgeFastenersCount(walls, "Duro-Last", "adhered"),
    );
  });
  it("a wall of 30 inches or less has no tabs", () => {
    expect(parapetEdgeFasteners(wall(100, 1, 30), "Duro-Tech TPO", "mechanical")).toBe(0);
  });
  it("a wall's own roof system decides, over the bid's", () => {
    const own = { ...(walls[0] as unknown as object), roofSystem: "Duro-Tech TPO" } as never;
    expect(parapetEdgeFastenersCount([own], "Duro-Tuff", "mechanical")).toBe(1923);
  });
  it("the other roll-goods systems keep the rule they had", () => {
    for (const sys of ["Duro-Tuff", "Non-DL TPO", "EPDM Rubber"])
      expect(parapetEdgeFastenersCount(walls, sys, "mechanical")).toBe(3607);
    expect(wallTabsAsDuroLast("Duro-Tuff")).toBe(false);
    expect(wallTabsAsDuroLast("Duro-Last")).toBe(true);
    expect(wallTabsAsDuroLast("Duro-Tech TPO")).toBe(true);
  });
  it("the Parapets screen's no-tabs line says it for Duro-Tech too", () => {
    const screen = readFileSync(
      resolve(process.cwd(), "src/components/parapets-screen.tsx"),
      "utf8",
    );
    expect(screen).toContain(
      "{wallTabsAsDuroLast(ps.roofSystem) && (w.verticalInches ?? 0) <= 30 ? (",
    );
    expect(screen).not.toContain('{ps.roofSystem === "Duro-Last" && (w.verticalInches ?? 0) <= 30');
  });
});
