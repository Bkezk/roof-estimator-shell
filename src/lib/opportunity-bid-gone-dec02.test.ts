/**
 * An opportunity whose bid was deleted (owner, Dec 2, 2026, of the audit's dead ends: "8. go").
 *
 * Before: the opportunity's card went on showing the deleted bid with its badge, the list chip
 * said "Bid: Draft", "Start a bid" was not drawn, and linkBid refused a new bid with "already
 * linked to another bid". The roofing estimator opened a deleted bid with no warning.
 *
 * Three parts: the rule and its words (lib/opportunity-bid-gone.ts), the real server functions
 * against the in-memory stand-in (src/test/fake-supabase.ts), and a reading of the screens.
 *
 * Every name and number below is made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  notify: vi.fn(async () => 0),
}));

import { oppStatusFromBid } from "@/lib/bid-status";
import { getAccount } from "@/lib/crm.functions";
import {
  getOpportunity,
  linkBid,
  listOpportunities,
  syncOpportunityFromBid,
} from "@/lib/opportunities.functions";
import {
  bidWasDeleted,
  DELETED_BID_BANNER,
  deletedBidLine,
  hasLiveBid,
  LINKED_TO_ANOTHER_BID,
  linkBidAnswer,
} from "@/lib/opportunity-bid-gone";
import { fakeSupabase, type FakeRpc } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const src = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");

const EST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OPP = "11111111-1111-4111-8111-111111111111";
const OLD = "33333333-3333-4333-8333-333333333333";
const NEW = "44444444-4444-4444-8444-444444444444";
const ACC = "55555555-5555-4555-8555-555555555555";
const SITE = "66666666-6666-4666-8666-666666666666";

const estimator = {
  id: EST,
  role: "user",
  access: ["estimate", "customers"],
  technician: false,
  full_name: "Eve Estimator",
  email: "eve@example.com",
};
const bid = (over: Row = {}): Row => ({
  id: OLD,
  name: "Gym reroof bid",
  kind: "roof",
  status: "draft",
  grand_total: 1000,
  opportunity_id: OPP,
  submitted_at: null,
  deleted_at: null,
  account_id: ACC,
  ...over,
});

/** sync_opportunity_from_bid as 20261202110000 wrote it: a pointer on another live bid moves nothing. */
const syncRpc: FakeRpc = (args, tables) => {
  const bids = tables["bids"] ?? [];
  const b = bids.find((r) => r["id"] === args["p_bid"]);
  if (!b) return { action: "none", reason: "no bid" };
  const opps = (tables["crm_opportunities"] ?? []).filter(
    (o) => !o["deleted_at"] && (o["bid_id"] === b["id"] || o["id"] === b["opportunity_id"]),
  );
  const o = opps.find((x) => x["bid_id"] === b["id"]) ?? opps[0];
  if (!o) return { action: "none", reason: "no opportunity" };
  if (o["bid_id"] !== b["id"] && bids.some((x) => x["id"] === o["bid_id"] && !x["deleted_at"]))
    return { action: "unchanged", reason: "other bid", opportunity_id: o["id"] };
  const to = oppStatusFromBid(b["status"] as string, o["status"] as string);
  if (!to) return { action: "unchanged", opportunity_id: o["id"], status: o["status"] };
  const from = o["status"];
  o["status"] = to;
  return { action: "updated", opportunity_id: o["id"], from, to };
};

let env: ReturnType<typeof fakeSupabase>;
function setup(opts: { oldBid?: Row; newBid?: Row } = {}) {
  env = fakeSupabase(
    {
      profiles: [estimator],
      crm_opportunities: [
        {
          id: OPP,
          title: "Reroof gym",
          account_id: ACC,
          site_id: SITE,
          bid_id: OLD,
          assignee_id: EST,
          status: "open",
          expected_close: "2026-12-20",
          deleted_at: null,
          created_at: "2026-12-01T12:00:00Z",
          updated_at: "2026-12-01T12:00:00Z",
        },
      ],
      crm_followups: [],
      crm_contact_log: [],
      crm_accounts: [{ id: ACC, name: "Made Up Schools", deleted_at: null }],
      crm_sites: [{ id: SITE, account_id: ACC, name: "Gym", deleted_at: null }],
      bids: [
        bid(opts.oldBid),
        bid({ id: NEW, name: "Gym reroof bid, again", opportunity_id: null, ...opts.newBid }),
      ],
      service_jobs: [],
      tasks: [],
      crm_settings: [
        {
          id: 1,
          opportunity_close_days: 30,
          opportunity_first_days: 3,
          opportunity_every_days: 7,
          ticket_first_days: 1,
          ticket_every_days: 3,
        },
      ],
    },
    { rpcs: { sync_opportunity_from_bid: syncRpc } },
  );
}
const call = <T = unknown>(fn: unknown, data: Row, userId = EST) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const oppRow = () => env.tables["crm_opportunities"]![0]!;
const bidRow = (id: string) => env.tables["bids"]!.find((r) => r["id"] === id)!;

