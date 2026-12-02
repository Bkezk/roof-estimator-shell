/**
 * A deleted document can be brought back (owner, Dec 2, 2026, of the audit's dead ends: "9. go").
 *
 * The delete question said the document "goes to the bin", and a save into a deleted document
 * said "Restore it from the Documents list", but no screen had a bin or a Restore: the server
 * could restore one (restoreDocument) and nothing called it. Now:
 *
 *   - the "Document deleted" toast carries Undo;
 *   - the Documents list of one ticket or one bid has a folded "Recently deleted" at its foot,
 *     shown only when there is at least one, with Restore beside each;
 *   - the editor opened on a deleted document says so in a banner, with Restore.
 *
 * An uploaded PDF is removed with its file and cannot be restored (document-upload.ts): it has
 * no Undo and is not listed. The words live here so the screens and the server say the same.
 * Pure: no screen and no database.
 */
import { isUploadedDocument } from "@/lib/document-upload";

/** The fold at the foot of a ticket's or a bid's Documents list: its words (recently-deleted.ts). */
export {
  deletedOnLine,
  RECENTLY_DELETED,
  recentlyDeletedLabel,
  RESTORE,
} from "@/lib/recently-deleted";

/** Where a deleted document is brought back, as a sentence part. */
export const RESTORE_WHERE = "Recently deleted in the Documents list of its ticket or bid";

/** The editor's banner on a deleted document. */
export const DOCUMENT_DELETED_BANNER =
  "This document was deleted. Restore it to work on it again. A change made here is not saved until then.";

export const DOCUMENT_DELETED_TOAST = "Document deleted";
export const DOCUMENT_RESTORED_TOAST = "Document restored";
export const UNDO = "Undo";

/** A deleted row as the fold shows it. */
export interface DeletedDocument {
  id: string;
  title: string;
  deleted_at: string;
}

/** May a deleted document be undone or restored? Never an uploaded PDF: its file is gone. */
export const canRestoreDocument = (row: { uploaded?: boolean | null | undefined }): boolean =>
  !row.uploaded;

/**
 * The rows the fold lists: deleted, made here (never an uploaded PDF), newest first. Takes the
 * rows as the database gives them, `source` included when the database has the column.
 */
export function deletedToList(
  rows: ReadonlyArray<{ id: string; title: string; deleted_at: string | null }>,
): DeletedDocument[] {
  return rows
    .filter((r): r is typeof r & { deleted_at: string } => !!r.deleted_at && !isUploadedDocument(r))
    .map((r) => ({ id: r.id, title: r.title, deleted_at: r.deleted_at }))
    .sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : a.deleted_at > b.deleted_at ? -1 : 0));
}

/** Is this the server's "this document was deleted" refusal of a save? The banner then shows. */
export const isDocumentDeletedMessage = (message: string | null | undefined): boolean =>
  (message ?? "").startsWith("Not saved: this document was deleted");
