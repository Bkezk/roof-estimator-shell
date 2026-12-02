/**
 * A PDF somebody uploads to a ticket or a bid (owner, Dec 2, 2026: "can you add the ability to
 * upload a document when clicking the documents tab and just be able to upload a PDF so its
 * associated with the ticket/bid etc.").
 *
 * The rule, in one place for the screen and the server (both say the same sentences):
 *
 *   - A PDF only: by its type AND by its first bytes (`%PDF-`), so a picture renamed "x.pdf" is
 *     refused. Not empty. At most 25 MB, which is also the most the "documents" bucket takes.
 *   - The document's name is the file's name with the `.pdf` ending taken off, cleaned and cut.
 *     The name is only ever shown: where the file is kept is made by the server from the new
 *     document's id (`uploadStoragePath`), never from anything a person typed or a device sent.
 *   - An uploaded PDF is a row of `documents` like a made one, off the same ticket or bid, with
 *     `source = 'upload'` (migration 20261202200000_documents_uploaded.sql). The column is newer
 *     than the generated database types: it is read through a loose cast, and a database that
 *     does not have it yet reads every document as a made one (`isUploadedDocument`).
 *   - It is a finished file. It is never opened in the editor, never saved over, never drawn
 *     again: everything that would do so asks `isUploadedDocument` first and says
 *     `UPLOAD_NOT_EDITABLE`. It opens, is shared by link and is emailed as the file it is.
 *
 * Pure: the button is components/documents/upload-pdf-button.tsx, the server function is
 * document-upload.functions.ts, and the guards are in documents.functions.ts. It imports nothing,
 * so the search box and the lists can ask it without pulling the editor's code in.
 */

/** 25 MB: the owner's limit, and the bucket's own (`file_size_limit` 26214400). */
export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
/** How a PDF starts. */
export const PDF_MARKER = "%PDF-";
/** What the file picker is asked for. No `capture`: on a phone the Files app must be offered. */
export const UPLOAD_ACCEPT = "application/pdf,.pdf";

export const UPLOAD_BUTTON = "Upload a PDF";
export const UPLOAD_BUSY = "Uploading…";
/** Where a made document shows its version, an uploaded one says this word. */
export const UPLOADED_WORD = "Uploaded";

export const UPLOAD_NOT_PDF = "Only a PDF can be uploaded here.";
export const UPLOAD_TOO_BIG = "This PDF is over 25 MB. Make it smaller and try again.";
export const UPLOAD_EMPTY = "This file is empty. Pick the PDF again.";
export const UPLOAD_ONE_PARENT = "A PDF is uploaded to one ticket or one bid.";
export const UPLOAD_NO_BID = "This bid was not found. The PDF was not uploaded.";
export const UPLOAD_NO_TICKET = "This ticket was not found. The PDF was not uploaded.";
/** The database has no `source` column yet (the migration has not been run). */
export const UPLOAD_NOT_READY =
  "The PDF was not uploaded. The site is not ready for uploads yet. Try again in a few minutes.";
/** What the editor, a save, a refresh and a restore say of an uploaded PDF. */
export const UPLOAD_NOT_EDITABLE =
  "This is an uploaded PDF. It cannot be opened in the editor or changed. Open it from Documents on its ticket or bid.";
export const UPLOAD_FILE_MISSING =
  "The file of this uploaded PDF is missing. Delete it and upload the PDF again.";
export const UPLOAD_NOT_RESTORED =
  "An uploaded PDF cannot be brought back: its file was removed when it was deleted. Upload the PDF again.";

/** The column and its two values. */
export const DOCUMENT_SOURCE_COLUMN = "source";
export const SOURCE_MADE = "made";
export const SOURCE_UPLOAD = "upload";

/** Is this row an uploaded PDF? A row with no `source` (the column not there yet) is a made one. */
export function isUploadedDocument(row: object | null | undefined): boolean {
  return !!row && (row as { source?: unknown }).source === SOURCE_UPLOAD;
}

/**
 * Did a read or a write fail only because the database has no `source` column yet? Postgres says
 * 42703 ("column documents.source does not exist"); the API's own cache says PGRST204 ("Could
 * not find the 'source' column of 'documents' in the schema cache").
 */
export function sourceColumnMissing(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const message = (error.message ?? "").toLowerCase();
  if (!message.includes(DOCUMENT_SOURCE_COLUMN)) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  );
}

/** Do these first bytes start a PDF? */
export function startsLikePdf(head: ArrayLike<number> | null | undefined): boolean {
  if (!head || head.length < PDF_MARKER.length) return false;
  for (let i = 0; i < PDF_MARKER.length; i++)
    if (head[i] !== PDF_MARKER.charCodeAt(i)) return false;
  return true;
}

/**
 * Is the type a PDF's? The browser's own word for it. A device that gives no type at all (some
 * phones' file pickers) is taken by the `.pdf` ending; any other type is not a PDF whatever the
 * name says.
 */
export function isPdfType(type: string | null | undefined, name: string | null | undefined) {
  const t = (type ?? "").split(";")[0]!.trim().toLowerCase();
  if (t === "application/pdf" || t === "application/x-pdf") return true;
  return t === "" && /\.pdf$/i.test((name ?? "").trim());
}

