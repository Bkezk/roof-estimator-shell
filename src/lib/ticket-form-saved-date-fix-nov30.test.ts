/**
 * The ticket's own form shows what was saved (the audit of Nov 30, 2026, fault 8).
 *
 * A ticket due Dec 1 is on the board on Dec 3 with a technician, so Dec 1 is kept. On the
 * ticket's form Technician is set to Unassigned and Save is pressed. The server gives the date
 * back: the ticket is due Dec 1 again. But the form set its boxes once, when the ticket was
 * opened, and after a save only remembered what it had sent: the Date box still showed Dec 3
 * and the line said "Ticket #6090 saved". Change anything else and Save: the form sent Dec 3
 * again and the server wrote it, with nothing kept any more to give back.
 *
 * Now, after a save, the form's technician and date are the saved ticket's, before the form
 * notes what is saved, and when the date is not the one the form sent the line says where it
 * went: "Ticket #6090 saved. Unassigned, so its date is back to Tue, Dec 1."
 *
 *  words   lib/board-phone.ts savedWords (the board's own "back to …": backWords)
 *  screen  components/service-page.tsx, the save's onSuccess
 *
 * The words and the screen's wiring fail on the code before this fix. The server steps are
 * marked "as before": the server was right, the form was not.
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
import { moveSummary, moveWords, savedWords } from "@/lib/board-phone";
import { saveServiceJob } from "@/lib/service.functions";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const flat = (s: string) => s.replace(/\s+/g, " ");

const TECH = "7e7e7e7e-7e7e-47e7-87e7-7e7e7e7e7e7e";
const OFFICE = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const ACC = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const SITE = "51515151-5151-4515-8515-515151515151";
const JOB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const DUE = "2026-12-01"; // Tuesday
const THU = "2026-12-03";

// ---------------------------------------------------------------------------------------------
describe("what the form says once a save is back (lib/board-phone.ts savedWords)", () => {
  const sentOff = { technician_id: null, scheduled_date: THU };
  it("the date it sent is the date saved: the line is as it always was", () => {
    expect(savedWords(6090, sentOff, { technician_id: null, scheduled_date: THU })).toBe(
      "Ticket #6090 saved",
    );
    expect(
      savedWords(
        6090,
        { technician_id: TECH, scheduled_date: THU },
        { technician_id: TECH, scheduled_date: THU },
      ),
    ).toBe("Ticket #6090 saved");
  });
  it("the technician was taken off and the ticket got its earlier date back: it says so", () => {
    expect(savedWords(6090, sentOff, { technician_id: null, scheduled_date: DUE })).toBe(
      "Ticket #6090 saved. Unassigned, so its date is back to Tue, Dec 1.",
    );
  });
  it("a ticket that had no date before it was put on the board: it says that", () => {
    expect(savedWords(6090, sentOff, { technician_id: null, scheduled_date: null })).toBe(
      "Ticket #6090 saved. Unassigned, so it is back to no date.",
    );
  });
  it("the same 'back to …' the board says before and after a take-off", () => {
    const onBoard = {
      stage: "scheduled",
      technician_id: TECH,
      scheduled_date: THU,
      date_before_board: DUE,
    };
    expect(moveWords(onBoard, sentOff, null, "Tess Tech")?.sub).toBe(
      "Unassigned, back to Tue, Dec 1",
    );
    expect(moveSummary(6090, null, sentOff, DUE)).toBe(
      "Ticket #6090 is unassigned, back to Tue, Dec 1.",
    );
  });
  it("any other date the save did not send is still said, never passed over", () => {
    expect(
      savedWords(
        6090,
        { technician_id: TECH, scheduled_date: THU },
        { technician_id: TECH, scheduled_date: DUE },
      ),
    ).toBe("Ticket #6090 saved. Its date is Tue, Dec 1.");
  });
});

describe("the screen: after a save the form's technician and date are the saved ticket's", () => {
  const src = readFileSync("src/components/service-page.tsx", "utf8");
  const page = flat(src);
  const onSuccess = page.slice(
    page.indexOf(
      'onSuccess: (row) => { void qc.invalidateQueries({ queryKey: ["service-jobs"] });',
    ),
    page.indexOf("onError: (e) => toast.error(`Could not save the ticket: ${errText(e)}`),"),
  );
  it("the saved ticket's two fields go into the form", () => {
    expect(onSuccess).toContain(
      'const stored = { technician_id: row.technician_id ?? "", scheduled_date: row.scheduled_date ?? "", };',
    );
    expect(onSuccess).toContain("setDraft((d) => ({ ...d, ...stored }));");
  });
  it("and what the form notes as saved is that, not what it sent, so the form is not left 'unsaved'", () => {
    expect(onSuccess).toContain("setSavedKey(draftKey({ ...draft, ...stored }));");
    expect(onSuccess).not.toContain("setSavedKey(draftKey(draft));");
    // The form first, then the note of what is saved.
    expect(onSuccess.indexOf("setDraft((d) => ({ ...d, ...stored }));")).toBeLessThan(
      onSuccess.indexOf("setSavedKey(draftKey({ ...draft, ...stored }));"),
    );
  });
  it("the line names the date when it is not the one the form sent", () => {
    expect(onSuccess).toContain(
      "toast.success( savedWords( row.number, { technician_id: draft.technician_id || null, scheduled_date: draft.scheduled_date || null, }, row, ), );",
    );
    expect(onSuccess).not.toContain("toast.success(`Ticket #${row.number} saved`);");
    expect(src).toContain('import { savedWords } from "@/lib/board-phone";');
  });
  it("a new ticket's line is as it was", () => {
    expect(onSuccess).toContain("toast.success(`Ticket #${row.number} created`);");
  });
});

// ---------------------------------------------------------------------------------------------
// The steps of the fault, against the real server function.
const office = shapeForKind("office", false);
const techOnly = shapeForKind("technician", true);
let env: ReturnType<typeof fakeSupabase>;
beforeEach(() => {
  vi.clearAllMocks();
  env = fakeSupabase({
    profiles: [
      { id: OFFICE, ...office, full_name: "Olive Office", email: "olive@example.com" },
      { id: TECH, ...techOnly, full_name: "Tess Tech", email: "tess@example.com" },
    ],
    crm_accounts: [
      { id: ACC, name: "Pine Ridge Storage", phone: "606-555-0100", deleted_at: null },
    ],
    crm_sites: [{ id: SITE, account_id: ACC, name: "Unit block B", deleted_at: null }],
    service_jobs: [
      {
        id: JOB,
        number: 6090,
        account_id: ACC,
        site_id: SITE,
        customer_name: "Pine Ridge Storage",
        description: "Leak over unit 14",
        service_type: "repair",
        stage: "scheduled",
        technician_id: TECH,
        scheduled_date: THU,
        date_before_board: DUE,
        no_date_before_board: null,
        helper_count: 0,
        deleted_at: null,
        created_at: "2026-11-20T12:00:00Z",
        updated_at: "2026-11-20T12:00:00Z",
      },
    ],
    service_job_events: [],
    crm_followups: [],
    crm_settings: [{ id: 1, ticket_first_days: 1, ticket_every_days: 3 }],
  });
});
const form = (extra: Row) =>
  (saveServiceJob as unknown as (a: { data: Row; context: unknown }) => Promise<Row>)({
    data: {
      id: JOB,
      account_id: ACC,
      site_id: SITE,
      description: "Leak over unit 14",
      service_type: "repair",
      ...extra,
    },
    context: { supabase: env.db, userId: OFFICE },
  });
const stored = () => (env.tables["service_jobs"] ?? []).find((j) => j["id"] === JOB)!;

describe("the steps of the fault", () => {
  it("as before: Unassigned and Save gives the date back, and the form now says it", async () => {
    const sent = { technician_id: null, scheduled_date: THU };
    const row = await form(sent);
    expect(row).toMatchObject({ technician_id: null, scheduled_date: DUE });
    expect(savedWords(6090, sent, row as never)).toBe(
      "Ticket #6090 saved. Unassigned, so its date is back to Tue, Dec 1.",
    );
  });
  it("the next save sends the saved date, as the form now holds it: the ticket stays on Dec 1", async () => {
    const first = await form({ technician_id: null, scheduled_date: THU });
    // The form's boxes are the saved ticket's: this is what it sends with any other change.
    const row = await form({
      technician_id: first["technician_id"],
      scheduled_date: first["scheduled_date"],
      description: "Leak over units 14 and 15",
    });
    expect(row["scheduled_date"]).toBe(DUE);
    expect(stored()).toMatchObject({
      scheduled_date: DUE,
      description: "Leak over units 14 and 15",
    });
  });
  it("as before, and why it mattered: the date the form used to go on showing, sent again, was written", async () => {
    await form({ technician_id: null, scheduled_date: THU });
    await form({
      technician_id: null,
      scheduled_date: THU,
      description: "Leak over units 14 and 15",
    });
    expect(stored()["scheduled_date"]).toBe(THU);
    expect(stored()["date_before_board"]).toBeNull();
  });
});
