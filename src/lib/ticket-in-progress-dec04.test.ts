/**
 * In progress (Dec 4, 2026, owner: "go on 1", the mockup "In progress without a new tab": "a
 * worked-on overdue ticket stays in the Overdue column, sorted to the bottom ... Past-due
 * reminders are paused while there was work in the last 3 working days. After 3 working days with
 * no work the card turns red again and reminders resume"). The rule (ticket-in-progress.ts), Work
 * Overview's Overdue column (my-work.ts groupWork, my-work-page.tsx) and the real reminder pass
 * (notify.server.ts dueFollowups) against an in-memory stand-in on a fixed clock.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claimReminderInMemory } from "@/test/claim-reminder";

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };
type Tables = Record<string, Row[]>;
interface FakeOpts {
  rpc?: (name: string, args: Row | undefined) => Result | undefined;
}

/** A small in-memory PostgREST: select / insert / update with eq, lte, in, is, order, limit. */
function fakeSupabase(db: Tables, opts: FakeOpts = {}) {
  let nextId = 1;
  const from = (table: string) => {
    let op: "select" | "insert" | "update" = "select";
    let payload: Row | Row[] | null = null;
    let returning = false;
    let orderBy: string | null = null;
    let max = Infinity;
    const filters: ((r: Row) => boolean)[] = [];
    const rows = () => (db[table] ??= []);
    const exec = async (): Promise<Result> => {
      if (op === "insert") {
        const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
        const added = list.map((r) => ({ id: nextId++, ...r }));
        rows().push(...added);
        return { data: returning ? added.map((r) => ({ ...r })) : null, error: null };
      }
      const hit = rows().filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        for (const r of hit) Object.assign(r, payload);
        return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
      }
      const out = hit.map((r) => ({ ...r }));
      if (orderBy) {
        const k = orderBy;
        out.sort((a, b) => String(a[k]).localeCompare(String(b[k])));
      }
      return { data: out.slice(0, max), error: null };
    };
    const q = {
      select: () => {
        if (op !== "select") returning = true;
        return q;
      },
      insert: (p: Row | Row[]) => ((op = "insert"), (payload = p), q),
      update: (p: Row) => ((op = "update"), (payload = p), q),
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      lte: (c: string, v: string) => (filters.push((r) => String(r[c]) <= v), q),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
      order: (c: string) => ((orderBy = c), q),
      limit: (n: number) => ((max = n), q),
      then: (res: (r: Result) => unknown, rej?: (e: unknown) => unknown) => exec().then(res, rej),
    };
    return q;
  };
  const rpc = async (name: string, args?: Row): Promise<Result> => {
    const custom = opts.rpc?.(name, args);
    if (custom) return custom;
    if (name === "notify_recipients") {
      const ids = (args?.["ids"] ?? []) as string[];
      return {
        data: ids.map((id) => ({
          id,
          email: `${id}@example.test`,
          full_name: id,
          notify_email: false,
          notify_push: false,
        })),
        error: null,
      };
    }
    if (name === "followup_claim_reminder") return claimReminderInMemory(db, args);
    if (name === "crm_untouched" || name === "escalation_recipients")
      return { data: [], error: null };
    return { data: null, error: null };
  };
  return { from, rpc };
}

// The service-role client the pass and notify() load: a stand-in that forwards to the fake of
// the test in progress.
const holder = vi.hoisted(() => ({ current: null as null | ReturnType<typeof fakeSupabase> }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (t: string) => holder.current!.from(t),
    rpc: (n: string, a?: Row) => holder.current!.rpc(n, a),
  },
}));

import { dispatchDueReminders, type Client } from "@/lib/notify.server";
import { groupWork, ticketItem, type TicketIn } from "@/lib/my-work";
import {
  IN_PROGRESS_WORKING_DAYS,
  inProgressLines,
  lastWorkWhat,
  lastWorkWhen,
  overdueCount,
  workedRecently,
} from "@/lib/ticket-in-progress";
import { reminderMorning } from "@/lib/working-days";

const TECH = "tech-1";
const JOB = "job-1";
/** A day's morning: 8:00 in the office (it was 12:00 UTC until the 8 AM change, Nov 13). */
const at8 = (ymd: string) => reminderMorning(ymd).toISOString();
/** 9 am in the office (America/New_York) on that day, winter time. */
const morning = (ymd: string) => new Date(`${ymd}T14:00:00Z`);

/** A ticket assigned Fri Nov 13, 2026 for Sun Dec 13 — the owner's month-out example. */
const timer = (over: Row = {}): Row => ({
  id: "f1",
  kind: "ticket",
  item_id: JOB,
  account_id: null,
  assignee_id: TECH,
  title: "Ticket #6090 Acme — leak at the dock",
  url: `/service?id=${JOB}`,
  due_at: at8("2026-12-13"),
  next_remind_at: at8("2026-11-18"),
  created_at: "2026-11-13T15:00:00.000Z",
  every_days: 3,
  reminders_sent: 0,
  last_reminded_at: null,
  status: "open",
  snoozed_until: null,
  hold_reason: null,
  dispatch_errors: 0,
  last_dispatch_error: null,
  ...over,
});
const settings = (over: Row = {}): Row => ({
  id: 1,
  ticket_every_days: 3,
  opportunity_every_days: 7,
  ticket_before_every_days: 3,
  ticket_due_notice_days: 1,
  ticket_untouched_days: 2,
  ...over,
});

