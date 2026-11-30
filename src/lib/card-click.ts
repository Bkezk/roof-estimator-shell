/**
 * A whole card that opens a page when it is clicked (owner, Nov 30, 2026, of the property cards
 * on a customer: "you should be able to click the card to open that properties page not just
 * its title").
 *
 * The card holds buttons, links and boxes of its own, and windows opened from it. A click on
 * any of those is theirs: the card opens its page only for a click on the card itself. The
 * title stays a real link, so the keyboard and "open in a new tab" work as before.
 */

/** What a click belongs to when it lands on it or inside it: never the card. */
export const CARD_KEEPS =
  'a, button, input, select, textarea, label, summary, img, [role="button"], [role="dialog"], [role="menu"], [role="checkbox"], [contenteditable="true"], [data-card-stay]';

interface ClickedOn {
  closest?: (selector: string) => unknown;
}
interface CardOf {
  contains: (node: never) => boolean;
}

/**
 * Does this click open the card's page? Not when it landed on something of its own
 * (CARD_KEEPS), not from a window drawn outside the card (a dialog is drawn at the foot of the
 * page, and its clicks still reach the card through React), not when the click was already
 * used, and not at the end of selecting some of the card's text.
 */
export function cardClickOpens(
  e: { target: unknown; currentTarget: CardOf; defaultPrevented?: boolean; button?: number },
  selectedText = "",
): boolean {
  if (e.defaultPrevented) return false;
  if (e.button != null && e.button !== 0) return false;
  const on = e.target as ClickedOn | null;
  if (!on || typeof on.closest !== "function") return false;
  if (!e.currentTarget.contains(on as never)) return false;
  if (on.closest(CARD_KEEPS)) return false;
  return selectedText.trim() === "";
}
