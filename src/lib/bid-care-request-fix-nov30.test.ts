/**
 * A bid leaves a Roof Care request's opportunity where it is, and the sentence that says so
 * also says what to do when no plan is coming (the audit of Nov 30, 2026, findings 14a and 14b;
 * owner: "go on" to all of them).
 *
 * 14a. An opportunity made by a public Roof Care request turns Won when its plan is paid. A
 *      linked ticket has left it alone since Nov 26 and a started repair since earlier on
 *      Nov 30. A bid went by another door: a bid marked Won closed the opportunity as Won while
 *      the plan was unsigned or unpaid, and a bid marked Lost closed it as Lost, after which the
 *      plan's payment no longer won it.
 * 14b. "…turns Won when its plan is paid" was said even when no plan was coming: the customer
 *      sent a Roof Care request, wanted only the repair, and nothing said what to do.
 *
 * None of these pass on the code before: the database file did not exist, the server threw the
 * database's reason away, no page had anything to say, and the sentence ended at "is paid."
 * Names and amounts are made up.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  hasServiceRole: () => false,
  notify: vi.fn(async () => 0),
}));

import { oppStatusFromBid } from "@/lib/bid-status";
import { saveBid, setBidStatus } from "@/lib/bids.functions";
import {
  BID_CARE_NOT_LOST,
  BID_CARE_STAYS_WON,
  bidCareKept,
  LINK_CARE_NOT_WON,
} from "@/lib/job-steps";
import { keptByBid, linkBid, syncOpportunityFromBid } from "@/lib/opportunities.functions";
import { fakeSupabase, type FakeRpc } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const EST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OPP = "11111111-1111-4111-8111-111111111111";
const BID = "33333333-3333-4333-8333-333333333333";
const ACC = "55555555-5555-4555-8555-555555555555";

/**
 * The database function as the new file writes it: the mapping of the pure twin, and one step
 * more for an opportunity that came from a Roof Care request (public_requests, kind 'care').
 */
const syncRpc: FakeRpc = (args, tables) => {
  const b = (tables["bids"] ?? []).find((r) => r["id"] === args["p_bid"]);
  if (!b) return { action: "none", reason: "no bid" };
  const o = (tables["crm_opportunities"] ?? []).find(
    (x) => !x["deleted_at"] && (x["bid_id"] === b["id"] || x["id"] === b["opportunity_id"]),
  );
  if (!o) return { action: "none", reason: "no opportunity" };
  const to = oppStatusFromBid(b["status"] as string, o["status"] as string);
  if (!to) return { action: "unchanged", opportunity_id: o["id"], status: o["status"] };
  const care = (tables["public_requests"] ?? []).some(
    (q) => q["opportunity_id"] === o["id"] && q["kind"] === "care",
  );
  if ((to === "won" || to === "lost") && care)
    return {
      action: "unchanged",
      reason: "care",
      opportunity_id: o["id"],
      title: o["title"],
      status: o["status"],
      wanted: to,
    };
  const from = o["status"];
  o["status"] = to;
  return { action: "updated", opportunity_id: o["id"], from, to };
};

let env: ReturnType<typeof fakeSupabase>;
function setup(o: { opp?: Row; bid?: Row; care?: boolean } = {}) {
  env = fakeSupabase(
    {
      profiles: [
        {
          id: EST,
          role: "user",
          access: ["estimate"],
          technician: false,
          full_name: "Eve Estimator",
          email: "eve@example.com",
        },
      ],
      crm_opportunities: [
        {
          id: OPP,
          title: "Made-up request",
          account_id: ACC,
          site_id: null,
          bid_id: BID,
          assignee_id: null,
          status: "quoted",
          expected_close: null,
          deleted_at: null,
          created_at: "2026-11-20T12:00:00Z",
          updated_at: "2026-11-21T12:00:00Z",
          ...o.opp,
        },
      ],
      public_requests: o.care === false ? [] : [{ id: "q1", opportunity_id: OPP, kind: "care" }],
      crm_followups: [],
      crm_contact_log: [],
      crm_accounts: [{ id: ACC, name: "Made-up Schools" }],
      crm_sites: [],
      bids: [
        {
          id: BID,
          name: "Made-up repair bid",
          kind: "roofing",
          status: "submitted",
          grand_total: 4100,
          data: {},
          lost_reason: null,
          opportunity_id: OPP,
          submitted_at: "2026-11-21T12:00:00Z",
          status_changed_at: "2026-11-21T12:00:00Z",
          won_on: null,
          due_date: "2026-12-05",
          deleted_at: null,
          account_id: ACC,
          updated_at: "2026-11-21T12:00:00Z",
          created_at: "2026-11-20T12:00:00Z",
          ...o.bid,
        },
      ],
      bid_locks: [],
      service_jobs: [],
      tasks: [],
      crm_settings: [{ id: 1, opportunity_close_days: 30 }],
    },
    { rpcs: { sync_opportunity_from_bid: syncRpc } },
  );
}
const call = <T = Row>(fn: unknown, data: Row) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId: EST },
  });
