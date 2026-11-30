/**
 * A ticket that had no date, on and off the Tech Board (the audit of Nov 30, 2026, fault 10).
 *
 * The owner's rule: "when a ticket is dragged to a day it should become due on that day. then
 * if its unassigned it reclaims it previously assigned due date."
 *
 * A Roof Care inspection is made with no date when its window is longer than one day, so nearly
 * every plan inspection has none. "It had no date" and "nothing is kept" were stored the same
 * way (date_before_board empty): taken off the board the ticket kept the board's day, then
 * looked like a ticket due that day, and that day was kept as "the date it had" the next time
 * it was put on. And a ticket a technician claimed with no day (a technician, no date) could
 * not be taken off on the board at all: "Pick a date — every ticket needs a follow-up date".
 *
 * Now the rule remembers that the ticket had no date (service_jobs.no_date_before_board) and
 * gives "no date" back.
 *
 *  rule      lib/ticket-board-date.ts (boardDateWrite, noDateGivenBack, takeOffLeavesNoDate)
 *  words     lib/board-phone.ts (moveWords, moveSummary, backWords, moveNeedsDay)
 *  server    lib/service.functions.ts (assignServiceJob, saveServiceJob, claimServiceJob,
 *            moveCarePlanTicketDate, listBoardJobs)
 *  database  supabase/migrations/20261130600000_ticket_board_date_fixes.sql
 *
 * Run against the code before this fix (with the migration file present), 32 of these tests
 * fail. The ones that pass there, some marked "as before", say what the fix leaves alone: a
 * ticket that has a date, another day named with the take-off, a finished ticket.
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
  backWords,
  moveNeedsDay,
  moveSummary,
  moveWords,
  moveWordsLine,
  planDrop,
} from "@/lib/board-phone";
import {
  assignServiceJob,
  claimServiceJob,
  listBoardJobs,
  moveCarePlanTicketDate,
  saveServiceJob,
} from "@/lib/service.functions";
import {
  boardDateWrite,
  dateGivenBack,
  NO_DATE_BEFORE_BOARD,
  noDateGivenBack,
  takeOffLeavesNoDate,
} from "@/lib/ticket-board-date";
import { TICKET_DATE_REQUIRED } from "@/lib/ticket-date";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const TECH = "7e7e7e7e-7e7e-47e7-87e7-7e7e7e7e7e7e";
const TECH2 = "7f7f7f7f-7f7f-47f7-87f7-7f7f7f7f7f7f";
// Thursday Dec 3 and Friday Dec 4 are days on the board. Tuesday Dec 1 is a date a ticket had.
const DUE = "2026-12-01";
const THU = "2026-12-03";
const FRI = "2026-12-04";

// ---------------------------------------------------------------------------------------------
describe("the rule: a ticket that had no date goes back to no date", () => {
  const undated = { stage: "open", technician_id: null, scheduled_date: null };
  const onThu = {
    stage: "scheduled",
    technician_id: TECH,
    scheduled_date: THU,
    no_date_before_board: true,
  };

  it("put on a day: it is kept that it had no date", () => {
    expect(boardDateWrite(undated, { technician_id: TECH, scheduled_date: THU })).toEqual({
      scheduled_date: THU,
      kept: null,
      keptNoDate: true,
    });
  });
  it("as before: a ticket with a date keeps the date, and no 'had none' mark", () => {
    const w = boardDateWrite(
      { ...undated, scheduled_date: DUE },
      { technician_id: TECH, scheduled_date: THU },
    );
    expect(w).toEqual({ scheduled_date: THU, kept: DUE });
    expect("keptNoDate" in w).toBe(false);
  });
  it("moved from day to day or to another technician: what is kept is not touched", () => {
    expect(boardDateWrite(onThu, { technician_id: TECH, scheduled_date: FRI })).toEqual({
      scheduled_date: FRI,
    });
    expect("kept" in boardDateWrite(onThu, { technician_id: TECH2, scheduled_date: THU })).toBe(
      false,
    );
  });
  it("taken off, its day left alone: it has no date again, and what was kept is emptied", () => {
    expect(boardDateWrite(onThu, { technician_id: null, scheduled_date: THU })).toEqual({
      scheduled_date: null,
      kept: null,
    });
  });
  it("taken off AND given another day in the same step: that day is its date (the rule's meaning is unchanged)", () => {
    expect(boardDateWrite(onThu, { technician_id: null, scheduled_date: FRI })).toEqual({
      scheduled_date: FRI,
      kept: null,
    });
  });
  it("a date typed on the ticket's form while a technician has it: it is the date, and the mark is emptied", () => {
    expect(boardDateWrite(onThu, { technician_id: TECH, scheduled_date: FRI }, "form")).toEqual({
      scheduled_date: FRI,
      kept: null,
    });
  });
  it("a kept date wins over the mark, should both ever be set", () => {
    expect(
      boardDateWrite(
        { ...onThu, date_before_board: DUE },
        { technician_id: null, scheduled_date: THU },
      ),
    ).toEqual({ scheduled_date: DUE, kept: null });
  });
  it("as before: with neither kept, a take-off leaves the day and touches nothing", () => {
    const w = boardDateWrite(
      { stage: "scheduled", technician_id: TECH, scheduled_date: THU, no_date_before_board: null },
      { technician_id: null, scheduled_date: THU },
    );
    expect(w).toEqual({ scheduled_date: THU });
    expect("kept" in w).toBe(false);
  });
  it("only an Open or Scheduled ticket", () => {
    expect(
      boardDateWrite({ ...onThu, stage: "done" }, { technician_id: null, scheduled_date: THU }),
    ).toEqual({ scheduled_date: THU });
  });
  it("noDateGivenBack says it for the board's words; dateGivenBack has no date to name", () => {
    const off = { technician_id: null, scheduled_date: THU };
    expect(noDateGivenBack(onThu, off)).toBe(true);
    expect(dateGivenBack(onThu, off)).toBeNull();
    // Another day named, a move, a ticket with a kept date, nothing kept: not "back to no date".
    expect(noDateGivenBack(onThu, { technician_id: null, scheduled_date: FRI })).toBe(false);
    expect(noDateGivenBack(onThu, { technician_id: TECH, scheduled_date: FRI })).toBe(false);
    expect(
      noDateGivenBack(
        { stage: "scheduled", technician_id: TECH, scheduled_date: THU, date_before_board: DUE },
        off,
      ),
    ).toBe(false);
    expect(
      noDateGivenBack({ stage: "scheduled", technician_id: TECH, scheduled_date: THU }, off),
    ).toBe(false);
  });
  it("takeOffLeavesNoDate: the one move that may be saved with no day", () => {
    const claimedNoDay = { stage: "open", technician_id: TECH, scheduled_date: null };
    expect(takeOffLeavesNoDate(claimedNoDay, { technician_id: null, scheduled_date: null })).toBe(
      true,
    );
    // It has a date: a take-off with no day would take the date away. Refused as before.
    expect(
      takeOffLeavesNoDate(
        { stage: "scheduled", technician_id: TECH, scheduled_date: THU },
        { technician_id: null, scheduled_date: null },
      ),
    ).toBe(false);
    // Given to another technician with no day, nobody had it, a finished ticket: not this.
    expect(takeOffLeavesNoDate(claimedNoDay, { technician_id: TECH2, scheduled_date: null })).toBe(
      false,
    );
    expect(takeOffLeavesNoDate(undated, { technician_id: null, scheduled_date: null })).toBe(false);
    expect(
      takeOffLeavesNoDate(
        { ...claimedNoDay, stage: "done" },
        { technician_id: null, scheduled_date: null },
      ),
    ).toBe(false);
  });
  it("the column's name is said once", () => {
    expect(NO_DATE_BEFORE_BOARD).toBe("no_date_before_board");
  });
});

// ---------------------------------------------------------------------------------------------
describe("the board's words", () => {
  const onThu = {
    stage: "scheduled",
    technician_id: TECH,
    scheduled_date: THU,
    no_date_before_board: true,
  };
  it("before the move: 'Take it off Tess Tech / Unassigned, back to no date'", () => {
    const w = moveWords(onThu, planDrop(onThu, { kind: "rail" })!, null, "Tess Tech")!;
    expect(w).toEqual({ main: "Take it off Tess Tech", sub: "Unassigned, back to no date" });
    expect(moveWordsLine(w)).toBe("Take it off Tess Tech. Unassigned, back to no date.");
  });
  it("after it: 'Ticket #6090 is unassigned, back to no date.'", () => {
    const plan = { technician_id: null, scheduled_date: THU };
    expect(
      moveSummary(6090, null, plan, dateGivenBack(onThu, plan), noDateGivenBack(onThu, plan)),
    ).toBe("Ticket #6090 is unassigned, back to no date.");
  });
  it("as before: a kept date is named, and with nothing kept the day stays", () => {
    const kept = {
      stage: "scheduled",
      technician_id: TECH,
      scheduled_date: THU,
      date_before_board: DUE,
    };
    const plan = { technician_id: null, scheduled_date: THU };
    expect(moveWords(kept, plan, null, "Tess Tech")?.sub).toBe("Unassigned, back to Tue, Dec 1");
    expect(moveSummary(6090, null, plan, DUE, false)).toBe(
      "Ticket #6090 is unassigned, back to Tue, Dec 1.",
    );
    expect(moveSummary(6090, null, plan, null, false)).toBe(
      "Ticket #6090 is unassigned, still set for Thu, Dec 3.",
    );
  });
  it("one phrase for the board and the ticket's form", () => {
    expect(backWords(DUE)).toBe("back to Tue, Dec 1");
    expect(backWords(null)).toBe("back to no date");
  });
  it("another day named with the take-off: the words name that day, not 'no date'", () => {
    expect(
      moveWords(onThu, { technician_id: null, scheduled_date: FRI }, null, "Tess Tech")?.sub,
    ).toBe("Unassigned, moves to Fri, Dec 4");
  });
  it("moveNeedsDay: every move needs a day but Nobody on a ticket that has no date", () => {
    const claimedNoDay = { stage: "open", technician_id: TECH, scheduled_date: null };
    expect(moveNeedsDay(claimedNoDay, { technician_id: null, scheduled_date: null })).toBe(false);
    expect(moveNeedsDay(claimedNoDay, { technician_id: TECH2, scheduled_date: null })).toBe(true);
    expect(moveNeedsDay(onThu, { technician_id: null, scheduled_date: null })).toBe(true);
    expect(moveNeedsDay(onThu, { technician_id: null, scheduled_date: THU })).toBe(false);
    // Its words were already right: "Take it off Tess Tech / Unassigned, no day".
    expect(
      moveWords(claimedNoDay, { technician_id: null, scheduled_date: null }, null, "Tess Tech"),
    ).toEqual({ main: "Take it off Tess Tech", sub: "Unassigned, no day" });
  });
  it("the phone's pop-up saves that take-off: its button no longer waits for a day", () => {
    const phone = flat(read("src/components/service/board-phone.tsx"));
    expect(phone).toContain(
      "const needsDay = moveNeedsDay(j, { technician_id: tech || null, scheduled_date: date || null });",
    );
    expect(phone).toContain("disabled={!changed || needsDay}");
    expect(phone).toContain('{needsDay ? "Pick a day to save" : (words?.main ?? "Save")}');
    expect(phone).not.toContain("disabled={!changed || !date}");
  });
  it("the desk's board draws 'no date' at once and the phone's line says it", () => {
    const page = flat(read("src/components/service/board-page.tsx"));
    expect(page).toContain(
      "scheduled_date: noDateGivenBack(j, a) ? null : (dateGivenBack(j, a) ?? a.scheduled_date),",
    );
    expect(page).toContain("dateGivenBack(job, plan), noDateGivenBack(job, plan), ),");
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

/** A plan inspection as roof_care_make_tickets makes it when its window is longer than a day. */
const ticket = (extra: Row = {}): Row => ({
  id: JOB,
  number: 6090,
  account_id: ACC,
  site_id: SITE,
  customer_name: "Pine Ridge Storage",
  description: "Roof Care inspection",
  service_type: "inspection",
  stage: "open",
  technician_id: null,
  scheduled_date: null,
  date_before_board: null,
  no_date_before_board: null,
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
      { id: TECH, ...techOnly, full_name: "Tess Tech", email: "tess@example.com" },
      { id: TECH2, ...techOnly, full_name: "Tia Tech", email: "tia@example.com" },
    ],
    crm_accounts: [
      { id: ACC, name: "Pine Ridge Storage", phone: "606-555-0100", deleted_at: null },
    ],
    crm_sites: [{ id: SITE, account_id: ACC, name: "Unit block B", deleted_at: null }],
    service_jobs: [job],
    service_job_events: [],
    crm_followups: [],
    crm_settings: [{ id: 1, ticket_first_days: 1, ticket_every_days: 3 }],
  });
};
beforeEach(() => vi.clearAllMocks());
const callAs = <T = Row>(fn: unknown, userId: string, data: Row) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const stored = () => (env.tables["service_jobs"] ?? []).find((j) => j["id"] === JOB)!;
const updates = () => env.writes.filter((w) => w.table === "service_jobs" && w.op === "update");
const notes = () => (env.tables["service_job_events"] ?? []).map((e) => e["note"]);
const assign = (technician_id: string | null, scheduled_date: string | null) =>
  callAs(assignServiceJob, OFFICE, { id: JOB, technician_id, scheduled_date });

