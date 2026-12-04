/**
 * Duro-Bond TPO: Duro-Tech TPO induction-welded to plates, as Duro-Bond is (owner, Dec 4, 2026:
 * "Duro tech has another attachment method that mimics durabond where the material is welded to
 * plates. we need to make another attachment method option called Durabond TPO for duro tech that
 * calculates the same and uses induction plates rather than poly plates", then "1. yes keep duro
 * techs roll layout 2. yes count them the way durotech counts now. 3. give it its own numbers but
 * prefill it to match durobond to start. 4. durobond").
 *
 * A third "Attached With" choice on a Duro-Tech TPO roof. The section stays Duro-Tech TPO,
 * mechanically attached (`attachment: "mechanical"`), with `duroBondTpo: true` beside it, so every
 * mechanical path (vents, proposal words, warranty, mil and sheet choices, the Duro-Tech labor
 * table) is as it was. What follows Duro-Bond: plates per 4×8 board from Duro-Bond's fastener
 * table (`LOOKUP_RS_ID`), induction plates instead of poly plates and no membrane screws in rows,
 * boards held by the plates ("Section Fastened w/ Durobond": layout labor only), and the Duro-Bond
 * section labor (layout hours per 2,500 sq ft plus minutes per plate by deck) from its own numbers
 * (`DURO_BOND_TPO_COMBO`, prefilled from Duro-Bond's). What stays Duro-Tech: the membrane's price
 * and roll layout, its thickness labor, and walls (a wall never takes the flag).
 */

import { LEGACY_ROOF_SYSTEM_IDS } from "./fastener-spacing";

/** The choice's name in the Attached With lists and the bid summary. */
export const DURO_BOND_TPO_LABEL = "Duro-Bond TPO";
/** The roof system it belongs to. */
export const DURO_BOND_TPO_SYSTEM = "Duro-Tech TPO";
/** Its own labor numbers: rdl_combos roof_system "Duro-Tech TPO", attachment "durobond". */
export const DURO_BOND_TPO_ATTACHMENT_KEY = "durobond";
export const DURO_BOND_TPO_COMBO = `${DURO_BOND_TPO_SYSTEM}|${DURO_BOND_TPO_ATTACHMENT_KEY}`;
/** The legacy Duro-Bond roof system id: its plates-per-4×8 rows in mech_fastener_lookup. */
export const LOOKUP_RS_ID = 2;

/** Is a section, resolved, Duro-Bond TPO? Only on Duro-Tech TPO, mechanically attached. */
export function isDuroBondTpo(
  roofSystem: string,
  attachment: string,
  flag: boolean | undefined,
): boolean {
  return roofSystem === DURO_BOND_TPO_SYSTEM && attachment === "mechanical" && flag === true;
}

/**
 * The thickness Duro-Bond's plate table is read at. It has rows for 40, 50 and 60 mil (40 and
 * 50 read the same); Duro-Tech comes in 45, 60 and 80. 45 reads 50 and 80 reads 60, the
 * thickest Duro-Bond lists.
 */
export function duroBondLookupThickness(mil: number): number {
  if (mil === 45) return 50;
  if (mil > 60) return 60;
  return mil;
}

/**
 * Where the fastener table is read for a section: its own roof system and thickness, or
 * Duro-Bond's plates per 4×8 at the matching thickness for Duro-Bond TPO. `rsId` is undefined
 * for a system the table does not know.
 */
export function fastenerLookupKey(
  sys: { roofSystem: string; attachment: string; duroBondTpo?: boolean },
  thickness: number,
): { rsId: number | undefined; thickness: number } {
  if (sys.duroBondTpo) return { rsId: LOOKUP_RS_ID, thickness: duroBondLookupThickness(thickness) };
  return { rsId: LEGACY_ROOF_SYSTEM_IDS[sys.roofSystem], thickness };
}

/** The system's name in a fastener message: "Duro-Bond TPO" for it, else the roof system. */
export const fastenerSystemName = (sys: { roofSystem: string; duroBondTpo?: boolean }): string =>
  sys.duroBondTpo ? DURO_BOND_TPO_LABEL : sys.roofSystem;
