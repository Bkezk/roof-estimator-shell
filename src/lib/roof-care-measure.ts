/**
 * Roof Care › Measure on the aerial (owner, Nov 30, 2026: "we should probably have a button
 * beside the manager confirm button that pulls up the aerial imagery of the building with the
 * drawing tools so they can get the Sq footage", then "go on the aerial pictures measure button
 * please").
 *
 * A manager or an admin confirms a plan's roof size, or corrects it, and until now had nothing
 * on that screen to measure with. The button opens one window with the property's straight-down
 * picture and the ticket Aerial's own Area tool (src/lib/aerial-area.ts, aerial-markup.ts,
 * aerial-geo.ts: the same view, the same drawing, the same square feet). This file is the
 * window's rules and words: what it says, what "Use N sq ft" hands over, and which picture a
 * property gets. Pure: no I/O, no React.
 *
 * NOTHING is stored by the measure window: no drawing is saved and no row is written. What a
 * measurement leaves behind is the size in the correction's box and the note that goes with the
 * correction ("Measured on the aerial picture: N sq ft."), and both are only saved by the
 * correction's own Save.
 */
import { areaLabel } from "@/lib/aerial-area";
import type { AerialBuilding } from "@/lib/aerial-markup";
import { stateCode } from "@/lib/prospect";
import { mapRoofSize, SIZE_CONFIRM_LABEL } from "@/lib/roof-care-plan";

/** The button, beside Confirm the roof size and beside the correction's size box. */
export const MEASURE_LABEL = "Measure on the aerial";
export const MEASURE_TITLE = "Measure the roof on the aerial picture";
/** Under the title: how to draw, and that nothing here is kept. */
export const MEASURE_HOW =
  "Draw around each part of the roof and the sizes are added up. Nothing is saved here: the size goes to the plan only when you press Use, then Save.";
/** The Area tool's own hint, as the ticket's Aerial says it. */
export const MEASURE_AREA_HINT =
  "Tap each corner, or hold and drag for a rectangle. Tap the first corner, double-tap or right-click to finish · Esc cancels.";
/** With the Move tool picked: how to get back to drawing. */
export const MEASURE_MOVE_HINT = "Drag the picture to move it. Press Area to draw again.";
/** Under the list of areas, as the ticket's Aerial says it. */
export const MEASURE_FLAT_NOTE = "Measured on the aerial: flat, as seen from above (no pitch).";
export const MEASURE_NOTHING_DRAWN = "Nothing is drawn yet.";
export const MEASURE_START_OVER = "Start over";
export const MEASURE_CLOSE = "Close";
export const MEASURE_FINDING = "Finding the building…";
/**
 * Under the list while a shape is still being drawn (Nov 30, 2026 audit, fault 2). A shape in
 * progress is filled and shows its sq ft on the picture, but only a finished area is counted:
 * "Use N sq ft" left it out and said nothing. Use is off until it is finished or dropped.
 */
export const MEASURE_FINISH_FIRST =
  "Finish the area you are drawing before you use the size: tap its first corner. To drop it, press Undo until it is gone.";
/** Asked before Close, the × or Esc throws finished areas away (fault 15b). */
export const MEASURE_CLOSE_ASK = "Close without using this size? The areas you drew are not kept.";
/** The state's picture did not come in: nothing to measure on (fault 15d). */
export const MEASURE_PICTURE_OFF = "The aerial picture did not load. Try again.";
export const MEASURE_TRY_AGAIN = "Try again";

/**
 * Did the picture fail to load? Said when more than half of the tiles in view failed. One tile
 * missing at an edge does not stop a measurement, and near the Kentucky / Tennessee line two
 * states' pictures are drawn over each other, where one state's tiles may all be missing while
 * the other's show the roof: that is half, and it is not a failure. The tally is the picture's
 * own (Stage's onPicture in components/service/aerial-markup.tsx).
 */
export function pictureDidNotLoad(t: { tiles: number; failed: number }): boolean {
  return t.tiles > 0 && t.failed * 2 > t.tiles;
}

/**
 * A new answer about the same property frames the picture again only when its point moved
 * (fault 13: an address corrected while the window was open). The same point keeps the picture
 * and the drawing as they are.
 */
export const pictureKey = (at: { lat: number; lng: number } | null | undefined): string =>
  at ? `${at.lat},${at.lng}` : "none";

