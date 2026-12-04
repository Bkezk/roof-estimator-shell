/**
 * My tickets' clock banner has Open ticket (owner, Dec 4, 2026: "once someone is on site and its
 * tracking their time and the header pops up on my tickets that header ideally needs a open
 * ticket button as well").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("the clock banner", () => {
  const today = readFileSync("src/components/service/today-page.tsx", "utf8");
  const banner = today.slice(
    today.indexOf("function ClockBanner"),
    today.indexOf("function Group("),
  );
  it("offers Open ticket, which opens the ticket's own page as a card's Open ticket does", () => {
    expect(banner).toContain('data-action="banner-open-ticket"');
    expect(banner).toContain("onClick={openCloseout}");
    expect(banner).toMatch(/<ClipboardList className="mr-2 h-5 w-5" \/>\s*Open ticket/);
  });
});
