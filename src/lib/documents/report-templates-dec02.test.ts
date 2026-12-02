/**
 * The two templates the ticket's one-tap report buttons use (owner, Dec 2, 2026, of the audit's
 * dead ends: "14 go").
 *
 * Before: "Inspection report" or "Care plan report" could be deleted on Setup › Documents, and
 * the button on every ticket then failed with "There is no … template (Setup › Documents)",
 * which said nothing to do. Renamed, the site seeded the shipped one again and the button
 * silently used that instead of the office's edited copy.
 *
 * Three parts: the rule and its words (report-templates.ts), the real server functions against
 * the in-memory stand-in (src/test/fake-supabase.ts), and a reading of the screens.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import { deleteDocumentTemplate, saveDocumentTemplate } from "@/lib/documents.functions";
import { fakeSupabase } from "@/test/fake-supabase";

import { NO_CARE_PLAN_TEMPLATE } from "./care-plan-report";
import {
  CARE_PLAN_REPORT_TEMPLATE,
  defaultTemplates,
  INSPECTION_REPORT_TEMPLATE,
  missingDefaultTemplates,
} from "./defaults";
import { NO_INSPECTION_TEMPLATE } from "./inspection-report";
import {
  noReportTemplate,
  reportButtonOf,
  reportTemplateNote,
  templateDeleteRefusal,
  templateRenameRefusal,
} from "./report-templates";

type Row = Record<string, unknown>;
const flat = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INSPECTION = "11111111-1111-4111-8111-111111111111";
const CARE = "22222222-2222-4222-8222-222222222222";
const LETTER = "33333333-3333-4333-8333-333333333333";
const BID_NAMESAKE = "44444444-4444-4444-8444-444444444444";

const shipped = defaultTemplates().find((t) => t.name === INSPECTION_REPORT_TEMPLATE)!;
const template = (over: Row): Row => ({
  kind: "ticket",
  description: "",
  pages: shipped.pages,
  options: shipped.options,
  is_default: false,
  deleted_at: null,
  ...over,
});

let env: ReturnType<typeof fakeSupabase>;
beforeEach(() => {
  env = fakeSupabase({
    profiles: [{ id: ME, role: "manager", access: [], technician: false, full_name: "Mo Manager" }],
    document_templates: [
      template({ id: INSPECTION, name: "Inspection report" }),
      template({ id: CARE, name: "Care plan report" }),
      template({ id: LETTER, name: "Repair letter" }),
      template({ id: BID_NAMESAKE, kind: "bid", name: "Inspection report" }),
    ],
  });
});
const call = <T = unknown>(fn: unknown, data: Row) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId: ME },
  });
const row = (id: string) => env.tables["document_templates"]!.find((r) => r["id"] === id)!;
const saveAs = (id: string, name: string, over: Row = {}) =>
  call<Row>(saveDocumentTemplate, {
    id,
    kind: "ticket",
    name,
    pages: shipped.pages,
    options: shipped.options,
    ...over,
  });

const DELETE_INSPECTION =
  "The Inspection report button on every ticket uses this template, so it cannot be deleted. Change its pages instead.";
const RENAME_CARE =
  "The Care plan report button on every ticket finds this template by its name, so it cannot be renamed. Change its pages instead.";

describe("the rule (report-templates.ts)", () => {
  it("knows the two templates the way the buttons find them: a ticket template, by name", () => {
    expect(INSPECTION_REPORT_TEMPLATE).toBe("Inspection report");
    expect(CARE_PLAN_REPORT_TEMPLATE).toBe("Care plan report");
    expect(reportButtonOf({ kind: "ticket", name: "Inspection report" })).toBe("Inspection report");
    expect(reportButtonOf({ kind: "ticket", name: "  care PLAN report " })).toBe(
      "Care plan report",
    );
    // A bid template of the same name is not the button's: the buttons look at ticket templates.
    expect(reportButtonOf({ kind: "bid", name: "Inspection report" })).toBeNull();
    expect(reportButtonOf({ kind: "ticket", name: "Inspection report (copy)" })).toBeNull();
    expect(reportButtonOf({ kind: "ticket", name: "Repair letter" })).toBeNull();
  });
  it("refuses the delete with one sentence: why, and what to do instead", () => {
    expect(templateDeleteRefusal({ kind: "ticket", name: "Inspection report" })).toBe(
      DELETE_INSPECTION,
    );
    expect(templateDeleteRefusal({ kind: "ticket", name: "Care plan report" })).toBe(
      "The Care plan report button on every ticket uses this template, so it cannot be deleted. Change its pages instead.",
    );
    expect(templateDeleteRefusal({ kind: "ticket", name: "Repair letter" })).toBeNull();
    expect(templateDeleteRefusal({ kind: "bid", name: "Inspection report" })).toBeNull();
  });
  it("refuses a rename of one of them, and nothing else", () => {
    const care = { kind: "ticket", name: "Care plan report" };
    expect(templateRenameRefusal(care, "Plan report")).toBe(RENAME_CARE);
    expect(templateRenameRefusal(care, "")).toBe(RENAME_CARE);
    // The same name, or a change the button does not notice, is not a rename.
    expect(templateRenameRefusal(care, "Care plan report")).toBeNull();
    expect(templateRenameRefusal(care, " care plan REPORT ")).toBeNull();
    expect(templateRenameRefusal({ kind: "ticket", name: "Repair letter" }, "Letter")).toBeNull();
  });
  it("the editor's line, and no arrows or dashes in any of the words", () => {
    expect(reportTemplateNote({ kind: "ticket", name: "Inspection report" })).toBe(
      "The Inspection report button on every ticket uses this template. Its name cannot be changed and it cannot be deleted.",
    );
    expect(reportTemplateNote({ kind: "ticket", name: "Repair letter" })).toBeNull();
    for (const s of [DELETE_INSPECTION, RENAME_CARE, NO_INSPECTION_TEMPLATE])
      expect(s).not.toMatch(/[—→]/);
  });
  it("a database where one is already gone: the button says what to do", () => {
    expect(NO_INSPECTION_TEMPLATE).toBe(noReportTemplate("Inspection report"));
    expect(NO_CARE_PLAN_TEMPLATE).toBe(noReportTemplate("Care plan report"));
    expect(NO_INSPECTION_TEMPLATE).toBe(
      'There is no "Inspection report" template: it was deleted. On Setup › Documents, pick Ticket document, press New template and name it "Inspection report". This button uses it from then on.',
    );
    // Why the words are needed: a shipped template the office removed is never seeded again.
    const gone = missingDefaultTemplates([
      { kind: "ticket", name: "Inspection report", deleted_at: "2026-11-01T12:00:00Z" },
    ]);
    expect(gone.some((t) => t.name === "Inspection report")).toBe(false);
    // And why a rename is refused: with no row of that name the shipped one comes back.
    const renamed = missingDefaultTemplates([
      { kind: "ticket", name: "Our inspection report", deleted_at: null },
    ]);
    expect(renamed.some((t) => t.name === "Inspection report")).toBe(true);
  });
});

describe("the server refuses too", () => {
  it("deleteDocumentTemplate: the two are kept, with the sentence; another template goes", async () => {
    await expect(call(deleteDocumentTemplate, { id: INSPECTION })).rejects.toThrow(
      DELETE_INSPECTION,
    );
    await expect(call(deleteDocumentTemplate, { id: CARE })).rejects.toThrow("cannot be deleted");
    expect(row(INSPECTION)["deleted_at"]).toBeNull();
    expect(row(CARE)["deleted_at"]).toBeNull();
    expect(env.writes).toEqual([]);
    await expect(call(deleteDocumentTemplate, { id: LETTER })).resolves.toEqual({ ok: true });
    expect(row(LETTER)["deleted_at"]).toBeTruthy();
    // A bid template that only shares the name is not the button's.
    await expect(call(deleteDocumentTemplate, { id: BID_NAMESAKE })).resolves.toEqual({ ok: true });
  });
  it("saveDocumentTemplate: a rename of one of the two is refused; its pages still save", async () => {
    await expect(saveAs(CARE, "Plan report")).rejects.toThrow(RENAME_CARE);
    expect(row(CARE)["name"]).toBe("Care plan report");
    expect(env.writes).toEqual([]);
    const saved = await saveAs(CARE, "Care plan report", { description: "Ours" });
    expect(saved["description"]).toBe("Ours");
    expect(row(CARE)["description"]).toBe("Ours");
    // Any other template is renamed as before.
    await expect(saveAs(LETTER, "Leak letter")).resolves.toMatchObject({ name: "Leak letter" });
  });
});

describe("the screens", () => {
  it("Setup › Documents: the press on Delete says the sentence and opens no question", () => {
    const admin = flat("src/routes/admin.documents.tsx");
    expect(admin).toContain("const refused = templateDeleteRefusal(t);");
    expect(admin).toContain(
      "if (refused) toast.error(refused, { duration: 10_000 }); else setConfirmDelete(t);",
    );
    expect(admin).toContain('data-action="delete-template"');
  });
  it("the template's editor: the line under the description, and Save asks the same rule first", () => {
    const editor = flat("src/components/documents/editor-screen.tsx");
    expect(editor).toContain("const reportNote = template ? reportTemplateNote(template) : null;");
    expect(editor).toContain('data-note="report-template"');
    expect(editor).toContain(
      "const renamed = template ? templateRenameRefusal(template, state.title) : null; if (renamed) throw new Error(renamed);",
    );
  });
  it("both buttons still throw their own message when the template is not found", () => {
    expect(flat("src/components/documents/inspection-report-button.tsx")).toContain(
      "if (!t) throw new Error(NO_INSPECTION_TEMPLATE);",
    );
    expect(flat("src/components/documents/care-plan-report-button.tsx")).toContain(
      "if (!t) throw new Error(NO_CARE_PLAN_TEMPLATE);",
    );
  });
});
