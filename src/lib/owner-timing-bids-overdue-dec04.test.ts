/**
 * The Timing tab's bids: the share that went overdue (owner, Dec 4, 2026: "percent of bids going
 * overdue is probably a better metric than open to close date do we have that info anywhere
 * else? If not can we make the bid info on the timing page reflect the percent of bids going
 * overdue rather than the open to close dates"). Names and dates are made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  bidAgainstDue,
  bidOverdue,
  shareChangeText,
  shareText,
  type BidIn,
} from "@/lib/owner-timing";

/** Fri Dec 4, 2026, 3 PM in the office. */
const NOW = new Date("2026-12-04T20:00:00Z");
const TODAY = "2026-12-04";
const bid = (over: Partial<BidIn>): BidIn => ({
  id: over.id ?? "b",
  name: over.name ?? "A bid",
  status: "submitted",
  created_at: "2026-10-01T15:00:00Z",
  submitted_at: null,
  status_changed_at: null,
  created_by: "p1",
  due_date: null,
  ...over,
});
const names = new Map([
  ["p1", "Brian Example"],
  ["p2", "Pat Sample"],
]);

describe("one bid against its due day", () => {
  it("sent on its due day is on time; the day after is late, by the office's day", () => {
    // 11 PM on Nov 20 in the office is Nov 21 in UTC: still the due day.
    expect(
      bidAgainstDue(bid({ due_date: "2026-11-20", submitted_at: "2026-11-21T04:00:00Z" }), TODAY),
    ).toEqual({ late: false, sent: "2026-11-20", daysLate: 0 });
    expect(
      bidAgainstDue(bid({ due_date: "2026-11-20", submitted_at: "2026-11-23T15:00:00Z" }), TODAY),
    ).toEqual({ late: true, sent: "2026-11-23", daysLate: 3 });
  });
  it("a draft past its due day is late to today; due today or later is not counted yet", () => {
    expect(bidAgainstDue(bid({ status: "draft", due_date: "2026-12-01" }), TODAY)).toEqual({
      late: true,
      sent: null,
      daysLate: 3,
    });
    expect(bidAgainstDue(bid({ status: "draft", due_date: TODAY }), TODAY)).toBeNull();
    expect(bidAgainstDue(bid({ status: "draft", due_date: "2026-12-11" }), TODAY)).toBeNull();
  });
  it("not measured: no due day, an Unused bid never sent, or a Lost one with no decided day", () => {
    expect(bidAgainstDue(bid({ submitted_at: "2026-11-23T15:00:00Z" }), TODAY)).toBeNull();
    expect(bidAgainstDue(bid({ status: "unused", due_date: "2026-11-20" }), TODAY)).toBeNull();
    expect(bidAgainstDue(bid({ status: "lost", due_date: "2026-11-20" }), TODAY)).toBeNull();
    // Won with a sent day is measured by it.
    expect(
      bidAgainstDue(
        bid({ status: "won", due_date: "2026-11-20", submitted_at: "2026-11-19T15:00:00Z" }),
        TODAY,
      )?.late,
    ).toBe(false);
  });
});

describe('a draft marked Won or Lost without ever being Sent (Dec 5, 2026, owner: "go with 1")', () => {
  // Owner: "my fear is people make them won or lost to avoid it ending up on the overdue tab",
  // "we really need to know if we lost a bid because it went overdue", and "1 would count won
  // bids late when we wouldn't have won them if they were late".
  it("marked Lost after its due day: overdue, from the due day to the day it was marked Lost", () => {
    expect(
      bidAgainstDue(
        bid({ status: "lost", due_date: "2026-11-09", status_changed_at: "2026-11-30T15:00:00Z" }),
        TODAY,
      ),
    ).toEqual({ late: true, sent: null, daysLate: 21, lostFromDraft: true });
  });
  it("marked Lost on or before its due day: on time", () => {
    expect(
      bidAgainstDue(
        bid({ status: "lost", due_date: "2026-12-02", status_changed_at: "2026-12-02T15:00:00Z" }),
        TODAY,
      ),
    ).toEqual({ late: false, sent: null, daysLate: 0 });
  });
  it("marked Won: on time, whenever it was marked, as a late bid would not have been won", () => {
    expect(
      bidAgainstDue(
        bid({ status: "won", due_date: "2026-11-09", status_changed_at: "2026-11-16T15:00:00Z" }),
        TODAY,
      ),
    ).toEqual({ late: false, sent: null, daysLate: 0 });
  });
  it("the late list says it was marked Lost, never Sent", () => {
    const o = bidOverdue(
      [
        bid({
          id: "x",
          name: "Lost late",
          status: "lost",
          due_date: "2026-11-20",
          status_changed_at: "2026-11-25T15:00:00Z",
        }),
      ],
      30,
      NOW,
      names,
    );
    expect(o).toMatchObject({ count: 1, late: 1, overdueNow: 0 });
    expect(o.list[0]).toMatchObject({ id: "x", lostFromDraft: true, daysLate: 5 });
    const c = readFileSync("src/components/owner-timing.tsx", "utf8");
    expect(c).toContain('"marked Lost, never Sent"');
  });
});