function use(db: Tables, opts?: FakeOpts): Client {
  holder.current = fakeSupabase(db, opts);
  return holder.current as unknown as Client;
}
const sent = (db: Tables, kind = "followup") =>
  (db["notifications"] ?? []).filter((n) => n["kind"] === kind);

const lastWork = (at: string, kind = "photo", hours: number | null = null) => ({
  service_job_id: JOB,
  at,
  kind,
  hours,
});
/** The database's answer: the ticket's latest work, as ticket_last_work returns it. */
const workAt = (at: string | null) => ({
  rpc: (name: string) =>
    name === "ticket_last_work" ? { data: at ? [lastWork(at)] : [], error: null } : undefined,
});
/** Overdue since Tue Nov 24, reminded every 3 working days, due again Mon Dec 7 at 8. */
const overdue = () =>
  timer({
    due_at: at8("2026-11-24"),
    next_remind_at: at8("2026-12-07"),
    reminders_sent: 3,
    last_reminded_at: at8("2026-12-02"),
  });

let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-placeholder-not-a-key");
  vi.stubEnv("RESEND_API_KEY", "");
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  errorLog.mockRestore();
});

describe("the rule: work in the last 3 working days", () => {
  it("work on a Monday keeps it in progress through Wednesday; Thursday it is not", () => {
    const mon = "2026-12-07T15:00:00Z";
    expect(workedRecently(mon, "2026-12-07")).toBe(true);
    expect(workedRecently(mon, "2026-12-08")).toBe(true);
    expect(workedRecently(mon, "2026-12-09")).toBe(true);
    expect(workedRecently(mon, "2026-12-10")).toBe(false);
    expect(IN_PROGRESS_WORKING_DAYS).toBe(3);
  });
  it("a weekend is not counted: Thursday's work holds through the next Monday", () => {
    const thu = "2026-12-03T15:00:00Z";
    expect(workedRecently(thu, "2026-12-07")).toBe(true); // Fri, Mon
    expect(workedRecently(thu, "2026-12-08")).toBe(false); // Fri, Mon, Tue
  });
  it("no work known is never in progress", () => {
    expect(workedRecently(null, "2026-12-07")).toBe(false);
    expect(workedRecently(undefined, "2026-12-07")).toBe(false);
  });
  it("the card's words: when, what, and that the reminders wait", () => {
    expect(lastWorkWhen("2026-12-07T15:00:00Z", "2026-12-07")).toBe("today");
    expect(lastWorkWhen("2026-12-07T15:00:00Z", "2026-12-08")).toBe("yesterday");
    expect(lastWorkWhen("2026-12-04T15:00:00Z", "2026-12-07")).toBe("Fri, Dec 4");
    expect(lastWorkWhat({ kind: "labor", hours: 3 })).toBe("3 h on site");
    expect(lastWorkWhat({ kind: "travel", hours: 1.25 })).toBe("1.25 h travel");
    expect(lastWorkWhat({ kind: "photo", hours: null })).toBe("Photos added");
    expect(lastWorkWhat({ kind: "clock", hours: null })).toBe("Clock running");
    expect(lastWorkWhat({ kind: "signature", hours: null })).toBe("Customer signed");
    expect(lastWorkWhat({ kind: "field", hours: null })).toBe("Clock used");
    expect(inProgressLines(lastWork("2026-12-07T15:00:00Z"), "2026-12-08")).toEqual({
      amber: "In progress · last work yesterday",
      plain: "Photos added · Reminders paused",
    });
  });
  it("the column count: the untouched, then the ones in progress", () => {
    expect(overdueCount([{ inProgress: true }, {}])).toEqual({ untouched: 1, inProgress: 1 });
    expect(overdueCount([{}, {}])).toEqual({ untouched: 2, inProgress: 0 });
  });
});

