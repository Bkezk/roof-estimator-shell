/**
 * The Owner page's Timing tab (owner, Dec 4, 2026: "we need to keep track of stats of average
 * ticket, opps, and bids open to close times", then of the mockup "I'm trying to add more relevant
 * data but not overwhelm", and "go on 2, 4, 5, 6, 7"). Three things, the detail folded away:
 *   - a tile each for tickets, opportunities and bids: the typical days from made to closed for
 *     those closed in the period, beside the period before it (4);
 *   - what is open now, by age: under a week, one to four weeks, over a month (5);
 *   - by person, folded shut (6);
 * and, under a tapped tile, where the days go (the steps) and, for tickets, the ticket types.
 *
 * "Typical" is the middle value (the median), so one very slow job does not pull it up; the
 * average is beside it in the detail. Days are calendar days. What closes a thing:
 *   a ticket   the last time its stage became Closed (the database's stage history); its steps
 *              are made to Done, Done to Invoiced and Invoiced to Closed, each only when the
 *              ticket went through it;
 *   an opportunity  `decided_at`, the day it became Won, Lost or No response (20261204100000);
 *              its steps are made to first contact and first contact to closed;
 *   a bid      the day it was marked Won or Lost (`status_changed_at`); Unused is not a decision
 *              and is left out. Its steps are made to sent and sent to decided.
 * Open now: a ticket that is not Closed, an opportunity not Won, Lost or No response, a bid in
 * Draft or Sent. Deleted rows are never read. Pure: rows in, numbers and words out; the server
 * function is getOwnerTiming in src/lib/owner-timing.functions.ts.
 */

import { bidHref } from "@/lib/bid-kind";
import { officeDay, plusDays } from "@/lib/working-days";

export const TIMING_PERIODS = [30, 90, 365] as const;
export type TimingPeriod = (typeof TIMING_PERIODS)[number];
export const PERIOD_LABELS: Record<TimingPeriod, string> = {
  30: "30 days",
  90: "90 days",
  365: "12 months",
};
export const parsePeriod = (v: unknown): TimingPeriod =>
  v === 30 || v === "30" ? 30 : v === 365 || v === "365" ? 365 : 90;

/** Fewer than this many in a number: it says "few yet" beside it. */
export const FEW = 5;

export type TimingKind = "ticket" | "opportunity" | "bid";

export interface TicketIn {
  id: string;
  number: number;
  customer_name: string;
  service_type: string;
  stage: string;
  created_at: string;
  technician_id: string | null;
  assigned_at: string | null;
  completed_at: string | null;
  stage_changed_at?: string | null;
}
export interface StageEventIn {
  service_job_id: string;
  stage: string | null;
  at: string;
}
export interface OpportunityIn {
  id: string;
  title: string;
  status: string;
  created_at: string;
  contacted_at: string | null;
  decided_at: string | null;
  assignee_id: string | null;
}
export interface BidIn {
  id: string;
  name: string | null;
  status: string;
  created_at: string;
  submitted_at: string | null;
  status_changed_at: string | null;
  created_by: string | null;
  kind?: string | null;
  /** The day the bid is due (Dec 4, 2026: read for the share of bids that went overdue). */
  due_date?: string | null;
}

const DAY = 86_400_000;
const days = (from: string | null | undefined, to: string | null | undefined): number | null => {
  if (!from || !to) return null;
  const d = (Date.parse(to) - Date.parse(from)) / DAY;
  return Number.isFinite(d) && d >= 0 ? d : null;
};

