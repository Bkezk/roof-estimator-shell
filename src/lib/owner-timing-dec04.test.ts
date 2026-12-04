/**
 * The Owner page's Timing tab (owner, Dec 4, 2026: "we need to keep track of stats of average
 * ticket, opps, and bids open to close times", then "go on 2, 4, 5, 6, 7").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ageBand,
  average,
  bidClosed,
  changeText,
  daysText,
  kindTiming,
  median,
  opportunityClosed,
  ownerTiming,
  parsePeriod,
  ticketClosed,
  type BidIn,
  type OpportunityIn,
  type StageEventIn,
  type TicketIn,
} from "./owner-timing";

const NOW = new Date("2026-12-04T17:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const ticket = (id: string, over: Partial<TicketIn> = {}): TicketIn => ({
  id,
  number: 6000 + Number(id.replace(/\D/g, "") || 0),
  customer_name: "Sample Co",
  service_type: "repair",
  stage: "closed",
  created_at: ago(20),
  technician_id: "tech-a",
  assigned_at: ago(19),
  completed_at: null,
  ...over,
});
const ev = (id: string, stage: string, at: string): StageEventIn => ({
  service_job_id: id,
  stage,
  at,
});

describe("the arithmetic", () => {
  it("the middle value and the average", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 30])).toBe(2.5);
    expect(average([1, 2, 3, 30])).toBe(9);
  });
  it("days in words: half days under ten, whole days after", () => {
    expect(daysText(null)).toBe("None yet");
    expect(daysText(0.3)).toBe("Under a day");
    expect(daysText(1.1)).toBe("1 day");
    expect(daysText(2.6)).toBe("2.5 days");
    expect(daysText(12.4)).toBe("12 days");
  });
  it("faster, slower or about the same as the period before", () => {
    expect(changeText(9, 11)).toBe("2 days faster than the period before");
    expect(changeText(18, 15)).toBe("3 days slower than the period before");
    expect(changeText(9, 9.5)).toBe("About the same as the period before");
    expect(changeText(9, null)).toBeNull();
  });
  it("the period from the address, 90 days unless 30 or 365", () => {
    expect(parsePeriod("30")).toBe(30);
    expect(parsePeriod(365)).toBe(365);
    expect(parsePeriod("x")).toBe(90);
  });
  it("the age bands", () => {
    expect(ageBand(2)).toBe("week");
    expect(ageBand(7)).toBe("month");
    expect(ageBand(29.9)).toBe("month");
    expect(ageBand(30)).toBe("older");
  });
});

describe("what closes each kind", () => {
  it("a ticket: the last Closed in its stage history; steps from the first Done and the Invoiced after it", () => {
    const t = ticket("t1", { created_at: ago(20) });
    const events = [
      ev("t1", "scheduled", ago(19)),
      ev("t1", "done", ago(16)),
      ev("t1", "invoiced", ago(14)),
      ev("t1", "closed", ago(12)),
      ev("t1", "invoiced", ago(11)),
      ev("t1", "closed", ago(10)),
    ];
    const c = ticketClosed(t, events)!;
    expect(c.closedAt).toBe(ago(10));
    expect(c.total).toBeCloseTo(10);
    expect(c.steps["Made to Done"]).toBeCloseTo(4);
    expect(c.steps["Done to Invoiced"]).toBeCloseTo(2);
    expect(c.steps["Invoiced to Closed"]).toBeCloseTo(4);
    expect(c.url).toBe("/service?id=t1");
  });
  it("a ticket closed with no invoice has no invoice steps; one not closed is not counted", () => {
    const c = ticketClosed(ticket("t2"), [ev("t2", "done", ago(18)), ev("t2", "closed", ago(17))])!;
    expect(Object.keys(c.steps)).toEqual(["Made to Done"]);
    expect(ticketClosed(ticket("t3", { stage: "invoiced" }), [])).toBeNull();
  });
  it("an opportunity: decided_at; its steps only when it had a first contact", () => {
    const o: OpportunityIn = {
      id: "o1",
      title: "Courthouse roof",
      status: "won",
      created_at: ago(18),
      contacted_at: ago(15),
      decided_at: ago(3),
      assignee_id: "rep",
    };
    const c = opportunityClosed(o)!;
    expect(c.total).toBeCloseTo(15);
    expect(c.steps["Made to first contact"]).toBeCloseTo(3);
    expect(c.steps["First contact to closed"]).toBeCloseTo(12);
    expect(opportunityClosed({ ...o, contacted_at: null })!.steps).toEqual({});
    expect(opportunityClosed({ ...o, decided_at: null })).toBeNull();
  });
  it("a bid: Won or Lost only; Unused, Draft and Sent are not decisions", () => {
    const b: BidIn = {
      id: "b1",
      name: "Gym roof",
      status: "lost",
      created_at: ago(30),
      submitted_at: ago(20),
      status_changed_at: ago(6),
      created_by: "est",
      kind: "roof",
    };
    const c = bidClosed(b)!;
    expect(c.total).toBeCloseTo(24);
    expect(c.steps).toEqual({
      "Made to sent": expect.closeTo(10),
      "Sent to decided": expect.closeTo(14),
    });
    expect(c.url).toBe("/estimate?bid=b1");
    expect(bidClosed({ ...b, kind: "trade" })!.url).toBe("/trade-bids?bid=b1");
    for (const status of ["unused", "draft", "submitted"])
      expect(bidClosed({ ...b, status })).toBeNull();
  });
  it("a date before the day it was made counts as nothing, never a negative", () => {
    const o: OpportunityIn = {
      id: "o2",
      title: "x",
      status: "lost",
      created_at: ago(2),
      contacted_at: null,
      decided_at: ago(5),
      assignee_id: null,
    };
    expect(opportunityClosed(o)).toBeNull();
  });
});

describe("the period, the period before, the groups, the ages and the people", () => {
  const names = new Map([
    ["tech-a", "Garry"],
    ["tech-b", "Mark"],
  ]);
  const tickets: TicketIn[] = [
    ticket("t1", { created_at: ago(30), service_type: "repair" }),
    ticket("t2", { created_at: ago(14), service_type: "inspection", technician_id: "tech-b" }),
    ticket("t3", { created_at: ago(200), service_type: "repair" }),
    ticket("t4", { created_at: ago(3), stage: "scheduled" }),
    ticket("t5", { created_at: ago(45), stage: "done", technician_id: "tech-b" }),
  ];
  const events = [
    ev("t1", "closed", ago(10)),
    ev("t2", "closed", ago(4)),
    ev("t3", "closed", ago(100)),
  ];
  const all = ownerTiming({ tickets, events, opportunities: [], bids: [], names }, 90, NOW);
  const t = all.ticket;
  it("closed in the last 90 days count; one closed 100 days ago is the period before", () => {
    expect(t.count).toBe(2);
    expect(t.typical).toBeCloseTo(15);
    expect(t.before).toEqual({ count: 1, typical: expect.closeTo(100) });
  });
  it("by ticket type, the most closed first, with the slowest one linked", () => {
    expect(t.groups.map((g) => [g.group, g.count])).toEqual([
      ["repair", 1],
      ["inspection", 1],
    ]);
    expect(t.groups[0]!.slowest).toEqual({
      label: "#6001 Sample Co",
      url: "/service?id=t1",
      days: expect.closeTo(20),
    });
  });
  it("open now is every ticket not Closed, Done and Invoiced included, banded by its age", () => {
    expect(t.open.week.map((o) => o.id)).toEqual(["t4"]);
    expect(t.open.month).toEqual([]);
    expect(t.open.older.map((o) => o.id)).toEqual(["t5"]);
  });
  it("by person: what they closed in the period and what is open with them now; a tie goes by name", () => {
    expect(t.people).toEqual([
      { id: "tech-a", name: "Garry", closed: 1, typical: expect.closeTo(20), open: 1, older: 0 },
      { id: "tech-b", name: "Mark", closed: 1, typical: expect.closeTo(10), open: 1, older: 1 },
    ]);
  });
  it("a period with nothing closed says so with no numbers", () => {
    const k = kindTiming("bid", [], [], 30, NOW, names);
    expect(k.count).toBe(0);
    expect(k.typical).toBeNull();
    expect(k.steps.every((s) => s.typical === null)).toBe(true);
  });
  it("an opportunity that is Won, Lost or No response is not open; a bid in Draft or Sent is", () => {
    const res = ownerTiming(
      {
        tickets: [],
        events: [],
        opportunities: ["open", "contacted", "quoted", "won", "lost", "no_response"].map(
          (status, i) => ({
            id: `o${i}`,
            title: status,
            status,
            created_at: ago(1),
            contacted_at: null,
            decided_at: null,
            assignee_id: null,
          }),
        ),
        bids: ["draft", "submitted", "won", "lost", "unused"].map((status, i) => ({
          id: `b${i}`,
          name: status,
          status,
          created_at: ago(1),
          submitted_at: null,
          status_changed_at: null,
          created_by: null,
        })),
        names,
      },
      90,
      NOW,
    );
    expect(res.opportunity.open.week.map((o) => o.label).sort()).toEqual([
      "contacted",
      "open",
      "quoted",
    ]);
    expect(res.bid.open.week.map((o) => o.label).sort()).toEqual(["draft", "submitted"]);
  });
});

describe("the server and the page", () => {
  it("admins only, nothing deleted read, decided_at read through a loose cast", () => {
    const s = readFileSync("src/lib/owner-timing.functions.ts", "utf8");
    expect(s).toContain(
      'if (!me || !visibleToOwner(me)) throw new Error("Forbidden: admin only");',
    );
    expect(s.match(/\.is\("deleted_at", null\)/g)).toHaveLength(3);
    expect(s).toContain('.eq("kind", "stage")');
    expect(s).toContain('decided_at" as "*"');
  });
  it("the tab opens on the tiles, open by age and By person folded shut", () => {
    const c = readFileSync("src/components/owner-timing.tsx", "utf8");
    // Dec 4, 2026: a tapped Bids tile opens the late bids; the other two open their steps.
    expect(c).toContain('{openKind === "bid" ? (');
    expect(c).toContain("openKind && <Steps k={q.data.kinds[openKind]} />");
    expect(c).toContain('<details className="rounded-xl border bg-card" data-part="by-person">');
    expect(c).not.toContain("<details open");
  });
  it("the opportunity's decided day is the database's", () => {
    const m = readFileSync("supabase/migrations/20261204100000_opportunity_decided_at.sql", "utf8");
    expect(m).toContain("if new.status in ('won', 'lost', 'no_response') then");
    expect(m).toContain("new.decided_at := null;");
    expect(m).toContain("before insert or update of status on public.crm_opportunities");
  });
});
