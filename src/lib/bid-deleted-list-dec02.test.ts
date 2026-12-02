/**
 * Two sentences (owner, Dec 2, 2026, of the audit's dead ends: "20. go").
 *
 * a. A trade bid deleted while it was open: the refused save said "Restore it from the Bids
 *    list (Recently deleted)", but a trade bid is never on the Bids list: its bin is on Trade
 *    Bids. The message takes the kind now.
 * b. The takeoff's "Create bid" is grey until an area is drawn on a scaled page, and the reason
 *    was only a hover tip: on an iPad it was grey with no words. One muted line says it now.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bidDeletedMessage, deletedBidList, isBidDeletedMessage } from "@/lib/bid-stale-save";
import { bidButtonsOffLine } from "@/lib/takeoff/update-bid-ready";

const flat = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");
const NOW = new Date("2026-12-02T18:00:00Z");

describe("a. a deleted bid's message names the list its bin is on", () => {
  it("a trade bid: the Trade Bids list", () => {
    expect(bidDeletedMessage("2026-12-02T15:19:00Z", NOW, "trade")).toBe(
      "Not saved: this bid was deleted at 10:19 AM. Restore it from the Trade Bids list (Recently deleted), then save again — your changes are still here.",
    );
    expect(deletedBidList("trade")).toBe("Trade Bids list");
  });
  it("a roofing bid: the Bids list, word for word as before", () => {
    const roof =
      "Not saved: this bid was deleted at 10:19 AM. Restore it from the Bids list (Recently deleted), then save again — your changes are still here.";
    expect(bidDeletedMessage("2026-12-02T15:19:00Z", NOW)).toBe(roof);
    expect(bidDeletedMessage("2026-12-02T15:19:00Z", NOW, "roof")).toBe(roof);
    expect(bidDeletedMessage("2026-12-02T15:19:00Z", NOW, null)).toBe(roof);
  });
  it("the trade bid's save sends its kind; the roofing bid's save is as it was", () => {
    expect(flat("src/lib/trade-bids.functions.ts")).toContain(
      'if (cur.deleted_at) throw new Error(bidDeletedMessage(cur.deleted_at, undefined, "trade"));',
    );
    expect(flat("src/lib/bids.functions.ts")).toContain(
      "if (cur.deleted_at) throw new Error(bidDeletedMessage(cur.deleted_at));",
    );
  });
  it("both are known as the deleted refusal (the estimator then shows its banner with Restore)", () => {
    expect(isBidDeletedMessage(bidDeletedMessage("2026-12-02T15:19:00Z", NOW, "trade"))).toBe(true);
    expect(isBidDeletedMessage(bidDeletedMessage("2026-12-02T15:19:00Z", NOW))).toBe(true);
    expect(isBidDeletedMessage("Not saved: someone saved this bid at 10:19 AM")).toBe(false);
    expect(isBidDeletedMessage(null)).toBe(false);
    expect(flat("src/routes/estimate.tsx")).toContain(
      "if (isBidDeletedMessage(e instanceof Error ? e.message : null)) void refetchBid();",
    );
  });
});

describe("b. the takeoff says why its bid button is grey", () => {
  it("one line while there is no roof area on a scaled page, none once there is", () => {
    expect(bidButtonsOffLine({ hasArea: false, create: true, update: false })).toBe(
      "To create a bid, draw at least one roof area on a scaled page first.",
    );
    expect(bidButtonsOffLine({ hasArea: false, create: false, update: true })).toBe(
      "To update the bid, draw at least one roof area on a scaled page first.",
    );
    expect(bidButtonsOffLine({ hasArea: true, create: true, update: false })).toBeNull();
    expect(bidButtonsOffLine({ hasArea: true, create: false, update: true })).toBeNull();
  });
  it("nothing where neither button is shown (a locked takeoff: it already built its bid)", () => {
    expect(bidButtonsOffLine({ hasArea: false, create: false, update: false })).toBeNull();
  });
  it("the page draws the line under the buttons, from the same test that greys them", () => {
    const editor = flat("src/components/takeoff/editor.tsx");
    expect(editor).toContain(
      "const bidOffLine = bidButtonsOffLine({ hasArea: canCreateBid, create: !!actions.createBid, update: !!actions.updateBid, });",
    );
    expect(editor).toContain(
      '{bidOffLine && ( <p className="text-right text-xs text-muted-foreground" data-note="bid-button-off"> {bidOffLine} </p> )}',
    );
    expect(editor).toContain("disabled={!canCreateBid}");
  });
});