/**
 * Why this file cannot be uploaded, or null. The screen asks with the file it was handed, the
 * server asks again with the bytes that arrived: one rule, the same sentence.
 */
export function uploadProblem(file: {
  name: string;
  type: string;
  /** Bytes. */
  size: number;
  /** The first bytes of the file (five are enough). */
  head: ArrayLike<number> | null | undefined;
}): string | null {
  if (!(file.size > 0)) return UPLOAD_EMPTY;
  if (!isPdfType(file.type, file.name)) return UPLOAD_NOT_PDF;
  if (!startsLikePdf(file.head)) return UPLOAD_NOT_PDF;
  if (file.size > UPLOAD_MAX_BYTES) return UPLOAD_TOO_BIG;
  return null;
}

/** The longest name an uploaded document keeps (a made document's title may be 200). */
export const UPLOAD_NAME_MAX = 120;
/** The name of a file that had none worth keeping. */
export const UPLOAD_NAME_BLANK = "Uploaded PDF";

/** A character nobody sees: a control character, or a mark that turns the text around. */
function unseen(code: number): boolean {
  return (
    code < 0x20 ||
    code === 0x7f ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/**
 * The document's name from the file's: only what follows the last slash (a device may send a
 * whole path), no control characters, the `.pdf` ending off, spaces tidied, cut to
 * `UPLOAD_NAME_MAX`. Never blank. It is shown and never used to find or store anything.
 */
export function uploadName(fileName: string | null | undefined): string {
  const last = String(fileName ?? "")
    .split(/[\\/]/)
    .pop()!;
  const clean = [...last]
    .map((ch) => (unseen(ch.codePointAt(0)!) ? " " : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(\s*\.pdf)+$/i, "")
    .replace(/^[.\s]+/, "")
    .trim();
  return clean.slice(0, UPLOAD_NAME_MAX).trim() || UPLOAD_NAME_BLANK;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where an uploaded PDF is kept in the "documents" bucket: beside a made document's own PDFs
 * (`docs/<document id>/v3.pdf`), so whatever removes a document's folder removes it too (a
 * purged bid, bids.functions.ts removeBidDocumentFiles). Made from the document's id alone, and
 * the id must be one: a file's name can never become a path.
 */
export function uploadStoragePath(documentId: string): string {
  if (!UUID.test(documentId)) throw new Error("An uploaded PDF is stored under its document's id");
  return `docs/${documentId.toLowerCase()}/upload.pdf`;
}

/** Exactly one of the two: the ticket or the bid the PDF is kept with. */
export function uploadParent(input: {
  bidId?: string | null | undefined;
  serviceJobId?: string | null | undefined;
}): { kind: "bid"; id: string } | { kind: "ticket"; id: string } | null {
  const bid = input.bidId || null;
  const job = input.serviceJobId || null;
  if (bid && !job) return { kind: "bid", id: bid };
  if (job && !bid) return { kind: "ticket", id: job };
  return null;
}

/** The longest base64 text the server reads: 25 MB of bytes, and a little slack. */
export const UPLOAD_BASE64_MAX = Math.ceil((UPLOAD_MAX_BYTES * 4) / 3) + 1024;

/** "Dec 2, 10:19 AM" on the office's clock, as a made document's line says its time. */
function stamp(iso: string, tz: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  return `${day}, ${time}`;
}

/** "Uploaded · Dec 2, 10:19 AM by Dana" (where a made document says "v3 · … by …"). */
export function uploadedLine(
  row: { uploaded_at?: string | null | undefined; uploaded_by?: string | null | undefined },
  tz: string = "America/New_York",
): string {
  const at = row.uploaded_at ? stamp(row.uploaded_at, tz) : "";
  const when = at ? ` · ${at}` : "";
  const by = row.uploaded_by?.trim() ? ` by ${row.uploaded_by.trim()}` : "";
  return `${UPLOADED_WORD}${when}${by}`;
}

/**
 * What the Delete question says under its title. Dec 2, 2026 (owner: "9. go"): a made document
 * "goes to the bin" no more, there was no bin on any screen: it names Recently deleted, which
 * the Documents list of its ticket or bid now has (document-deleted.ts).
 */
export function deleteLine(title: string, uploaded: boolean): string {
  return uploaded
    ? `"${title}" is removed, and its file with it. A share link it had stops working.`
    : `"${title}" is deleted. It can be restored from Recently deleted in the Documents list of its ticket or bid. A share link it had stops working until then.`;
}

/** The server's own sentences, shown as they are; anything else is said to have failed loudly. */
const OWN_SENTENCES: readonly string[] = [
  UPLOAD_NOT_PDF,
  UPLOAD_TOO_BIG,
  UPLOAD_EMPTY,
  UPLOAD_ONE_PARENT,
  UPLOAD_NO_BID,
  UPLOAD_NO_TICKET,
  UPLOAD_NOT_READY,
];
export function uploadFailureLine(message: string | null | undefined): string {
  const m = (message ?? "").trim();
  if (OWN_SENTENCES.includes(m) || m.startsWith("The PDF was not uploaded")) return m;
  return m ? `The PDF was not uploaded: ${m}` : "The PDF was not uploaded. Try again.";
}

/** The tag a search result for an uploaded PDF wears (a made one's reads "Document"). */
export const UPLOADED_SEARCH_TAG = "Uploaded PDF";
