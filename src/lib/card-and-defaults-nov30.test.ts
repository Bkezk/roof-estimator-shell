/**
 * Four small things the owner asked for after his own test of the Roof Care sign-ups
 * (Nov 30, 2026):
 *
 *   - "on the properties you should be able to click the card to open that properties page not
 *     just its title."
 *   - "have the box to send the customer the new price auto unchecked"
 *   - "snapping on the aeral drawing defaulted to off"
 *   - "this disclaimer needs to be more noticeable" (the public page's estimate sentence)
 *
 * None pass on the code before: the card had no click of its own, the box started ticked, Snap
 * started on, and the sentence was one small line among the footnotes.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { emptyAreaDraw } from "@/lib/aerial-area";
import { CARD_KEEPS, cardClickOpens } from "@/lib/card-click";
import { PRICE_IS_ESTIMATE } from "@/lib/public-pages";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8").replace(/\s+/g, " ");

describe("a property card opens its page", () => {
  /** A made-up thing clicked on: inside the card or not, and inside one of its own or not. */
  const on = (o: { inside?: boolean; own?: boolean }) => ({
    node: { closest: (sel: string) => (sel === CARD_KEEPS && o.own ? {} : null) },
    card: { contains: () => o.inside !== false },
  });
  const click = (o: { inside?: boolean; own?: boolean }, more: object = {}, selected = "") => {
    const { node, card } = on(o);
    return cardClickOpens({ target: node, currentTarget: card, ...more }, selected);
  };
  it("a click on the card itself opens it", () => {
    expect(click({})).toBe(true);
  });
  it("a click on one of its buttons, links, boxes or pictures is theirs", () => {
    expect(click({ own: true })).toBe(false);
    for (const kept of ["a", "button", "input", "label", "img", '[role="dialog"]'])
      expect(CARD_KEEPS.split(", ")).toContain(kept);
  });
  it("a click in a window opened from the card, drawn outside it, does not open the page", () => {
    expect(click({ inside: false })).toBe(false);
  });
  it("not a click already used, not the right button, not the end of selecting text", () => {
    expect(click({}, { defaultPrevented: true })).toBe(false);
    expect(click({}, { button: 2 })).toBe(false);
    expect(click({}, {}, "251 Made Up Rd")).toBe(false);
    expect(click({}, { button: 0 }, "  ")).toBe(true);
  });
  it("something clicked that is not a part of the page opens nothing", () => {
    expect(cardClickOpens({ target: null, currentTarget: { contains: () => true } })).toBe(false);
  });
  it("the customer page's property card asks it, and the title stays a link", () => {
    const page = read("src/components/customers-page.tsx");
    const at = page.indexOf("data-site-card={s.id}");
    expect(at).toBeGreaterThan(-1);
    // Dec 3, 2026: 1,000 characters (was 900): the card's phone layout added class names.
    const card = page.slice(at, at + 1000);
    // Nov 30, 2026, later the same day (the audit's fault 12): the card now also hands over
    // where its greyed-out buttons are and whether a box on it was being typed in, so the call
    // has a third part. The rules it follows are in src/lib/card-click-fix-nov30.test.ts.
    expect(card).toContain(
      'if (cardClickOpens(e, window.getSelection()?.toString() ?? "", around))',
    );
    expect(card).toContain('void navigate({ to: "/properties/$id", params: { id: s.id } });');
    expect(card).toContain('title="Open this property"');
    expect(page.slice(at - 300, at)).toContain("cursor-pointer");
  });
});

describe("Correct the roof size: the email box starts unticked", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  it("unticked whatever the plan's email address", () => {
    expect(card).toContain("const [emailIt, setEmailIt] = useState(false);");
    expect(card).not.toContain("useState(!!to)");
  });
  it("the email still goes only when the box is ticked and there is an address", () => {
    expect(card).toContain("...(emailIt && to ? { email: true } : {}),");
  });
});

describe("Measure on the aerial: Snap starts off", () => {
  const win = read("src/components/roof-care/measure-roof.tsx");
  it("the window starts its drawing with Snap off", () => {
    expect(win).toContain("useState<AreaDraw>(() => ({ ...emptyAreaDraw(), snap: false, }));");
  });
  it("the button still turns it on, and the ticket's Aerial keeps its own start", () => {
    expect(win).toContain('onClick={() => areaInput({ type: "snap", on: !areaDraw.snap })}');
    expect(emptyAreaDraw().snap).toBe(true);
    expect(read("src/components/service/aerial-markup.tsx")).toContain(
      "useState<AreaDraw>(emptyAreaDraw);",
    );
  });
});

describe("the public page: the estimate sentence stands out", () => {
  const page = read("src/components/public/care-page.tsx");
  it("a box of its own at the page's reading size, with the same words", () => {
    const at = page.indexOf('data-public="price-estimate"');
    expect(at).toBeGreaterThan(-1);
    const box = page.slice(at - 400, at + 120);
    expect(box).toContain("border-2 border-[var(--pub-warn)]");
    expect(box).toContain("text-base font-semibold");
    expect(box).toContain("{PRICE_IS_ESTIMATE}");
    expect(PRICE_IS_ESTIMATE).toBe(
      "These prices are an estimate until we measure your roof. If the roof's size is different, the price is corrected before you pay.",
    );
  });
  it("only once a price is shown, as before", () => {
    const at = page.indexOf('data-public="price-estimate"');
    expect(page.slice(at - 700, at)).toContain("{priced && (");
  });
});
