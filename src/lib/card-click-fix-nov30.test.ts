/**
 * Clicks on a property card that must not open the property (the audit of Nov 30, 2026,
 * fault 12).
 *
 * Before, the card opened its page for:
 *  - a click on a greyed-out button (Care Plan while it is off). A button that is off takes no
 *    pointer (ui/button.tsx: disabled:pointer-events-none), so the click landed on the card
 *    under it. Seen in a browser by the lead;
 *  - a click with Ctrl, Cmd, Shift or Alt held: the page opened in the same tab;
 *  - the second click of a double-click;
 *  - a click on the card's ground while a box on the card was being typed in: what was typed
 *    was lost.
 * Every "now" test fails on the code before. A plain click on the card's own ground still opens
 * it, and the title is still a link.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CARD_KEEPS,
  CARD_OFF,
  cardClickOpens,
  cardOffBoxes,
  typingInCard,
  type ScreenBox,
} from "@/lib/card-click";

/** A click on the card's own ground, at a point on the screen. */
const ground = (more: object = {}) => ({
  target: { closest: () => null },
  currentTarget: { contains: () => true },
  button: 0,
  detail: 1,
  clientX: 400,
  clientY: 300,
  ...more,
});
/** The Care Plan button, greyed out, where it sits on the card. */
const carePlan: ScreenBox = { left: 380, top: 280, right: 470, bottom: 316 };

describe("a plain click on the card's ground", () => {
  it("still opens the property", () => {
    expect(cardClickOpens(ground())).toBe(true);
    expect(cardClickOpens(ground(), "", {})).toBe(true);
    expect(cardClickOpens(ground(), "", { offBoxes: [], typing: false })).toBe(true);
  });
});

describe("a greyed-out button", () => {
  it("a click inside its box does not open the property", () => {
    expect(cardClickOpens(ground(), "", { offBoxes: [carePlan] })).toBe(false);
    // On its very edge too.
    expect(
      cardClickOpens(ground({ clientX: 380, clientY: 316 }), "", { offBoxes: [carePlan] }),
    ).toBe(false);
  });
  it("a click beside it does", () => {
    expect(
      cardClickOpens(ground({ clientX: 379, clientY: 300 }), "", { offBoxes: [carePlan] }),
    ).toBe(true);
    expect(
      cardClickOpens(ground({ clientX: 400, clientY: 317 }), "", { offBoxes: [carePlan] }),
    ).toBe(true);
  });
  it("any of several is checked", () => {
    const other: ScreenBox = { left: 500, top: 280, right: 560, bottom: 316 };
    expect(
      cardClickOpens(ground({ clientX: 530, clientY: 290 }), "", { offBoxes: [carePlan, other] }),
    ).toBe(false);
  });
  it("the card's handler finds them on the page: every button and box that is off", () => {
    expect(CARD_OFF).toBe("button:disabled, input:disabled, select:disabled, textarea:disabled");
    const asked: string[] = [];
    const card = {
      querySelectorAll: (sel: string) => {
        asked.push(sel);
        return [{ getBoundingClientRect: () => carePlan }];
      },
    };
    expect(cardOffBoxes(card)).toEqual([carePlan]);
    expect(asked).toEqual([CARD_OFF]);
    expect(cardOffBoxes({ querySelectorAll: () => [] })).toEqual([]);
  });
  it("the button itself is not changed: it still takes no pointer while it is off", () => {
    expect(readFileSync("src/components/ui/button.tsx", "utf8")).toContain(
      "disabled:pointer-events-none",
    );
  });
});

describe("a key held", () => {
  it("Ctrl, Cmd, Shift or Alt: the card does not open in this tab", () => {
    for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"])
      expect(cardClickOpens(ground({ [key]: true })), key).toBe(false);
    expect(
      cardClickOpens(ground({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: false })),
    ).toBe(true);
  });
});

describe("a double-click", () => {
  it("its second click (and a third) opens nothing", () => {
    expect(cardClickOpens(ground({ detail: 2 }))).toBe(false);
    expect(cardClickOpens(ground({ detail: 3 }))).toBe(false);
    // A click made from the keyboard counts 0.
    expect(cardClickOpens(ground({ detail: 0 }))).toBe(true);
  });
});

describe("a box on the card being typed in", () => {
  it("a click on the ground beside it does not open the property", () => {
    expect(cardClickOpens(ground(), "", { typing: true })).toBe(false);
  });
  it("what counts: a typing box inside this card with the focus", () => {
    const inside = { contains: () => true };
    const outside = { contains: () => false };
    expect(typingInCard(inside, { tagName: "INPUT", type: "text" })).toBe(true);
    expect(typingInCard(inside, { tagName: "input" })).toBe(true);
    expect(typingInCard(inside, { tagName: "TEXTAREA" })).toBe(true);
    expect(typingInCard(inside, { tagName: "SELECT" })).toBe(true);
    expect(typingInCard(inside, { tagName: "DIV", isContentEditable: true })).toBe(true);
    // A box on another card, or in a window drawn outside the card, is not this card's.
    expect(typingInCard(outside, { tagName: "INPUT", type: "text" })).toBe(false);
    // Nothing typed can be lost from a tick box or a button.
    expect(typingInCard(inside, { tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(typingInCard(inside, { tagName: "BUTTON" })).toBe(false);
    expect(typingInCard(inside, { tagName: "BODY" })).toBe(false);
    expect(typingInCard(inside, null)).toBe(false);
  });
});

describe("what held before still holds", () => {
  it("the card's own buttons and links, a used click, the right button, selected text", () => {
    const own = { closest: (sel: string) => (sel === CARD_KEEPS ? {} : null) };
    expect(cardClickOpens(ground({ target: own }))).toBe(false);
    expect(cardClickOpens(ground({ defaultPrevented: true }))).toBe(false);
    expect(cardClickOpens(ground({ button: 2 }))).toBe(false);
    expect(cardClickOpens(ground(), "251 Made Up Rd")).toBe(false);
    expect(cardClickOpens(ground({ currentTarget: { contains: () => false } }))).toBe(false);
  });
});

describe("the customer page's property card", () => {
  const page = readFileSync("src/components/customers-page.tsx", "utf8").replace(/\s+/g, " ");
  const at = page.indexOf("data-site-card={s.id}");
  const card = page.slice(at, at + 1400);
  it("hands the click its greyed-out buttons and whether a box was being typed in", () => {
    expect(at).toBeGreaterThan(-1);
    expect(card).toContain(
      "const around = { offBoxes: cardOffBoxes(e.currentTarget), typing: typingAtPress.current, };",
    );
    expect(card).toContain(
      'if (cardClickOpens(e, window.getSelection()?.toString() ?? "", around)) void navigate({ to: "/properties/$id", params: { id: s.id } });',
    );
  });
  it("asks about the typing when the press begins, before the box loses the focus", () => {
    expect(card).toContain(
      "onPointerDown={(e) => { typingAtPress.current = typingInCard(e.currentTarget, document.activeElement); }}",
    );
    expect(page).toContain("const typingAtPress = useRef(false);");
    // Each click starts clean.
    expect(card).toContain("typingAtPress.current = false;");
  });
  it("the title is still a link to the property", () => {
    expect(card).toContain('<Link to="/properties/$id" params={{ id: s.id }}');
    expect(card).toContain('title="Open this property"');
  });
});
