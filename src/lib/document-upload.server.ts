/**
 * A PDF uploaded to a ticket or a bid: the storing, the reading and the removing. SERVER ONLY
 * (owner, Dec 2, 2026: "can you add the ability to upload a document when clicking the
 * documents tab and just be able to upload a PDF so its associated with the ticket/bid etc.").
 * The rule and every sentence are lib/document-upload.ts.
 *
 * The client is the caller's own, the one every document function uses (documents.functions.ts:
 * "Every read and write here runs as the signed-in user"), so the database decides as it does
 * for a made document: the `documents` table and the "documents" bucket both ask
 * `documents_access()` (admins, managers, Estimate / Invoices / Customers access). A technician
 * with Service access only can add no document to a ticket today, and can upload none.
 *
 * Nothing is left half made. The order is: who is asking, which ticket or bid, the rule on the
 * bytes that arrived, the ticket or bid read with the caller's rights, and only then the file,
 * then the row. A file that cannot be stored writes no row; a row that cannot be written takes
 * its file back out.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { DOCUMENTS_NEEDS, hasDocumentsAccess } from "@/lib/access";
import {
  DOCUMENT_SOURCE_COLUMN,
  isUploadedDocument,
  SOURCE_UPLOAD,
  sourceColumnMissing,
  UPLOAD_FILE_MISSING,
  UPLOAD_NO_BID,
  UPLOAD_NO_TICKET,
  UPLOAD_NOT_READY,
  UPLOAD_ONE_PARENT,
  uploadName,
  uploadParent,
  uploadProblem,
  uploadStoragePath,
} from "@/lib/document-upload";
import { DEFAULT_OPTIONS } from "@/lib/documents/model";
import { displayName, DOCUMENTS_BUCKET } from "@/lib/documents/server-pure";

type Client = SupabaseClient<Database>;
type DocumentInsert = Database["public"]["Tables"]["documents"]["Insert"];

export interface UploadPdfInput {
  bidId?: string | null | undefined;
  serviceJobId?: string | null | undefined;
  /** The file's name as the device gave it. Shown, never a path. */
  fileName: string;
  /** The type the device gave it. Checked, and the bytes are checked too. */
  fileType: string;
  bytes: Uint8Array;
}

/** The ticket or the bid, read with the caller's own rights: one they cannot read is not found. */
async function parentOf(
  sb: Client,
  parent: NonNullable<ReturnType<typeof uploadParent>>,
): Promise<{ accountId: string | null }> {
  if (parent.kind === "bid") {
    const { data, error } = await sb
      .from("bids")
      .select("id, account_id, deleted_at")
      .eq("id", parent.id)
      .maybeSingle();
    if (error) throw new Error(`The PDF was not uploaded: the bid was not read (${error.message})`);
    if (!data || data.deleted_at) throw new Error(UPLOAD_NO_BID);
    return { accountId: data.account_id };
  }
  const { data, error } = await sb
    .from("service_jobs")
    .select("id, account_id, deleted_at")
    .eq("id", parent.id)
    .maybeSingle();
  if (error)
    throw new Error(`The PDF was not uploaded: the ticket was not read (${error.message})`);
  if (!data || data.deleted_at) throw new Error(UPLOAD_NO_TICKET);
  return { accountId: data.account_id };
}

/**
 * Keep an uploaded PDF with its ticket or bid: the file in the "documents" bucket under the new
 * document's id, the row in `documents` with `source = 'upload'`. `newId` is the server's own
 * (a random id); nothing of the file's name reaches the path.
 */
