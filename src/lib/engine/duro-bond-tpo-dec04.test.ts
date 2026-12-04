/**
 * Duro-Bond TPO (owner, Dec 4, 2026: "we need to make another attachment method option called
 * Durabond TPO for duro tech that calculates the same and uses induction plates rather than poly
 * plates", then "1. yes keep duro techs roll layout 2. yes count them the way durotech counts now.
 * 3. give it its own numbers but prefill it to match durobond to start. 4. durobond").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { attachedWithLabel, attachedWithOptions } from "./adapters";
import { effectiveLayerAttachment, resolveSectionSystem } from "./bid-builder";
import {
  DURO_BOND_TPO_COMBO,
  DURO_BOND_TPO_LABEL,
  duroBondLookupThickness,
  fastenerLookupKey,
  isDuroBondTpo,
} from "./duro-bond-tpo";
import type { MechFastenerRow } from "./fastener-spacing";
import { derivedSpacing } from "@/lib/section-chain";

const tech = { roofSystem: "Duro-Tech TPO", attachment: "mechanical" as const };

describe("which sections are Duro-Bond TPO", () => {
  it("only Duro-Tech TPO, mechanically attached, with the choice made", () => {
    expect(isDuroBondTpo("Duro-Tech TPO", "mechanical", true)).toBe(true);
    expect(isDuroBondTpo("Duro-Tech TPO", "adhered", true)).toBe(false);
    expect(isDuroBondTpo("Duro-Last", "mechanical", true)).toBe(false);
    expect(isDuroBondTpo("Duro-Tech TPO", "mechanical", undefined)).toBe(false);
  });
  it("a section takes the bid's choice unless it says its own; the plate table is Duro-Bond's", () => {
    const sys = resolveSectionSystem({ ...tech, duroBondTpo: true }, {});
    expect(sys).toMatchObject({ duroBondTpo: true, duroBond: true, lookupRsId: 2, rsId: 6 });
    // The labor table, membrane and walls stay Duro-Tech TPO's mechanical.
    expect(sys.comboKey).toBe("Duro-Tech TPO|mechanical");
    expect(
      resolveSectionSystem({ ...tech, duroBondTpo: true }, { duroBondTpo: false }),
    ).toMatchObject({ duroBondTpo: false, duroBond: false, lookupRsId: 6 });
    // A flag left behind after the section moved to another system does nothing.
    expect(
      resolveSectionSystem(tech, { roofSystem: "Duro-Last", duroBondTpo: true }).duroBond,
    ).toBe(false);
    // Duro-Bond itself is as it was.
    expect(
      resolveSectionSystem({ roofSystem: "Duro-Bond", attachment: "mechanical" }, {}),
    ).toMatchObject({ duroBond: true, duroBondTpo: false, lookupRsId: 2 });
  });
  it("its boards are held by the plates, as on Duro-Bond", () => {
    const layer = {
      board: '1/2" ISO',
      attachment: "mechanical" as const,
      fastenersPerBoard: 0,
      adhesiveName: "",
      substrate: "",
    };
    expect(
      effectiveLayerAttachment(
        layer,
        resolveSectionSystem({ ...tech, duroBondTpo: true }, {}).duroBond,
      ),
    ).toBe("durobond");
    expect(effectiveLayerAttachment(layer, resolveSectionSystem(tech, {}).duroBond)).toBe(
      "mechanical",
    );
  });
});

describe("the plate table", () => {
  it("Duro-Tech's 45 mil reads Duro-Bond's 50, 80 reads 60, 60 reads 60", () => {
    expect(duroBondLookupThickness(45)).toBe(50);
    expect(duroBondLookupThickness(60)).toBe(60);
    expect(duroBondLookupThickness(80)).toBe(60);
    expect(fastenerLookupKey({ ...tech, duroBondTpo: true }, 45)).toEqual({
      rsId: 2,
      thickness: 50,
    });
    expect(fastenerLookupKey(tech, 45)).toEqual({ rsId: 6, thickness: 45 });
  });
  it("the Sections screen derives plates per 4×8 from Duro-Bond's rows", () => {
    const rows: MechFastenerRow[] = [
      {
        roofSystemId: 2,
        membraneThickness: 50,
        designTable: 60,
        tabSpacing: -1,
        pullTest: 300,
        fieldSpacing: 6,
        perimSpacing: 8,
        cornerSpacing: 10,
      },
      {
        roofSystemId: 6,
        membraneThickness: -1,
        designTable: 60,
        tabSpacing: -1,
        pullTest: 300,
        fieldSpacing: 18,
        perimSpacing: 12,
        cornerSpacing: 9,
      },
    ];
    const s = { thickness: 45, designTable: 60, fieldLap: 120, pullTest: 425 } as Parameters<
      typeof derivedSpacing
    >[1];
    expect(derivedSpacing(rows, s, { ...tech, duroBondTpo: true })).toEqual({
      fastenerOc: 6,
      perimFastenerOc: 8,
      cornerFastenerOc: 10,
    });
    expect(derivedSpacing(rows, s, tech)).toEqual({
      fastenerOc: 18,
      perimFastenerOc: 12,
      cornerFastenerOc: 9,
    });
  });
});

describe("the Attached With choice", () => {
  it("a Duro-Tech roof offers it after its fasteners; a wall and other systems never do", () => {
    const roof = attachedWithOptions(null, "Duro-Tech TPO", "roof");
    expect(roof.slice(0, 2)).toEqual([
      { label: "Duro-Tech TPO Fasteners", attachment: "mechanical", adhesiveName: "" },
      { label: DURO_BOND_TPO_LABEL, attachment: "mechanical", adhesiveName: "", duroBondTpo: true },
    ]);
    expect(DURO_BOND_TPO_LABEL).toBe("Duro-Bond TPO");
    expect(attachedWithOptions(null, "Duro-Tech TPO", "wall").some((o) => o.duroBondTpo)).toBe(
      false,
    );
    expect(attachedWithOptions(null, "Duro-Last", "roof").some((o) => o.duroBondTpo)).toBe(false);
    expect(attachedWithLabel(roof, "mechanical", "", true)).toBe("Duro-Bond TPO");
    expect(attachedWithLabel(roof, "mechanical", "")).toBe("Duro-Tech TPO Fasteners");
  });
});

describe("its own labor numbers", () => {
  it("rdl_combos Duro-Tech TPO / durobond, prefilled from Duro-Bond's, edited on Estimate Pricing", () => {
    expect(DURO_BOND_TPO_COMBO).toBe("Duro-Tech TPO|durobond");
    const m = readFileSync("supabase/migrations/20261204200000_duro_bond_tpo_labor.sql", "utf8");
    expect(m).toContain("'duro_bond_base_labor', db.data -> 'duro_bond_base_labor'");
    expect(m).toContain("where db.roof_system = 'Duro-Bond' and db.attachment = 'mechanical'");
    const editor = readFileSync("src/components/rdl-editor.tsx", "utf8");
    expect(editor).toContain("{c.roof_system} — {comboAttachmentLabel(c.attachment)}");
  });
  it("walls never take it: the wall pickers and parapet defaults are not handed the choice", () => {
    const est = readFileSync("src/routes/estimate.tsx", "utf8");
    const para = est.slice(est.indexOf("<ParapetsScreen"), est.indexOf("<ParapetsScreen") + 600);
    expect(para).not.toContain("duroBondTpo");
  });
});