/** The dashed outline on the picture. */
export const MEASURE_GUIDE_NOTE =
  "The dashed line is the map's own outline of the building. It is a guide and is not counted.";

const sqftWords = (n: number) => Math.round(n).toLocaleString("en-US");
/** A size from the map is an outline's area: said as "about", to the hundred, as everywhere. */
const mapWords = (n: number) => sqftWords(Math.round(n / 100) * 100);

/**
 * The line at the top of the window: what the plan has now and what the map shows.
 * "The plan has 25,000 sq ft. The map shows about 24,300 sq ft."
 */
export function measureLead(planSqft: number, mapSqft: number | null | undefined): string {
  const plan = `The plan has ${sqftWords(planSqft)} sq ft.`;
  return mapSqft != null && Number.isFinite(mapSqft) && mapSqft > 0
    ? `${plan} The map shows about ${mapWords(mapSqft)} sq ft.`
    : `${plan} The map has no size for this roof.`;
}

/**
 * What was drawn, as a size to use: the total to the whole square foot, or null when nothing
 * is drawn. The total is the Area tool's own (areaRows: each area's rounded sq ft, added up),
 * so the number on the button is the number under the picture.
 */
export function measuredSqft(total: number | null | undefined): number | null {
  if (total == null || !Number.isFinite(total)) return null;
  const n = Math.round(total);
  return n > 0 ? n : null;
}

/** "Use 4,680 sq ft"; with nothing drawn the button is off and names no size. */
export function measuredUseLabel(total: number | null | undefined): string {
  const n = measuredSqft(total);
  return n == null ? "Use this size" : `Use ${areaLabel(n)}`;
}

/** The note that goes with a correction made from a measurement: its only record. */
export const measuredNote = (sqft: number): string =>
  `Measured on the aerial picture: ${sqftWords(sqft)} sq ft.`;

const OWN_NOTE = /^Measured on the aerial picture: [\d,]+ sq ft\.$/;

/**
 * "Use N sq ft" inside Correct the roof size: N into the size box, and the note into the note
 * box when that box is empty. A note the window itself wrote at an earlier measurement is
 * brought up to the new size; a note a person typed is never touched. Nothing is saved.
 */
export function measuredIntoBox(sqft: number, noteNow: string): { text: string; note: string } {
  const typed = noteNow.trim();
  return {
    text: String(Math.round(sqft)),
    note: !typed || OWN_NOTE.test(typed) ? measuredNote(sqft) : noteNow,
  };
}

/** Said when the measured size is the one the plan already has. */
export const MEASURE_SAME = `That is the size the plan already has. Press ${SIZE_CONFIRM_LABEL}.`;

/**
 * "Use N sq ft" beside Confirm the roof size: the correction opens with N in its box, unless N
 * is the size the plan already has. Then there is nothing to correct, and the person is told to
 * confirm it.
 */
export function measuredBesideConfirm(
  sqft: number,
  planSqft: number,
): { kind: "same"; say: string } | { kind: "correct"; sqft: number } {
  const n = Math.round(sqft);
  return n === Math.round(planSqft)
    ? { kind: "same", say: MEASURE_SAME }
    : { kind: "correct", sqft: n };
}

// ── Which picture a property gets ───────────────────────────────────────────────────────────

/** Why no picture can be shown. */
export type NoPicture = "outside" | "not_placed";

/** One plain sentence, and the window then offers only Close. */
export const NO_PICTURE_LINES: Record<NoPicture, string> = {
  outside:
    "There is no aerial picture for this property: our pictures cover Kentucky and Tennessee only.",
  not_placed:
    "The map could not find this property's address, so there is no aerial picture to measure on.",
};

/** What the window is told about a property (roofCareMeasureAerial). Read only. */
export interface MeasureAerial {
  /** Why there is no picture; null when there is one. */
  none: NoPicture | null;
  /** Where the picture is centred when the building has no outline. */
  at: { lat: number; lng: number } | null;
  /** The building's stored outline: the faint guide. Never counted as a measured area. */
  footprint: AerialBuilding["footprint"];
  /** The building's own state, then the address's: which state's pictures are drawn. */
  buildingState: "KY" | "TN" | null;
  addressState: "KY" | "TN" | null;
  /** The size the map has for the roof, to the hundred; null when it has none. */
  map_sqft: number | null;
  /** False when the building was found by the property's name and not by its address. */
  sure: boolean;
}

