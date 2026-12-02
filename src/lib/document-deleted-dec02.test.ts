/**
 * A deleted document can be brought back (owner, Dec 2, 2026, of the audit's dead ends: "9. go").
 *
 * Before: the delete question said the document "goes to the bin" and a refused save said
 * "Restore it from the Documents list", but no screen had a bin or a Restore, and nothing
 * called restoreDocument.
 *
 * Three parts: the rule and its words (lib/document-deleted.ts), the real server functions
 * against the in-memory stand-in (src/test/fake-supabase.ts), and a reading of the screens.
 *
 * Every name below is made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import {
  canRestoreDocument,
  deletedOnLine,
  deletedToList,
  DOCUMENT_DELETED_BANNER,
  isDocumentDeletedMessage,
  RECENTLY_DELETED,
  recentlyDeletedLabel,
  RESTORE_WHERE,
} from "@/lib/document-deleted";
import { deleteLine, UPLOAD_NOT_RESTORED } from "@/lib/document-upload";
import { listDeletedDocuments, restoreDocument } from "@/lib/documents.functions";
import { documentDeletedMessage } from "@/lib/documents/server-pure";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (p: string) => read(p).replace(/\s+/g, " ");

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BID = "22222222-2222-4222-8222-222222222222";
const TICKET = "33333333-3333-4333-8333-333333333333";
const LIVE = "44444444-4444-4444-8444-444444444441";
const GONE = "44444444-4444-4444-8444-444444444442";
const GONE_OLDER = "44444444-4444-4444-8444-444444444443";
const GONE_UPLOAD = "44444444-4444-4444-8444-444444444444";
const OTHER = "44444444-4444-4444-8444-444444444445";

const doc = (over: Row): Row => ({
  kind: "bid",
  bid_id: BID,
  service_job_id: null,
  title: "Proposal",
  version: 2,
  source: "made",
  deleted_at: null,
  updated_by_name: null,
  ...over,
});

let env: ReturnType<typeof fakeSupabase>;
beforeEach(() => {
  env = fakeSupabase({
    profiles: [
      { id: ME, role: "user", access: ["estimate"], technician: false, full_name: "Dana Desk" },
    ],
    documents: [
      doc({ id: LIVE, title: "Proposal" }),
      doc({ id: GONE, title: "Cover letter", deleted_at: "2026-12-02T15:00:00Z" }),
      doc({ id: GONE_OLDER, title: "First try", deleted_at: "2026-11-30T15:00:00Z" }),
      doc({
        id: GONE_UPLOAD,
        title: "Signed agreement.pdf",
        source: "upload",
        deleted_at: "2026-12-02T16:00:00Z",
      }),
      doc({
        id: OTHER,
        kind: "ticket",
        bid_id: null,
        service_job_id: TICKET,
        title: "Repair letter",
        deleted_at: "2026-12-01T15:00:00Z",
      }),
    ],
  });
});
const call = <T = unknown>(fn: unknown, data: Row) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId: ME },
  });
const row = (id: string) => env.tables["documents"]!.find((r) => r["id"] === id)!;

describe("the rule (document-deleted.ts)", () => {
  it("lists deleted made documents, newest first, never an uploaded PDF and never a live one", () => {
    expect(
      deletedToList([
        { id: "a", title: "Old", deleted_at: "2026-11-30T15:00:00Z" },
        { id: "b", title: "Live", deleted_at: null },
        { id: "c", title: "New", deleted_at: "2026-12-02T15:00:00Z" },
        {
          id: "d",
          title: "Scan.pdf",
          deleted_at: "2026-12-02T16:00:00Z",
          source: "upload",
        } as never,
      ]),
    ).toEqual([
      { id: "c", title: "New", deleted_at: "2026-12-02T15:00:00Z" },
      { id: "a", title: "Old", deleted_at: "2026-11-30T15:00:00Z" },
    ]);
  });
  it("its words", () => {
    expect(RECENTLY_DELETED).toBe("Recently deleted");
    expect(recentlyDeletedLabel(2)).toBe("Recently deleted (2)");
    // 3:00 PM UTC on Dec 2 is the morning of Dec 2 at the office.
    expect(deletedOnLine("2026-12-02T15:00:00Z")).toBe("Deleted Dec 2");
    // 2:00 AM UTC on Dec 3 is still the evening of Dec 2 at the office.
    expect(deletedOnLine("2026-12-03T02:00:00Z")).toBe("Deleted Dec 2");
    expect(deletedOnLine("not a day")).toBe("Deleted");
    expect(DOCUMENT_DELETED_BANNER).toMatch(/^This document was deleted\./);
  });
  it("an uploaded PDF has no way back; a made document has", () => {
    expect(canRestoreDocument({ uploaded: true })).toBe(false);
    expect(canRestoreDocument({ uploaded: false })).toBe(true);
    expect(canRestoreDocument({})).toBe(true);
  });
});

describe("the two sentences name what now exists", () => {
  it("the delete question: Recently deleted, not a bin", () => {
    const line = deleteLine("Proposal", false);
    expect(line).not.toContain("bin");
    expect(line).toContain(`It can be restored from ${RESTORE_WHERE}.`);
    expect(line).toBe(
      '"Proposal" is deleted. It can be restored from Recently deleted in the Documents list of its ticket or bid. A share link it had stops working until then.',
    );
    // An uploaded PDF's sentence is as it was: it cannot be restored.
    expect(deleteLine("Scan.pdf", true)).toBe(
      '"Scan.pdf" is removed, and its file with it. A share link it had stops working.',
    );
  });
  it("a save into a deleted document: where Restore is, and the banner knows the sentence", () => {
    const now = new Date("2026-12-02T18:00:00Z");
    const said = documentDeletedMessage("2026-12-02T15:07:00Z", now);
    expect(said).toBe(
      "Not saved: this document was deleted at 10:07 AM. Restore it from Recently deleted in the Documents list of its ticket or bid, then save again. Your changes are still here.",
    );
    expect(said).not.toMatch(/[—→]/);
    expect(isDocumentDeletedMessage(said)).toBe(true);
    expect(isDocumentDeletedMessage("Not saved: someone saved this document at 10:07 AM")).toBe(
      false,
    );
    expect(isDocumentDeletedMessage(null)).toBe(false);
  });
});

describe("the server", () => {
  it("listDeletedDocuments: one bid's deleted made documents, newest first", async () => {
    await expect(call(listDeletedDocuments, { bidId: BID })).resolves.toEqual([
      { id: GONE, title: "Cover letter", deleted_at: "2026-12-02T15:00:00Z" },
      { id: GONE_OLDER, title: "First try", deleted_at: "2026-11-30T15:00:00Z" },
    ]);
    await expect(call(listDeletedDocuments, { serviceJobId: TICKET })).resolves.toEqual([
      { id: OTHER, title: "Repair letter", deleted_at: "2026-12-01T15:00:00Z" },
    ]);
    expect(env.writes).toEqual([]);
  });
  it("it is asked for one ticket or one bid, never for neither or both", () => {
    const fn = flat("src/lib/documents.functions.ts");
    const body = fn.slice(
      fn.indexOf("export const listDeletedDocuments = createServerFn"),
      fn.indexOf("export const restoreDocument = createServerFn"),
    );
    expect(body).toContain('.refine((v) => !v.bidId !== !v.serviceJobId, "One ticket or one bid")');
    expect(body).toContain('.not("deleted_at", "is", null)');
    expect(body).toContain("return deletedToList(rows ?? []);");
    expect(body).toContain("sourceColumnMissing(error)");
  });
  it("restoreDocument brings a made document back and still refuses an uploaded PDF", async () => {
    await expect(call(restoreDocument, { id: GONE })).resolves.toEqual({ ok: true });
    expect(row(GONE)["deleted_at"]).toBeNull();
    await expect(call(listDeletedDocuments, { bidId: BID })).resolves.toEqual([
      { id: GONE_OLDER, title: "First try", deleted_at: "2026-11-30T15:00:00Z" },
    ]);
    await expect(call(restoreDocument, { id: GONE_UPLOAD })).rejects.toThrow(UPLOAD_NOT_RESTORED);
    expect(row(GONE_UPLOAD)["deleted_at"]).toBe("2026-12-02T16:00:00Z");
  });
});

describe("the screens", () => {
  it("the Document deleted toast carries Undo, which restores; not for an uploaded PDF", () => {
    const actions = flat("src/components/documents/document-actions.tsx");
    expect(actions).toContain("DOCUMENT_DELETED_TOAST, canRestoreDocument(target) ? {");
    expect(actions).toContain("label: UNDO,");
    expect(actions).toContain("restoreFn({ data: { id: target.id } })");
    expect(actions).toContain("toast.success(DOCUMENT_RESTORED_TOAST);");
    expect(actions).toContain("toast.error(`The document was not restored: ${errText(e)}`)");
  });
  it("the Documents list of one ticket or one bid ends with the fold, drawn only when there is one", () => {
    const panel = flat("src/components/documents/documents-panel.tsx");
    expect(panel).toContain(
      "{oneRecord ? ( <RecentlyDeletedDocuments bidId={props.bidId} serviceJobId={props.serviceJobId} /> ) : null}",
    );
    const fold = flat("src/components/documents/recently-deleted-documents.tsx");
    expect(fold).toContain("if (rows.length === 0) return null;");
    expect(fold).toContain("const [open, setOpen] = useState(false);");
    expect(fold).toContain('data-section="documents-deleted"');
    expect(fold).toContain("{recentlyDeletedLabel(rows.length)}");
    expect(fold).toContain("{deletedOnLine(d.deleted_at)}");
    expect(fold).toContain('data-action="restore-document"');
    expect(fold).toContain("restore.mutate(d.id)");
    // Read under the list's own key, so the list's refresh after a delete reads it too.
    expect(fold).toContain('const key = [...documentsKey(props), "deleted"] as const;');
  });
  it("the editor on a deleted document shows the banner with Restore, at open and after a refused save", () => {
    const editor = flat("src/components/documents/editor-screen.tsx");
    expect(editor).toContain("const [deleted, setDeleted] = useState(!!doc.deleted_at);");
    expect(editor).toContain("if (isDocumentDeletedMessage(msg)) setDeleted(true);");
    expect(editor).toContain('data-banner="document-deleted"');
    expect(editor).toContain("{DOCUMENT_DELETED_BANNER}");
    expect(editor).toContain("restoreFn({ data: { id: doc.id } })");
    expect(editor).toContain("{props.banner}");
    // Restoring keeps what was typed: it does not read the document again.
    const restore = editor.slice(
      editor.indexOf("const restore = useMutation({"),
      editor.indexOf("const saveFn = useServerFn(saveDocument);"),
    );
    expect(restore).toContain("setDeleted(false);");
    expect(restore).not.toContain("reload(");
  });
});
