/**
 * "Before the bid" (owner, Dec 3, 2026: "can you make a popup occur if someone tries to make a bid
 * without selecting a roof system?", then "go with A and include the drains"). Create bid on a
 * takeoff whose Setup has not said the roof (roof system, attachment, mil, colour, deck) asks
 * first: a bid takes its materials from the takeoff's Setup, and with none it quietly started
 * on Duro-Last, 40 mil, White, on a wood deck. A takeoff opened from a ticket's Aerial always
 * starts with an empty Setup.
 *
 * The same popup asks the drains' four picks when a drain on the takeoff has no boot or ring:
 * without them the bid cannot price a drain and lists it to add by hand. The picks fill only what
 * each drain is missing, and become the Setup's drain defaults. They may be left blank; the
 * drains then stay on the bid's add-by-hand list, as before.
 *
 * What is answered is saved on the takeoff, so the next Create bid does not ask again. Update
 * bid (a copy's) never asks: that bid already has its roof. Pure: the rules and the words.
 */
import type { DrainPicks } from "@/components/takeoff/shapes";
import type { CountAttrs, TakeoffObject, TakeoffSetup } from "./model";

/** The roof answers a bid needs from the Setup, in the order the popup asks them. */
export const ROOF_ANSWERS = ["roofSystem", "attachment", "thickness", "color", "deckType"] as const;
export type RoofAnswer = (typeof ROOF_ANSWERS)[number];

/** What a roof answer is called in the popup's message. */
export const ROOF_ANSWER_WORDS: Record<RoofAnswer, string> = {
  roofSystem: "roof system",
  attachment: "attachment",
  thickness: "membrane mil",
  color: "colour",
  deckType: "deck type",
};

const isDrain = (o: TakeoffObject): o is Extract<TakeoffObject, { kind: "count" }> =>
  o.kind === "count" && o.attrs.role === "drain";

/** A drain the bid cannot price yet: no boot or no ring. */
export const drainNeedsPicks = (o: TakeoffObject): boolean =>
  isDrain(o) && !(o.attrs.bootSize && o.attrs.ringSize);

/** The roof answers the Setup is missing. */
export function missingRoofAnswers(setup: TakeoffSetup): RoofAnswer[] {
  return ROOF_ANSWERS.filter((k) => {
    const v = setup[k];
    return v === undefined || v === "" || (typeof v === "number" && !(v > 0));
  });
}

/** What Create bid must ask first, or null when it can go straight to the bid. */
export function bidAsk(
  setup: TakeoffSetup,
  objects: readonly TakeoffObject[],
): { roof: RoofAnswer[]; drains: number } | null {
  const roof = missingRoofAnswers(setup);
  const drains = objects.filter(drainNeedsPicks).length;
  return roof.length || drains ? { roof, drains } : null;
}

/** Why the popup's Create bid is still grey, or null when it can go. */
export function bidAskProblem(setup: TakeoffSetup): string | null {
  const roof = missingRoofAnswers(setup);
  if (!roof.length) return null;
  const words = roof.map((k) => ROOF_ANSWER_WORDS[k]);
  const list =
    words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
  return `Pick the ${list} first.`;
}

/**
 * The drains given the popup's picks: each drain with no boot or ring takes the picks it is
 * missing; what a drain already has is kept. Returns `objects` itself when nothing changed.
 */
export function drainsWithPicks(
  objects: readonly TakeoffObject[],
  picks: DrainPicks,
): readonly TakeoffObject[] {
  if (!Object.keys(picks).length) return objects;
  let changed = false;
  const out = objects.map((o) => {
    if (!drainNeedsPicks(o) || o.kind !== "count") return o;
    const attrs: CountAttrs = { ...o.attrs };
    if (!attrs.roofType && picks.roofType) attrs.roofType = picks.roofType;
    if (attrs.reuseRings === undefined && picks.reuseRings) attrs.reuseRings = true;
    if (!attrs.bootSize && picks.bootSize) attrs.bootSize = picks.bootSize;
    if (!attrs.ringSize && picks.ringSize) attrs.ringSize = picks.ringSize;
    changed = true;
    return { ...o, attrs };
  });
  return changed ? out : objects;
}

/** The popup's words. */
export const BID_ASK_TITLE = "Before the bid";
export const BID_ASK_ROOF =
  "The bid takes its roof from these answers. They are saved on the takeoff, so you are not asked again.";
export const drainsLine = (n: number): string =>
  `${n === 1 ? "1 drain has" : `${n} drains have`} no boot and ring. Pick them here and ${
    n === 1 ? "it comes" : "they come"
  } into the bid priced; leave them blank to add ${n === 1 ? "it" : "them"} by hand on the bid.`;
