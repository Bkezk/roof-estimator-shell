-- An uploaded PDF among a ticket's or a bid's documents (owner, Dec 2, 2026: "can you add the
-- ability to upload a document when clicking the documents tab and just be able to upload a PDF
-- so its associated with the ticket/bid etc.").
--
-- An uploaded PDF is a row of public.documents like a made one: the same table, the same ticket
-- or bid column, the same row rules, its file in the same private "documents" bucket at
-- docs/<document id>/upload.pdf (beside a made document's docs/<document id>/v<N>.pdf, so a
-- purged bid takes it too). What tells it apart is this one column:
--
--   documents.source   'made'   a document made here from a template (every row until today)
--                      'upload' a PDF somebody uploaded: a finished file, never opened in the
--                               editor, never saved over, never drawn again
--
-- Additive, and safe with the code that is published now: that code never names the column, and
-- every row it writes takes the default, 'made'. The new code reads the column through a loose
-- cast and reads a database without it as "every document is made" (src/lib/document-upload.ts
-- isUploadedDocument, sourceColumnMissing); only the upload itself waits for this file, and says
-- so. No row rule, no bucket rule and no function changes: who may read, add and delete a
-- document is documents_access() as before (20261026150000, 20261110212000).
--
-- Safe to run twice.

alter table public.documents
  add column if not exists source text not null default 'made';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'documents_source_known'
       and conrelid = 'public.documents'::regclass
  ) then
    alter table public.documents
      add constraint documents_source_known check (source in ('made', 'upload'));
  end if;
end $$;

comment on column public.documents.source is
  'Owner, Dec 2, 2026: ''made'' = made here from a template; ''upload'' = a PDF somebody uploaded, kept at docs/<id>/upload.pdf in the documents bucket. An uploaded one is a finished file: never edited, never drawn again.';

-- The API reads the table's shape from its cache: tell it the column is there.
notify pgrst, 'reload schema';
