/**
 * A message's button over an open window (the main session, Dec 2, 2026).
 *
 * The Undo on "Document deleted" could not be pressed on a ticket, where the Documents list is
 * a window: found in a browser, the message sat behind the window's dimmed layer and took no
 * presses. Nothing here exists in the code before.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { TOAST_TAKES_PRESSES, pressIsOnAToast } from "@/lib/toast-over-window";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8").replace(/\s+/g, " ");
const inToast = { closest: (s: string) => (s === "[data-sonner-toaster]" ? {} : null) };
const elsewhere = { closest: () => null };

describe("a press on a message", () => {
  it("is told from a press anywhere else", () => {
    expect(pressIsOnAToast({ target: inToast })).toBe(true);
    expect(pressIsOnAToast({ target: elsewhere })).toBe(false);
  });
  it("is read from the press itself when the window hands on its own event", () => {
    expect(
      pressIsOnAToast({ target: elsewhere, detail: { originalEvent: { target: inToast } } }),
    ).toBe(true);
    expect(
      pressIsOnAToast({ target: inToast, detail: { originalEvent: { target: elsewhere } } }),
    ).toBe(false);
  });
  it("is never claimed for nothing, text or an odd target", () => {
    expect(pressIsOnAToast({})).toBe(false);
    expect(pressIsOnAToast({ target: null })).toBe(false);
    expect(pressIsOnAToast({ target: "a string" })).toBe(false);
    expect(pressIsOnAToast({ target: {}, detail: null })).toBe(false);
  });
});

describe("the screens", () => {
  it("every message takes presses while a window is open", () => {
    expect(TOAST_TAKES_PRESSES).toBe("pointer-events-auto");
    expect(read("src/components/ui/sonner.tsx")).toContain("TOAST_TAKES_PRESSES +");
  });
  it("a window and a side sheet stay open for a press on a message", () => {
    for (const file of ["src/components/ui/dialog.tsx", "src/components/ui/sheet.tsx"]) {
      const s = read(file);
      expect(s).toContain(
        "onPointerDownOutside={(e) => { if (pressIsOnAToast(e)) e.preventDefault(); onPointerDownOutside?.(e); }}",
      );
      expect(s).toContain(
        "onInteractOutside={(e) => { if (pressIsOnAToast(e)) e.preventDefault(); onInteractOutside?.(e); }}",
      );
    }
  });
});