const covered = (s: string | null | undefined): "KY" | "TN" | null => {
  const c = stateCode(s);
  return c === "KY" || c === "TN" ? c : null;
};

/** True for a state our pictures do not cover ("OH"); false for Kentucky, Tennessee or none said. */
export function outsidePictures(state: string | null | undefined): boolean {
  const c = stateCode(state);
  return !!c && c !== "KY" && c !== "TN";
}

/**
 * The picture for a property, from what the address finder answered (aerialForAddress: the same
 * lookup the ticket's Aerial and the sign-up's map size use):
 *  - a state other than Kentucky and Tennessee: no picture;
 *  - a building found: framed on its outline (or centred on its point when it has none);
 *  - nothing found, but the property's record holds a point in Kentucky or Tennessee: centred
 *    there;
 *  - else it cannot be placed: no picture.
 */
export function measurePicture(a: {
  /** The property's state box, else the state its address line ends in. */
  state: string | null | undefined;
  /** The point kept on the property's record, when it has one. */
  point: { lat: number | null | undefined; lng: number | null | undefined } | null | undefined;
  found:
    | {
        lat: number;
        lng: number;
        footprint: AerialBuilding["footprint"];
        state: "KY" | "TN" | null;
        areaSqFt: number | null;
      }
    | null
    | undefined;
  note: string | null | undefined;
  addressState: "KY" | "TN" | null | undefined;
  /** The size kept on the property by an earlier lookup (crm_sites.map_roof_sqft). */
  keptSqft: number | null | undefined;
}): MeasureAerial {
  const none = (why: NoPicture): MeasureAerial => ({
    none: why,
    at: null,
    footprint: null,
    buildingState: null,
    addressState: null,
    map_sqft: null,
    sure: true,
  });
  if (outsidePictures(a.state)) return none("outside");
  const kept = mapRoofSize({ areaSqFt: a.keptSqft == null ? null : Number(a.keptSqft) }, null);
  const addressState = a.addressState ?? covered(a.state);
  if (a.found && Number.isFinite(a.found.lat) && Number.isFinite(a.found.lng)) {
    const now = mapRoofSize(a.found, a.note);
    // The finder's own words for a building matched by the property's name (aerial-fallbacks.ts).
    const sure = !/^found by name/i.test((a.note ?? "").trim());
    return {
      none: null,
      at: { lat: a.found.lat, lng: a.found.lng },
      footprint: a.found.footprint,
      buildingState: a.found.state,
      addressState,
      map_sqft: (now ?? kept)?.sqft ?? null,
      sure,
    };
  }
  const lat = a.point?.lat;
  const lng = a.point?.lng;
  // A point with no state said could be anywhere: only one in Kentucky or Tennessee is drawn.
  if (
    lat != null &&
    lng != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    covered(a.state)
  )
    return {
      none: null,
      at: { lat, lng },
      footprint: null,
      buildingState: null,
      addressState,
      map_sqft: kept?.sqft ?? null,
      sure: true,
    };
  return none("not_placed");
}

/**
 * A line under the picture when it may not be framed on the right roof: no outline to frame
 * (the picture is centred on a point), or a building found by the property's name. Null when
 * the picture is framed on the outline found at the address.
 */
export function pictureNote(a: Pick<MeasureAerial, "footprint" | "sure">): string | null {
  if (!a.footprint)
    return "The map has no outline for this building, so the picture is centred on its address. Move the picture to the roof if it is not on it.";
  if (!a.sure)
    return "This building was found by the property's name. Check it is the right building before you measure.";
  return null;
}

// ── The note that goes to Save (Nov 30, 2026, the audit's 15c) ──────────────────────────────

/**
 * The note saved with a corrected size. "Use N sq ft" writes the window's own sentence, which
 * names N. When the person then types another size over it and saves, the record read
 * "corrected to 30,000" with a note naming 24,310. So at Save the window's own sentence goes
 * only with the size it names: when the box no longer holds that size, the sentence is dropped.
 * A note the person typed or edited is theirs, and is saved as it is.
 */
export function noteForSave(note: string, sqft: number | null | undefined): string {
  const typed = note.trim();
  if (!OWN_NOTE.test(typed)) return typed;
  return sqft != null && Number.isFinite(sqft) && typed === measuredNote(sqft) ? typed : "";
}
