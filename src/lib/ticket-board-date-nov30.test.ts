/**
 * A ticket's date on and off the Tech Board (owner, Nov 30, 2026: "when a ticket is dragged to a
 * day it should become due on that day. then if its unassigned it reclaims it previously
 * assigned due date").
 *
 * Before: a drop on a day set the ticket's date to that day (kept), and a ticket taken off its
 * technician kept the day it had been on. The date it was due before was written over and gone.
 * Now the date it had when it was first given to a technician is kept
 * (service_jobs.date_before_board) and given back when the technician is taken off.
 *
 *  rule      lib/ticket-board-date.ts (boardDateWrite, dateGivenBack)
 *  server    lib/service.functions.ts: assignServiceJob (the board, desk and phone, and Work
 *            Overview), saveServiceJob (the ticket's form), claimServiceJob, moveCarePlanTicketDate,
 *            listBoardJobs (the board reads the kept date, to say it before a ticket is taken off)
 *  database  supabase/migrations/20261130300000_ticket_date_before_board.sql
 *
 * Every test here but the ones marked "as before" fails on the code before this change: the
 * rule's file did not exist, and no server function read or wrote the column.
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
vi.mock("@/lib/ticket-events.server", () => ({
  afterTicketStage: vi.fn(async () => {}),
  afterTicketDispatch: vi.fn(async () => {}),
}));
vi.mock("@/lib/service-crew.server", () => ({
  syncCrewLead: vi.fn(async () => {}),
  writeCrew: vi.fn(async () => 0),
  readCrew: vi.fn(async () => []),
}));

import { shapeForKind } from "@/lib/access";
import {
  assignServiceJob,
  claimServiceJob,
  listBoardJobs,
  moveCarePlanTicketDate,
  saveServiceJob,
} from "@/lib/service.functions";
import { boardDateWrite, DATE_BEFORE_BOARD, dateGivenBack } from "@/lib/ticket-board-date";
import { afterTicketDispatch, afterTicketStage } from "@/lib/ticket-events.server";
import { dispatchWatchNotice, stageWatchNotice } from "@/lib/ticket-watch";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const TECH = "7e7e7e7e-7e7e-47e7-87e7-7e7e7e7e7e7e";
const TECH2 = "7f7f7f7f-7f7f-47f7-87f7-7f7f7f7f7f7f";
// The ticket is due Tuesday Dec 1. Thursday Dec 3 and Friday Dec 4 are days on the board.
const DUE = "2026-12-01";
const THU = "2026-12-03";
const FRI = "2026-12-04";

// ---------------------------------------------------------------------------------------------
describe("the rule (lib/ticket-board-date.ts)", () => {
  const loose = { stage: "open", technician_id: null, scheduled_date: DUE };
  const onThu = { stage: "scheduled", technician_id: TECH, scheduled_date: THU };

  it("5. put on a day: its date becomes that day, and the date it had is kept", () => {
    expect(boardDateWrite(loose, { technician_id: TECH, scheduled_date: THU })).toEqual({
      scheduled_date: THU,
      kept: DUE,
    });
  });
  it("put on the day it was already due: the same date is kept, so a later move still knows it", () => {
    expect(boardDateWrite(loose, { technician_id: TECH, scheduled_date: DUE })).toEqual({
      scheduled_date: DUE,
      kept: DUE,
    });
  });
  // Nov 30, 2026, later (the audit's fault 10): this read "a ticket that had no date keeps none"
  // and expected { scheduled_date: THU, kept: null }. "It had no date" was stored the same as
  // "nothing kept", so taken off the board the ticket kept the board's day. It is now kept that
  // it had none (ticket-no-date-fix-nov30.test.ts).
  it("a ticket that had no date keeps that it had none", () => {
    expect(
      boardDateWrite(
        { stage: "open", technician_id: null, scheduled_date: null },
        { technician_id: TECH, scheduled_date: THU },
      ),
    ).toEqual({ scheduled_date: THU, kept: null, keptNoDate: true });
  });
  it("whatever was kept while nobody had it is stale: the date it has now is the one kept", () => {
    expect(
      boardDateWrite(
        { ...loose, date_before_board: "2026-10-05" },
        { technician_id: TECH, scheduled_date: THU },
      ).kept,
    ).toBe(DUE);
  });
  it("moved from day to day, or to another technician, while it is on the board: the kept date is not touched", () => {
    const moved = boardDateWrite(
      { ...onThu, date_before_board: DUE },
      { technician_id: TECH, scheduled_date: FRI },
    );
    expect(moved).toEqual({ scheduled_date: FRI });
    expect("kept" in moved).toBe(false);
    expect(
      "kept" in
        boardDateWrite(
          { ...onThu, date_before_board: DUE },
          { technician_id: TECH2, scheduled_date: THU },
        ),
    ).toBe(false);
  });
  it("6. taken off: its date goes back to the kept one, and the kept one is cleared", () => {
    expect(
      boardDateWrite(
        { ...onThu, date_before_board: DUE },
        { technician_id: null, scheduled_date: THU },
      ),
    ).toEqual({ scheduled_date: DUE, kept: null });
  });
  it("taken off with no kept date: its date stays as it is, and the column is not touched", () => {
    const off = boardDateWrite(onThu, { technician_id: null, scheduled_date: THU });
    expect(off).toEqual({ scheduled_date: THU });
    expect("kept" in off).toBe(false);
  });
  it("taken off when the kept date is the day it was on: the date is the same, the kept one cleared", () => {
    expect(
      boardDateWrite(
        { ...onThu, date_before_board: THU },
        { technician_id: null, scheduled_date: THU },
      ),
    ).toEqual({ scheduled_date: THU, kept: null });
  });
  it("taken off AND given another day in the same step: that day is its date", () => {
    expect(
      boardDateWrite(
        { ...onThu, date_before_board: DUE },
        { technician_id: null, scheduled_date: FRI },
      ),
    ).toEqual({ scheduled_date: FRI, kept: null });
  });
  it("a date typed on the ticket's form while a technician has it clears the kept date", () => {
    expect(
      boardDateWrite(
        { ...onThu, date_before_board: DUE },
        { technician_id: TECH, scheduled_date: FRI },
        "form",
      ),
    ).toEqual({ scheduled_date: FRI, kept: null });
    // The same save on the board (a drag to another day) keeps it: see above.
    // A form save that leaves the date alone clears nothing.
    expect(
      "kept" in
        boardDateWrite(
          { ...onThu, date_before_board: DUE },
          { technician_id: TECH, scheduled_date: THU },
          "form",
        ),
    ).toBe(false);
  });
  it("a ticket nobody has, before and after: nothing is kept (its date is its due date)", () => {
    expect(boardDateWrite(loose, { technician_id: null, scheduled_date: FRI }, "form")).toEqual({
      scheduled_date: FRI,
    });
  });
  it("only an Open or Scheduled ticket: a finished ticket's date is left alone", () => {
    for (const stage of ["done", "authorized", "invoiced", "closed"]) {
      expect(
        boardDateWrite(
          { stage, technician_id: TECH, scheduled_date: THU, date_before_board: DUE },
          { technician_id: null, scheduled_date: THU },
        ),
      ).toEqual({ scheduled_date: THU });
      expect(
        boardDateWrite(
          { stage, technician_id: null, scheduled_date: DUE },
          { technician_id: TECH, scheduled_date: THU },
        ),
      ).toEqual({ scheduled_date: THU });
    }
  });
  it("dateGivenBack: the date a take-off goes back to, for the board's words; null when the date stays", () => {
    const kept = { ...onThu, date_before_board: DUE };
    expect(dateGivenBack(kept, { technician_id: null, scheduled_date: THU })).toBe(DUE);
    // Another day named with it, a move, no kept date, the kept date is the day: nothing to say.
    expect(dateGivenBack(kept, { technician_id: null, scheduled_date: FRI })).toBeNull();
    expect(dateGivenBack(kept, { technician_id: TECH, scheduled_date: FRI })).toBeNull();
    expect(dateGivenBack(onThu, { technician_id: null, scheduled_date: THU })).toBeNull();
    expect(
      dateGivenBack(
        { ...onThu, date_before_board: THU },
        { technician_id: null, scheduled_date: THU },
      ),
    ).toBeNull();
  });
  it("the column's name is said once", () => {
    expect(DATE_BEFORE_BOARD).toBe("date_before_board");
  });
});

// ---------------------------------------------------------------------------------------------
// The server functions, run against the fake client.
const office = shapeForKind("office", false);
const officeTech = shapeForKind("office", true);
const techOnly = shapeForKind("technician", true);
const OFFICE = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const CLAIMER = "0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c";
const ACC = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const SITE = "51515151-5151-4515-8515-515151515151";
const JOB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const ticket = (extra: Row = {}): Row => ({
  id: JOB,
  number: 6090,
  account_id: ACC,
  site_id: SITE,
  customer_name: "Bell County Schools",
  description: "Leak over the gym",
  service_type: "repair",
  stage: "open",
  technician_id: null,
  scheduled_date: DUE,
  date_before_board: null,
  helper_count: 0,
  deleted_at: null,
  created_at: "2026-11-20T12:00:00Z",
  updated_at: "2026-11-20T12:00:00Z",
  ...extra,
});

let env: ReturnType<typeof fakeSupabase>;
const seed = (job: Row) => {
  env = fakeSupabase({
    profiles: [
      { id: OFFICE, ...office, full_name: "Olive Office", email: "olive@example.com" },
      { id: CLAIMER, ...officeTech, full_name: "Cal Claimer", email: "cal@example.com" },
      { id: TECH, ...techOnly, full_name: "Ted Tech", email: "ted@example.com" },
      { id: TECH2, ...techOnly, full_name: "Tia Tech", email: "tia@example.com" },
    ],
    crm_accounts: [
      { id: ACC, name: "Bell County Schools", phone: "606-555-0100", deleted_at: null },
    ],
    crm_sites: [{ id: SITE, account_id: ACC, name: "Yellow Creek gym", deleted_at: null }],
    service_jobs: [job],
    service_job_events: [],
    crm_followups: [],
    crm_settings: [{ id: 1, ticket_first_days: 1, ticket_every_days: 3 }],
  });
};
beforeEach(() => {
  vi.mocked(afterTicketDispatch).mockClear();
  vi.mocked(afterTicketStage).mockClear();
});
const callAs = <T = Row>(fn: unknown, userId: string, data: Row) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const stored = () => (env.tables["service_jobs"] ?? []).find((j) => j["id"] === JOB)!;
const updates = () => env.writes.filter((w) => w.table === "service_jobs" && w.op === "update");
const notes = () => (env.tables["service_job_events"] ?? []).map((e) => e["note"]);
const assign = (technician_id: string | null, scheduled_date: string) =>
  callAs(assignServiceJob, OFFICE, { id: JOB, technician_id, scheduled_date });

describe("assignServiceJob: the board's drop, on the desk and on a phone", () => {
  it("5. put on a day: the date is that day (as before), and the date it had is kept (new)", async () => {
    seed(ticket());
    const row = await assign(TECH, THU);
    expect(row["scheduled_date"]).toBe(THU);
    expect(row["stage"]).toBe("scheduled");
    expect(row["technician_id"]).toBe(TECH);
    expect(stored()["date_before_board"]).toBe(DUE);
    // One write, as before.
    expect(updates()).toHaveLength(1);
    expect(updates()[0]!.payload).toMatchObject({
      technician_id: TECH,
      scheduled_date: THU,
      stage: "scheduled",
      date_before_board: DUE,
    });
  });
  it("moved to another day while it is on the board: the FIRST earlier date stays kept", async () => {
    seed(ticket());
    await assign(TECH, THU);
    const row = await assign(TECH, FRI);
    expect(row["scheduled_date"]).toBe(FRI);
    expect(stored()["date_before_board"]).toBe(DUE);
    // The move's write does not name the column at all.
    expect(updates()[1]!.payload).not.toHaveProperty("date_before_board");
    // Given to another technician on the way: still kept.
    await assign(TECH2, FRI);
    expect(stored()["date_before_board"]).toBe(DUE);
  });
  it("6. taken off: its date goes back to the kept one, in the same single write, and the kept one is cleared", async () => {
    seed(ticket());
    await assign(TECH, THU);
    await assign(TECH, FRI);
    const before = updates().length;
    // The board's drop on the Unassigned list sends the day the ticket is on.
    const row = await assign(null, FRI);
    expect(row["technician_id"]).toBeNull();
    expect(row["scheduled_date"]).toBe(DUE);
    expect(row["stage"]).toBe("open");
    expect(stored()["date_before_board"]).toBeNull();
    expect(updates()).toHaveLength(before + 1);
    expect(updates()[before]!.payload).toMatchObject({
      technician_id: null,
      scheduled_date: DUE,
      stage: "open",
      date_before_board: null,
    });
  });
  it("the ticket's Timeline records each move of its date, the way back too", async () => {
    seed(ticket());
    await assign(TECH, THU);
    await assign(null, THU);
    expect(notes()).toEqual([
      "Date moved from Dec 1, 2026 to Dec 3, 2026",
      "Date moved from Dec 3, 2026 to Dec 1, 2026",
    ]);
  });
  it("taken off a ticket that was put on before this change (nothing kept): its date stays, as before", async () => {
    seed(ticket({ stage: "scheduled", technician_id: TECH, scheduled_date: THU }));
    const row = await assign(null, THU);
    expect(row["scheduled_date"]).toBe(THU);
    expect(row["stage"]).toBe("open");
    expect(updates()[0]!.payload).not.toHaveProperty("date_before_board");
    expect(notes()).toEqual([]);
  });
  it("put on the day it was already due, then taken off: the date is the same, nothing left kept", async () => {
    seed(ticket());
    await assign(TECH, DUE);
    expect(stored()["date_before_board"]).toBe(DUE);
    const row = await assign(null, DUE);
    expect(row["scheduled_date"]).toBe(DUE);
    expect(stored()["date_before_board"]).toBeNull();
    expect(notes()).toEqual([]);
  });
  it("taken off and given another day in one step (the phone's pop-up: Nobody and a day): that day", async () => {
    seed(ticket());
    await assign(TECH, THU);
    const row = await assign(null, FRI);
    expect(row["scheduled_date"]).toBe(FRI);
    expect(stored()["date_before_board"]).toBeNull();
  });
  it("put on again after a take-off: the date it has then is the one kept", async () => {
    seed(ticket());
    await assign(TECH, THU);
    await assign(null, THU); // back to Dec 1
    await assign(TECH2, FRI);
    expect(stored()["date_before_board"]).toBe(DUE);
    expect(stored()["scheduled_date"]).toBe(FRI);
  });
  it("who may do it is as before: a technician-only login is refused and nothing is written", async () => {
    seed(ticket());
    await expect(
      callAs(assignServiceJob, TECH, { id: JOB, technician_id: TECH, scheduled_date: THU }),
    ).rejects.toThrow("Only the office or a manager dispatches tickets");
    expect(updates()).toHaveLength(0);
  });
});

describe("the notices are the board's own, unchanged: nothing is added", () => {
  it("each write still tells afterTicketDispatch once, with the ticket as it was and as it is", async () => {
    seed(ticket());
    await assign(TECH, THU);
    await assign(null, THU);
    const calls = vi.mocked(afterTicketDispatch).mock.calls;
    expect(calls).toHaveLength(2);
    // Put on: before, nobody and Dec 1.
    expect(calls[0]![1]).toMatchObject({ technician_id: null, scheduled_date: DUE });
    expect(calls[0]![0]).toMatchObject({ technician_id: TECH, scheduled_date: THU });
    // Taken off: the row it is told about carries the date given back.
    expect(calls[1]![1]).toMatchObject({ technician_id: TECH, scheduled_date: THU });
    expect(calls[1]![0]).toMatchObject({ technician_id: null, scheduled_date: DUE });
    // The stage notice (Scheduled, Back to Open) is asked for as before: once per stage move.
    expect(vi.mocked(afterTicketStage)).toHaveBeenCalledTimes(2);
  });
  it("the words of a take-off are the same sentences, with the date the ticket now has", () => {
    // The admins' and managers' notice of a take-off that moved the stage (Scheduled to Open).
    const n = stageWatchNotice({
      row: {
        number: 6090,
        customer_name: "Bell County Schools",
        description: "",
        stage: "open",
        technician_id: null,
        scheduled_date: DUE,
      },
      prevStage: "scheduled",
      deleted: false,
      who: "Olive Office",
      techName: null,
    });
    expect(n?.title).toBe("Back to Open: Ticket #6090 Bell County Schools");
    expect(n?.body).toBe(
      "Olive Office took it off the schedule. Set for Dec 1, 2026, nobody assigned yet.",
    );
    // A take-off whose stage stayed says "Unassigned", and no "Date moved" beside it.
    const d = dispatchWatchNotice({
      row: {
        number: 6090,
        customer_name: "Bell County Schools",
        description: "",
        stage: "open",
        technician_id: null,
        scheduled_date: DUE,
      },
      before: { technician_id: TECH, scheduled_date: THU },
      who: "Olive Office",
      techName: null,
      oldTechName: "Ted Tech",
    });
    expect(d?.title).toBe("Unassigned: Ticket #6090 Bell County Schools");
    expect(d?.body).toBe("Olive Office took it off Ted Tech. Nobody is assigned now.");
  });
  it("no new notice kind, no new email, no new line in the notices' own files", () => {
    const svc = read("src/lib/service.functions.ts");
    const fn = svc.slice(
      svc.indexOf("export const assignServiceJob"),
      svc.indexOf("export const claimServiceJob"),
    );
    expect(fn).not.toContain("notify(");
    expect(fn.match(/syncTicketFollowup\(/g)).toHaveLength(1);
    for (const f of ["src/lib/ticket-events.server.ts", "src/lib/ticket-watch.ts"])
      expect(read(f)).not.toContain("date_before_board");
  });
});

describe("saveServiceJob: the ticket's own form follows the same rule", () => {
  const form = (extra: Row) =>
    callAs(saveServiceJob, OFFICE, {
      id: JOB,
      account_id: ACC,
      site_id: SITE,
      description: "Leak over the gym",
      service_type: "repair",
      ...extra,
    });
  it("given to a technician on the form, with another date typed: the date it had is kept", async () => {
    seed(ticket());
    const row = await form({ technician_id: TECH, scheduled_date: THU });
    expect(row["scheduled_date"]).toBe(THU);
    expect(row["stage"]).toBe("scheduled");
    expect(stored()["date_before_board"]).toBe(DUE);
  });
  it("the technician taken off on the form, the date left as it was: the kept date comes back", async () => {
    seed(
      ticket({
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
      }),
    );
    const row = await form({ technician_id: null, scheduled_date: THU });
    expect(row["technician_id"]).toBeNull();
    expect(row["scheduled_date"]).toBe(DUE);
    expect(stored()["date_before_board"]).toBeNull();
    expect(notes()).toEqual(["Date moved from Dec 3, 2026 to Dec 1, 2026"]);
  });
  it("a date typed by hand while a technician has it: it is the date, and the kept one is cleared", async () => {
    seed(
      ticket({
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
      }),
    );
    const row = await form({ technician_id: TECH, scheduled_date: FRI });
    expect(row["scheduled_date"]).toBe(FRI);
    expect(stored()["date_before_board"]).toBeNull();
    // Taken off afterwards, on the board: it stays on the typed date.
    const off = await assign(null, FRI);
    expect(off["scheduled_date"]).toBe(FRI);
  });
  it("a save that changes neither the technician nor the date does not touch the column", async () => {
    seed(
      ticket({
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
      }),
    );
    await form({ technician_id: TECH, scheduled_date: THU, description: "Leak over the stage" });
    expect(updates()[0]!.payload).not.toHaveProperty("date_before_board");
    expect(stored()["date_before_board"]).toBe(DUE);
    expect(stored()["scheduled_date"]).toBe(THU);
  });
  it("a technician's own save keeps the technician and the date, so nothing is kept or cleared", async () => {
    seed(
      ticket({
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
      }),
    );
    await callAs(saveServiceJob, TECH, {
      id: JOB,
      account_id: ACC,
      site_id: SITE,
      description: "On site",
      service_type: "repair",
    });
    expect(stored()["technician_id"]).toBe(TECH);
    expect(stored()["scheduled_date"]).toBe(THU);
    expect(stored()["date_before_board"]).toBe(DUE);
  });
});

describe("the other two ways a ticket's technician or date is written", () => {
  it("a claim puts the ticket on the board: the date it had is kept", async () => {
    seed(ticket());
    const row = await callAs(claimServiceJob, CLAIMER, { id: JOB, date: THU });
    expect(row["technician_id"]).toBe(CLAIMER);
    expect(row["scheduled_date"]).toBe(THU);
    expect(stored()["date_before_board"]).toBe(DUE);
    // Taken off by the office: back to Dec 1.
    const off = await assign(null, THU);
    expect(off["scheduled_date"]).toBe(DUE);
  });
  it("a Roof Care inspection pushed back says what the date is: the kept date is cleared", async () => {
    seed(
      ticket({
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
      }),
    );
    await moveCarePlanTicketDate(env.db as never, JOB, "2026-12-10", {
      id: OFFICE,
      name: "Olive Office",
    });
    expect(stored()["scheduled_date"]).toBe("2026-12-10");
    expect(stored()["date_before_board"]).toBeNull();
    // With nothing kept, the push-back's write does not name the column.
    seed(ticket({ stage: "scheduled", technician_id: TECH, scheduled_date: THU }));
    await moveCarePlanTicketDate(env.db as never, JOB, "2026-12-10", {
      id: OFFICE,
      name: "Olive Office",
    });
    expect(updates()[0]!.payload).not.toHaveProperty("date_before_board");
  });
});

describe("listBoardJobs: the board knows where a ticket goes back to", () => {
  const board = () =>
    callAs<Row[]>(listBoardJobs, OFFICE, { from: "2026-11-30", to: "2026-12-06" });
  it("a ticket on the board with a kept date carries it; the others do not", async () => {
    seed(
      ticket({
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
      }),
    );
    env.tables["service_jobs"]!.push(
      ticket({
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        number: 6091,
        stage: "scheduled",
        technician_id: TECH2,
        scheduled_date: FRI,
      }),
    );
    const rows = await board();
    expect(rows.find((r) => r["id"] === JOB)?.["date_before_board"]).toBe(DUE);
    expect(rows.find((r) => r["number"] === 6091)).not.toHaveProperty("date_before_board");
  });
  it("it is read on its own, loosely, and a read that fails leaves it out without stopping the board", () => {
    const svc = flat(read("src/lib/service.functions.ts"));
    expect(svc).toContain("keptDatesOnBoard(sb),");
    // (Nov 30, 2026, later, the audit's fault 10: it selected "id, ${DATE_BEFORE_BOARD}" alone.
    // The read now also brings "it had no date", and is a little longer.)
    expect(svc).toContain(".select(`id, ${DATE_BEFORE_BOARD}, ${NO_DATE_BEFORE_BOARD}`)");
    expect(svc).toMatch(
      /async function keptDatesOnBoard[\s\S]{0,1900}catch \(e\) \{ console\.error\(/,
    );
    // The four reads the board always made still name only the generated columns.
    expect(read("src/lib/service.functions.ts")).not.toMatch(
      /LIST_JOB_COLUMNS =\s*"[^"]*date_before_board/,
    );
  });
});

describe("the generated database types are not edited; the column rides on loose casts", () => {
  it("the types file does not name the column", () => {
    expect(read("src/integrations/supabase/types.ts")).not.toContain("date_before_board");
  });
  it("one place reads it for a write, one place puts it on an update", () => {
    const svc = flat(read("src/lib/service.functions.ts"));
    expect(svc).toContain("async function keptDateOf(sb: SupabaseClient<Database>, id: string)");
    // (Nov 30, 2026, later, the audit's fault 10: the update carried the kept date's key alone,
    // and the rule was handed "date_before_board: takenOff ? await keptDateOf(sb, data.id) :
    // null". "It had no date" now rides beside the kept date, written and read together.)
    expect(svc).toContain(
      '("kept" in w ? { ...patch, [DATE_BEFORE_BOARD]: w.kept ?? null, [NO_DATE_BEFORE_BOARD]: w.keptNoDate ? true : null, } : patch) as T;',
    );
    // A read of the kept date that fails stops the write: it is not guessed at.
    expect(svc).toMatch(
      /async function keptDateOf[\s\S]{0,700}if \(error\) throw new Error\(error\.message\);/,
    );
    // Asked only when a technician is being taken off.
    expect(svc).toContain(
      "{ ...cur, ...(takenOff ? await keptDateOf(sb, data.id) : NOTHING_KEPT) }",
    );
  });
});

describe("the migration", () => {
  const sql = read("supabase/migrations/20261130300000_ticket_date_before_board.sql");
  it("adds one nullable date column with no default, and can be run twice", () => {
    expect(flat(sql)).toContain(
      "alter table public.service_jobs add column if not exists date_before_board date;",
    );
    expect(sql).not.toMatch(/date_before_board date\s+(not null|default)/i);
  });
  it("changes no function, trigger, policy or grant, and fills nothing in", () => {
    const code = sql.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/create (or replace )?(function|trigger|policy)/i);
    expect(code).not.toMatch(/\b(grant|revoke|update|insert|delete|drop)\b/i);
  });
  it("says it is applied by hand", () => {
    expect(sql).toContain("Applied on the live database by hand (AGENTS.md).");
  });
});
