/**
 * A PDF uploaded to a ticket or a bid (owner, Dec 2, 2026: "can you add the ability to upload a
 * document when clicking the documents tab and just be able to upload a PDF so its associated
 * with the ticket/bid etc.").
 *
 * Four parts: the rule and its words (lib/document-upload.ts), the storing against a stand-in
 * database (lib/document-upload.server.ts), a reading of the source that fails when a Documents
 * list is drawn without the one shared control or when something would hand an uploaded PDF to
 * the editor, and the lookups that must not take an uploaded file for a made document.
 *
 * Nothing here exists in the code before: the rule file, the server file, the button and the
 * migration are new, no list knew the word "uploaded", and every result of the search box
 * opened the editor.
 *
 * Every name, number and id below is made up.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { DOCUMENTS_NEEDS } from "@/lib/access";
import {
  deleteLine,
  DOCUMENT_SOURCE_COLUMN,
  isPdfType,
  isUploadedDocument,
  PDF_MARKER,
  SOURCE_MADE,
  SOURCE_UPLOAD,
  sourceColumnMissing,
  startsLikePdf,
  UPLOAD_ACCEPT,
  UPLOAD_BASE64_MAX,
  UPLOAD_BUTTON,
  UPLOAD_EMPTY,
  UPLOAD_FILE_MISSING,
  UPLOAD_MAX_BYTES,
  UPLOAD_NAME_BLANK,
  UPLOAD_NAME_MAX,
  UPLOAD_NO_BID,
  UPLOAD_NO_TICKET,
  UPLOAD_NOT_EDITABLE,
  UPLOAD_NOT_PDF,
  UPLOAD_NOT_READY,
  UPLOAD_ONE_PARENT,
  UPLOAD_TOO_BIG,
  UPLOADED_SEARCH_TAG,
  UPLOADED_WORD,
  uploadedLine,
  uploadFailureLine,
  uploadName,
  uploadParent,
  uploadProblem,
  uploadStoragePath,
} from "@/lib/document-upload";
import {
  removeUploadedFile,
  storeUploadedPdf,
  uploadedPdfBytes,
} from "@/lib/document-upload.server";
import { hitRoute } from "@/lib/global-search";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
/** The source with its comments taken out, so a sentence in a comment proves nothing. */
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const bytesOf = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const PDF_HEAD = bytesOf("%PDF-1.7\n");
const pdf = (over: Partial<Parameters<typeof uploadProblem>[0]> = {}) => ({
  name: "Signed agreement.pdf",
  type: "application/pdf",
  size: 48_000,
  head: PDF_HEAD,
  ...over,
});

const DOC = "11111111-1111-4111-8111-111111111111";
const BID = "22222222-2222-4222-8222-222222222222";
const TICKET = "33333333-3333-4333-8333-333333333333";
const ACCOUNT = "44444444-4444-4444-8444-444444444444";
const PERSON = "55555555-5555-4555-8555-555555555555";

// ------------------------------------------------------------------------------- the rule

describe("what may be uploaded: a PDF, by its type and by its first bytes", () => {
  it("takes a PDF", () => {
    expect(uploadProblem(pdf())).toBeNull();
    expect(PDF_MARKER).toBe("%PDF-");
  });

  it("refuses a file whose type is not a PDF's, whatever its name says", () => {
    expect(uploadProblem(pdf({ type: "image/png" }))).toBe(UPLOAD_NOT_PDF);
    expect(uploadProblem(pdf({ type: "application/msword", name: "Letter.pdf" }))).toBe(
      UPLOAD_NOT_PDF,
    );
    expect(uploadProblem(pdf({ type: "text/html" }))).toBe(UPLOAD_NOT_PDF);
    expect(UPLOAD_NOT_PDF).toBe("Only a PDF can be uploaded here.");
  });

  it("refuses a renamed file: the type and the name say PDF, the first bytes do not", () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    expect(uploadProblem(pdf({ head: jpeg }))).toBe(UPLOAD_NOT_PDF);
    expect(uploadProblem(pdf({ head: bytesOf("PK\u0003\u0004 zip") }))).toBe(UPLOAD_NOT_PDF);
    // The marker must be the very start, and all of it.
    expect(uploadProblem(pdf({ head: bytesOf(" %PDF-1.7") }))).toBe(UPLOAD_NOT_PDF);
    expect(uploadProblem(pdf({ head: bytesOf("%PDF") }))).toBe(UPLOAD_NOT_PDF);
    expect(uploadProblem(pdf({ head: bytesOf("%pdf-1.7") }))).toBe(UPLOAD_NOT_PDF);
    expect(uploadProblem(pdf({ head: null }))).toBe(UPLOAD_NOT_PDF);
    expect(startsLikePdf(bytesOf("%PDF-"))).toBe(true);
    expect(startsLikePdf([0x25, 0x50, 0x44, 0x46, 0x2d])).toBe(true);
    expect(startsLikePdf(new Uint8Array(0))).toBe(false);
  });

  it("a device that gives no type is taken by the .pdf ending, and still by its bytes", () => {
    expect(isPdfType("", "Scan 12.PDF")).toBe(true);
    expect(isPdfType("", "Scan 12")).toBe(false);
    expect(isPdfType("", "Scan 12.pdf.exe")).toBe(false);
    expect(isPdfType("application/pdf", "no ending")).toBe(true);
    expect(isPdfType("Application/PDF; qs=1", "x")).toBe(true);
    expect(isPdfType("application/x-pdf", "x")).toBe(true);
    expect(isPdfType("image/jpeg", "photo.pdf")).toBe(false);
    expect(uploadProblem(pdf({ type: "", name: "Scan 12.pdf" }))).toBeNull();
    expect(uploadProblem(pdf({ type: "", name: "Scan 12.pdf", head: bytesOf("GIF89a") }))).toBe(
      UPLOAD_NOT_PDF,
    );
    expect(uploadProblem(pdf({ type: "", name: "Scan 12" }))).toBe(UPLOAD_NOT_PDF);
  });

  it("25 MB at most: the last byte under is taken, the first byte over is refused", () => {
    expect(UPLOAD_MAX_BYTES).toBe(25 * 1024 * 1024);
    expect(uploadProblem(pdf({ size: UPLOAD_MAX_BYTES - 1 }))).toBeNull();
    expect(uploadProblem(pdf({ size: UPLOAD_MAX_BYTES }))).toBeNull();
    expect(uploadProblem(pdf({ size: UPLOAD_MAX_BYTES + 1 }))).toBe(UPLOAD_TOO_BIG);
    expect(UPLOAD_TOO_BIG).toBe("This PDF is over 25 MB. Make it smaller and try again.");
    // What the server's parser lets through is the same 25 MB as base64, and a little slack.
    expect(UPLOAD_BASE64_MAX).toBeGreaterThanOrEqual(Math.ceil((UPLOAD_MAX_BYTES * 4) / 3));
    expect(UPLOAD_BASE64_MAX).toBeLessThan(Math.ceil((UPLOAD_MAX_BYTES * 4) / 3) + 4096);
    // The bucket's own limit (the Oct 26 migration) is the same number.
    expect(read("supabase/migrations/20261026150000_documents.sql")).toContain(
      `'documents', false, ${UPLOAD_MAX_BYTES},`,
    );
  });

  it("refuses an empty file, in its own words", () => {
    expect(uploadProblem(pdf({ size: 0, head: new Uint8Array(0) }))).toBe(UPLOAD_EMPTY);
    expect(uploadProblem(pdf({ size: Number.NaN }))).toBe(UPLOAD_EMPTY);
    expect(uploadProblem(pdf({ size: -1 }))).toBe(UPLOAD_EMPTY);
  });

  it("the sentences have no dash, no arrow and no jargon", () => {
    for (const s of [
      UPLOAD_NOT_PDF,
      UPLOAD_TOO_BIG,
      UPLOAD_EMPTY,
      UPLOAD_ONE_PARENT,
      UPLOAD_NO_BID,
      UPLOAD_NO_TICKET,
      UPLOAD_NOT_READY,
      UPLOAD_NOT_EDITABLE,
      UPLOAD_FILE_MISSING,
      deleteLine("Roof plan", true),
      UPLOAD_BUTTON,
    ]) {
      expect(s, s).not.toMatch(/[—–→]|->|null|undefined|column|bucket|row\b/i);
      expect(s.trim(), s).toBe(s);
    }
    expect(UPLOAD_BUTTON).toBe("Upload a PDF");
    expect(UPLOADED_WORD).toBe("Uploaded");
  });
});