export async function storeUploadedPdf(
  ctx: { supabase: Client; userId: string },
  input: UploadPdfInput,
  newId: string,
): Promise<{ id: string; title: string }> {
  const sb = ctx.supabase;
  // 1. Who is asking: the people who may make a document for a ticket or a bid.
  const { data: profile } = await sb
    .from("profiles")
    .select("role, access, technician, full_name, email")
    .eq("id", ctx.userId)
    .maybeSingle();
  if (!profile) throw new Error("Forbidden: no profile");
  if (!hasDocumentsAccess(profile)) throw new Error(DOCUMENTS_NEEDS);
  // 2. What it is kept with: one ticket or one bid.
  const parent = uploadParent(input);
  if (!parent) throw new Error(UPLOAD_ONE_PARENT);
  // 3. The rule, on the bytes that arrived (the screen asked the same of the file it held).
  const problem = uploadProblem({
    name: input.fileName,
    type: input.fileType,
    size: input.bytes.length,
    head: input.bytes.subarray(0, 8),
  });
  if (problem) throw new Error(problem);
  // 4. The ticket or the bid itself, with the caller's rights.
  const { accountId } = await parentOf(sb, parent);

  // 5. The file, then the row.
  const path = uploadStoragePath(newId);
  const title = uploadName(input.fileName);
  const bucket = sb.storage.from(DOCUMENTS_BUCKET);
  const { error: upErr } = await bucket.upload(path, input.bytes, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (upErr)
    throw new Error(`The PDF was not uploaded: the file was not stored (${upErr.message})`);
  const now = new Date().toISOString();
  const row: DocumentInsert = {
    id: newId,
    kind: parent.kind,
    bid_id: parent.kind === "bid" ? parent.id : null,
    service_job_id: parent.kind === "ticket" ? parent.id : null,
    account_id: accountId,
    title,
    template_id: null,
    // No pages and nothing to fill in: it is the file, and nothing ever draws it.
    pages: [],
    options: { ...DEFAULT_OPTIONS },
    variables: {},
    version: 1,
    pdf_path: path,
    rendered_at: now,
    rendered_version: 1,
    created_by: ctx.userId,
    updated_by_name: displayName(profile),
  };
  // The column is newer than the generated database types: written through a loose cast.
  let error: { code?: string | null; message: string } | null;
  try {
    ({ error } = await sb
      .from("documents")
      .insert({ ...row, [DOCUMENT_SOURCE_COLUMN]: SOURCE_UPLOAD } as DocumentInsert));
  } catch (e) {
    // A write that never answered is a write that failed: the file is taken back out below.
    error = { message: e instanceof Error ? e.message : String(e) };
  }
  if (error) {
    // The row was not written: the file must not stay behind with nothing pointing at it.
    const { error: rmErr } = await bucket.remove([path]);
    if (rmErr)
      console.warn(
        `Documents: the file ${path} of a failed upload was not removed (${rmErr.message})`,
      );
    throw new Error(
      sourceColumnMissing(error) ? UPLOAD_NOT_READY : `The PDF was not uploaded: ${error.message}`,
    );
  }
  return { id: newId, title };
}

/** The least a client needs to read or remove an uploaded file (so a test can hand in a fake). */
export interface UploadFilesClient {
  storage: {
    from: (bucket: string) => {
      download: (
        path: string,
      ) => PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
      remove: (paths: string[]) => PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

/**
 * The bytes of an uploaded PDF: the stored file, as it was uploaded. There is nothing to draw it
 * from, so a missing file is said and never papered over with a blank page.
 */
export async function uploadedPdfBytes(
  sb: UploadFilesClient,
  row: { id: string },
): Promise<Uint8Array> {
  const { data, error } = await sb.storage
    .from(DOCUMENTS_BUCKET)
    .download(uploadStoragePath(row.id));
  if (error || !data) {
    console.warn(
      `Documents: the uploaded PDF of ${row.id} is missing (${error?.message ?? "no file"})`,
    );
    throw new Error(UPLOAD_FILE_MISSING);
  }
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * The file of a deleted uploaded PDF goes with it (a made document keeps its PDFs until its bid
 * is purged, because it can be drawn again; an uploaded one is the file and nothing else). Best
 * effort, as every file removal here is: the row is already out of every list and its share
 * link is dead, so a file that cannot be removed is logged and goes with the purge of its bid.
 * Only for a row that IS an upload; returns whether a file was removed.
 */
export async function removeUploadedFile(sb: UploadFilesClient, row: object): Promise<boolean> {
  if (!isUploadedDocument(row)) return false;
  const path = uploadStoragePath((row as { id: string }).id);
  const { error } = await sb.storage.from(DOCUMENTS_BUCKET).remove([path]);
  if (error) {
    console.warn(`Documents: the uploaded file ${path} was not removed (${error.message})`);
    return false;
  }
  return true;
}
