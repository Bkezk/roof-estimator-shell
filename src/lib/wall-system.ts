/**
 * A wall on another roof system than its roof (owner, Dec 2, 2026: "go ahead and build the wall
 * system warning").
 *
 * Every wall has its own Roof System under Membrane Options, and a wall that has one keeps it
 * when the bid's Roof System is changed. On one job the bid was changed to Duro-Tech TPO and its
 * three walls stayed Duro-Last: the walls priced Duro-Last membrane and Duro-Last wall fasteners,
 * and nothing said so. Now the Parapets screen says it at the top and on the wall, and the save's
 * "Are you sure?" asks once (lib/bid-sanity.ts).
 *
 * Which differences are said. The old estimating program let a wall run any of its five Duro-Last
 * systems whatever the roof was (its per-wall Membrane Options), and the office's saved bids do
 * that on purpose: Duro-Last walls on a Duro-Bond roof. So a wall is said only when it and its roof
 * are not both among those five: a Duro-Last wall on a Duro-Tech TPO roof, a Duro-Tech wall on a
 * Duro-Last roof, a Non-DL TPO or EPDM wall on anything else. The roof is the bid's Roof System
 * and any Roof System a section has of its own: a wall that matches one of them is not said.
 *
 * Pure: no screen, no engine.
 */

/** The five systems of the old program: walls may mix among these without a word. */
export const LEGACY_DURO_LAST_SYSTEMS: readonly string[] = [
  "Duro-Last",
  "Duro-Bond",
  "Duro-Tuff",
  "Duro-Roof",
  "Duro-Fleece",
];

const legacy = (s: string) => LEGACY_DURO_LAST_SYSTEMS.includes(s);
const clean = (s: string | null | undefined) => (s ?? "").trim();

/** Does a wall on `wall` sit on a roof of `roof` without a word? */
export function wallFitsRoof(wall: string, roof: string): boolean {
  return wall === roof || (legacy(wall) && legacy(roof));
}

export interface WallOff {
  /** The wall's name as the screen shows it. */
  name: string;
  /** The wall's own Roof System. */
  wallSystem: string;
}

/**
 * The walls whose own Roof System does not fit the roof. A wall with no Roof System of its own
 * follows the bid and is never said.
 */
export function wallsOffSystem(
  bid: {
    roofSystem?: string | null;
    sections?: ReadonlyArray<{ roofSystem?: string | null }> | null;
  },
  walls: ReadonlyArray<{ name?: string | null; roofSystem?: string | null }>,
): WallOff[] {
  const roof = clean(bid.roofSystem);
  if (!roof) return [];
  const roofs = [roof, ...(bid.sections ?? []).map((s) => clean(s.roofSystem)).filter(Boolean)];
  const out: WallOff[] = [];
  walls.forEach((w, i) => {
    const own = clean(w.roofSystem);
    if (!own || roofs.some((r) => wallFitsRoof(own, r))) return;
    out.push({ name: clean(w.name) || `Parapet ${i + 1}`, wallSystem: own });
  });
  return out;
}

/** "Parapet 01", "Parapet 01 and Parapet 02", "Parapet 01, Parapet 02 and Parapet 03". */
function names(list: readonly string[]): string {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/** The walls grouped by their own system, in the order they first appear. */
function bySystem(off: readonly WallOff[]): Array<{ system: string; names: string[] }> {
  const out: Array<{ system: string; names: string[] }> = [];
  for (const w of off) {
    const g = out.find((x) => x.system === w.wallSystem);
    if (g) g.names.push(w.name);
    else out.push({ system: w.wallSystem, names: [w.name] });
  }
  return out;
}

/** What each wall prices by its own system: said under every warning. */
export const WALL_SYSTEM_WHY =
  "Each wall prices its membrane and its wall fasteners by its own roof system.";
/** Where it is changed. */
export const WALL_SYSTEM_FIX =
  "If that is not meant, open the wall's Membrane Options and press Use bid defaults, or pick the roof system there.";

/**
 * The line at the top of the Parapets screen, and the title of the save's warning:
 * "Parapet 01, Parapet 02 and Parapet 03 are set to Duro-Last. This bid is Duro-Tech TPO."
 */
export function wallsOffLine(roofSystem: string, off: readonly WallOff[]): string {
  if (!off.length) return "";
  const parts = bySystem(off).map(
    (g) => `${names(g.names)} ${g.names.length === 1 ? "is" : "are"} set to ${g.system}`,
  );
  return `${names(parts)}. This bid is ${clean(roofSystem)}.`;
}

/** The line on the wall itself: "This wall is Duro-Last. The bid is Duro-Tech TPO." */
export const wallOffLine = (wallSystem: string, roofSystem: string): string =>
  `This wall is ${wallSystem}. The bid is ${clean(roofSystem)}.`;