describe("the document's name comes from the file's name, and is never a path", () => {
  it("takes the .pdf ending off, trims and tidies", () => {
    expect(uploadName("Signed agreement.pdf")).toBe("Signed agreement");
    expect(uploadName("  Signed   agreement .PDF  ")).toBe("Signed agreement");
    expect(uploadName("report.final.pdf")).toBe("report.final");
    expect(uploadName("scan.pdf.pdf")).toBe("scan");
    expect(uploadName("No ending")).toBe("No ending");
    expect(uploadName("Warranty 20 yr (copy 2).pdf")).toBe("Warranty 20 yr (copy 2)");
  });

  it("is never blank", () => {
    for (const blank of ["", "   ", ".pdf", " .PDF ", "...", null, undefined, "folder/"])
      expect(uploadName(blank)).toBe(UPLOAD_NAME_BLANK);
  });

  it("is cut to a sensible length", () => {
    const long = `${"Roof ".repeat(80)}.pdf`;
    expect(uploadName(long).length).toBeLessThanOrEqual(UPLOAD_NAME_MAX);
    expect(UPLOAD_NAME_MAX).toBeLessThanOrEqual(200);
    expect(uploadName(long).endsWith(" ")).toBe(false);
  });

  it("keeps only what follows the last slash, and no control characters", () => {
    expect(uploadName("C:\\Users\\dana\\Desktop\\Lien waiver.pdf")).toBe("Lien waiver");
    expect(uploadName("/var/mobile/Containers/Inbox/Lien waiver.pdf")).toBe("Lien waiver");
    expect(uploadName("../../library/secret.pdf")).toBe("secret");
    expect(uploadName("..\\..\\docs\\other\\v1.pdf")).toBe("v1");
    const ch = (code: number) => String.fromCharCode(code);
    expect(uploadName(`Lien${ch(0)} wai${ch(10)}ver${ch(9)}.pdf`)).toBe("Lien wai ver");
    // A mark that turns the text around (so "fdp.exe" would read as "exe.pdf") is taken out.
    expect(uploadName(`${ch(0x202e)}fdp.exe`)).toBe("fdp.exe");
    for (const name of ["../../x.pdf", "a/b\\c.pdf", "..%2F..%2Fx.pdf", `${ch(0)}/etc/passwd`]) {
      const kept = uploadName(name);
      expect(kept).not.toMatch(/[\\/]/);
      expect([...kept].every((c) => c.charCodeAt(0) >= 0x20)).toBe(true);
    }
  });

  it("the stored path is made from the document's id alone: a name can never become one", () => {
    expect(uploadStoragePath(DOC)).toBe(`docs/${DOC}/upload.pdf`);
    expect(uploadStoragePath(DOC.toUpperCase())).toBe(`docs/${DOC}/upload.pdf`);
    for (const notAnId of [
      "Signed agreement.pdf",
      "../../library/x",
      `${DOC}/../../library/x`,
      `../${DOC}`,
      `${DOC}\n`,
      "",
      "template-1",
    ])
      expect(() => uploadStoragePath(notAnId), notAnId).toThrow();
    // It takes one thing, an id: there is no way to hand it a file's name.
    expect(uploadStoragePath.length).toBe(1);
    // Beside a made document's own PDFs, so what removes a document's folder removes it too.
    expect(read("src/lib/documents/server-pure.ts")).toContain(
      "`docs/${documentId}/v${version}.pdf`",
    );
    expect(read("src/lib/bids.functions.ts")).toContain(
      "documentImageFolder({ documentId: d.id })",
    );
  });

  it("one ticket or one bid, never both and never neither", () => {
    expect(uploadParent({ bidId: BID })).toEqual({ kind: "bid", id: BID });
    expect(uploadParent({ serviceJobId: TICKET })).toEqual({ kind: "ticket", id: TICKET });
    expect(uploadParent({ bidId: BID, serviceJobId: TICKET })).toBeNull();
    expect(uploadParent({})).toBeNull();
    expect(uploadParent({ bidId: "", serviceJobId: null })).toBeNull();
  });
});