describe("the share for a period", () => {
  const bids: BidIn[] = [
    bid({
      id: "1",
      name: "Late school",
      due_date: "2026-11-20",
      submitted_at: "2026-11-23T15:00:00Z",
    }),
    bid({
      id: "2",
      due_date: "2026-11-25",
      submitted_at: "2026-11-24T15:00:00Z",
      created_by: "p2",
    }),
    bid({
      id: "3",
      name: "Draft past due",
      status: "draft",
      due_date: "2026-12-01",
      created_by: "p2",
    }),
    bid({ id: "4", due_date: "2026-10-30", submitted_at: "2026-10-29T15:00:00Z" }),
    // The 30 days before (Oct 5 to Nov 4): one of three late, with bid 4.
    bid({ id: "5", due_date: "2026-10-20", submitted_at: "2026-10-28T15:00:00Z" }),
    bid({ id: "6", due_date: "2026-10-10", submitted_at: "2026-10-09T15:00:00Z" }),
    // Not counted.
    bid({ id: "7", status: "draft", due_date: "2026-12-11" }),
    bid({ id: "8", status: "unused", due_date: "2026-11-20" }),
  ];
  it("counts the bids due in the period, and those late, with the period before", () => {
    const o = bidOverdue(bids, 30, NOW, names);
    expect(o).toMatchObject({ count: 3, late: 2, before: { count: 3, late: 1 }, overdueNow: 1 });
    expect(shareText(o.late, o.count)).toBe("67%");
    expect(shareChangeText(o, o.before)).toBe("34 points worse than the period before");
  });
  it("lists the late ones, latest due first, with who started each", () => {
    expect(bidOverdue(bids, 30, NOW, names).list).toEqual([
      expect.objectContaining({
        id: "3",
        label: "Draft past due",
        sent: null,
        daysLate: 3,
        person: "Pat Sample",
      }),
      expect.objectContaining({
        id: "1",
        label: "Late school",
        sent: "2026-11-23",
        daysLate: 3,
        person: "Brian Example",
      }),
    ]);
  });
  it("by person: bids due and how many went overdue", () => {
    expect(bidOverdue(bids, 30, NOW, names).people).toEqual([
      { id: "p2", name: "Pat Sample", due: 2, late: 1 },
      { id: "p1", name: "Brian Example", due: 1, late: 1 },
    ]);
  });
  it("words: none due, and no change to compare", () => {
    expect(shareText(0, 0)).toBe("None due");
    expect(shareChangeText({ late: 1, count: 2 }, { late: 0, count: 0 })).toBeNull();
    expect(shareChangeText({ late: 1, count: 2 }, { late: 1, count: 2 })).toBe(
      "About the same as the period before",
    );
    expect(shareChangeText({ late: 0, count: 2 }, { late: 1, count: 2 })).toBe(
      "50 points better than the period before",
    );
  });
});

describe("the server and the page", () => {
  it("the server reads each bid's due day and sends the share", () => {
    const s = readFileSync("src/lib/owner-timing.functions.ts", "utf8");
    expect(s).toContain("created_by, due_date");
    expect(s).toContain("const bidsOverdue = bidOverdue(");
  });
  it("the Bids tile shows the share, its tap the late bids, By person the share; no bid ages", () => {
    const c = readFileSync("src/components/owner-timing.tsx", "utf8");
    expect(c).toContain("Bids · sent after their due day");
    expect(c).toContain("{shareText(o.late, o.count)}");
    expect(c).toContain("<LateBids o={q.data.bidsOverdue} />");
    expect(c).toContain('data-table="bid-people"');
    expect(c).toContain('const AGED: TimingKind[] = ["ticket", "opportunity"];');
    expect(c).toContain("{AGED.map((kind) => {");
  });
});