describe("Work Overview: the Overdue column", () => {
  const ticket = (id: string, date: string, work: string | null): TicketIn => ({
    id,
    number: Number(id),
    customer_name: `Customer ${id}`,
    site_name: null,
    site_address: null,
    description: "",
    service_type: "repair",
    stage: "scheduled",
    scheduled_date: date,
    technician_id: TECH,
    last_work: work ? { ...lastWork(work), service_job_id: id } : null,
  });
  it("a worked-on ticket stays in Overdue, flagged in progress and sorted to the bottom", () => {
    const items = [
      ticketItem(ticket("6058", "2026-11-20", "2026-12-07T15:00:00Z")),
      ticketItem(ticket("6070", "2026-11-24", null)),
      ticketItem(ticket("6071", "2026-11-25", "2026-11-09T15:00:00Z")),
    ];
    const g = groupWork(items, "2026-12-08", (iso) => iso.slice(0, 10)).find(
      (x) => x.bucket === "overdue",
    )!;
    expect(g.items.map((i) => [i.number, !!i.inProgress])).toEqual([
      [6070, false],
      [6071, false],
      [6058, true],
    ]);
    // After three working days with no work it is red again, in date order.
    const later = groupWork(items, "2026-12-11", (iso) => iso.slice(0, 10)).find(
      (x) => x.bucket === "overdue",
    )!;
    expect(later.items.map((i) => [i.number, !!i.inProgress])).toEqual([
      [6058, false],
      [6070, false],
      [6071, false],
    ]);
  });
  it("only the Overdue column marks it: a ticket not yet due is never in progress", () => {
    const g = groupWork(
      [ticketItem(ticket("6080", "2026-12-20", "2026-12-07T15:00:00Z"))],
      "2026-12-08",
      (iso) => iso.slice(0, 10),
    );
    expect(g.flatMap((x) => x.items).some((i) => i.inProgress)).toBe(false);
  });
  it("the page: amber lines in place of the red ones, no Snooze, the count and the red header", () => {
    const page = readFileSync("src/components/my-work-page.tsx", "utf8");
    expect(page).toContain("<InProgressState work={item.lastWork} today={today} />");
    expect(page).toContain("{f && manage && !item.inProgress && (");
    expect(page).toContain('g.bucket === "overdue"\n      ? g.items.some((i) => !i.inProgress)');
    expect(page).toContain("{c.inProgress} in progress");
    expect(page).toContain("(<GroupCount g={g} />)");
    // The desktop column is narrow: its number is the untouched ones, and "N in progress" is a
    // line of its own under the heading (seen wrapping "Overdue" in the browser).
    expect(page).toContain("{overdueCount(g.items).untouched}");
    expect(page).toContain("{n} in progress, reminders paused");
    const fns = readFileSync("src/lib/my-work.functions.ts", "utf8");
    expect(fns).toContain('databaseRpc(sb)("ticket_last_work", { p_ids: ids })');
    expect(fns).toContain("last_work: lastWork.get(t.id) ?? null,");
  });
  it("the database: field work only, with the visibility guard", () => {
    const sql = readFileSync("supabase/migrations/20261204400000_ticket_last_work.sql", "utf8");
    expect(sql).toContain("security definer");
    expect(sql).toContain("j.technician_id = auth.uid()");
    expect(sql).toContain("where p.role <> 'aerial' and p.role <> 'signature'");
    expect(sql).toContain("where v.kind in ('field', 'signature')");
    expect(sql).not.toContain("crm_contact_log");
    expect(sql).toContain(
      "revoke all on function public.ticket_last_work(uuid[]) from public, anon;",
    );
  });
});

describe("the reminder pass: a past-due reminder waits while the ticket is worked on", () => {
  it("work yesterday: nothing goes out, nothing is claimed, and it is counted", async () => {
    const db: Tables = { crm_followups: [overdue()], crm_settings: [settings()] };
    vi.setSystemTime(morning("2026-12-07")); // Monday; work on Friday Dec 4
    const r = await dispatchDueReminders(use(db, workAt("2026-12-04T19:00:00Z")));
    expect(r).toMatchObject({ checked: 0, reminded: 0, inProgress: 1, failed: 0 });
    expect(sent(db)).toEqual([]);
    expect(db["crm_followups"]![0]!["reminders_sent"]).toBe(3);
  });
  it("three working days with no work: the reminder goes out again, as before", async () => {
    const db: Tables = { crm_followups: [overdue()], crm_settings: [settings()] };
    const client = use(db, workAt("2026-12-04T19:00:00Z"));
    vi.setSystemTime(morning("2026-12-08"));
    expect((await dispatchDueReminders(client)).reminded).toBe(0);
    vi.setSystemTime(morning("2026-12-09")); // Mon, Tue, Wed with no work
    const r = await dispatchDueReminders(client);
    expect(r).toMatchObject({ reminded: 1, inProgress: 0 });
    expect(sent(db)).toHaveLength(1);
  });
  it("no work at all, or the database cannot answer: the reminder goes out", async () => {
    for (const opts of [
      workAt(null),
      {
        rpc: (n: string) =>
          n === "ticket_last_work" ? { data: null, error: { message: "boom" } } : undefined,
      },
    ]) {
      const db: Tables = { crm_followups: [overdue()], crm_settings: [settings()] };
      vi.setSystemTime(morning("2026-12-07"));
      const r = await dispatchDueReminders(use(db, opts));
      expect(r).toMatchObject({ reminded: 1, inProgress: 0 });
    }
  });
  it("a reminder before the ticket's date is never held for work", async () => {
    const db: Tables = {
      crm_followups: [timer({ due_at: at8("2026-12-13"), next_remind_at: at8("2026-12-07") })],
      crm_settings: [settings()],
    };
    vi.setSystemTime(morning("2026-12-07"));
    const r = await dispatchDueReminders(use(db, workAt("2026-12-04T19:00:00Z")));
    expect(r).toMatchObject({ reminded: 1, inProgress: 0 });
  });
});