describe("telling an uploaded PDF from a made document", () => {
  it("reads the one column, and a row without it is a made document", () => {
    expect(DOCUMENT_SOURCE_COLUMN).toBe("source");
    expect(isUploadedDocument({ source: SOURCE_UPLOAD })).toBe(true);
    expect(isUploadedDocument({ source: SOURCE_MADE })).toBe(false);
    expect(isUploadedDocument({})).toBe(false);
    expect(isUploadedDocument({ source: null })).toBe(false);
    expect(isUploadedDocument(null)).toBe(false);
    expect(isUploadedDocument(undefined)).toBe(false);
    // Not by a file name, not by a missing template: only by the column.
    expect(isUploadedDocument({ pdf_path: `docs/${DOC}/upload.pdf`, template_id: null })).toBe(
      false,
    );
  });

  it("knows a database that does not have the column yet, and nothing else, by its error", () => {
    expect(
      sourceColumnMissing({ code: "42703", message: "column documents.source does not exist" }),
    ).toBe(true);
    expect(
      sourceColumnMissing({
        code: "PGRST204",
        message: "Could not find the 'source' column of 'documents' in the schema cache",
      }),
    ).toBe(true);
    expect(sourceColumnMissing({ message: "column documents.source does not exist" })).toBe(true);
    expect(
      sourceColumnMissing({ code: "42703", message: "column documents.titel does not exist" }),
    ).toBe(false);
    expect(
      sourceColumnMissing({ code: "42501", message: "permission denied for table documents" }),
    ).toBe(false);
    expect(sourceColumnMissing(null)).toBe(false);
  });

  it("the list's line says Uploaded, when and by whom", () => {
    expect(uploadedLine({ uploaded_at: "2026-12-02T15:19:00Z", uploaded_by: "Dana Example" })).toBe(
      "Uploaded · Dec 2, 10:19 AM by Dana Example",
    );
    expect(uploadedLine({ uploaded_at: "2026-12-02T15:19:00Z", uploaded_by: null })).toBe(
      "Uploaded · Dec 2, 10:19 AM",
    );
    expect(uploadedLine({ uploaded_at: null, uploaded_by: "  " })).toBe("Uploaded");
    expect(uploadedLine({ uploaded_at: "not a date" })).toBe("Uploaded");
  });

  // Dec 2, 2026, later: rewritten. "goes to the bin" named a bin no screen had (owner: "9. go");
  // the sentence names Recently deleted, which the Documents list now has (document-deleted.ts).
  it("deleting says the truth of each: a made document can be restored, an uploaded one goes with its file", () => {
    expect(deleteLine("Proposal", false)).toBe(
      '"Proposal" is deleted. It can be restored from Recently deleted in the Documents list of its ticket or bid. A share link it had stops working until then.',
    );
    expect(deleteLine("Lien waiver", true)).toBe(
      '"Lien waiver" is removed, and its file with it. A share link it had stops working.',
    );
  });

  it("a failure is said in the rule's own sentence, anything else as a failed upload", () => {
    expect(uploadFailureLine(UPLOAD_NOT_PDF)).toBe(UPLOAD_NOT_PDF);
    expect(uploadFailureLine(UPLOAD_TOO_BIG)).toBe(UPLOAD_TOO_BIG);
    expect(uploadFailureLine(UPLOAD_NOT_READY)).toBe(UPLOAD_NOT_READY);
    expect(uploadFailureLine("The PDF was not uploaded: the file was not stored (full)")).toBe(
      "The PDF was not uploaded: the file was not stored (full)",
    );
    expect(uploadFailureLine("Failed to fetch")).toBe("The PDF was not uploaded: Failed to fetch");
    expect(uploadFailureLine(DOCUMENTS_NEEDS)).toBe(`The PDF was not uploaded: ${DOCUMENTS_NEEDS}`);
    expect(uploadFailureLine("")).toBe("The PDF was not uploaded. Try again.");
  });
});

// ------------------------------------------------------------------- the server's storing

type Stand = {
  profile?: Record<string, unknown> | null;
  bid?: Record<string, unknown> | null;
  ticket?: Record<string, unknown> | null;
  uploadError?: string;
  insertError?: { code?: string; message: string };
  insertThrows?: boolean;
};

