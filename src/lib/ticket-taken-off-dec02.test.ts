/**
 * A ticket taken from a technician while his clock runs (owner, Dec 2, 2026: "also check for
 * other dead ends like this and stop workflows in their tracks", then "12. go").
 *
 * The audit's run: a technician is on site, the office drags his ticket to someone else. His
 * clock row stayed on a ticket he could no longer read or write, and his next Start travel or
 * On site failed with "The time entry (…) was not written …": the time was lost. Now every
 * write that takes a person off a ticket stops that person's clock first, with the office's own
 * routine, and the time is kept as an entry.
 *
 * Three parts: the rule (lib/ticket-taken-off.ts), the writes against a stand-in database, and
 * a reading of the source that fails when a write that changes who is on a ticket does not ask.
 * On the code before, the rule file is not there; with it present and the functions as they
 * were, eighteen of the thirty tests fail (the clock row stays and no entry is written). The
 * ones that pass say what was already so: a write that takes nobody off stops no clock.
 *
 * Every name, number and time below is made up.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/ticket-events.server", () => ({
  afterTicketStage: vi.fn(async () => {}),
  afterTicketDispatch: vi.fn(async () => {}),
}));
vi.mock("@/lib/followups.server", () => ({ syncFollowup: vi.fn(async () => "closed") }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  notify: vi.fn(async () => 0),
}));
// The crew, as the test sets it: who is on the ticket besides the lead.
const crewRows: { technician_id: string; sort: number; bill_rate: number | null }[] = [];
vi.mock("@/lib/service-crew.server", () => ({
  syncCrewLead: vi.fn(async () => {}),
  writeCrew: vi.fn(async () => 0),
  readCrew: vi.fn(async () => crewRows.map((r) => ({ ...r }))),
}));

import { writeCrew } from "@/lib/service-crew.server";
import { setFieldStatus, setJobCrew } from "@/lib/service-field.functions";
import {
  assignServiceJob,
  deleteServiceJob,
  saveServiceJob,
  takeTechnicianOff,
} from "@/lib/service.functions";
import {
  CLOCK_STOPPED_DELETED,
  CLOCK_STOPPED_PERSON_REMOVED,
  CLOCK_STOPPED_TAKEN_OFF,
  clockedInRefusal,
  leadTakenOff,
  peopleTakenOff,
  stopsOthersClocks,
} from "@/lib/ticket-taken-off";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const A = "11111111-1111-4111-8111-111111111111";
const B = "11111111-1111-4111-8111-222222222222";
const TECH = "22222222-2222-4222-8222-222222222222";
const MATE = "22222222-2222-4222-8222-333333333333";
const MANAGER = "33333333-3333-4333-8333-333333333333";
const OFFICE = "33333333-3333-4333-8333-444444444444";
const OFFICE_TECH = "33333333-3333-4333-8333-555555555555";
const DAY = "2026-12-02";
const NEXT_DAY = "2026-12-03";
/** 8:00 am on Dec 2, 2026 on the office's clock (Eastern, UTC-5). */
const T0 = new Date("2026-12-02T13:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

const person = (id: string, over: Row): Row => ({
  id,
  role: "user",
  access: ["service"],
  technician: true,
  email: `${id.slice(-4)}@example.test`,
  ...over,
});
const profiles: Row[] = [
  person(TECH, { full_name: "Ted Tech" }),
  person(MATE, { full_name: "Mia Mate" }),
  person(MANAGER, { role: "manager", access: [], technician: false, full_name: "Mo Manager" }),
  // The office: not ticked Technician, so the database lets her stop another person's clock.
  person(OFFICE, {
    access: ["service", "customers"],
    technician: false,
    full_name: "Olive Office",
  }),
  // The office, ticked Technician: dispatches, but may not stop another person's clock.
  person(OFFICE_TECH, { access: ["service", "customers"], full_name: "Otto Both" }),
];
const job = (id: string, number: number, over: Row = {}): Row => ({
  id,
  number,
  customer_name: "Pine Ridge Storage",
  service_type: "repair",
  technician_id: TECH,
  stage: "scheduled",
  field_status: null,
  en_route_at: null,
  on_site_at: null,
  completed_at: null,
  signature_path: null,
  helper_count: 0,
  scheduled_date: DAY,
  account_id: null,
  site_id: null,
  from_opportunity_id: null,
  from_job_id: null,
  closing_notes: null,
  description: "Leak over the office",
  deleted_at: null,
  invoice_id: null,
  notes: null,
  notes_tech_visible: true,
  roof_care_visit_id: null,
  crew_confirmed_at: null,
  ...over,
});

let env: ReturnType<typeof fakeSupabase>;
function setup(jobs: Row[] = [job(A, 7014), job(B, 7012)]) {
  crewRows.length = 0;
  env = fakeSupabase({
    profiles,
    service_jobs: jobs,
    service_tech_clock: [],
    service_time_entries: [],
    service_job_events: [],
    service_job_crew: [],
    service_job_repairs: [],
    service_job_photos: [],
    crm_contact_log: [],
    invoices: [],
  });
}
const call = async <T = Row>(fn: unknown, data: Row, userId: string) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const press = (id: string, to: string, userId = TECH) =>
  call(setFieldStatus, { id, to, day: DAY }, userId);
const clocks = () => env.tables["service_tech_clock"]!;
const entries = () => env.tables["service_time_entries"]!;
const jobRow = (id: string) => env.tables["service_jobs"]!.find((j) => j["id"] === id)!;
const notes = (id: string) =>
  env.tables["service_job_events"]!.filter((e) => e["service_job_id"] === id).map((e) => e["note"]);
const assign = (data: Row, userId = OFFICE) => call(assignServiceJob, data, userId);
/** The ticket's named crew, the lead first: what the crew reads answer. */
function crewOf(jobId: string, ids: string[]) {
  crewRows.length = 0;
  ids.forEach((technician_id, sort) => crewRows.push({ technician_id, sort, bill_rate: null }));
  env.tables["service_job_crew"] = ids.map((technician_id, sort) => ({
    service_job_id: jobId,
    technician_id,
    sort,
  }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  vi.mocked(writeCrew).mockClear();
});
afterEach(() => vi.useRealTimers());

describe("the rule: who a write takes off, and who may stop a clock", () => {
  it("the lead who is no longer the lead and not on the crew is taken off", () => {
    expect(peopleTakenOff({ technician_id: TECH }, { technician_id: MATE })).toEqual([TECH]);
    expect(peopleTakenOff({ technician_id: TECH }, { technician_id: null })).toEqual([TECH]);
  });
  it("a crew member no longer named is taken off; the rest are not", () => {
    expect(
      peopleTakenOff(
        { technician_id: TECH, crew: [TECH, MATE] },
        { technician_id: TECH, crew: [] },
      ),
    ).toEqual([MATE]);
    expect(
      peopleTakenOff(
        { technician_id: TECH, crew: [TECH, MATE] },
        { technician_id: TECH, crew: [MATE] },
      ),
    ).toEqual([]);
  });
  it("a lead who stays as a crew member, or a crew member made the lead, is not taken off", () => {
    expect(
      peopleTakenOff({ technician_id: TECH, crew: [MATE] }, { technician_id: MATE, crew: [TECH] }),
    ).toEqual([]);
  });
  it("a ticket nobody had, or one that keeps its people, takes nobody off", () => {
    expect(peopleTakenOff({ technician_id: null }, { technician_id: MATE })).toEqual([]);
    expect(peopleTakenOff({ technician_id: TECH }, { technician_id: TECH })).toEqual([]);
  });
  it("the field status goes when the lead changes away from somebody", () => {
    expect(leadTakenOff(TECH, MATE)).toBe(true);
    expect(leadTakenOff(TECH, null)).toBe(true);
    expect(leadTakenOff(TECH, TECH)).toBe(false);
    expect(leadTakenOff(null, MATE)).toBe(false);
  });
  it("a manager, an admin and anyone not ticked Technician stop another person's clock", () => {
    expect(stopsOthersClocks({ role: "manager", technician: false })).toBe(true);
    expect(stopsOthersClocks({ role: "admin", technician: true })).toBe(true);
    expect(stopsOthersClocks({ role: "user", technician: false })).toBe(true);
    expect(stopsOthersClocks({ role: "user", technician: true })).toBe(false);
    expect(stopsOthersClocks(null)).toBe(false);
    // The database's own rule (the clock's write policy).
    const sql = read("supabase/migrations/20261015130000_tech_clock_write_policy.sql");
    expect(flat(sql)).toContain(
      "using (technician_id = auth.uid() or public.is_admin() or public.is_manager() or (public.has_access('service') and not public.is_technician()))",
    );
  });
  it("the refusal names who is clocked in and what they do", () => {
    expect(clockedInRefusal(["Mia Mate"])).toBe(
      "Mia Mate is clocked in on this ticket. They press Leave site first, then they can be taken off.",
    );
    expect(clockedInRefusal(["Mia Mate", "Ted Tech"])).toBe(
      "Mia Mate and Ted Tech are clocked in on this ticket. They press Leave site first, then they can be taken off.",
    );
  });
});

describe("the audit's run: the office drags the ticket to someone else while he is on site", () => {
  it("his clock is stopped first and the time is kept as an entry under his name", async () => {
    setup();
    await press(A, "on_site");
    expect(clocks()).toHaveLength(1);
    vi.setSystemTime(at(45));
    await assign({ id: A, technician_id: MATE, scheduled_date: DAY });
    expect(clocks()).toEqual([]);
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({
      service_job_id: A,
      technician_id: TECH,
      kind: "labor",
      started_at: T0.toISOString(),
      ended_at: at(45).toISOString(),
      hours: 0.75,
      source: "clock",
      on_date: DAY,
      created_by: OFFICE,
    });
    expect(notes(A)).toContain(CLOCK_STOPPED_TAKEN_OFF);
  });
  it("the ticket is the other person's, and no longer says anyone is on site", async () => {
    setup();
    await press(A, "on_site");
    expect(jobRow(A)["field_status"]).toBe("on_site");
    vi.setSystemTime(at(45));
    await assign({ id: A, technician_id: MATE, scheduled_date: DAY });
    expect(jobRow(A)).toMatchObject({ technician_id: MATE, field_status: null });
  });
  it("his next press starts a clean clock: nothing of the old ticket is left to write", async () => {
    setup();
    await press(A, "on_site");
    vi.setSystemTime(at(45));
    await assign({ id: A, technician_id: MATE, scheduled_date: DAY });
    vi.setSystemTime(at(50));
    const r = (await press(B, "en_route")) as { transition: { close: unknown } };
    // The press closes nothing: the office closed it. Before, it closed the clock on a ticket
    // he could not write to, and the entry was refused.
    expect(r.transition.close).toBeNull();
    expect(clocks()).toHaveLength(1);
    expect(clocks()[0]).toMatchObject({ technician_id: TECH, service_job_id: B, kind: "travel" });
    expect(entries()).toHaveLength(1);
  });
  it("dragged back to the rail (nobody): the same", async () => {
    setup();
    await press(A, "en_route");
    vi.setSystemTime(at(20));
    await assign({ id: A, technician_id: null, scheduled_date: DAY });
    expect(clocks()).toEqual([]);
    expect(entries()[0]).toMatchObject({ technician_id: TECH, kind: "travel", hours: 0.25 });
    expect(jobRow(A)).toMatchObject({ technician_id: null, field_status: null });
  });
  it("a clock of a few seconds is a mistap: stopped, nothing logged, as his own Leave would", async () => {
    setup();
    await press(A, "en_route");
    vi.setSystemTime(new Date(T0.getTime() + 20_000));
    await assign({ id: A, technician_id: MATE, scheduled_date: DAY });
    expect(clocks()).toEqual([]);
    expect(entries()).toEqual([]);
  });
  it("moved to another day and kept by the same technician: his clock is left alone", async () => {
    setup();
    await press(A, "on_site");
    vi.setSystemTime(at(30));
    await assign({ id: A, technician_id: TECH, scheduled_date: NEXT_DAY });
    expect(clocks()).toHaveLength(1);
    expect(entries()).toEqual([]);
    expect(jobRow(A)["field_status"]).toBe("on_site");
  });
  it("his clock on ANOTHER ticket is not touched by a move of this one", async () => {
    setup();
    await press(B, "on_site");
    await assign({ id: A, technician_id: MATE, scheduled_date: DAY });
    expect(clocks()).toHaveLength(1);
    expect(clocks()[0]).toMatchObject({ service_job_id: B });
    expect(entries()).toEqual([]);
  });
  it("someone who may not stop another person's clock is refused, and nothing is written", async () => {
    setup();
    await press(A, "on_site");
    vi.setSystemTime(at(45));
    const before = env.writes.length;
    await expect(
      assign({ id: A, technician_id: MATE, scheduled_date: DAY }, OFFICE_TECH),
    ).rejects.toThrow(clockedInRefusal(["Ted Tech"]));
    expect(env.writes.length).toBe(before);
    expect(jobRow(A)).toMatchObject({ technician_id: TECH, field_status: "on_site" });
    expect(clocks()).toHaveLength(1);
  });
});

describe("the ticket form's save", () => {
  const form = (over: Row): Row => ({
    id: A,
    customer_name: "Pine Ridge Storage",
    description: "Leak over the office",
    service_type: "repair",
    technician_id: TECH,
    scheduled_date: DAY,
    ...over,
  });
  it("another technician picked: the old one's clock is stopped and kept, the field status goes", async () => {
    setup();
    await press(A, "on_site");
    vi.setSystemTime(at(60));
    await call(saveServiceJob, form({ technician_id: MATE }), OFFICE);
    expect(clocks()).toEqual([]);
    expect(entries()[0]).toMatchObject({ technician_id: TECH, kind: "labor", hours: 1 });
    expect(jobRow(A)).toMatchObject({ technician_id: MATE, field_status: null });
    expect(notes(A)).toContain(CLOCK_STOPPED_TAKEN_OFF);
  });
  it("a manager's save that no longer names a crew member stops that member's clock only", async () => {
    setup();
    crewOf(A, [TECH, MATE]);
    await press(A, "on_site");
    await press(A, "on_site", MATE);
    expect(clocks()).toHaveLength(2);
    vi.setSystemTime(at(30));
    await call(saveServiceJob, form({ crew: { lead_rate: null, others: [] } }), MANAGER);
    expect(clocks()).toHaveLength(1);
    expect(clocks()[0]).toMatchObject({ technician_id: TECH });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({ technician_id: MATE, kind: "labor", hours: 0.5 });
    // The lead is still the lead: where he is stays on the ticket.
    expect(jobRow(A)["field_status"]).toBe("on_site");
  });
  it("the lead made a crew member stays on the ticket: his clock runs on", async () => {
    setup();
    crewOf(A, [TECH, MATE]);
    await press(A, "on_site");
    vi.setSystemTime(at(30));
    await call(
      saveServiceJob,
      form({
        technician_id: MATE,
        crew: { lead_rate: null, others: [{ technician_id: TECH, bill_rate: null }] },
      }),
      MANAGER,
    );
    expect(clocks()).toHaveLength(1);
    expect(entries()).toEqual([]);
    // The field status said where the lead was, and the lead is someone else now.
    expect(jobRow(A)).toMatchObject({ technician_id: MATE, field_status: null });
  });
  it("a save that changes nobody reads the clocks and stops none", async () => {
    setup();
    await press(A, "on_site");
    await call(saveServiceJob, form({ description: "Leak over the back office" }), OFFICE);
    expect(clocks()).toHaveLength(1);
    expect(entries()).toEqual([]);
    expect(jobRow(A)["field_status"]).toBe("on_site");
  });
});

describe('"Who is on this job with you?"', () => {
  it("the lead leaving out a crew member who is clocked in is refused, and the crew is not written", async () => {
    setup();
    crewOf(A, [TECH, MATE]);
    await press(A, "on_site", MATE);
    await expect(call(setJobCrew, { id: A, others: [] }, TECH)).rejects.toThrow(
      clockedInRefusal(["Mia Mate"]),
    );
    expect(writeCrew).not.toHaveBeenCalled();
    expect(clocks()).toHaveLength(1);
  });
  it("a manager's answer stops the member's clock first and keeps the time", async () => {
    setup();
    crewOf(A, [TECH, MATE]);
    await press(A, "on_site", MATE);
    vi.setSystemTime(at(90));
    await call(setJobCrew, { id: A, others: [] }, MANAGER);
    expect(clocks()).toEqual([]);
    expect(entries()[0]).toMatchObject({ technician_id: MATE, kind: "labor", hours: 1.5 });
    expect(writeCrew).toHaveBeenCalledTimes(1);
  });
  it("the lead keeping everyone, or leaving out someone with no clock, answers as before", async () => {
    setup();
    crewOf(A, [TECH, MATE]);
    await call(setJobCrew, { id: A, others: [] }, TECH);
    expect(writeCrew).toHaveBeenCalledTimes(1);
  });
});

describe("a person removed from the portal, and a ticket deleted", () => {
  it("the person's clock is stopped first, on whatever ticket it runs, and the time kept", async () => {
    setup([job(A, 7014), job(B, 7012, { technician_id: MATE })]);
    crewOf(B, [MATE, TECH]);
    // On site at a ticket somebody else leads.
    await press(B, "on_site");
    vi.setSystemTime(at(60));
    await takeTechnicianOff(env.db, TECH, { id: MANAGER, name: "Mo Manager" });
    expect(clocks()).toEqual([]);
    expect(entries()[0]).toMatchObject({ service_job_id: B, technician_id: TECH, hours: 1 });
    expect(notes(B)).toContain(CLOCK_STOPPED_PERSON_REMOVED);
    // The ticket he led goes back to nobody, with no field status left on it.
    expect(jobRow(A)).toMatchObject({ technician_id: null, field_status: null });
  });
  it("a deleted ticket's running clock is stopped and its time kept", async () => {
    setup();
    await press(A, "on_site");
    vi.setSystemTime(at(30));
    await call(deleteServiceJob, { id: A }, MANAGER);
    expect(clocks()).toEqual([]);
    expect(entries()[0]).toMatchObject({ service_job_id: A, technician_id: TECH, hours: 0.5 });
    expect(notes(A)).toContain(CLOCK_STOPPED_DELETED);
    expect(jobRow(A)["deleted_at"]).toBeTruthy();
  });
});

describe("the source: one routine, asked by every write that changes who is on a ticket", () => {
  const svc = flat(read("src/lib/service.functions.ts"));
  const field = flat(read("src/lib/service-field.functions.ts"));
  const between = (src: string, from: string, to: string) =>
    src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
  it("the board's assign stops the clock before its write, and clears the field status in it", () => {
    const fn = between(svc, "export const assignServiceJob", "export const claimServiceJob");
    const stop = fn.indexOf("await stopClocksOfPeopleTakenOff(");
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeLessThan(fn.indexOf('let uq = sb .from("service_jobs") .update('));
    expect(fn).toContain("...(leadOff ? { field_status: null } : {}),");
  });
  it("the form's save does the same, for its technician and its named crew", () => {
    const fn = between(svc, "export const saveServiceJob", "async function saveCrew");
    const stop = fn.indexOf("await stopClocksOfPeopleTakenOff(");
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeLessThan(fn.indexOf("const { data: written, error } = await sb"));
    expect(fn).toContain("if (leadOff || crew) {");
    expect(fn).toContain("...(leadOff ? { field_status: null } : {}),");
  });
  it("the crew question asks before the crew is written", () => {
    const fn = between(field, "export const setJobCrew", "export const listJobEvents");
    const stop = fn.indexOf("await stopClocksOfPeopleTakenOff(");
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeLessThan(fn.indexOf("await writeCrew(sb, job.id, rows)"));
  });
  it("removing a person stops their clock before their tickets are taken off", () => {
    const fn = svc.slice(svc.indexOf("export async function takeTechnicianOff"));
    expect(fn.indexOf("await stopClockOfPersonRemoved(sb, technicianId, actor);")).toBeLessThan(
      fn.indexOf("for (const cur of theirs ?? [])"),
    );
  });
  it("there is one way to close a clock for the office", () => {
    const helper = read("src/lib/ticket-taken-off.server.ts");
    expect(helper).toContain('import { stopClocksBecause } from "@/lib/clock-close.server";');
    expect(helper).not.toContain("service_time_entries");
    expect(helper).not.toContain(".delete()");
    const close = read("src/lib/clock-close.server.ts");
    // One entry write and one clock delete in the office's routine, whatever the reason.
    expect(close.match(/await insertClockEntry\(/g)).toHaveLength(1);
    expect(close.match(/\.delete\(\)/g)).toHaveLength(1);
    expect(flat(close)).toContain(
      "return stopClocks(sb, job, actor, now, { note: (own) => clockStoppedNote(stage, own), });",
    );
  });
  it("My tickets reads the day and the clock again when a press is refused", () => {
    const page = flat(read("src/components/service/today-page.tsx"));
    expect(page).toContain(
      "onSettled: (_r, e) => { if (!e) return; void qc.invalidateQueries({ queryKey: fieldKeys.today }); void qc.invalidateQueries({ queryKey: fieldKeys.clock }); },",
    );
  });
});