beforeEach(() => setup());

describe("the rule (opportunity-bid-gone.ts)", () => {
  it("a deleted bid is no bid; a live one is; no pointer is neither", () => {
    expect(hasLiveBid({ bid_id: OLD, bid_deleted: false })).toBe(true);
    expect(hasLiveBid({ bid_id: OLD })).toBe(true);
    expect(hasLiveBid({ bid_id: OLD, bid_deleted: true })).toBe(false);
    expect(hasLiveBid({ bid_id: null, bid_deleted: false })).toBe(false);
    expect(bidWasDeleted({ bid_id: OLD, bid_deleted: true })).toBe(true);
    expect(bidWasDeleted({ bid_id: OLD, bid_deleted: false })).toBe(false);
    expect(bidWasDeleted({ bid_id: null, bid_deleted: true })).toBe(false);
  });
  it("the line names the bid and the list its bin is on", () => {
    expect(deletedBidLine("Gym reroof bid", "roof")).toBe(
      'The bid "Gym reroof bid" was deleted. It can be restored from Recently deleted on Project Bids.',
    );
    expect(deletedBidLine("Gym paint", "trade")).toBe(
      'The bid "Gym paint" was deleted. It can be restored from Recently deleted on Trade Bids.',
    );
    // A person who cannot read the bid's name still gets a whole sentence.
    expect(deletedBidLine(null)).toBe(
      "The bid was deleted. It can be restored from Recently deleted on Project Bids.",
    );
  });
  it("a new bid may take the place of a deleted one, never of one on file", () => {
    expect(linkBidAnswer({ pointer: null, bidId: NEW, pointerDeleted: false })).toBe("free");
    expect(linkBidAnswer({ pointer: NEW, bidId: NEW, pointerDeleted: false })).toBe("linked");
    expect(linkBidAnswer({ pointer: OLD, bidId: NEW, pointerDeleted: true })).toBe("replace");
    expect(linkBidAnswer({ pointer: OLD, bidId: NEW, pointerDeleted: false })).toBe("refused");
  });
});

describe("what the opportunity says of its bid (the server)", () => {
  it("a live bid: not deleted; a deleted bid: said so, with its name kept for the line", async () => {
    let o = await call<Row>(getOpportunity, { id: OPP });
    expect(o["bid_deleted"]).toBe(false);
    expect(hasLiveBid(o as never)).toBe(true);
    setup({ oldBid: { deleted_at: "2026-12-02T15:00:00Z" } });
    o = await call<Row>(getOpportunity, { id: OPP });
    expect(o["bid_deleted"]).toBe(true);
    expect(o["bid_name"]).toBe("Gym reroof bid");
    expect(hasLiveBid(o as never)).toBe(false);
    const [row] = await call<Row[]>(listOpportunities, {});
    expect(row!["bid_deleted"]).toBe(true);
  });
  it("the customer's page: the same flag on its opportunities", async () => {
    setup({ oldBid: { deleted_at: "2026-12-02T15:00:00Z" } });
    const text = src("src/lib/crm.functions.ts");
    expect(text).toContain('.select("id, status, deleted_at").in("id", bidIds)');
    expect(text).toContain("bid_deleted: !!r.bid_id && bidGone.has(r.bid_id)");
    expect(typeof getAccount).toBe("function");
  });
});

