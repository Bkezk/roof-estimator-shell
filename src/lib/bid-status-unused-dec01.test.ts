/**
 * A fifth bid status, Unused (owner, Dec 1, 2026: "id also like to add another status to bids
 * called unused, this should appear after lost on the list and it contains bid variations that
 * werent necessarily lost but were selected for instance if two bids are made for one project
 * one mechanically adhered and one adhesively adhered but we just moved forward with the
 * adhesive the mechanically adhered one would be set to unused.").
 *
 * What an unused bid is, pinned here:
 *   - closed like a lost one for work to do: not on Work Overview, never overdue, no notice,
 *     no step an opportunity waits on, its due date may be cleared, no won day;
 *   - not a loss: in neither the Won nor the Lost number, no reason asked, no opportunity moved.
 *
 * Before this day the site knew four statuses, and a stored "unused" was read as Draft: the
 * tests below fail on that code.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import { bidHeaderOfRow, bidHeaderPatch } from "@/lib/bid-header-patch";
import {
  BID_CLOSED_STATUSES,
  BID_DUE_KEEP,
  BID_STATUSES,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
  asBidStatus,
  bidDueDateProblem,
  bidDueNoticeDue,
  bidIsClosed,
  bidMovesOpportunity,
  bidOverdueNoticeDue,
  bidStatusStamps,
  oppStatusFromBid,
  wonOnColumns,
} from "@/lib/bid-status";
import { foldersFor, statusFolderSort } from "@/lib/bids-folders";
import {
  bidIsOpenStep,
  bidOutcome,
  openStepsByOpportunity,
  stepDoneLogLine,
  stepDoneNotice,
  stepOutcomeWords,
  type StepBid,
} from "@/lib/job-steps";
import { bidItem } from "@/lib/my-work";
import {
  BID_LEFT_WORK_OVERVIEW,
  BID_STATUS_CHOICES,
  bidStatusAsks,
  bidStatusToast,
} from "@/lib/my-work-actions";
import { ATTENTION_DEFAULTS, attentionList, type AttBid } from "@/lib/owner-attention";
import { businessNumbers } from "@/lib/owner-business";
import { groupByStatus } from "@/lib/trade-bids-list";
import { bidOverdueDays, isOverdueBid } from "@/lib/work-counts";
import { bidStepNotice } from "@/lib/work-steps";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const flat = (p: string) => read(p).replace(/\s+/g, " ");

const TODAY = "2026-12-01"; // a Tuesday
const DANA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("the list of statuses", () => {
  it("is Draft, Submitted, Won, Lost, Unused, in that order", () => {
    expect([...BID_STATUSES]).toEqual(["draft", "submitted", "won", "lost", "unused"]);
    expect(BID_STATUSES.map((s) => STATUS_LABELS[s])).toEqual([
      "Draft",
      "Submitted",
      "Won",
      "Lost",
      "Unused",
    ]);
  });
  it("reads a stored unused as Unused, and still folds an old or unknown word to Draft", () => {
    expect(asBidStatus("unused")).toBe("unused");
    expect(asBidStatus("in_progress")).toBe("draft");
    expect(asBidStatus("review")).toBe("draft");
    expect(asBidStatus("accepted")).toBe("won");
    expect(asBidStatus("denied")).toBe("lost");
    expect(asBidStatus("something else")).toBe("draft");
    expect(asBidStatus("Unused")).toBe("draft");
    expect(asBidStatus(null)).toBe("draft");
    expect(asBidStatus(undefined)).toBe("draft");
  });
  it("gives Unused a badge of its own, in the light and the dark theme", () => {
    const badge = STATUS_BADGE_CLASSES.unused;
    expect(badge).toContain("bg-violet-");
    expect(badge).toMatch(/\btext-violet-\d+/);
    expect(badge).toMatch(/\bdark:text-violet-\d+/);
    // Not Draft's grey, not Lost's red, and no other status wears it.
    for (const s of BID_STATUSES)
      if (s !== "unused") expect(STATUS_BADGE_CLASSES[s]).not.toBe(badge);
    expect(badge).not.toContain("muted");
    expect(badge).not.toContain("red");
  });
});

describe("closed like a lost bid, for work to do", () => {
  it("won, lost and unused are the closed statuses", () => {
    expect([...BID_CLOSED_STATUSES]).toEqual(["won", "lost", "unused"]);
    expect(bidIsClosed("unused")).toBe(true);
    expect(bidIsClosed("lost")).toBe(true);
    expect(bidIsClosed("won")).toBe(true);
    expect(bidIsClosed("draft")).toBe(false);
    expect(bidIsClosed("submitted")).toBe(false);
    // A word the site does not know is a draft, and a draft is not closed.
    expect(bidIsClosed("something else")).toBe(false);
  });
  it("its due date may be cleared, as on a won or lost bid; a draft still keeps it", () => {
    const clear = (status: string) =>
      bidDueDateProblem({ isNew: false, dueDate: null, status, hadDueDate: true });
    expect(clear("unused")).toBeNull();
    expect(clear("won")).toBeNull();
    expect(clear("lost")).toBeNull();
    expect(clear("draft")).toBe(BID_DUE_KEEP);
    expect(clear("submitted")).toBe(BID_DUE_KEEP);
    expect(BID_DUE_KEEP).toBe(
      "A draft or submitted bid keeps its due date; clear it only on a won, lost or unused bid",
    );
    // The estimator, the server's save and the due date's own save all ask the one rule.
    // Dec 2, 2026: five, not three: the copy and the import of old bids ask it as well
    // (owner: "a bid that was able to be created with no due date"; bid-due-date-dec02.test.ts).
    expect(flat("src/lib/bids.functions.ts").match(/bidDueDateProblem\(/g)?.length).toBe(5);
    expect(flat("src/routes/estimate.tsx")).toContain("const problem = bidDueDateProblem({");
  });
  it("has no won day: marking a won bid Unused clears it, whatever day came with it", () => {
    const won = { status: "won", won_on: "2026-11-20", status_changed_at: null };
    expect(wonOnColumns(won, { status: "unused" }, TODAY)).toEqual({ won_on: null });
    expect(wonOnColumns(won, { status: "unused", wonOn: "2026-11-25" }, TODAY)).toEqual({
      won_on: null,
    });
    expect(wonOnColumns(null, { status: "unused" }, TODAY)).toEqual({ won_on: null });
  });
  it("is stamped as a change of status and never as submitted", () => {
    const now = "2026-12-01T15:00:00.000Z";
    expect(bidStatusStamps({ status: "draft", submitted_at: null }, "unused", now)).toEqual({
      status_changed_at: now,
    });
    // Unused again is no change: before, both read as Draft and this one was a change.
    expect(bidStatusStamps({ status: "unused", submitted_at: null }, "unused", now)).toEqual({});
    expect(bidStatusStamps({ status: "unused", submitted_at: null }, "draft", now)).toEqual({
      status_changed_at: now,
    });
  });
  it("gets no Bid due notice and no Bid past due notice, whatever its day", () => {
    const late = { status: "unused", due_date: "2026-11-20", notified_due_at: null };
    expect(bidDueNoticeDue(late, TODAY)).toBe(false);
    expect(bidDueNoticeDue({ ...late, due_date: TODAY }, TODAY, 0)).toBe(false);
    expect(bidDueNoticeDue({ ...late, due_date: "2026-12-02" }, TODAY, 1)).toBe(false);
    expect(bidOverdueNoticeDue({ ...late, notified_overdue_at: null }, TODAY, 1)).toBe(false);
    // The same day on a draft is noticed: the rule still works.
    expect(bidDueNoticeDue({ ...late, status: "draft" }, TODAY)).toBe(true);
    expect(
      bidOverdueNoticeDue({ ...late, status: "draft", notified_overdue_at: null }, TODAY, 1),
    ).toBe(true);
    // The reminder run reads drafts only from the database, so an unused bid is never read.
    expect(flat("src/lib/bids-notify.server.ts").match(/\.eq\("status", "draft"\)/g)?.length).toBe(
      2,
    );
  });
  it("is never overdue, on the Bids page, Trade Bids or anywhere the one rule is asked", () => {
    const late = { status: "unused", due_date: "2026-11-20" };
    expect(isOverdueBid(late, TODAY)).toBe(false);
    expect(bidOverdueDays(late, TODAY)).toBeNull();
    expect(bidOverdueDays({ ...late, status: "draft" }, TODAY)).toBe(11);
  });
});

describe("Work Overview", () => {
  it("leaves an unused bid out: only a draft is a row", () => {
    const b = { id: "b1", name: "Dock roof, mechanically attached", due_date: "2026-11-20" };
    expect(bidItem({ ...b, status: "unused", created_by: DANA })).toBeNull();
    expect(bidItem({ ...b, status: "draft", created_by: DANA })?.key).toBe("bid:b1");
    // And the server sends drafts only.
    expect(flat("src/lib/my-work.functions.ts")).toContain('.eq("status", "draft")');
  });
  it("offers Unused last in the row's select, and asks nothing when it is picked", () => {
    expect(BID_STATUS_CHOICES.map((c) => c.value)).toEqual([
      "draft",
      "submitted",
      "won",
      "lost",
      "unused",
    ]);
    expect(BID_STATUS_CHOICES[4]).toEqual({ value: "unused", label: "Unused" });
    // Not a loss: no reason. Not won: no day.
    expect(bidStatusAsks("unused")).toBeNull();
    expect(bidStatusAsks("lost")).toBe("reason");
    expect(bidStatusAsks("won")).toBe("day");
  });
  it("the toast says the status and where the row went, and nothing about an opportunity", () => {
    const t = bidStatusToast("unused");
    expect(t).toEqual({ title: "Status: Unused", description: BID_LEFT_WORK_OVERVIEW, undo: true });
    expect(`${t.title} ${t.description}`).not.toMatch(/opportunit/i);
  });
});

describe("the opportunity", () => {
  it("is never moved by an unused bid, wherever it stands", () => {
    for (const opp of ["open", "contacted", "quoted", "won", "lost", "no_response", null])
      expect(oppStatusFromBid("unused", opp)).toBeNull();
    // The other statuses move it as before.
    expect(oppStatusFromBid("submitted", "open")).toBe("quoted");
    expect(oppStatusFromBid("won", "quoted")).toBe("won");
    expect(oppStatusFromBid("lost", "quoted")).toBe("lost");
  });
  it("only Submitted, Won and Lost can move one: Draft and Unused cannot", () => {
    expect(BID_STATUSES.filter((s) => bidMovesOpportunity(s))).toEqual([
      "submitted",
      "won",
      "lost",
    ]);
    expect(bidMovesOpportunity("unused")).toBe(false);
    expect(bidMovesOpportunity(null)).toBe(false);
    // The legacy words fold in first.
    expect(bidMovesOpportunity("accepted")).toBe(true);
    expect(bidMovesOpportunity("finished")).toBe(false);
  });
  it("the server asks the database only for a status that can move one, and an Undo of Unused takes nothing back", () => {
    const fns = flat("src/lib/bids.functions.ts");
    expect(fns).toContain(
      "if (bidMovesOpportunity(bid.status) && (statusChanged || bid.opportunity_id)) synced = await syncOpportunityFromBid(context, bid.id);",
    );
    expect(fns).toContain(
      "if (bidMovesOpportunity(status) && bid.opportunity_id) synced = await syncOpportunityFromBid(context, bid.id);",
    );
    expect(fns).toContain(
      "if (bidMovesOpportunity(data.status)) synced = await syncOpportunityFromBid(context, bid.id);",
    );
    expect(fns).toContain(
      'data.undo && data.status === "draft" && bidMovesOpportunity(cur.status) ? await undoOpportunityFromBid(context, bid.id) : null;',
    );
    // No call to the database's function is left that does not ask the rule first.
    expect(fns.match(/await syncOpportunityFromBid\(/g)?.length).toBe(3);
    expect(fns.match(/await undoOpportunityFromBid\(/g)?.length).toBe(1);
  });
  it("the database's own mapping moves nothing for it, so no database change is needed", () => {
    const sql = read("supabase/migrations/20261012100000_bid_drives_opportunity.sql");
    const fn = sql.slice(
      sql.indexOf("create or replace function public.opportunity_status_from_bid"),
      sql.indexOf("revoke all on function public.opportunity_status_from_bid"),
    );
    expect(fn).toContain("when p_bid_status = 'submitted'");
    expect(fn).toContain("when p_bid_status = 'won'");
    expect(fn).toContain("when p_bid_status = 'lost'");
    expect(fn).toContain("else null");
    expect(fn).not.toContain("unused");
  });
});

describe("the step an opportunity waits on", () => {
  const bid = (over: Partial<StepBid> = {}): StepBid => ({
    id: "b1",
    name: "Dock roof, mechanically attached",
    status: "draft",
    due_date: "2026-12-10",
    created_by: DANA,
    opportunity_id: "o1",
    from_job_id: null,
    ...over,
  });
  it("is finished when its bid is Unused, the same as Lost", () => {
    expect(bidIsOpenStep(bid())).toBe(true);
    expect(bidIsOpenStep(bid({ status: "unused" }))).toBe(false);
    expect(bidIsOpenStep(bid({ status: "lost" }))).toBe(false);
    const waits = (status: string) =>
      openStepsByOpportunity({ tickets: [], bids: [bid({ status })] }).get("o1") ?? [];
    expect(waits("draft")).toHaveLength(1);
    expect(waits("unused")).toHaveLength(0);
    // Two variations of one project: the opportunity waits on the draft and not on the unused.
    const two = openStepsByOpportunity({
      tickets: [],
      bids: [bid({ id: "b1", status: "unused" }), bid({ id: "b2", name: "Dock roof, adhered" })],
    }).get("o1");
    expect(two?.map((s) => s.id)).toEqual(["b2"]);
  });
  it("is said as it ended: marked Unused, never submitted", () => {
    expect(bidOutcome("unused")).toBe("unused");
    expect(bidOutcome("lost")).toBe("lost");
    expect(bidOutcome("won")).toBe("won");
    expect(bidOutcome("submitted")).toBe("submitted");
    expect(stepOutcomeWords("unused")).toBe("is marked Unused");
    const said = {
      label: "bid Dock roof, mechanically attached",
      outcome: bidOutcome("unused"),
      by: "Thursday 12/3/2026",
    };
    expect(stepDoneNotice({ ...said, opportunity: "Dock roof" }).title).toBe(
      "Bid Dock roof, mechanically attached is marked Unused: follow up on Dock roof",
    );
    expect(stepDoneLogLine(said)).toBe(
      "Bid Dock roof, mechanically attached is marked Unused. Follow up by Thursday 12/3/2026.",
    );
  });
  it("each step's notice names every status by its label", () => {
    for (const s of BID_STATUSES) {
      if (s === "draft") continue;
      const n = bidStepNotice({ name: "Dock roof", status: s, prevStatus: "draft", who: "Dana" });
      expect(n?.title).toBe(`${STATUS_LABELS[s]}: Bid Dock roof`);
      expect(n?.body).toBe(`Dana marked it ${STATUS_LABELS[s]}. It was Draft.`);
    }
    expect(
      bidStepNotice({ name: "Dock roof", status: "draft", prevStatus: "unused", who: "Dana" })
        ?.body,
    ).toBe("Dana marked it Draft. It was Unused.");
  });
});

describe("not a loss: the numbers that count results", () => {
  const at = (day: string) => `${day}T15:00:00Z`;
  it("Won / Lost this month on the Owner page counts an unused bid in neither number", () => {
    const base = { today: TODAY, now: at(TODAY), tickets: [], opps: [], snoozed: 0 };
    const row = (status: string, changed = "2026-12-01") => ({
      status,
      won_on: status === "won" ? changed : null,
      status_changed_at: at(changed),
      updated_at: at(changed),
    });
    const n = businessNumbers({
      ...base,
      bids: [row("won"), row("lost"), row("lost"), row("unused"), row("unused"), row("unused")],
    });
    expect(n.pipeline.wonThisMonth).toBe(1);
    expect(n.pipeline.lostThisMonth).toBe(2);
    // Three bids marked Unused change neither: the share of bids won is 1 of 3, not 1 of 6.
    const without = businessNumbers({ ...base, bids: [row("won"), row("lost"), row("lost")] });
    expect(n.pipeline).toEqual(without.pipeline);
    // The pipeline's open value is the open opportunities': a bid is not in it at all.
    expect(n.pipeline.open).toEqual({ count: 0, value: 0 });
    // And the page reads only won and lost bids for the two numbers.
    expect(flat("src/lib/owner-business.functions.ts")).toContain(
      '.in("status", ["won", "accepted", "lost", "denied"])',
    );
  });
  it("Needs attention on the Owner page lists an unused bid nowhere, however old its day", () => {
    const bid = (over: Partial<AttBid> = {}): AttBid => ({
      id: "b1",
      name: "Dock roof, mechanically attached",
      status: "unused",
      due_date: "2026-11-10",
      submitted_at: "2026-10-01T15:00:00Z",
      status_changed_at: "2026-10-01T15:00:00Z",
      updated_at: "2026-10-01T15:00:00Z",
      reminder_on: null,
      grand_total: 1234,
      created_by: DANA,
      ...over,
    });
    const list = (bids: AttBid[]) =>
      attentionList({
        today: TODAY,
        now: at(TODAY),
        limits: { ...ATTENTION_DEFAULTS },
        tickets: [],
        untouched: [],
        opps: [],
        bids,
        invoices: [],
        followups: [],
        repairFrom: [],
        bidFrom: [],
        names: { [DANA]: "Dana Reed" },
      }).rows.map((r) => r.kind);
    expect(list([bid()])).toEqual([]);
    // The same bid as a draft is a late draft, and as a submitted one it was sent and not
    // followed up: the list still works.
    expect(list([bid({ status: "draft" })])).toEqual(["bid_draft_late"]);
    expect(list([bid({ status: "submitted" })])).toEqual(["bid_sent"]);
    // The read leaves the finished bids out, unused with them.
    expect(flat("src/lib/owner-attention.functions.ts")).toContain(
      '.not("status", "in", "(won,accepted,lost,denied,unused)")',
    );
  });
  it("the Margin report and the invoices of a bid still ask for Won, and only Won", () => {
    expect(flat("src/lib/margin-report.functions.ts")).toContain(
      '.in("status", ["won", "accepted"])',
    );
    expect(flat("src/lib/bid-invoices.functions.ts")).toContain('if (bid.status !== "won")');
  });
  it("no reason is asked or kept for it: the lost reason goes when a bid leaves Lost, as before", () => {
    const fns = flat("src/lib/bids.functions.ts");
    expect(fns).toContain(
      'lost_reason: data.status === "lost" ? (data.lostReason ?? null) : null,',
    );
    expect(fns).toContain('...(data.status && data.status !== "lost" ? { lost_reason: null }');
    // The estimator's header: a bid that goes from Lost to Unused carries no reason and no day.
    const lost = bidHeaderOfRow({
      status: "lost",
      lost_reason: "Price",
      won_on: null,
      due_date: "2026-12-10",
      folder: null,
      reminder_on: null,
      reminder_note: null,
    });
    expect(bidHeaderPatch(lost, { ...lost, status: "unused" })).toEqual({
      status: "unused",
      lostReason: null,
      wonOn: null,
    });
  });
  it("the estimator opens an unused bid as Unused, not as a draft", () => {
    const row = {
      status: "unused",
      lost_reason: null,
      won_on: null,
      due_date: null,
      folder: null,
      reminder_on: null,
      reminder_note: null,
    };
    expect(bidHeaderOfRow(row).status).toBe("unused");
  });
});

describe("the lists", () => {
  it("Trade Bids groups Unused after Lost, with its own count and total", () => {
    const row = (status: string, grand_total: number) => ({
      status,
      grand_total,
      updated_at: "2026-12-01T15:00:00Z",
    });
    const groups = groupByStatus([
      row("unused", 100),
      row("lost", 40),
      row("draft", 10),
      row("unused", 50),
      row("won", 20),
      row("submitted", 30),
    ]);
    expect(groups.map((g) => [g.status, g.count, g.total])).toEqual([
      ["draft", 1, 10],
      ["submitted", 1, 30],
      ["won", 1, 20],
      ["lost", 1, 40],
      ["unused", 2, 150],
    ]);
  });
  it("Project Bids groups by the same list, so Unused is the last group and has its count", () => {
    const page = flat("src/routes/bids.tsx");
    expect(page).toContain(
      "const groups = BID_STATUSES.map((status) => ({ status, rows: sortBids( scopeRows.filter((b) => asBidStatus(b.status) === status), sortBy, ), })).filter((g) => g.rows.length > 0);",
    );
    expect(page).toContain('{rows.length} bid{rows.length === 1 ? "" : "s"}');
    // No group starts folded: the folded ones are only what this browser remembers.
    expect(page).toContain(
      "return Array.isArray(raw) ? BID_STATUSES.filter((s) => raw.includes(s)) : [];",
    );
  });
  it("the year folders grouped by status follow the statuses' order, not A to Z", () => {
    const bid = (id: string, status: string) => ({
      id,
      created_at: "2026-06-01T12:00:00Z",
      grand_total: 1,
      status,
    });
    const rows = ["Won", "Unused", "Lost", "Draft", "Submitted", "Unused"].map((s, n) =>
      bid(String(n), s),
    );
    const groups = foldersFor(rows, "status", (b) => ({
      customer: "",
      estimator: "",
      systems: [],
      status: b.status,
    }));
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      ["Draft", 1],
      ["Submitted", 1],
      ["Won", 1],
      ["Lost", 1],
      ["Unused", 2],
    ]);
    expect(BID_STATUSES.map((s) => statusFolderSort(STATUS_LABELS[s]))).toEqual([
      "00",
      "01",
      "02",
      "03",
      "04",
    ]);
    // A label that is no status goes after them all.
    expect(statusFolderSort("Other") > statusFolderSort("Unused")).toBe(true);
  });
});

describe("every status select is built from the one list", () => {
  const SCREENS: [string, number][] = [
    // The row's select and the Status filter.
    ["src/routes/bids.tsx", 2],
    // Setup's Status and the rail's Status.
    ["src/routes/estimate.tsx", 2],
    ["src/components/trade/trade-bids-list.tsx", 1],
    ["src/components/trade/trade-bid-screen.tsx", 1],
  ];
  it("Project Bids, the estimator, Trade Bids and the trade bid screen map BID_STATUSES", () => {
    expect(BID_STATUSES).toContain("unused");
    for (const [file, selects] of SCREENS) {
      const src = flat(file);
      const built = src.match(
        /\{BID_STATUSES\.map\(\((\w+)\) => \( <SelectItem key=\{\1\} value=\{\1\}> \{STATUS_LABELS\[\1\]\} <\/SelectItem> \)\)\}/g,
      );
      expect(built?.length, file).toBe(selects);
    }
  });
  it("Work Overview's select maps the same list through BID_STATUS_CHOICES", () => {
    expect(flat("src/lib/my-work-actions.ts")).toContain(
      "export const BID_STATUS_CHOICES: { value: BidStatus; label: string }[] = BID_STATUSES.map((v) => ({ value: v, label: STATUS_LABELS[v], }));",
    );
    expect(flat("src/components/work-bid-status.tsx")).toContain(
      "{BID_STATUS_CHOICES.map((c) => ( <SelectItem key={c.value} value={c.value}> {c.label} </SelectItem> ))}",
    );
  });
  it("no screen types a bid status as a choice of its own, and the server takes the one list", () => {
    for (const file of [
      ...SCREENS.map(([f]) => f),
      "src/components/work-bid-status.tsx",
      "src/components/my-work-actions.tsx",
    ]) {
      const src = read(file);
      for (const s of BID_STATUSES)
        expect(src, `${file} types ${s}`).not.toMatch(new RegExp(`<SelectItem[^>]*value="${s}"`));
      expect(src, file).not.toMatch(/\[\s*"draft",\s*"submitted"/);
    }
    const fns = flat("src/lib/bids.functions.ts");
    expect(fns.match(/status: z\.enum\(BID_STATUSES\)/g)?.length).toBe(3);
  });
});