/** A stand-in database: it answers three reads and keeps what was stored and written. */
function standIn(over: Stand = {}) {
  const log: string[] = [];
  const files = new Map<string, { bytes: Uint8Array; contentType: string | undefined }>();
  const rows: Record<string, unknown>[] = [];
  const answers: Record<string, unknown> = {
    profiles:
      over.profile === undefined
        ? { role: "user", access: ["estimate"], technician: false, full_name: "Dana Example" }
        : over.profile,
    bids: over.bid === undefined ? { id: BID, account_id: ACCOUNT, deleted_at: null } : over.bid,
    service_jobs:
      over.ticket === undefined
        ? { id: TICKET, account_id: ACCOUNT, deleted_at: null }
        : over.ticket,
  };
  const supabase = {
    from(table: string) {
      if (table === "documents")
        return {
          insert(row: Record<string, unknown>) {
            log.push("row");
            if (over.insertThrows) return Promise.reject(new Error("socket hang up"));
            if (over.insertError) return Promise.resolve({ error: over.insertError });
            rows.push(row);
            return Promise.resolve({ error: null });
          },
        };
      return {
        select: () => ({
          eq: () => ({
            maybeSingle() {
              log.push(`read ${table}`);
              return Promise.resolve({ data: answers[table] ?? null, error: null });
            },
          }),
        }),
      };
    },
    storage: {
      from(bucket: string) {
        return {
          upload(path: string, bytes: Uint8Array, opts?: { contentType?: string }) {
            log.push(`file ${bucket}/${path}`);
            if (over.uploadError) return Promise.resolve({ error: { message: over.uploadError } });
            files.set(path, { bytes, contentType: opts?.contentType });
            return Promise.resolve({ error: null });
          },
          remove(paths: string[]) {
            log.push(`remove ${paths.join(",")}`);
            for (const p of paths) files.delete(p);
            return Promise.resolve({ error: null });
          },
          download(path: string) {
            const f = files.get(path);
            return Promise.resolve(
              f
                ? { data: new Blob([f.bytes as BlobPart]), error: null }
                : { data: null, error: { message: "Object not found" } },
            );
          },
        };
      },
    },
  };
  type Ctx = Parameters<typeof storeUploadedPdf>[0];
  const ctx = { supabase, userId: PERSON } as unknown as Ctx;
  return { ctx, log, files, rows, supabase };
}

const FILE = Uint8Array.from([...PDF_HEAD, ...bytesOf("%%EOF")]);
const upload = (over: Partial<Parameters<typeof storeUploadedPdf>[1]> = {}) => ({
  bidId: BID,
  fileName: "Signed agreement.pdf",
  fileType: "application/pdf",
  bytes: FILE,
  ...over,
});