describe("assignServiceJob: the board's drop", () => {
  it("put on a day: it is due that day (as before), and it is kept that it had no date", async () => {
    seed(ticket());
    const row = await assign(TECH, THU);
    expect(row).toMatchObject({ scheduled_date: THU, stage: "scheduled", technician_id: TECH });
    expect(updates()[0]!.payload).toMatchObject({
      date_before_board: null,
      no_date_before_board: true,
    });
    expect(stored()["no_date_before_board"]).toBe(true);
  });
  it("taken off: it has no date again, it is Open as it was, and nothing is left kept; the Timeline says so", async () => {
    seed(ticket());
    await assign(TECH, THU);
    await assign(TECH2, FRI);
    expect(stored()["no_date_before_board"]).toBe(true);
    // The board's drop on the Unassigned list sends the day the ticket is on.
    const row = await assign(null, FRI);
    expect(row).toMatchObject({ technician_id: null, scheduled_date: null, stage: "open" });
    expect(stored()["no_date_before_board"]).toBeNull();
    expect(stored()["date_before_board"]).toBeNull();
    expect(notes()).toEqual([
      "Date set to Dec 3, 2026",
      "Date moved from Dec 3, 2026 to Dec 4, 2026",
      "Back to no date (it was Dec 4, 2026)",
    ]);
  });
  it("put on again after that: the board day did not become 'the date it had'", async () => {
    seed(ticket());
    await assign(TECH, THU);
    await assign(null, THU);
    await assign(TECH2, FRI);
    expect(stored()).toMatchObject({ date_before_board: null, no_date_before_board: true });
    const off = await assign(null, FRI);
    expect(off["scheduled_date"]).toBeNull();
  });
  it("taken off and given another day in one step (the phone's pop-up: Nobody and a day): that day", async () => {
    seed(ticket());
    await assign(TECH, THU);
    const row = await assign(null, FRI);
    expect(row).toMatchObject({ technician_id: null, scheduled_date: FRI, stage: "open" });
    expect(stored()["no_date_before_board"]).toBeNull();
  });
  it("as before: a ticket that had a date gets that date back, and the mark is never set for it", async () => {
    seed(ticket({ scheduled_date: DUE }));
    await assign(TECH, THU);
    expect(stored()).toMatchObject({ date_before_board: DUE, no_date_before_board: null });
    const row = await assign(null, THU);
    expect(row["scheduled_date"]).toBe(DUE);
  });
  it("a ticket put on by the site as it is published today (no mark): it behaves as today", async () => {
    seed(ticket({ stage: "scheduled", technician_id: TECH, scheduled_date: THU }));
    const row = await assign(null, THU);
    expect(row).toMatchObject({ scheduled_date: THU, stage: "open" });
  });
});