const oppStatus = () => env.tables["crm_opportunities"]![0]!["status"];
beforeEach(() => setup());

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));

describe("14b. the sentence says what to do when no plan is coming", () => {
  it("in a few plain words, after the reason", () => {
    expect(LINK_CARE_NOT_WON).toBe(
      "The opportunity was not marked Won: it came from a Roof Care request and turns Won when its plan is paid. If they are not taking a plan, mark the opportunity Won by hand.",
    );
  });
  it("a lost bid has its own: it does not promise a Won that a lost job will not bring", () => {
    expect(BID_CARE_NOT_LOST).toBe(
      "The opportunity was not marked Lost: it came from a Roof Care request, and a lost bid does not close it. If they are not taking a plan either, mark the opportunity Lost by hand.",
    );
    expect(BID_CARE_STAYS_WON).toBe(
      "The opportunity stays Won: it came from a Roof Care request, and a lost bid does not change it.",
    );
  });
  it("which sentence: by what the bid asked for, and where the opportunity stands", () => {
    expect(bidCareKept("won", "quoted")).toBe(LINK_CARE_NOT_WON);
    expect(bidCareKept("won", "lost")).toBe(LINK_CARE_NOT_WON);
    expect(bidCareKept("lost", "quoted")).toBe(BID_CARE_NOT_LOST);
    expect(bidCareKept("lost", "open")).toBe(BID_CARE_NOT_LOST);
    // The plan is paid and the opportunity Won: the lost bid changes nothing, and says so.
    expect(bidCareKept("lost", "won")).toBe(BID_CARE_STAYS_WON);
    // An answer from a database that names no status asked for is read as Won, the usual case.
    expect(bidCareKept(undefined)).toBe(LINK_CARE_NOT_WON);
  });
});