describe("linkBid: a new bid takes the place of a deleted one", () => {
  it("the old bid is on file: refused as before, nothing written", async () => {
    await expect(call(linkBid, { opportunityId: OPP, bidId: NEW })).rejects.toThrow(
      LINKED_TO_ANOTHER_BID,
    );
    expect(env.writes).toEqual([]);
    expect(oppRow()["bid_id"]).toBe(OLD);
  });
  it("the old bid is deleted: the pointer moves, the new bid names the opportunity, the old one still does", async () => {
    setup({ oldBid: { deleted_at: "2026-12-02T15:00:00Z" } });
    await expect(call(linkBid, { opportunityId: OPP, bidId: NEW })).resolves.toEqual({
      linked: true,
    });
    expect(oppRow()["bid_id"]).toBe(NEW);
    expect(bidRow(NEW)["opportunity_id"]).toBe(OPP);
    // Left as it is, so a restore still says where it came from.
    expect(bidRow(OLD)["opportunity_id"]).toBe(OPP);
    expect(bidRow(OLD)["deleted_at"]).toBe("2026-12-02T15:00:00Z");
  });
  it("a deleted bid linked before Oct 12 (no opportunity on its own side) is given it as the pointer leaves", async () => {
    setup({ oldBid: { deleted_at: "2026-12-02T15:00:00Z", opportunity_id: null } });
    await call(linkBid, { opportunityId: OPP, bidId: NEW });
    expect(oppRow()["bid_id"]).toBe(NEW);
    expect(bidRow(OLD)["opportunity_id"]).toBe(OPP);
  });
  it("the old bid restored afterwards moves nothing: the opportunity follows the bid it names", async () => {
    setup({ oldBid: { deleted_at: "2026-12-02T15:00:00Z" } });
    await call(linkBid, { opportunityId: OPP, bidId: NEW });
    // Restored, then marked Lost: the Dec 2 rule answers "other bid".
    bidRow(OLD)["deleted_at"] = null;
    bidRow(OLD)["status"] = "lost";
    const out = await syncOpportunityFromBid({ supabase: env.db, userId: EST }, OLD);
    expect(out).toMatchObject({ action: "unchanged", reason: "other bid" });
    expect(oppRow()["status"]).toBe("open");
    expect(oppRow()["bid_id"]).toBe(NEW);
  });
  it("a new bid already Submitted moves the opportunity the moment it takes the place", async () => {
    setup({
      oldBid: { deleted_at: "2026-12-02T15:00:00Z" },
      newBid: { status: "submitted" },
    });
    await call(linkBid, { opportunityId: OPP, bidId: NEW });
    expect(oppRow()["status"]).toBe("quoted");
  });
});

describe("the screens", () => {
  const page = src("src/components/opportunities-page.tsx");
  it("the opportunity's page: the card only for a bid on file, Start a bid otherwise, and the line", () => {
    expect(page).toContain("(hasLiveBid(opp) ? ( <BidCard opp={opp} />");
    expect(page).not.toContain("(opp.bid_id ? ( <BidCard");
    expect(page).toContain("{opp && bidWasDeleted(opp) && (");
    expect(page).toContain('data-note="bid-deleted"');
    expect(page).toContain("{deletedBidLine(opp.bid_name, opp.bid_kind)}");
  });
  it("the list and the customer's page: no chip for a deleted bid", () => {
    expect(page).toContain("{hasLiveBid(o) && ( <Badge");
    expect(page).not.toMatch(/\{o\.bid_id && \( <Badge/);
    const customers = src("src/components/customers-page.tsx");
    expect(customers).toContain("{hasLiveBid(o) && ( <Badge");
    expect(customers).not.toMatch(/\{o\.bid_id && \( <Badge/);
  });
  it("the estimator says a deleted bid is deleted, with Restore", () => {
    const est = src("src/routes/estimate.tsx");
    expect(est).toContain(
      'const bidDeleted = !!loadedBid?.deleted_at && loadedBid.kind !== "trade"',
    );
    expect(est).toContain('data-banner="bid-deleted"');
    expect(est).toContain("{DELETED_BID_BANNER}");
    expect(est).toContain('data-restore="bid"');
    expect(est).toContain("restoreBidFn({ data: { id: loadedBid.id } })");
    expect(DELETED_BID_BANNER).toMatch(/^This bid was deleted\./);
    expect(DELETED_BID_BANNER).not.toMatch(/[—→]/);
  });
});
