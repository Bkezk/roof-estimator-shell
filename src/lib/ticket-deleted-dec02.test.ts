/**
 * A deleted ticket opened from an old link (owner, Dec 2, 2026: "also check for other dead ends
 * like this and stop workflows in their tracks", then "16. go").
 *
 * A notice, a bookmark or the note on a void invoice opens a deleted ticket by its id. It
 * opened as an ordinary ticket page, or as the technician's workflow: nothing said it was
 * deleted, and it could be worked and invoiced. Now both screens lead with a banner, with
 * Restore for the people who may restore, the page under it is read-only, and the server
 * refuses the writes that matter with one sentence.
 *
 * Three parts: the words and the rule (lib/ticket-deleted.ts), the server's refusals against a
 * stand-in database, and a reading of the two screens. On the code before, the rule file is not
 * there and every write below went through.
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
vi.mock("@/lib/service-crew.server", () => ({
  syncCrewLead: vi.fn(async () => {}),
  writeCrew: vi.fn(async () => 0),
  readCrew: vi.fn(async () => []),
}));

import { getOrCreateInvoice } from "@/lib/invoices.functions";
import {
  saveCloseout,
  saveTimeEntry,
  setFieldStatus,
  setJobCrew,
} from "@/lib/service-field.functions";
import { restoreServiceJob, saveServiceJob, setServiceStage } from "@/lib/service.functions";
import {
  DELETED_ASK_MANAGER,
  DELETED_READ_ONLY,
  DELETED_RESTORE_HINT,
  TICKET_DELETED_REFUSAL,
  deletedPressProblem,
  deletedTicketLine,
  deletedTicketNote,
  deletedTicketProblem,
  isDeletedTicket,
} from "@/lib/ticket-deleted";
import { canCloseOut } from "@/lib/ticket-stage";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("the words", () => {
  it("the server's one sentence", () => {
    expect(TICKET_DELETED_REFUSAL).toBe("This ticket was deleted. Restore it first.");
    expect(deletedTicketProblem({ deleted_at: "2026-12-02T15:00:00Z" })).toBe(
      TICKET_DELETED_REFUSAL,
    );
    expect(deletedTicketProblem({ deleted_at: null })).toBeNull();
    expect(deletedTicketProblem({})).toBeNull();
    expect(deletedTicketProblem(null)).toBeNull();
    expect(isDeletedTicket({ deleted_at: "2026-12-02T15:00:00Z" })).toBe(true);
    expect(isDeletedTicket({ deleted_at: null })).toBe(false);
  });
  it("the banner says the day, on the office's clock, and who when the row keeps it", () => {
    expect(
      deletedTicketLine({ deleted_at: "2026-12-02T15:00:00Z", updated_by_name: "Dana Example" }),
    ).toBe("This ticket was deleted on Dec 2, 2026 by Dana Example.");
    expect(deletedTicketLine({ deleted_at: "2026-12-02T15:00:00Z", updated_by_name: null })).toBe(
      "This ticket was deleted on Dec 2, 2026.",
    );
    // 2:30 am UTC on Dec 3 is still the evening of Dec 2 in the office.
    expect(deletedTicketLine({ deleted_at: "2026-12-03T02:30:00Z" })).toBe(
      "This ticket was deleted on Dec 2, 2026.",
    );
    expect(deletedTicketLine({ deleted_at: null })).toBeNull();
    // A stamp that cannot be read still says the ticket is deleted.
    expect(deletedTicketLine({ deleted_at: "not a day" })).toBe("This ticket was deleted.");
  });
  it("the second sentence, by who is reading", () => {
    expect(deletedTicketNote(true)).toBe(`${DELETED_READ_ONLY} ${DELETED_RESTORE_HINT}`);
    expect(deletedTicketNote(false)).toBe(`${DELETED_READ_ONLY} ${DELETED_ASK_MANAGER}`);
    expect(deletedTicketNote(true)).toBe(
      "It can be read here, but not changed. To work on it again, restore it.",
    );
    expect(deletedTicketNote(false)).toBe(
      "It can be read here, but not changed. A manager can restore it.",
    );
  });
  it("a clock press: refused, except one that only stops a clock already running there", () => {
    const gone = { deleted_at: "2026-12-02T15:00:00Z" };
    for (const to of ["en_route", "on_site", "done", "leave", "undo"] as const)
      expect(deletedPressProblem(gone, to, false)).toBe(TICKET_DELETED_REFUSAL);
    for (const to of ["en_route", "on_site", "done"] as const)
      expect(deletedPressProblem(gone, to, true)).toBe(TICKET_DELETED_REFUSAL);
    expect(deletedPressProblem(gone, "leave", true)).toBeNull();
    expect(deletedPressProblem(gone, "undo", true)).toBeNull();
    for (const to of ["en_route", "on_site", "done", "leave", "undo"] as const)
      expect(deletedPressProblem({ deleted_at: null }, to, false)).toBeNull();
  });
  it("nobody is offered Close out on a deleted ticket", () => {
    const manager = { id: "m", role: "manager", access: [], technician: false };
    const live = { technician_id: null, stage: "scheduled", deleted_at: null };
    expect(canCloseOut(manager, live)).toBe(true);
    expect(canCloseOut(manager, { ...live, deleted_at: "2026-12-02T15:00:00Z" })).toBe(false);
  });
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "11111111-1111-4111-8111-222222222222";
const TECH = "22222222-2222-4222-8222-222222222222";
const MANAGER = "33333333-3333-4333-8333-333333333333";
const DAY = "2026-12-02";
/** 10:00 am on Dec 2, 2026 on the office's clock (Eastern, UTC-5). */
const T0 = new Date("2026-12-02T15:00:00Z");
const DELETED_AT = "2026-12-01T18:00:00.000Z";