describe("14a. the server keeps the database's reason and hands the sentence to the page", () => {
  it("the sync passes the reason through, and moves no follow-up for it", async () => {
    setup({ bid: { status: "won" } });
    const out = await syncOpportunityFromBid({ supabase: env.db, userId: EST } as never, BID);
    expect(out).toEqual({
      action: "unchanged",
      reason: "care",
      opportunity_id: OPP,
      title: "Made-up request",
      status: "quoted",
      wanted: "won",
    });
    expect(oppStatus()).toBe("quoted");
    expect(env.writes.filter((w) => w.table === "crm_followups")).toEqual([]);
  });
  it("keptByBid: a sentence for the care answer, and nothing for any other", async () => {
    expect(await keptByBid({ action: "unchanged", reason: "care", wanted: "won" })).toEqual({
      opportunity_kept: LINK_CARE_NOT_WON,
    });
    expect(
      await keptByBid({ action: "unchanged", reason: "care", wanted: "lost", status: "quoted" }),
    ).toEqual({ opportunity_kept: BID_CARE_NOT_LOST });
    expect(await keptByBid({ action: "unchanged", status: "won" })).toEqual({});
    expect(await keptByBid({ action: "updated", opportunity_id: OPP, to: "won" })).toEqual({});
    expect(await keptByBid({ action: "none", reason: "no opportunity" })).toEqual({});
    expect(await keptByBid(null)).toEqual({});
  });

  it("the Bids list: a bid marked Won leaves the opportunity Quoted and says why", async () => {
    const r = await call(setBidStatus, { id: BID, status: "won" });
    expect(r["status"]).toBe("won");
    expect(oppStatus()).toBe("quoted");
    expect(r["opportunity_kept"]).toBe(LINK_CARE_NOT_WON);
  });
  it("a bid marked Lost leaves it open too, so the plan's payment can still win it", async () => {
    const r = await call(setBidStatus, { id: BID, status: "lost", lostReason: "price" });
    expect(r["status"]).toBe("lost");
    expect(oppStatus()).toBe("quoted");
    expect(r["opportunity_kept"]).toBe(BID_CARE_NOT_LOST);
    expect(r["opportunity_kept"]).toContain("The opportunity was not marked Lost");
  });
  it("a Submitted bid still makes an Open one Quoted, and nothing is said", async () => {
    setup({ opp: { status: "open" }, bid: { status: "draft", submitted_at: null } });
    const r = await call(setBidStatus, { id: BID, status: "submitted" });
    expect(oppStatus()).toBe("quoted");
    expect(r).not.toHaveProperty("opportunity_kept");
  });
  it("an opportunity that is nobody's Roof Care request is closed by its bid as before", async () => {
    setup({ care: false });
    const r = await call(setBidStatus, { id: BID, status: "won" });
    expect(oppStatus()).toBe("won");
    expect(r).not.toHaveProperty("opportunity_kept");
    setup({ care: false });
    await call(setBidStatus, { id: BID, status: "lost", lostReason: "price" });
    expect(oppStatus()).toBe("lost");
  });

  const save = (status: string) =>
    call(saveBid, { id: BID, name: "Made-up repair bid", data: {}, grandTotal: 4100, status });
  it("the estimator's save says it on the save that changed the status", async () => {
    const r = await save("won");
    expect(r["status"]).toBe("won");
    expect(oppStatus()).toBe("quoted");
    expect(r["opportunity_kept"]).toBe(LINK_CARE_NOT_WON);
  });
  it("and not again on every later save of the same won bid, which asks the database again", async () => {
    await save("won");
    const calls = () => env.rpcCalls.filter((c) => c.fn === "sync_opportunity_from_bid").length;
    const before = calls();
    const again = await save("won");
    expect(calls()).toBe(before + 1);
    expect(again).not.toHaveProperty("opportunity_kept");
    expect(oppStatus()).toBe("quoted");
    // A save that changes the status back and forth says it each time it is marked Won.
    await save("submitted");
    expect((await save("won"))["opportunity_kept"]).toContain("was not marked Won");
  });
  it("linking a bid that is already Won says it at the link", async () => {
    setup({ opp: { bid_id: null }, bid: { status: "won", opportunity_id: null } });
    const r = await call<{ linked: boolean; opportunity_kept?: string }>(linkBid, {
      opportunityId: OPP,
      bidId: BID,
    });
    expect(r).toEqual({ linked: true, opportunity_kept: LINK_CARE_NOT_WON });
    expect(oppStatus()).toBe("quoted");
  });
  it("a bid started from an inspection carries it too", () => {
    const ins = read("src/lib/service-inspection.functions.ts");
    expect(ins).toContain(
      "const synced = await syncOpportunityFromBid(context, bid.id); return { linked: true, opportunity_id: opportunityId, ...(await keptByBid(synced)) };",
    );
    expect(ins).toContain("opportunity_kept?: string;");
  });
});