describe("a ticket a technician claimed with no day: a technician and no date", () => {
  it("the claim keeps that it had no date", async () => {
    seed(ticket());
    const row = await callAs(claimServiceJob, CLAIMER, { id: JOB, date: null });
    expect(row).toMatchObject({ technician_id: CLAIMER, scheduled_date: null, stage: "open" });
    expect(stored()["no_date_before_board"]).toBe(true);
  });
  it("it can be taken off on the board: until now 'Pick a date — every ticket needs a follow-up date'", async () => {
    seed(ticket());
    await callAs(claimServiceJob, CLAIMER, { id: JOB, date: null });
    const row = await assign(null, null);
    expect(row).toMatchObject({ technician_id: null, scheduled_date: null, stage: "open" });
    expect(stored()["no_date_before_board"]).toBeNull();
  });
  it("one claimed before this fix (no mark) can be taken off too", async () => {
    seed(ticket({ technician_id: CLAIMER }));
    const row = await assign(null, null);
    expect(row).toMatchObject({ technician_id: null, scheduled_date: null, stage: "open" });
  });
  it("given a day while its technician keeps it, then taken off: back to no date", async () => {
    seed(ticket());
    await callAs(claimServiceJob, CLAIMER, { id: JOB, date: null });
    await assign(CLAIMER, THU);
    expect(stored()).toMatchObject({ stage: "scheduled", no_date_before_board: true });
    const row = await assign(null, THU);
    expect(row).toMatchObject({ scheduled_date: null, stage: "open" });
  });
  it("as before: every other move with no day is refused, and nothing is written", async () => {
    // A ticket that has a date: a take-off with no day would take its date away.
    seed(ticket({ stage: "scheduled", technician_id: TECH, scheduled_date: THU }));
    await expect(assign(null, null)).rejects.toThrow(TICKET_DATE_REQUIRED);
    // Given to a technician with no day.
    await expect(assign(TECH2, null)).rejects.toThrow(TICKET_DATE_REQUIRED);
    // Nobody has it and nobody gets it.
    seed(ticket());
    await expect(assign(null, null)).rejects.toThrow(TICKET_DATE_REQUIRED);
    expect(updates()).toHaveLength(0);
  });
});