const profiles: Row[] = [
  {
    id: TECH,
    role: "user",
    access: ["service"],
    technician: true,
    full_name: "Ted Tech",
    email: "ted@example.test",
  },
  {
    id: MANAGER,
    role: "manager",
    access: [],
    technician: false,
    full_name: "Mo Manager",
    email: "mo@example.test",
  },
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
  updated_by_name: "Mo Manager",
  ...over,
});

let env: ReturnType<typeof fakeSupabase>;
function setup(a: Row = {}) {
  env = fakeSupabase({
    profiles,
    service_jobs: [job(A, 7014, { deleted_at: DELETED_AT, ...a }), job(B, 7012)],
    service_tech_clock: [],
    service_time_entries: [],
    service_job_events: [],
    service_job_crew: [],
    service_job_repairs: [],
    service_job_photos: [],
    crm_contact_log: [],
    invoices: [],
    invoice_lines: [],
  });
}
const call = async <T = Row>(fn: unknown, data: Row, userId: string) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const jobRow = (id: string) => env.tables["service_jobs"]!.find((j) => j["id"] === id)!;
const form = (over: Row = {}): Row => ({
  id: A,
  customer_name: "Pine Ridge Storage",
  description: "Leak over the back office",
  service_type: "repair",
  technician_id: TECH,
  scheduled_date: DAY,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

describe("the server refuses the writes that matter, and writes nothing", () => {
  const refused = async (run: () => Promise<unknown>) => {
    const before = env.writes.length;
    await expect(run()).rejects.toThrow(TICKET_DELETED_REFUSAL);
    expect(env.writes.length).toBe(before);
  };
  it("the clock: Start travel and On site", async () => {
    setup();
    await refused(() => call(setFieldStatus, { id: A, to: "en_route", day: DAY }, TECH));
    await refused(() => call(setFieldStatus, { id: A, to: "on_site", day: DAY }, TECH));
    expect(env.tables["service_tech_clock"]).toEqual([]);
  });
  it("Complete, a technician's and a manager's", async () => {
    setup();
    await refused(() => call(setFieldStatus, { id: A, to: "done", day: DAY }, TECH));
    await refused(() => call(setFieldStatus, { id: A, to: "done", day: DAY }, MANAGER));
    expect(jobRow(A)["stage"]).toBe("scheduled");
  });
  it("the stage picker and Mark authorized", async () => {
    setup({ stage: "done" });
    await refused(() => call(setServiceStage, { id: A, stage: "authorized" }, MANAGER));
    await refused(() => call(setServiceStage, { id: A, stage: "scheduled" }, MANAGER));
    expect(jobRow(A)["stage"]).toBe("done");
  });
  it("the form's Save", async () => {
    setup();
    await refused(() => call(saveServiceJob, form(), MANAGER));
    expect(jobRow(A)["description"]).toBe("Leak over the office");
  });
  it("making an invoice", async () => {
    setup({ stage: "authorized" });
    await refused(() => call(getOrCreateInvoice, { job_id: A }, MANAGER));
    expect(env.tables["invoices"]).toEqual([]);
  });
  it("the close-out's own writes: its notes, its time, its crew", async () => {
    setup();
    await refused(() => call(saveCloseout, { id: A, closing_notes: "Patched" }, TECH));
    await refused(() =>
      call(
        saveTimeEntry,
        { service_job_id: A, kind: "labor", hours: 1, helper_count: 0, on_date: DAY },
        TECH,
      ),
    );
    await refused(() => call(setJobCrew, { id: A, others: [] }, TECH));
  });
  it("a clock already running there can still be stopped: nobody is left with one he cannot stop", async () => {
    setup({ deleted_at: null });
    await call(setFieldStatus, { id: A, to: "on_site", day: DAY }, TECH);
    // Deleted around the app, under his running clock.
    jobRow(A)["deleted_at"] = DELETED_AT;
    vi.setSystemTime(new Date(T0.getTime() + 30 * 60_000));
    await call(setFieldStatus, { id: A, to: "leave", day: DAY }, TECH);
    expect(env.tables["service_tech_clock"]).toEqual([]);
    expect(env.tables["service_time_entries"]![0]).toMatchObject({ kind: "labor", hours: 0.5 });
  });
  it("a live ticket is untouched by all this", async () => {
    setup();
    await call(setFieldStatus, { id: B, to: "en_route", day: DAY }, TECH);
    expect(jobRow(B)["field_status"]).toBe("en_route");
    await call(saveServiceJob, form({ id: B }), MANAGER);
    expect(jobRow(B)["description"]).toBe("Leak over the back office");
  });
  it("restored, it is an ordinary ticket again", async () => {
    setup();
    await call(restoreServiceJob, { id: A }, MANAGER);
    expect(jobRow(A)["deleted_at"]).toBeNull();
    await call(saveServiceJob, form(), MANAGER);
    expect(jobRow(A)["description"]).toBe("Leak over the back office");
  });
});

describe("the screens", () => {
  const page = flat(read("src/components/service-page.tsx"));
  const workflow = flat(read("src/components/service/closeout.tsx"));
  const banner = flat(read("src/components/service/deleted-ticket-banner.tsx"));
  it("the office's ticket page leads with the banner and is read-only under it", () => {
    expect(page).toContain("const deleted = isDeletedTicket(job);");
    expect(page).toContain(
      "!deleted && (!job || officeOrAdmin || (job.technician_id === profile?.id && !officeStage));",
    );
    const top = page.indexOf("{job && deleted && <DeletedTicketBanner job={job} />}");
    expect(top).toBeGreaterThan(-1);
    // The first thing on the page: the Back link and the title come right after it.
    expect(page.slice(top)).toMatch(
      /^\{job && deleted && <DeletedTicketBanner job=\{job\} \/>\} <div className="space-y-2"> <BackToList fieldPage=\{fieldPage\} \/>/,
    );
    expect(top).toBeLessThan(page.indexOf('<Wrench className="h-6 w-6 shrink-0" />'));
    // The "assigned to someone else" lock line is a live ticket's.
    expect(page).toContain("{ro && !deleted && (");
    // No Delete on a ticket that is already deleted.
    expect(page).toContain("onDelete={manager && !deleted ? () => setConfirmDelete(true) : null}");
  });
  it("the workflow leads with the banner and shows no form", () => {
    expect(workflow).toContain("const deleted = isDeletedTicket(job);");
    expect(workflow).toContain(
      "const canEdit = !deleted && (!isTech || job.technician_id === profile?.id) && !officeStage;",
    );
    const screen = workflow.slice(workflow.indexOf("export function CloseoutScreen("));
    const top = screen.indexOf("{deleted && <DeletedTicketBanner job={job} />}");
    expect(top).toBeGreaterThan(-1);
    expect(top).toBeLessThan(screen.indexOf('<Link to="/service/today">'));
    expect(screen).toContain("{deleted ? null : canEdit ? (");
  });
  it("the banner: the day and who, the trade bid's look, Restore for a manager or an admin", () => {
    expect(banner).toContain("const line = deletedTicketLine(job);");
    expect(banner).toContain("{deletedTicketNote(mayRestore)}");
    expect(banner).toContain('<div role="status" className={NOTE} data-deleted-ticket>');
    // The same amber note as "This bid was deleted" on the trade bid.
    const trade = read("src/components/trade/trade-bid-screen.tsx");
    const look =
      "rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200";
    expect(trade).toContain(look);
    expect(banner).toContain(look);
    // The people who may restore today, and the function Recently deleted uses.
    expect(banner).toContain("const mayRestore = managesTickets(profile);");
    expect(banner).toContain("const restoreFn = useServerFn(restoreServiceJob);");
    expect(banner).toContain("{mayRestore && (");
    expect(banner).toContain("data-restore-ticket");
    expect(page).toContain("const restoreFn = useServerFn(restoreServiceJob);");
    expect(flat(read("src/lib/service.functions.ts"))).toContain(
      'if (!managesTickets(p)) throw new Error("Ask a manager to restore a ticket");',
    );
  });
  it("no invoice card on a deleted ticket", () => {
    expect(flat(read("src/components/service/invoice-block.tsx"))).toContain(
      "if (isDeletedTicket(job)) return null;",
    );
  });
  it("the page's own read still opens a deleted ticket: an old link must land on the banner", () => {
    const fn = flat(read("src/lib/service-field.functions.ts"));
    const bundle = fn.slice(fn.indexOf("export const getTicketBundle"));
    expect(bundle).toContain(
      'sb.from("service_jobs").select("*").eq("id", data.id).maybeSingle(),',
    );
  });
});
