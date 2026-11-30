/**
 * A whole card that opens a page when it is clicked (owner, Nov 30, 2026, of the property cards
 * on a customer: "you should be able to click the card to open that properties page not just
 * its title").
 *
 * The card holds buttons, links and boxes of its own, and windows opened from it. A click on
 * any of those is theirs: the card opens its page only for a click on the card itself. The
 * title stays a real link, so the keyboard and "open in a new tab" work as before.
 *
 * Nov 30, 2026, the audit's fault 12. Four clicks opened the page that should not have:
 *  - on a greyed-out button. A button that is off takes no pointer (ui/button.tsx:
 *    disabled:pointer-events-none), so the click landed on the card under it;
 *  - with Ctrl, Cmd, Shift or Alt held (the page opened in the same tab);
 *  - the second click of a double-click;
 *  - on the card's ground while a box on the card was being typed in: what was typed was lost.
 * The function stays pure: the card's handler reads the page (cardSurround, typingInCard) and
 * passes in what it found.
 */

/** What a click belongs to when it lands on it or inside it: never the card. */
export const CARD_KEEPS =
  'a, button, input, select, textarea, label, summary, img, [role="button"], [role="dialog"], [role="menu"], [role="checkbox"], [contenteditable="true"], [data-card-stay]';

/** The card's buttons and boxes that are off: a click on one is still not the card's. */
export const CARD_OFF = "button:disabled, input:disabled, select:disabled, textarea:disabled";

/** A box on the screen, as getBoundingClientRect gives it. */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface ClickedOn {
  closest?: (selector: string) => unknown;
}
interface CardOf {
  contains: (node: never) => boolean;
}

/** What the card's handler found on the page around the click. */
export interface CardSurround {
  /** Where the card's greyed-out buttons and boxes sit on the screen. */
  offBoxes?: readonly ScreenBox[];
  /** A typing box on the card had the focus when the press began. */
  typing?: boolean;
}

/**
 * Does this click open the card's page? Not when it landed on something of its own
 * (CARD_KEEPS), not from a window drawn outside the card (a dialog is drawn at the foot of the
 * page, and its clicks still reach the card through React), not when the click was already
 * used, and not at the end of selecting some of the card's text. Since the audit of Nov 30:
 * not with Ctrl, Cmd, Shift or Alt held, not the second click of a double-click, not while a
 * box on the card is being typed in, and not when the click point is inside a greyed-out
 * button of the card.
 */
export function cardClickOpens(
  e: {
    target: unknown;
    currentTarget: CardOf;
    defaultPrevented?: boolean;
    button?: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    /** The click's count: 2 for the second click of a double-click. */
    detail?: number;
    clientX?: number;
    clientY?: number;
  },
  selectedText = "",
  around: CardSurround = {},
): boolean {
  if (e.defaultPrevented) return false;
  if (e.button != null && e.button !== 0) return false;
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return false;
  if (e.detail != null && e.detail > 1) return false;
  if (around.typing) return false;
  const on = e.target as ClickedOn | null;
  if (!on || typeof on.closest !== "function") return false;
  if (!e.currentTarget.contains(on as never)) return false;
  if (on.closest(CARD_KEEPS)) return false;
  const { clientX: x, clientY: y } = e;
  if (
    x != null &&
    y != null &&
    (around.offBoxes ?? []).some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
  )
    return false;
  return selectedText.trim() === "";
}

/** Where the card's greyed-out buttons and boxes sit on the screen right now. */
export function cardOffBoxes(card: {
  querySelectorAll: (selector: string) => ArrayLike<{ getBoundingClientRect: () => ScreenBox }>;
}): ScreenBox[] {
  return Array.from(card.querySelectorAll(CARD_OFF), (el) => el.getBoundingClientRect());
}

/** Boxes that hold nothing typed: a tick or a press, with nothing to lose. */
const NOT_TYPED = ["checkbox", "radio", "button", "submit", "reset", "file", "range", "color"];

/**
 * Is a typing box on the card the one with the focus? Asked when the press begins: by the time
 * the click arrives, a press on the card's ground has already taken the focus off the box.
 */
export function typingInCard(
  card: CardOf,
  focused: { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined,
): boolean {
  if (!focused || !card.contains(focused as never)) return false;
  if (focused.isContentEditable) return true;
  const tag = (focused.tagName ?? "").toUpperCase();
  if (tag === "INPUT") return !NOT_TYPED.includes((focused.type ?? "").toLowerCase());
  return tag === "TEXTAREA" || tag === "SELECT";
}
