/**
 * My tickets: the link that led nowhere, and "Finished this week" (owner, Dec 2, 2026: "also
 * check for other dead ends like this and stop workflows in their tracks", then "5. go").
 *
 * A technician-only login pressed "Every stage, on the Service page" and was sent straight back
 * to My tickets; and a ticket he finished was on no screen of his, because My tickets lists only
 * Open and Scheduled ones. Now he is not shown the link, and a folded list under his tickets
 * shows the ones he finished in the last seven days.
 *
 * Three parts: the rule (lib/my-finished-week.ts), the server's read against a stand-in
 * database, and a reading of the page. On the code before, the rule file and the read are not
 * there, and the page shows the link to everyone.
 *
 * Every name, number and time below is made up.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import { isFieldOnly } from "@/lib/access";
import {
  EVERY_STAGE_LINK,
  FINISHED_JOB_SELECT,
  FINISHED_WEEK_DAYS,
  FINISHED_WEEK_NOTE,
  FINISHED_WEEK_TITLE,
  finishedAt,
  finishedSince,
  finishedThisWeek,
  finishedTicketSearch,
  type FinishedJob,
} from "@/lib/my-finished-week";
import { myFinishedWeek } from "@/lib/service-field.functions";
import { FINISHED_STAGES } from "@/lib/ticket-stages";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const TECH = "22222222-2222-4222-8222-222222222222";
const MATE = "22222222-2222-4222-8222-333333333333";
/** 3:00 pm on Dec 2, 2026 on the office's clock (Eastern, UTC-5). */
const NOW = new Date("2026-12-02T20:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let seq = 0;
const finished = (over: Partial<FinishedJob> = {}): FinishedJob => {
  seq += 1;
  return {
    id: `t-${seq}`,
    number: 7100 + seq,
    customer_name: "Pine Ridge Storage",
    site_name: "Building 2",
    stage: "done",
    completed_at: ago(DAY),
    stage_changed_at: ago(DAY),
    ...over,
  };
};

describe("the rule: finished in the last seven days, newest first", () => {
  it("is seven days", () => {
    expect(FINISHED_WEEK_DAYS).toBe(7);
    expect(finishedSince(NOW)).toBe(ago(7 * DAY));
  });
  it("a ticket finished yesterday is listed; one finished eight days ago is not", () => {
    const since = finishedSince(NOW);
    const a = finished({ completed_at: ago(DAY) });
    const old = finished({ completed_at: ago(8 * DAY), stage_changed_at: ago(8 * DAY) });
    expect(finishedThisWeek([a, old], since)).toEqual([a]);
  });
  it("the edge: exactly seven days ago still counts, a moment older does not", () => {
    const since = finishedSince(NOW);
    const edge = finished({ completed_at: ago(7 * DAY) });
    const past = finished({ completed_at: ago(7 * DAY + 1) });
    expect(finishedThisWeek([edge, past], since)).toEqual([edge]);
  });
  it("newest first", () => {
    const since = finishedSince(NOW);
    const two = finished({ completed_at: ago(2 * DAY) });
    const one = finished({ completed_at: ago(1 * DAY) });
    const five = finished({ completed_at: ago(5 * DAY) });
    expect(finishedThisWeek([two, five, one], since).map((j) => j.id)).toEqual([
      one.id,
      two.id,
      five.id,
    ]);
  });
  it("a ticket the office has since authorized, invoiced or closed is still his finished ticket", () => {
    const since = finishedSince(NOW);
    const rows = FINISHED_STAGES.map((stage) => finished({ stage }));
    expect(finishedThisWeek(rows, since)).toHaveLength(FINISHED_STAGES.length);
  });
  it("an Open or Scheduled ticket is not finished, whatever its stamps say", () => {
    const since = finishedSince(NOW);
    expect(
      finishedThisWeek([finished({ stage: "scheduled" }), finished({ stage: "open" })], since),
    ).toEqual([]);
  });
  it("finished long ago and only authorized this week: not this week's", () => {
    const since = finishedSince(NOW);
    const row = finished({
      stage: "authorized",
      completed_at: ago(20 * DAY),
      stage_changed_at: ago(DAY),
    });
    expect(finishedThisWeek([row], since)).toEqual([]);
  });
  it("marked Done from the picker (no close-out stamp): the day its stage moved counts", () => {
    const since = finishedSince(NOW);
    const row = finished({ completed_at: null, stage_changed_at: ago(2 * DAY) });
    expect(finishedAt(row)).toBe(ago(2 * DAY));
    expect(finishedThisWeek([row], since)).toEqual([row]);
    expect(
      finishedThisWeek([finished({ completed_at: null, stage_changed_at: null })], since),
    ).toEqual([]);
  });
  it("a row opens the ticket's workflow, where a technician opens a ticket", () => {
    expect(finishedTicketSearch("t-1")).toEqual({ id: "t-1", closeout: 1 });
  });
  it("the words", () => {
    expect(FINISHED_WEEK_TITLE).toBe("Finished this week");
    expect(FINISHED_WEEK_NOTE).toBe("To change a finished ticket, ask a manager to reopen it.");
    expect(EVERY_STAGE_LINK).toBe("Every stage, on the Service page");
  });
});

describe("the server's read: mine, finished, this week, not deleted", () => {
  const profile = (id: string): Row => ({
    id,
    role: "user",
    access: ["service"],
    technician: true,
    full_name: "Ted Tech",
    email: "ted@example.test",
  });
  const row = (number: number, over: Row = {}): Row => ({
    id: `job-${number}`,
    number,
    customer_name: "Pine Ridge Storage",
    site_name: "Building 2",
    stage: "done",
    technician_id: TECH,
    completed_at: ago(DAY),
    stage_changed_at: ago(DAY),
    deleted_at: null,
    // Columns the list does not read.
    description: "Leak over the office",
    notes: "Gate code on file",
    ...over,
  });
  const call = (tables: Record<string, Row[]>, userId = TECH) =>
    (myFinishedWeek as unknown as (a: { context: unknown }) => Promise<FinishedJob[]>)({
      context: { supabase: fakeSupabase(tables).db, userId },
    });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("lists his own finished tickets of the week, newest first, with only the columns a row shows", async () => {
    const rows = await call({
      profiles: [profile(TECH)],
      service_jobs: [
        row(7201, { completed_at: ago(3 * DAY), stage_changed_at: ago(3 * DAY) }),
        row(7202, { completed_at: ago(1 * DAY), stage_changed_at: ago(1 * DAY) }),
        row(7203, { stage: "authorized", completed_at: ago(2 * DAY), stage_changed_at: ago(DAY) }),
      ],
    });
    expect(rows.map((r) => r.number)).toEqual([7202, 7203, 7201]);
    expect(Object.keys(rows[0]!).sort()).toEqual(
      FINISHED_JOB_SELECT.split(", ")
        .map((c) => c.trim())
        .sort(),
    );
  });
  it("leaves out someone else's, the ones still open, the old ones and a deleted one", async () => {
    const rows = await call({
      profiles: [profile(TECH)],
      service_jobs: [
        row(7301),
        row(7302, { technician_id: MATE }),
        row(7303, { stage: "scheduled", completed_at: null }),
        row(7304, { completed_at: ago(9 * DAY), stage_changed_at: ago(9 * DAY) }),
        row(7305, { deleted_at: ago(DAY / 2) }),
      ],
    });
    expect(rows.map((r) => r.number)).toEqual([7301]);
  });
  it("someone with no Service access is refused", async () => {
    await expect(
      call({ profiles: [{ ...profile(TECH), access: [] }], service_jobs: [row(7401)] }),
    ).rejects.toThrow("Forbidden: Service access required");
  });
  it("it counts a ticket as his the way My tickets does: by its technician", () => {
    const fn = flat(read("src/lib/service-field.functions.ts"));
    const mine = '.eq("technician_id", context.userId)';
    const day = fn.slice(
      fn.indexOf("export const myDay"),
      fn.indexOf("export const myFinishedWeek"),
    );
    const week = fn.slice(
      fn.indexOf("export const myFinishedWeek"),
      fn.indexOf("async function historySummaries"),
    );
    expect(day).toContain(mine);
    expect(week).toContain(mine);
    expect(week).toContain(".select(FINISHED_JOB_SELECT)");
    expect(week).toContain('.is("deleted_at", null)');
    expect(week).toContain(".limit(100)");
  });
});

describe("the page (components/service/today-page.tsx)", () => {
  const page = flat(read("src/components/service/today-page.tsx"));
  it("a technician-only login is not shown the link that led straight back; everyone else is", () => {
    // Why it led back: the Service list is the office's.
    expect(flat(read("src/routes/service.tsx"))).toContain(
      'if (!search.id && isFieldOnly(profile)) return <Navigate to="/service/today" replace />;',
    );
    expect(page).toContain("if (!profile || isFieldOnly(profile)) return null;");
    expect(page).toContain("{EVERY_STAGE_LINK}");
    expect(page).toContain("<EveryStageLink />");
    // The words are written once, in the rule file, and nowhere on the page itself.
    expect(page).not.toContain(">Every stage, on the Service page<");
    expect(
      page.match(/to="\/service"\s+className="inline-flex min-h-11 items-center text-sm/g),
    ).toHaveLength(1);
    // Who that is.
    expect(isFieldOnly({ role: "user", technician: true, access: ["service"] })).toBe(true);
    expect(isFieldOnly({ role: "user", technician: true, access: ["service", "customers"] })).toBe(
      false,
    );
    expect(isFieldOnly({ role: "manager", technician: true, access: [] })).toBe(false);
  });
  it("the folded list sits under his tickets, opens each in the workflow and says the one line", () => {
    expect(page).toContain("<FinishedThisWeek />");
    expect(page.indexOf("<FinishedThisWeek />")).toBeGreaterThan(
      page.indexOf('title="No date yet"'),
    );
    const list = page.slice(page.indexOf("function FinishedThisWeek()"));
    expect(list).toContain("const finishedFn = useServerFn(myFinishedWeek);");
    // Folded: a details element, closed until it is pressed.
    expect(list).toContain("<details ");
    expect(list).not.toContain("<details open");
    expect(list).toContain("{FINISHED_WEEK_TITLE}");
    expect(list).toContain("search={finishedTicketSearch(t.id)}");
    expect(list).toContain("{FINISHED_WEEK_NOTE}");
    // Nothing is drawn while there is none to list; a failed read is said.
    expect(list).toContain("if (rows.length === 0) return null;");
    expect(list).toContain("Could not load your finished tickets:");
  });
  it("it re-reads with the day: its key sits under My tickets' own", () => {
    expect(page).toContain('queryKey: [...fieldKeys.today, "finished"],');
  });
});
