/**
 * A message's button over an open window (the main session, Dec 2, 2026).
 *
 * The "Document deleted" message got an Undo that day. On a ticket the Documents list is a
 * window, and while a window is open the page behind it takes no presses: the message sat over
 * the window's dimmed layer and its Undo could not be pressed, which was found in a browser.
 * Two things make a message's button work over any window:
 *
 *   1. the message itself takes presses again (`TOAST_TAKES_PRESSES`, on every message);
 *   2. a press on a message is not "a press outside the window", so the window stays open
 *      (`pressIsOnAToast`, asked by the window and the side sheet before they close).
 */

/** The class every message carries so it takes presses while a window is open. */
export const TOAST_TAKES_PRESSES = "pointer-events-auto";

/** What the message list is marked with (the library's own mark). */
const TOASTER = "[data-sonner-toaster]";

/** Is this press on a message? `event` is the window's "pressed outside" event. */
export function pressIsOnAToast(event: {
  target?: unknown;
  detail?: { originalEvent?: { target?: unknown } } | null;
}): boolean {
  const target = event.detail?.originalEvent?.target ?? event.target;
  const el = target as { closest?: (selector: string) => unknown } | null | undefined;
  return typeof el?.closest === "function" && el.closest(TOASTER) != null;
}