describe("the other writers of a ticket's technician or date", () => {
  const form = (extra: Row) =>
    callAs(saveServiceJob, OFFICE, {
      id: JOB,
      account_id: ACC,
      site_id: SITE,
      description: "Roof Care inspection",
      service_type: "inspection",
      ...extra,
    });
  const onBoard = () =>
    ticket({
      stage: "scheduled",
      technician_id: TECH,
      scheduled_date: THU,
      no_date_before_board: true,
    });
  it("the ticket's form: the technician taken off, the date left as it was: it has no date again", async () => {
    seed(onBoard());
    const row = await form({ technician_id: null, scheduled_date: THU });
    expect(row).toMatchObject({ technician_id: null, scheduled_date: null });
    expect(stored()["no_date_before_board"]).toBeNull();
    expect(notes()).toEqual(["Back to no date (it was Dec 3, 2026)"]);
  });
  it("the ticket's form: a date typed while a technician has it is its date, and the mark is emptied", async () => {
    seed(onBoard());
    await form({ technician_id: TECH, scheduled_date: FRI });
    expect(stored()).toMatchObject({ scheduled_date: FRI, no_date_before_board: null });
    const off = await assign(null, FRI);
    expect(off["scheduled_date"]).toBe(FRI);
  });
  it("a Roof Care inspection pushed back says what the date is: the mark is emptied", async () => {
    seed(onBoard());
    await moveCarePlanTicketDate(env.db as never, JOB, "2026-12-10", {
      id: OFFICE,
      name: "Olive Office",
    });
    expect(stored()).toMatchObject({ scheduled_date: "2026-12-10", no_date_before_board: null });
    const off = await assign(null, "2026-12-10");
    expect(off["scheduled_date"]).toBe("2026-12-10");
  });
  it("the board's read carries the mark, so the board can say 'back to no date' before the move", async () => {
    seed(onBoard());
    env.tables["service_jobs"]!.push(
      ticket({
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        number: 6091,
        stage: "scheduled",
        technician_id: TECH2,
        scheduled_date: FRI,
        date_before_board: DUE,
      }),
      ticket({
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        number: 6092,
        stage: "scheduled",
        technician_id: TECH2,
        scheduled_date: FRI,
      }),
    );
    const rows = await callAs<Row[]>(listBoardJobs, OFFICE, {
      from: "2026-11-30",
      to: "2026-12-06",
    });
    const first = rows.find((r) => r["id"] === JOB)!;
    expect(first["no_date_before_board"]).toBe(true);
    expect(first).not.toHaveProperty("date_before_board");
    expect(rows.find((r) => r["number"] === 6091)).toMatchObject({ date_before_board: DUE });
    expect(rows.find((r) => r["number"] === 6091)).not.toHaveProperty("no_date_before_board");
    expect(rows.find((r) => r["number"] === 6092)).not.toHaveProperty("no_date_before_board");
  });
});

describe("the database and the generated types", () => {
  const sql = read("supabase/migrations/20261130600000_ticket_board_date_fixes.sql");
  it("one nullable yes/no column with no default, safe to run twice", () => {
    expect(flat(sql)).toContain(
      "alter table public.service_jobs add column if not exists no_date_before_board boolean;",
    );
    expect(sql).not.toMatch(/no_date_before_board boolean\s+(not null|default)/i);
  });
  it("says it is applied by hand", () => {
    expect(sql).toContain("Applied on the live database by hand (AGENTS.md). Safe to run twice.");
  });
  it("the generated types are not edited: the column rides on loose casts", () => {
    expect(read("src/integrations/supabase/types.ts")).not.toContain("no_date_before_board");
    const svc = flat(read("src/lib/service.functions.ts"));
    expect(svc).toContain(".select(`${DATE_BEFORE_BOARD}, ${NO_DATE_BEFORE_BOARD}`)");
    expect(svc).toContain(
      ".or(`${DATE_BEFORE_BOARD}.not.is.null,${NO_DATE_BEFORE_BOARD}.eq.true`)",
    );
  });
});