/** The middle value; the mean of the two middle values for an even count. */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
export const average = (xs: readonly number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

/** "Under a day", "1 day", "2.5 days", "12 days". */
export function daysText(d: number | null): string {
  if (d === null) return "None yet";
  if (d < 1) return "Under a day";
  const r = d < 10 ? Math.round(d * 2) / 2 : Math.round(d);
  return `${r} ${r === 1 ? "day" : "days"}`;
}

/** Faster, slower or the same as the period before, in words; null with nothing to compare. */
export function changeText(now: number | null, before: number | null): string | null {
  if (now === null || before === null) return null;
  const diff = now - before;
  if (Math.abs(diff) < 1) return "About the same as the period before";
  const n = Math.round(Math.abs(diff));
  return `${n} ${n === 1 ? "day" : "days"} ${diff < 0 ? "faster" : "slower"} than the period before`;
}

/** One closed thing: how long it took, and its steps. */
export interface Closed {
  id: string;
  label: string;
  url: string;
  closedAt: string;
  total: number;
  steps: Record<string, number>;
  /** Tickets: the ticket type; others: none. */
  group?: string;
  /** Who it was with: the technician, the opportunity's assignee, whoever started the bid. */
  person: string | null;
}
export interface OpenItem {
  id: string;
  label: string;
  url: string;
  ageDays: number;
  person: string | null;
}

/** The steps each kind is split into, in order. */
export const STEP_NAMES: Record<TimingKind, readonly string[]> = {
  ticket: ["Made to Done", "Done to Invoiced", "Invoiced to Closed"],
  opportunity: ["Made to first contact", "First contact to closed"],
  bid: ["Made to sent", "Sent to decided"],
};
export const TILE_WORDS: Record<TimingKind, { name: string; what: string; done: string }> = {
  ticket: { name: "Tickets", what: "made to closed", done: "closed" },
  opportunity: { name: "Opportunities", what: "made to won, lost or no response", done: "closed" },
  bid: { name: "Bids", what: "made to won or lost", done: "decided" },
};

/** A ticket's stage history: the first Done, the first Invoiced after it, the last Closed. */
export function ticketClosed(t: TicketIn, events: readonly StageEventIn[]): Closed | null {
  if (t.stage !== "closed") return null;
  const ev = events
    .filter((e) => e.service_job_id === t.id)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const closedAt =
    [...ev].reverse().find((e) => e.stage === "closed")?.at ?? t.stage_changed_at ?? null;
  if (!closedAt) return null;
  const total = days(t.created_at, closedAt);
  if (total === null) return null;
  const doneAt = ev.find((e) => e.stage === "done")?.at ?? t.completed_at ?? null;
  const invoicedAt =
    ev.find((e) => e.stage === "invoiced" && (!doneAt || Date.parse(e.at) >= Date.parse(doneAt)))
      ?.at ?? null;
  const steps: Record<string, number> = {};
  const put = (k: string, v: number | null) => {
    if (v !== null) steps[k] = v;
  };
  put("Made to Done", days(t.created_at, doneAt));
  put("Done to Invoiced", days(doneAt, invoicedAt));
  put("Invoiced to Closed", days(invoicedAt, closedAt));
  return {
    id: t.id,
    label: `#${t.number} ${t.customer_name}`,
    url: `/service?id=${t.id}`,
    closedAt,
    total,
    steps,
    group: t.service_type,
    person: t.technician_id,
  };
}

export function opportunityClosed(o: OpportunityIn): Closed | null {
  const total = days(o.created_at, o.decided_at);
  if (total === null || !o.decided_at) return null;
  const steps: Record<string, number> = {};
  const a = days(o.created_at, o.contacted_at);
  const b = days(o.contacted_at, o.decided_at);
  if (a !== null && b !== null) {
    steps["Made to first contact"] = a;
    steps["First contact to closed"] = b;
  }
  return {
    id: o.id,
    label: o.title,
    url: `/opportunities?id=${o.id}`,
    closedAt: o.decided_at,
    total,
    steps,
    person: o.assignee_id,
  };
}

export function bidClosed(b: BidIn): Closed | null {
  if (b.status !== "won" && b.status !== "lost") return null;
  const total = days(b.created_at, b.status_changed_at);
  if (total === null || !b.status_changed_at) return null;
  const steps: Record<string, number> = {};
  const a = days(b.created_at, b.submitted_at);
  const c = days(b.submitted_at, b.status_changed_at);
  if (a !== null && c !== null) {
    steps["Made to sent"] = a;
    steps["Sent to decided"] = c;
  }
  return {
    id: b.id,
    label: b.name?.trim() || "Untitled bid",
    url: bidHref(b),
    closedAt: b.status_changed_at,
    total,
    steps,
    person: b.created_by,
  };
}

export const OPEN_TICKET = (t: TicketIn) => t.stage !== "closed";
export const OPEN_OPPORTUNITY = (o: OpportunityIn) =>
  o.status !== "won" && o.status !== "lost" && o.status !== "no_response";
export const OPEN_BID = (b: BidIn) => b.status === "draft" || b.status === "submitted";

export const AGE_BANDS = [
  { key: "week", label: "Under a week", max: 7 },
  { key: "month", label: "1 to 4 weeks", max: 30 },
  { key: "older", label: "Over a month", max: Infinity },
] as const;
export type AgeBand = (typeof AGE_BANDS)[number]["key"];
export const ageBand = (ageDays: number): AgeBand => AGE_BANDS.find((b) => ageDays < b.max)!.key;

export interface StepSummary {
  name: string;
  typical: number | null;
  count: number;
}
export interface GroupRow {
  group: string;
  count: number;
  typical: number | null;
  average: number | null;
  slowest: { label: string; url: string; days: number } | null;
}
export interface PersonRow {
  id: string;
  name: string;
  closed: number;
  typical: number | null;
  open: number;
  older: number;
}
export interface KindTiming {
  kind: TimingKind;
  count: number;
  typical: number | null;
  average: number | null;
  before: { count: number; typical: number | null };
  steps: StepSummary[];
  /** Tickets only: by ticket type. */
  groups: GroupRow[];
  open: Record<AgeBand, OpenItem[]>;
  people: PersonRow[];
}

const inRange = (iso: string, from: number, to: number) => {
  const t = Date.parse(iso);
  return t >= from && t < to;
};

/** One kind's numbers, for the period ending `now`. */
export function kindTiming(
  kind: TimingKind,
  closed: readonly Closed[],
  open: readonly OpenItem[],
  period: TimingPeriod,
  now: Date,
  names: ReadonlyMap<string, string>,
): KindTiming {
  const end = now.getTime();
  const start = end - period * DAY;
  const prevStart = start - period * DAY;
  const these = closed.filter((c) => inRange(c.closedAt, start, end + 1));
  const before = closed.filter((c) => inRange(c.closedAt, prevStart, start));
  const totals = these.map((c) => c.total);
  const steps = STEP_NAMES[kind].map((name) => {
    const xs = these.map((c) => c.steps[name]).filter((v): v is number => v !== undefined);
    return { name, typical: median(xs), count: xs.length };
  });
  const groups: GroupRow[] = [];
  if (kind === "ticket") {
    const by = new Map<string, Closed[]>();
    for (const c of these) by.set(c.group ?? "other", [...(by.get(c.group ?? "other") ?? []), c]);
    for (const [group, cs] of [...by].sort((a, b) => b[1].length - a[1].length)) {
      const slow = cs.reduce((m, c) => (c.total > m.total ? c : m));
      groups.push({
        group,
        count: cs.length,
        typical: median(cs.map((c) => c.total)),
        average: average(cs.map((c) => c.total)),
        slowest: { label: slow.label, url: slow.url, days: slow.total },
      });
    }
  }
  const bands: Record<AgeBand, OpenItem[]> = { week: [], month: [], older: [] };
  for (const o of [...open].sort((a, b) => b.ageDays - a.ageDays))
    bands[ageBand(o.ageDays)].push(o);
  const ids = new Set<string>();
  for (const c of these) if (c.person) ids.add(c.person);
  for (const o of open) if (o.person) ids.add(o.person);
  const people: PersonRow[] = [...ids]
    .map((id) => {
      const mine = these.filter((c) => c.person === id);
      const theirs = open.filter((o) => o.person === id);
      return {
        id,
        name: names.get(id) ?? "Someone no longer listed",
        closed: mine.length,
        typical: median(mine.map((c) => c.total)),
        open: theirs.length,
        older: theirs.filter((o) => ageBand(o.ageDays) === "older").length,
      };
    })
    .sort((a, b) => b.closed - a.closed || b.open - a.open || a.name.localeCompare(b.name));
  return {
    kind,
    count: these.length,
    typical: median(totals),
    average: average(totals),
    before: { count: before.length, typical: median(before.map((c) => c.total)) },
    steps,
    groups,
    open: bands,
    people,
  };
}

/** Everything the tab shows, from the rows the server read. */
export function ownerTiming(
  input: {
    tickets: readonly TicketIn[];
    events: readonly StageEventIn[];
    opportunities: readonly OpportunityIn[];
    bids: readonly BidIn[];
    names: ReadonlyMap<string, string>;
  },
  period: TimingPeriod,
  now: Date,
): Record<TimingKind, KindTiming> {
  const age = (created: string) => Math.max(0, (now.getTime() - Date.parse(created)) / DAY);
  const ticketOpen = input.tickets.filter(OPEN_TICKET).map((t) => ({
    id: t.id,
    label: `#${t.number} ${t.customer_name}`,
    url: `/service?id=${t.id}`,
    ageDays: age(t.created_at),
    person: t.technician_id,
  }));
  const oppOpen = input.opportunities.filter(OPEN_OPPORTUNITY).map((o) => ({
    id: o.id,
    label: o.title,
    url: `/opportunities?id=${o.id}`,
    ageDays: age(o.created_at),
    person: o.assignee_id,
  }));
  const bidOpen = input.bids.filter(OPEN_BID).map((b) => ({
    id: b.id,
    label: b.name?.trim() || "Untitled bid",
    url: bidHref(b),
    ageDays: age(b.created_at),
    person: b.created_by,
  }));
  const keep = <T>(xs: (T | null)[]) => xs.filter((x): x is T => x !== null);
  return {
    ticket: kindTiming(
      "ticket",
      keep(input.tickets.map((t) => ticketClosed(t, input.events))),
      ticketOpen,
      period,
      now,
      input.names,
    ),
    opportunity: kindTiming(
      "opportunity",
      keep(input.opportunities.map(opportunityClosed)),
      oppOpen,
      period,
      now,
      input.names,
    ),
    bid: kindTiming("bid", keep(input.bids.map(bidClosed)), bidOpen, period, now, input.names),
  };
}

/** Who a person is in each kind's By person table. */
export const PERSON_WORDS: Record<TimingKind, { who: string; closed: string; typical: string }> = {
  ticket: { who: "Technician", closed: "Tickets closed", typical: "Typical, made to closed" },
  opportunity: { who: "Assigned to", closed: "Closed", typical: "Typical, made to closed" },
  bid: { who: "Started by", closed: "Decided", typical: "Typical, made to decided" },
};

// ── Bids: the share that went overdue (Dec 4, 2026) ─────────────────────────────────────────
//
// Owner, Dec 4: "percent of bids going overdue is probably a better metric than open to close
// date ... can we make the bid info on the timing page reflect the percent of bids going
// overdue rather than the open to close dates". Work Overview and Owner › People show the bids
// overdue now; nothing showed the share over a period. A bid went overdue when it was sent after
// its due day (the office's day it was first marked Sent, `submitted_at`), or it is still a Draft
// and its due day has passed: what Work Overview calls an overdue bid. Sent on its due day is on
// time. Counted: the bids whose due day falls in the period. Not counted: a Draft due today or
// later (not late yet), a bid with no due day, a bid marked Unused that was never sent, and a
// bid marked Won or Lost with no sent day (there is nothing to measure).

export interface LateBid {
  id: string;
  label: string;
  url: string;
  due: string;
  /** The office's day it was sent; null while it is still a Draft. */
  sent: string | null;
  /** Calendar days after the due day: to the day it was sent, or to today. */
  daysLate: number;
  /** Marked Lost from Draft after its due day, never marked Sent (Dec 5, 2026). */
  lostFromDraft?: boolean;
  /** Who started it, by name; null when unknown. */
  person: string | null;
}
export interface BidOverduePerson {
  id: string;
  name: string;
  due: number;
  late: number;
}
export interface BidOverdue {
  /** Bids due in the period that can be measured, and those of them that went overdue. */
  count: number;
  late: number;
  before: { count: number; late: number };
  /** The late ones, the latest first. */
  list: LateBid[];
  /** Still Drafts and past their due day today. */
  overdueNow: number;
  people: BidOverduePerson[];
}

const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

/** How one bid stands against its due day, or null when it is not measured. */
export function bidAgainstDue(
  b: BidIn,
  today: string,
): { late: boolean; sent: string | null; daysLate: number; lostFromDraft?: true } | null {
  const due = b.due_date;
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  if (b.submitted_at) {
    const sent = officeDay(b.submitted_at);
    const late = sent > due;
    return { late, sent, daysLate: late ? dayDiff(due, sent) : 0 };
  }
  // Never marked Sent (Dec 5, 2026, owner: "go with 1", after "my fear is people make them won
  // or lost to avoid it ending up on the overdue tab", "we really need to know if we lost a bid
  // because it went overdue" and "1 would count won bids late when we wouldn't have won them if
  // they were late"). Won: it went out in time, or it would not have been won. Lost after its due
  // day: overdue, from the due day to the day it was marked Lost, so marking a late draft Lost
  // never hides it. Lost on or before its due day: on time. Unused: another version of a
  // project, not counted.
  if (b.status === "won") return { late: false, sent: null, daysLate: 0 };
  if (b.status === "lost") {
    const lostOn = b.status_changed_at ? officeDay(b.status_changed_at) : null;
    if (!lostOn) return null;
    const late = lostOn > due;
    return late
      ? { late, sent: null, daysLate: dayDiff(due, lostOn), lostFromDraft: true }
      : { late, sent: null, daysLate: 0 };
  }
  if (b.status !== "draft") return null;
  if (due >= today) return null;
  return { late: true, sent: null, daysLate: dayDiff(due, today) };
}

/** "44%", or "None due" with nothing measured. */
export const shareText = (late: number, count: number): string =>
  count ? `${Math.round((late / count) * 100)}%` : "None due";

/** Fewer or more late than the period before, in points; null with nothing to compare. */
export function shareChangeText(
  now: { late: number; count: number },
  before: { late: number; count: number },
): string | null {
  if (!now.count || !before.count) return null;
  const diff =
    Math.round((now.late / now.count) * 100) - Math.round((before.late / before.count) * 100);
  if (Math.abs(diff) < 1) return "About the same as the period before";
  return `${Math.abs(diff)} ${Math.abs(diff) === 1 ? "point" : "points"} ${diff < 0 ? "better" : "worse"} than the period before`;
}

/** The share of bids that went overdue, for the period ending `now`. */
export function bidOverdue(
  bids: readonly BidIn[],
  period: TimingPeriod,
  now: Date,
  names: ReadonlyMap<string, string>,
): BidOverdue {
  const today = officeDay(now);
  const start = plusDays(today, -period);
  const prevStart = plusDays(today, -2 * period);
  const these: { b: BidIn; m: NonNullable<ReturnType<typeof bidAgainstDue>> }[] = [];
  const before = { count: 0, late: 0 };
  let overdueNow = 0;
  for (const b of bids) {
    const m = bidAgainstDue(b, today);
    if (!m) continue;
    // Still a Draft and past due today: never a bid already marked Won or Lost.
    if (m.late && m.sent === null && b.status === "draft") overdueNow += 1;
    const due = b.due_date!;
    if (due > start && due <= today) these.push({ b, m });
    else if (due > prevStart && due <= start) {
      before.count += 1;
      if (m.late) before.late += 1;
    }
  }
  const late = these.filter((x) => x.m.late);
  const ids = new Set(these.map((x) => x.b.created_by).filter((x): x is string => !!x));
  const people = [...ids]
    .map((id) => {
      const mine = these.filter((x) => x.b.created_by === id);
      return {
        id,
        name: names.get(id) ?? "Someone no longer listed",
        due: mine.length,
        late: mine.filter((x) => x.m.late).length,
      };
    })
    .sort((a, b) => b.late - a.late || b.due - a.due || a.name.localeCompare(b.name));
  return {
    count: these.length,
    late: late.length,
    before,
    list: late
      .map(({ b, m }) => ({
        id: b.id,
        label: b.name?.trim() || "Untitled bid",
        url: bidHref(b),
        due: b.due_date!,
        sent: m.sent,
        daysLate: m.daysLate,
        ...(m.lostFromDraft ? { lostFromDraft: true } : {}),
        person: b.created_by ? (names.get(b.created_by) ?? null) : null,
      }))
      .sort((a, b) => b.due.localeCompare(a.due)),
    overdueNow,
    people,
  };
}