describe("storing an uploaded PDF", () => {
  it("keeps the file under the new document's id and writes a row marked as uploaded, on the bid", async () => {
    const db = standIn();
    const made = await storeUploadedPdf(db.ctx, upload(), DOC);
    expect(made).toEqual({ id: DOC, title: "Signed agreement" });
    expect([...db.files.keys()]).toEqual([`docs/${DOC}/upload.pdf`]);
    expect(db.files.get(`docs/${DOC}/upload.pdf`)!.contentType).toBe("application/pdf");
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      id: DOC,
      kind: "bid",
      bid_id: BID,
      service_job_id: null,
      account_id: ACCOUNT,
      title: "Signed agreement",
      template_id: null,
      pages: [],
      version: 1,
      rendered_version: 1,
      pdf_path: `docs/${DOC}/upload.pdf`,
      created_by: PERSON,
      updated_by_name: "Dana Example",
      source: "upload",
    });
    // Who, the bid, then the file, then the row: in that order.
    expect(db.log).toEqual([
      "read profiles",
      "read bids",
      `file documents/docs/${DOC}/upload.pdf`,
      "row",
    ]);
  });

  it("on a ticket it is a ticket's document", async () => {
    const db = standIn();
    await storeUploadedPdf(db.ctx, upload({ bidId: undefined, serviceJobId: TICKET }), DOC);
    expect(db.rows[0]).toMatchObject({
      kind: "ticket",
      bid_id: null,
      service_job_id: TICKET,
      source: "upload",
    });
    expect(db.log).toContain("read service_jobs");
  });

  it("the file's name never reaches the path", async () => {
    const db = standIn();
    await storeUploadedPdf(db.ctx, upload({ fileName: "../../library/Lien waiver.pdf" }), DOC);
    expect([...db.files.keys()]).toEqual([`docs/${DOC}/upload.pdf`]);
    expect(db.rows[0]!["title"]).toBe("Lien waiver");
    expect(db.rows[0]!["pdf_path"]).toBe(`docs/${DOC}/upload.pdf`);
  });

  it("a person with no Documents access writes nothing: a technician with Service only", async () => {
    const db = standIn({ profile: { role: "user", access: ["service"], technician: true } });
    await expect(storeUploadedPdf(db.ctx, upload(), DOC)).rejects.toThrow(DOCUMENTS_NEEDS);
    expect(db.log).toEqual(["read profiles"]);
    const nobody = standIn({ profile: null });
    await expect(storeUploadedPdf(nobody.ctx, upload(), DOC)).rejects.toThrow(/Forbidden/);
    expect(nobody.files.size + nobody.rows.length).toBe(0);
  });

  it("the people who may make a document may upload one", async () => {
    for (const profile of [
      { role: "admin", access: [] },
      { role: "manager", access: [] },
      { role: "user", access: ["estimate"] },
      { role: "user", access: ["invoices"] },
      { role: "user", access: ["customers"] },
      // A technician who also has office access may add a document today, so may upload.
      { role: "user", access: ["service", "customers"], technician: true },
    ]) {
      const db = standIn({ profile });
      await expect(storeUploadedPdf(db.ctx, upload(), DOC)).resolves.toMatchObject({ id: DOC });
    }
  });

  it("the rule is asked again on the bytes that arrived, before anything is read or written", async () => {
    const cases: Array<[Partial<Parameters<typeof storeUploadedPdf>[1]>, string]> = [
      [{ bytes: bytesOf("GIF89a not a pdf") }, UPLOAD_NOT_PDF],
      [{ fileType: "image/png" }, UPLOAD_NOT_PDF],
      [{ bytes: new Uint8Array(0) }, UPLOAD_EMPTY],
      [{ serviceJobId: TICKET }, UPLOAD_ONE_PARENT],
      [{ bidId: undefined }, UPLOAD_ONE_PARENT],
    ];
    for (const [over, sentence] of cases) {
      const db = standIn();
      await expect(storeUploadedPdf(db.ctx, upload(over), DOC)).rejects.toThrow(sentence);
      expect(db.log, sentence).toEqual(["read profiles"]);
    }
    // One byte over 25 MB (the screen's limit is the server's).
    const big = new Uint8Array(UPLOAD_MAX_BYTES + 1);
    big.set(PDF_HEAD);
    const db = standIn();
    await expect(storeUploadedPdf(db.ctx, upload({ bytes: big }), DOC)).rejects.toThrow(
      UPLOAD_TOO_BIG,
    );
    expect(db.files.size + db.rows.length).toBe(0);
  });

  it("a bid or a ticket the person cannot read, or one that was deleted, takes no PDF", async () => {
    const noBid = standIn({ bid: null });
    await expect(storeUploadedPdf(noBid.ctx, upload(), DOC)).rejects.toThrow(UPLOAD_NO_BID);
    const binned = standIn({
      bid: { id: BID, account_id: null, deleted_at: "2026-12-01T10:00:00Z" },
    });
    await expect(storeUploadedPdf(binned.ctx, upload(), DOC)).rejects.toThrow(UPLOAD_NO_BID);
    const noTicket = standIn({ ticket: null });
    await expect(
      storeUploadedPdf(noTicket.ctx, upload({ bidId: undefined, serviceJobId: TICKET }), DOC),
    ).rejects.toThrow(UPLOAD_NO_TICKET);
    for (const db of [noBid, binned, noTicket]) expect(db.files.size + db.rows.length).toBe(0);
  });

  it("a file that cannot be stored writes no row", async () => {
    const db = standIn({ uploadError: "The object exceeded the maximum allowed size" });
    await expect(storeUploadedPdf(db.ctx, upload(), DOC)).rejects.toThrow(
      "The PDF was not uploaded: the file was not stored (The object exceeded the maximum allowed size)",
    );
    expect(db.rows).toHaveLength(0);
    expect(db.log).not.toContain("row");
  });

  it("a row that cannot be written takes its file back out", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = standIn({ insertError: { code: "23514", message: "violates check constraint" } });
    await expect(storeUploadedPdf(db.ctx, upload(), DOC)).rejects.toThrow(
      "The PDF was not uploaded: violates check constraint",
    );
    expect(db.files.size).toBe(0);
    expect(db.log.at(-1)).toBe(`remove docs/${DOC}/upload.pdf`);
    // A write that never answered is the same: nothing stays behind.
    const hung = standIn({ insertThrows: true });
    await expect(storeUploadedPdf(hung.ctx, upload(), DOC)).rejects.toThrow(/socket hang up/);
    expect(hung.files.size).toBe(0);
    warn.mockRestore();
  });

  it("a database that does not have the column yet refuses the upload in plain words and keeps no file", async () => {
    const db = standIn({
      insertError: {
        code: "PGRST204",
        message: "Could not find the 'source' column of 'documents' in the schema cache",
      },
    });
    await expect(storeUploadedPdf(db.ctx, upload(), DOC)).rejects.toThrow(UPLOAD_NOT_READY);
    expect(db.files.size + db.rows.length).toBe(0);
  });

  it("reads the stored file back as it is, and says when it is missing", async () => {
    const db = standIn();
    await storeUploadedPdf(db.ctx, upload(), DOC);
    const bytes = await uploadedPdfBytes(db.supabase, { id: DOC });
    expect([...bytes]).toEqual([...FILE]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(uploadedPdfBytes(standIn().supabase, { id: DOC })).rejects.toThrow(
      UPLOAD_FILE_MISSING,
    );
    warn.mockRestore();
  });

  it("removes the file of a deleted upload, and never touches a made document's files", async () => {
    const db = standIn();
    await storeUploadedPdf(db.ctx, upload(), DOC);
    expect(await removeUploadedFile(db.supabase, { id: DOC, source: "made" })).toBe(false);
    expect(await removeUploadedFile(db.supabase, { id: DOC })).toBe(false);
    expect(db.files.size).toBe(1);
    expect(await removeUploadedFile(db.supabase, { id: DOC, source: "upload" })).toBe(true);
    expect(db.files.size).toBe(0);
  });
});

// ------------------------------------------------------------- the server function's source

describe("the server function", () => {
  const fn = code("src/lib/document-upload.functions.ts");
  const server = code("src/lib/document-upload.server.ts");

  it("is one authenticated, validated function that hands the bytes to the one storing", () => {
    expect(fn).toContain('export const uploadDocumentPdf = createServerFn({ method: "POST" })');
    expect(fn).toContain(".middleware([requireSupabaseAuth])");
    expect(fn).toContain(".validator(");
    expect(fn).toContain("base64: z.string().max(UPLOAD_BASE64_MAX, UPLOAD_TOO_BIG)");
    expect(fn).toContain("return storeUploadedPdf(");
    // The id the file is stored under is the server's own.
    expect(fn).toContain("randomUUID()");
    expect(fn).not.toMatch(/z\.object\(\{[^}]*\bid:/);
  });

  it("checks who, the rule and the ticket or bid before it stores, and stores before it writes", () => {
    const at = (needle: string) => {
      const i = server.indexOf(needle);
      expect(i, needle).toBeGreaterThan(-1);
      return i;
    };
    const who = at("if (!hasDocumentsAccess(profile)) throw new Error(DOCUMENTS_NEEDS)");
    const rule = at("const problem = uploadProblem({");
    const parent = at("await parentOf(sb, parent)");
    const file = at("await bucket.upload(path, input.bytes");
    const row = at('.from("documents")');
    expect(who).toBeLessThan(rule);
    expect(rule).toBeLessThan(parent);
    expect(parent).toBeLessThan(file);
    expect(file).toBeLessThan(row);
    expect(server).toContain("const path = uploadStoragePath(newId)");
    expect(server).toContain("[DOCUMENT_SOURCE_COLUMN]: SOURCE_UPLOAD");
  });

  it("runs as the signed-in person, like every document function, and tells nobody", () => {
    for (const src of [fn, server]) {
      expect(src).not.toMatch(/supabaseAdmin|client\.server|SERVICE_ROLE/);
      expect(src).not.toMatch(/notif|sendPush|countedEmail|emailPdf/i);
    }
    expect(server).toContain("sb.storage.from(DOCUMENTS_BUCKET)");
  });

  it("the generated database types are not edited: the column rides on a loose cast", () => {
    const types = read("src/integrations/supabase/types.ts");
    const table = types.slice(types.indexOf("      documents: {\n        Row: {"));
    expect(table.length).toBeGreaterThan(100);
    expect(table.slice(0, table.indexOf("Insert: {"))).not.toMatch(/\bsource\b/);
    expect(server).toContain("as DocumentInsert");
  });
});

// ---------------------------------------------------------------- the lists and the control

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name === ".claude") continue;
      sourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}
