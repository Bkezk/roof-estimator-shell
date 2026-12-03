/**
 * "Before the bid" on Create bid (owner, Dec 3, 2026: "can you make a popup occur if someone tries
 * to make a bid without selecting a roof system?", then "go with A and include the drains").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  bidAsk,
  bidAskProblem,
  drainNeedsPicks,
  drainsLine,
  drainsWithPicks,
  missingRoofAnswers,
} from "./bid-ask";
import type { TakeoffObject, TakeoffSetup } from "./model";

const full: TakeoffSetup = {
  roofSystem: "Duro-Tech TPO",
  attachment: "mechanical",
  thickness: 60,
  color: "White",
  deckType: "Steel",
};
const drain = (id: string, attrs: Record<string, unknown> = {}): TakeoffObject =>
  ({
    id,
    kind: "count",
    page: 0,
    points: [[1, 1]],
    attrs: { name: id, role: "drain", ...attrs },
  }) as TakeoffObject;
const curb = {
  id: "c",
  kind: "count",
  page: 0,
  points: [[2, 2]],
  attrs: { name: "Curb 1", role: "curb" },
} as TakeoffObject;

describe("when Create bid asks first", () => {
  it("an empty Setup asks for the roof system, attachment, mil, colour and deck", () => {
    expect(missingRoofAnswers({})).toEqual([
      "roofSystem",
      "attachment",
      "thickness",
      "color",
      "deckType",
    ]);
    expect(bidAsk({}, [])).toEqual({
      roof: ["roofSystem", "attachment", "thickness", "color", "deckType"],
      drains: 0,
    });
  });
  it("a Setup that has said the roof and drains that are picked go straight to the bid", () => {
    expect(bidAsk(full, [curb, drain("d", { bootSize: "B", ringSize: "R" })])).toBeNull();
  });
  it("a drain with no boot or ring asks too, even when the roof is said", () => {
    expect(bidAsk(full, [drain("d1"), drain("d2", { bootSize: "B" }), curb])).toEqual({
      roof: [],
      drains: 2,
    });
    expect(drainNeedsPicks(curb)).toBe(false);
  });
  it("the popup's Create bid waits for the roof answers, said in words", () => {
    expect(bidAskProblem({})).toBe(
      "Pick the roof system, attachment, membrane mil, colour and deck type first.",
    );
    expect(
      bidAskProblem({
        roofSystem: "Duro-Tech TPO",
        attachment: "mechanical",
        thickness: 60,
        color: "White",
      }),
    ).toBe("Pick the deck type first.");
    expect(bidAskProblem(full)).toBeNull();
  });
});

describe("the drains' picks", () => {
  it("fill only what each drain is missing, and leave a picked drain and every other count alone", () => {
    const picks = {
      roofType: "Built-up",
      reuseRings: true,
      bootSize: "4in boot",
      ringSize: "4in ring",
    };
    const objs = [
      drain("d1"),
      drain("d2", { bootSize: "6in boot" }),
      drain("d3", { bootSize: "B", ringSize: "R" }),
      curb,
    ];
    const out = drainsWithPicks(objs, picks);
    expect(out[0]!.attrs).toMatchObject({
      roofType: "Built-up",
      reuseRings: true,
      bootSize: "4in boot",
      ringSize: "4in ring",
    });
    expect(out[1]!.attrs).toMatchObject({ bootSize: "6in boot", ringSize: "4in ring" });
    expect(out[2]).toBe(objs[2]);
    expect(out[3]).toBe(curb);
  });
  it("blank picks change nothing: the drains stay on the bid's add-by-hand list", () => {
    const objs = [drain("d1")];
    expect(drainsWithPicks(objs, {})).toBe(objs);
  });
  it("say how many and what happens", () => {
    expect(drainsLine(1)).toBe(
      "1 drain has no boot and ring. Pick them here and it comes into the bid priced; leave them blank to add it by hand on the bid.",
    );
    expect(drainsLine(3)).toContain("3 drains have no boot and ring.");
  });
});

describe("the takeoff screen", () => {
  const editor = readFileSync("src/components/takeoff/editor.tsx", "utf8");
  it("Create bid asks first; Update bid never asks", () => {
    expect(editor).toContain("if (!bidId && !asked) {");
    expect(editor).toContain("const need = bidAsk(setup, objectsRef.current);");
    expect(editor).toContain("commit((os) => drainsWithPicks(os, picks) as TakeoffObject[]);");
  });
  it("the popup asks the Setup tab's own roof questions", () => {
    const dialog = readFileSync("src/components/takeoff/bid-ask-dialog.tsx", "utf8");
    expect(dialog).toContain("<RoofMembraneGroup setup={draft} onChange={setDraft} />");
    expect(dialog).toContain("<DeckTypeField setup={draft} onChange={setDraft} />");
    const tab = readFileSync("src/components/takeoff/setup-tab.tsx", "utf8");
    expect(tab).toContain("<RoofMembraneGroup setup={setup} onChange={onChange} />");
  });
});