describe("14a. every page that saves a bid's status says it", () => {
  const toast = read("src/lib/opportunity-move-toast.ts");
  it("as a plain notice, not an error, and for long enough to read", () => {
    expect(toast).toContain(
      "export function sayOpportunityKept(res: { opportunity_kept?: string | undefined } | null | void) { if (res?.opportunity_kept) toast.info(res.opportunity_kept, { duration: 15_000 }); }",
    );
  });
  it.each([
    ["the Bids list", "src/routes/bids.tsx", "sayOpportunityKept(b);", 1],
    [
      "the Trade Bids list",
      "src/components/trade/trade-bids-list.tsx",
      "sayOpportunityKept(b);",
      1,
    ],
    ["a trade bid", "src/components/trade/trade-bid-screen.tsx", "sayOpportunityKept(row);", 1],
    ["Work Overview", "src/components/my-work-actions.tsx", "sayOpportunityKept(b);", 1],
    // The estimator: its Status select, and its Save.
    ["the estimator", "src/routes/estimate.tsx", "sayOpportunityKept(row);", 2],
    // And its two links: to the opportunity, and to the inspection.
    ["the estimator's links", "src/routes/estimate.tsx", "sayOpportunityKept(r);", 2],
  ] as const)("%s", (_name, file, callText, times) => {
    const page = read(file);
    expect(page).toContain('import { sayOpportunityKept } from "@/lib/opportunity-move-toast";');
    expect(page.split(callText).length - 1).toBe(times);
  });
  it("every caller of the sync in the server hands its answer on", () => {
    // Four places call it: the save (twice), the status change, the two links.
    const bids = read("src/lib/bids.functions.ts");
    expect(bids.split("synced = await syncOpportunityFromBid(context, bid.id);").length - 1).toBe(
      3,
    );
    expect(bids.split("await keptByBid(synced)").length - 1).toBe(3);
    const opps = read("src/lib/opportunities.functions.ts");
    expect(opps).toContain(
      "const synced = await syncOpportunityFromBid(context, data.bidId); return { linked, ...(await keptByBid(synced)) };",
    );
    // No call anywhere whose answer is dropped.
    for (const f of [bids, opps, read("src/lib/service-inspection.functions.ts")])
      expect(f).not.toMatch(/[;{}] await syncOpportunityFromBid\(/);
  });
});

describe("14a. the database", () => {
  const DIR = resolve(process.cwd(), "supabase/migrations");
  const NEW = "20261130700000_care_request_bid_and_paid_guard.sql";
  const OLD = "20261012100000_bid_drives_opportunity.sql";
  /** The function's body in one file, its comments taken out. */
  function body(file: string): string {
    const sql = readFileSync(resolve(DIR, file), "utf8");
    const head = sql.indexOf("function public.sync_opportunity_from_bid(p_bid uuid)");
    expect(head, file).toBeGreaterThan(-1);
    const from = sql.indexOf("declare", head);
    const end = /\nend \$(function)?\$;/.exec(sql.slice(from));
    expect(end, file).not.toBeNull();
    return flat(
      sql
        .slice(from, from + end!.index)
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n"),
    );
  }
  const now = body(NEW);
  const GUARD =
    "if v_to in ('won', 'lost') and exists ( select 1 from public.public_requests q where q.opportunity_id = v_opp.id and q.kind = 'care') then return jsonb_build_object('action', 'unchanged', 'reason', 'care', 'opportunity_id', v_opp.id, 'title', v_opp.title, 'status', v_opp.status, 'wanted', v_to); end if;";

  // Dec 2, 2026: rewritten. This file was the last to write the function; since
  // 20261202110000_opportunity_follows_its_bid.sql it is the last but one. That file adds one
  // step of its own (an opportunity follows the bid it names) and keeps this one's step word
  // for word: bid-siblings-dec02.test.ts reads it and says so.
  it("is one of the files that write the function, and the one after it keeps its step", () => {
    const writers = readdirSync(DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) =>
        readFileSync(resolve(DIR, f), "utf8").includes(
          "function public.sync_opportunity_from_bid(",
        ),
      );
    expect(writers).toEqual([OLD, NEW, "20261202110000_opportunity_follows_its_bid.sql"]);
    expect(body(writers[writers.length - 1]!)).toContain(GUARD);
  });
  it("leaves a Roof Care request's opportunity where it is when the bid would win or lose it", () => {
    expect(now).toContain(GUARD);
  });
  it("asks only after the move is known and before anything is written", () => {
    const care = now.indexOf("public.public_requests q");
    expect(care).toBeGreaterThan(
      now.indexOf("v_to := public.opportunity_status_from_bid(v_bid.status, v_opp.status);"),
    );
    expect(care).toBeGreaterThan(now.indexOf("if v_to is null then"));
    expect(care).toBeLessThan(now.indexOf("update public.crm_opportunities"));
  });
  it("a Submitted bid is not held: Quoted is not a closing", () => {
    expect(now).not.toContain("'quoted'");
    expect(now).toContain("if v_to in ('won', 'lost') and exists (");
  });
  it("asks public_requests itself: the helper answers only people with Service access", () => {
    // opportunity_from_care_request raises Forbidden for someone with Estimate access alone,
    // and that is who saves a bid. Called here, every such save would have failed.
    expect(now).not.toContain("opportunity_from_care_request");
    const helper = flat(readFileSync(resolve(DIR, "20261125400000_job_link_undo.sql"), "utf8"));
    expect(helper).toContain("public.has_access('service')");
    expect(now).toContain(
      "if not (public.followup_is_system() or public.has_access('estimate')) then",
    );
  });
  it("nothing else in the function changed", () => {
    expect(now.replace(` ${GUARD}`, "")).toBe(body(OLD));
  });
  it("runs twice, and changes no grant", () => {
    const sql = flat(readFileSync(resolve(DIR, NEW), "utf8"));
    expect(sql).toContain(
      "create or replace function public.sync_opportunity_from_bid(p_bid uuid)",
    );
    expect(sql).not.toContain("drop function");
    expect(sql).not.toMatch(/\bgrant\b|\brevoke\b/i);
    // The plan's payment is still what wins it: that function is not written here.
    expect(sql).not.toContain("function public.roof_care_plan_wins_opportunity");
  });
});