const SRC = sourceFiles(resolve(ROOT, "src")).map((full) => ({
  rel: relative(ROOT, full).replace(/\\/g, "/"),
  text: readFileSync(full, "utf8"),
}));

describe("every Documents list shows the one shared control", () => {
  const panel = read("src/components/documents/documents-panel.tsx");
  const button = read("src/components/documents/upload-pdf-button.tsx");
  const list = panel.slice(
    panel.indexOf("export function DocumentsList("),
    panel.indexOf("function DocumentRowView("),
  );

  it("the list itself carries it, for one ticket or one bid, whoever shows the list", () => {
    expect(list).toContain("<UploadPdfButton");
    expect(list).toContain("bidId={props.bidId}");
    expect(list).toContain("serviceJobId={props.serviceJobId}");
    expect(list).toContain(
      "const oneRecord = !props.accountId && !props.bidId !== !props.serviceJobId;",
    );
    // Not behind the New document button: the opportunity's list has no such button.
    expect(list).toContain("{props.onNew || oneRecord ? (");
    expect(list).toContain("{oneRecord ? (");
  });

  it("every place that shows a record's documents shows that list", () => {
    // Each place found on Dec 2, 2026, and what draws its documents.
    const places: Array<[string, string]> = [
      ["src/components/service/ticket-header-actions.tsx", "<DocumentsList serviceJobId={job.id}"],
      ["src/routes/estimate.tsx", "<DocumentsPanel"],
      ["src/routes/bids.tsx", "<DocumentsPanel"],
      ["src/components/trade/trade-bid-screen.tsx", "<DocumentsPanel"],
      ["src/components/trade/trade-bids-list.tsx", "<DocumentsPanel"],
      ["src/components/opportunities-page.tsx", "<DocumentsList bidId={opp.bid_id!}"],
      ["src/components/customers-page.tsx", "<DocumentsList accountId={accountId}"],
    ];
    for (const [file, mount] of places) expect(read(file), file).toContain(mount);
    // The panel a bid opens is that same list.
    const sheet = panel.slice(
      panel.indexOf("export function DocumentsPanel("),
      panel.indexOf("export function DocumentsList("),
    );
    expect(sheet).toContain("<DocumentsList");
  });

  it("nothing else draws a list of documents of its own: a new one must use the list or the control", () => {
    // Who asks for a record's documents. The ticket page only counts them for its icon.
    const readers = SRC.filter((f) =>
      /\buseDocumentsQuery\(|useServerFn\(listDocuments\)/.test(f.text),
    ).map((f) => f.rel);
    expect(readers.sort()).toEqual([
      "src/components/documents/documents-panel.tsx",
      "src/components/documents/use-documents.ts",
      "src/components/service-page.tsx",
    ]);
    expect(read("src/components/service-page.tsx")).toContain(
      "count: documents.data?.length ?? null",
    );
    // Who mounts the list or the panel: the seven places above, and the panel's own file.
    const mounts = SRC.filter((f) => /<Documents(List|Panel)\b/.test(f.text)).map((f) => f.rel);
    expect(mounts.sort()).toEqual([
      "src/components/customers-page.tsx",
      "src/components/documents/documents-panel.tsx",
      "src/components/opportunities-page.tsx",
      "src/components/service/ticket-header-actions.tsx",
      "src/components/trade/trade-bid-screen.tsx",
      "src/components/trade/trade-bids-list.tsx",
      "src/routes/bids.tsx",
      "src/routes/estimate.tsx",
    ]);
  });

  it("there is one control and one caller of the server function", () => {
    const callers = SRC.filter((f) => /useServerFn\(uploadDocumentPdf\)/.test(f.text)).map(
      (f) => f.rel,
    );
    expect(callers).toEqual(["src/components/documents/upload-pdf-button.tsx"]);
    const users = SRC.filter((f) => /<UploadPdfButton\b/.test(f.text)).map((f) => f.rel);
    expect(users).toEqual(["src/components/documents/documents-panel.tsx"]);
  });

  it("the button opens the file picker for PDFs only, with no camera, and has the hook for the proof", () => {
    expect(UPLOAD_ACCEPT).toBe("application/pdf,.pdf");
    expect(button).toContain('type="file"');
    expect(button).toContain("accept={UPLOAD_ACCEPT}");
    expect(button).not.toMatch(/\bcapture\b\s*=/);
    expect(button).not.toContain("multiple");
    expect(button).toContain('data-action="upload-pdf"');
    expect(button).toContain("UPLOAD_BUTTON");
  });

  it("asks the rule on the file before it sends, and says a refusal loudly", () => {
    const check = button.indexOf("uploadProblem({");
    const send = button.indexOf("uploadFn({");
    expect(check).toBeGreaterThan(-1);
    expect(send).toBeGreaterThan(check);
    expect(button).toContain("head: await fileHead(file)");
    expect(button).toContain("onError: (e) => toast.error(uploadFailureLine(errText(e)))");
  });

  it("is busy while it uploads and takes no second press", () => {
    expect(button).toContain("disabled={upload.isPending}");
    expect(button).toContain("if (!upload.isPending) input.current?.click();");
    expect(button).toContain("if (file && !upload.isPending) upload.mutate(file);");
    expect(button).toContain("{upload.isPending ? UPLOAD_BUSY : UPLOAD_BUTTON}");
    // Every list and the ticket's count are read again once it is in.
    expect(button).toContain('qc.invalidateQueries({ queryKey: ["documents"] })');
  });

  it("is shown to the people who may make a document, and to nobody else", () => {
    expect(button).toContain("if (!hasDocumentsAccess(profile)) return null;");
  });
});

describe("an uploaded PDF in the list", () => {
  const panel = read("src/components/documents/documents-panel.tsx");
  const row = panel.slice(panel.indexOf("function DocumentRowView("));
  const functions = code("src/lib/documents.functions.ts");
  const listFn = functions.slice(
    functions.indexOf("export const listDocuments = createServerFn"),
    functions.indexOf("export type DocumentRevisionListRow"),
  );

  it("says Uploaded with who and when where a made one says its version, and wears the hook", () => {
    expect(row).toContain("{d.uploaded ? uploadedLine(d) : versionLine(d)}");
    expect(row).toContain('data-doc-source={d.uploaded ? "upload" : "made"}');
    // The "PDF ready / PDF v2" badge is a made document's: an uploaded one is its file.
    expect(row).toContain("{d.rendered_at && !d.uploaded ? (");
  });

  it("the server's list says which rows are uploaded, by whom and when", () => {
    expect(listFn).toContain("const uploaded = isUploadedDocument(r);");
    expect(listFn).toContain("uploaded_at: uploaded ? created_at : null");
    expect(listFn).toContain("uploaderName.get(created_by)");
    expect(listFn).toContain("`${DOCUMENT_LIST_COLUMNS}, ${DOCUMENT_SOURCE_COLUMN}`");
  });

  it("a database without the column still lists every document, as made ones", () => {
    expect(listFn).toContain(
      "if (error && sourceColumnMissing(error)) ({ data: rows, error } = await read(false));",
    );
    const search = code("src/lib/global-search.functions.ts");
    expect(search).toContain(
      "return first.error && sourceColumnMissing(first.error) ? ask(false) : first;",
    );
  });

  it("is shared, emailed and deleted through the same menu, and deleting takes its file", () => {
    for (const item of ["Open PDF", "Share link", "Email…", "Delete"]) expect(row).toContain(item);
    expect(row).toContain("uploaded: d.uploaded");
    const actions = read("src/components/documents/document-actions.tsx");
    expect(actions).toContain("{deleteLine(target.title, target.uploaded ?? false)}");
    const del = functions.slice(
      functions.indexOf("export const deleteDocument = createServerFn"),
      functions.indexOf("export const restoreDocument = createServerFn"),
    );
    // The row first (out of every list, its share link dead), then the file.
    const soft = del.indexOf("deleted_at: new Date().toISOString()");
    const file = del.indexOf("await removeUploadedFile(context.supabase, gone)");
    expect(soft).toBeGreaterThan(-1);
    expect(file).toBeGreaterThan(soft);
    // And a deleted upload is not brought back as a row with no file.
    const restore = functions.slice(
      functions.indexOf("export const restoreDocument = createServerFn"),
      functions.indexOf("async function renderAndStore("),
    );
    expect(restore).toContain("if (isUploadedDocument(row)) throw new Error(UPLOAD_NOT_RESTORED);");
  });
});

// ------------------------------------------------------------------- never the editor

describe("an uploaded PDF is never offered to the editor", () => {
  const panel = read("src/components/documents/documents-panel.tsx");
  const row = panel.slice(panel.indexOf("function DocumentRowView("));
  const functions = code("src/lib/documents.functions.ts");
  const between = (from: string, to: string) => {
    const a = functions.indexOf(from);
    const b = functions.indexOf(to, a + 1);
    expect(a, from).toBeGreaterThan(-1);
    expect(b, to).toBeGreaterThan(a);
    return functions.slice(a, b);
  };

  it("in the list its name and its Open button open the file; only a made document goes to the editor", () => {
    expect(row).toContain(
      'const open = d.uploaded\n    ? actions.openPdf\n    : () => void navigate({ to: "/documents", search: { id: d.id } });',
    );
    // That is the row's only way into the editor.
    expect(row.match(/to: "\/documents"/g)).toHaveLength(1);
    expect(row).toContain('const openTitle = d.uploaded ? "Open the PDF" : "Open in the editor";');
    expect(row).not.toContain('title="Open in the editor"');
    expect(row).toContain('data-action={d.uploaded ? "open-uploaded-pdf" : "open-document"}');
  });

  it("the editor's own read refuses one, so an old link or a typed address cannot open it", () => {
    const get = between("export const getDocument = createServerFn", "async function recordSite(");
    const guard = get.indexOf("if (isUploadedDocument(doc)) throw new Error(UPLOAD_NOT_EDITABLE);");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(get.indexOf("ticketPhotos(sb, doc)"));
    expect(UPLOAD_NOT_EDITABLE).toContain("cannot be opened in the editor");
  });

  it("no save, no restored revision and no refresh writes over one", () => {
    const write = between("async function writeVersion(", "export const saveDocument =");
    const guard = write.indexOf(
      "if (isUploadedDocument(row)) throw new Error(UPLOAD_NOT_EDITABLE);",
    );
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(write.indexOf('.from("documents")'));
    expect(between("export const saveDocument =", "export type RefreshFindings")).toContain(
      "writeVersion(",
    );
    expect(
      between("export const restoreDocumentRevision =", "export const deleteDocument ="),
    ).toContain("writeVersion(");
    const refresh = between(
      "export const refreshDocumentVariables =",
      "export interface DocumentListItem",
    );
    const stop = refresh.indexOf(
      "if (isUploadedDocument(row)) throw new Error(UPLOAD_NOT_EDITABLE);",
    );
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeLessThan(refresh.indexOf("loadSource("));
  });

  it("it is never drawn: its PDF is its own file, for Open, Email and the share link", () => {
    const draw = between(
      "async function renderAndStore(",
      "export async function documentPdfBytes(",
    );
    const first = draw.indexOf("if (isUploadedDocument(row)) return uploadedPdfBytes(sb, row);");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(draw.indexOf("document-pdf.server"));
    const bytes = between(
      "export async function documentPdfBytes(",
      "export const renderDocumentPdf =",
    );
    const own = bytes.indexOf("if (isUploadedDocument(row)) return uploadedPdfBytes(sb, row);");
    expect(own).toBeGreaterThan(-1);
    expect(own).toBeLessThan(bytes.indexOf("renderAndStore(sb, row)"));
    // The share link and Email take their bytes from there and nowhere else.
    expect(read("src/routes/d.$token.ts")).toContain(
      "const pdf = await documentPdfBytes(supabaseAdmin, doc);",
    );
    expect(functions.slice(functions.indexOf("export const emailDocument ="))).toContain(
      "const pdf = await documentPdfBytes(sb, row);",
    );
    // The two buttons that open or export a PDF both end in renderAndStore or documentPdfBytes.
    expect(between("export const renderDocumentPdf =", "export const getDocumentPdf =")).toContain(
      "await renderAndStore(context.supabase, row)",
    );
  });

  it("a search result for one opens its ticket or its bid, never the editor", () => {
    expect(hitRoute("document", { id: DOC })).toEqual({ to: "/documents", search: { id: DOC } });
    expect(hitRoute("document", { id: DOC, uploaded: true, service_job_id: TICKET })).toEqual({
      to: "/service",
      search: { id: TICKET },
    });
    expect(hitRoute("document", { id: DOC, uploaded: true, bid_id: BID })).toEqual({
      to: "/estimate",
      search: { bid: BID },
    });
    expect(
      hitRoute("document", { id: DOC, uploaded: true, bid_id: BID, bid_kind: "trade" }),
    ).toEqual({ to: "/trade-bids", search: { bid: BID } });
    // Even one with nothing to open goes to no document.
    expect(hitRoute("document", { id: DOC, uploaded: true }).search).toEqual({});
    const search = code("src/lib/global-search.functions.ts");
    expect(search).toContain("const uploaded = isUploadedDocument(r);");
    expect(search).toContain("...(uploaded ? { tag: UPLOADED_SEARCH_TAG } : {})");
    expect(UPLOADED_SEARCH_TAG).toBe("Uploaded PDF");
  });

  it("the editor's own files were not touched for it", () => {
    for (const f of SRC.filter(
      (x) =>
        x.rel.startsWith("src/components/documents/editor/") ||
        x.rel === "src/components/documents/editor-screen.tsx",
    ))
      expect(f.text, f.rel).not.toMatch(/document-upload|isUploadedDocument|uploadDocumentPdf/);
  });
});

// ----------------------------------------------------------- lookups that must leave it out

describe("nothing takes an uploaded PDF for a made document", () => {
  it("every reader of the documents table is known and decided: a new one fails here until it is", () => {
    const readers = SRC.filter((f) => /\.from\(\s*"documents"\s*\)/.test(f.text)).map((f) => f.rel);
    expect(readers.sort()).toEqual([
      // The purge of a bid: every file under each document's folder, the uploaded one included.
      "src/lib/bids.functions.ts",
      // The upload itself.
      "src/lib/document-upload.server.ts",
      // The lists, the editor's read, the saves and the PDFs: each asks isUploadedDocument.
      "src/lib/documents.functions.ts",
      // The search box: an uploaded one is tagged and opens its ticket or bid.
      "src/lib/global-search.functions.ts",
      // The share link: serves documentPdfBytes, which serves an uploaded PDF's own file.
      "src/routes/d.$token.ts",
    ]);
  });

  it("the report buttons make a new document from a template and look up no document at all", () => {
    for (const f of [
      "src/components/documents/inspection-report-button.tsx",
      "src/components/documents/care-plan-report-button.tsx",
      "src/components/documents/new-document-dialog.tsx",
    ]) {
      const src = code(f);
      expect(src, f).not.toMatch(/listDocuments\b|useDocumentsQuery/);
      expect(src, f).toContain("createDocument");
    }
  });

  it("no email of the site attaches a document by looking one up: only the pressed row's own", () => {
    const attachers = SRC.filter((f) => /documentPdfBytes\(/.test(f.text)).map((f) => f.rel);
    expect(attachers.sort()).toEqual(["src/lib/documents.functions.ts", "src/routes/d.$token.ts"]);
    const functions = code("src/lib/documents.functions.ts");
    const email = functions.slice(functions.indexOf("export const emailDocument ="));
    expect(email).toContain("const row = await documentRow(sb, data.id);");
    expect(email).toContain("const pdf = await documentPdfBytes(sb, row);");
  });
});

// ------------------------------------------------------------------------- the migration

describe("the migration 20261202200000_documents_uploaded.sql", () => {
  const file = "supabase/migrations/20261202200000_documents_uploaded.sql";
  it("adds the one column, additive and safe to run twice", () => {
    expect(existsSync(resolve(ROOT, file))).toBe(true);
    const sql = read(file).replace(/--[^\n]*/g, "");
    expect(sql).toContain("add column if not exists source text not null default 'made'");
    expect(sql).toContain("check (source in ('made', 'upload'))");
    expect(sql).toContain("if not exists (");
    expect(sql).toContain("notify pgrst, 'reload schema';");
    // Nothing else: no table, no rule, no function, nothing dropped.
    expect(sql).not.toMatch(
      /\bdrop\b|create (or replace )?(function|policy|table|trigger)|alter policy/i,
    );
    expect(sql.match(/add column/g)).toHaveLength(1);
  });
});
