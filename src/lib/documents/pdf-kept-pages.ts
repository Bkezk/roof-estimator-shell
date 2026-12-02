/**
 * The pages of an imported PDF that are left in a document (owner, Dec 2, 2026: "when you import
 * a document i wasnt able to delete individual pages at least i want able to when i uploaded a
 * multipage pdf").
 *
 * An import is ONE module holding the library file (model.ts PdfModule); its pages were all or
 * nothing. Now the module also says which of the file's pages are left (`keptPages`, the page
 * numbers in the file, 1 first). The stored file is never rewritten, so Undo brings a page back
 * and a document saved before that day, which has no list, shows and prints every page.
 *
 * Everything that counts or draws an import's pages asks this file: the sheets on the canvas
 * (pdf-preview.tsx), the Pages list and its total (editor-helpers.ts pageSheetInfos), the page
 * numbers on screen (screen-pagination.ts) and the made PDF (document-pdf.server.ts, through
 * `pdfCopyIndices`). Pages of an import cannot be put in another order, and nothing here adds
 * that: a page that comes back goes where the file has it.
 *
 * Pure: no React, no server. Tested in pdf-kept-pages-dec02.test.ts.
 */
import {
  addModule,
  type DocPage,
  findModule,
  type PdfModule,
  removeModule,
  updateModule,
} from "./model";

/** Every page number of a file with `count` pages. A count that is not known reads as one page. */
function everyPage(count: number): number[] {
  const n = Math.max(1, Math.floor(count) || 0);
  return Array.from({ length: n }, (_, i) => i + 1);
}

/**
 * The file's pages still in the document, by their numbers in the file, in order. With no list
 * (an older document, or nothing deleted) that is every page. A number the file does not have,
 * or one said twice, is left out; a list that names no page of the file reads as every page, so
 * an import is never on the page with nothing to show and nothing to print.
 */
export function keptPdfPages(m: {
  pageCount: number;
  keptPages?: readonly number[] | undefined;
}): number[] {
  const all = everyPage(m.pageCount);
  if (!Array.isArray(m.keptPages)) return all;
  const out: number[] = [];
  for (const n of m.keptPages as readonly unknown[])
    if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= all.length)
      if (!out.includes(n)) out.push(n);
  return out.length ? out : all;
}

/**
 * The module with these pages left. When that is every page of the file again, in the file's
 * order, the list is taken off: the module is then exactly what an import with nothing deleted
 * is, so Undo back to the start leaves a document with no unsaved change.
 */
export function withKeptPages(m: PdfModule, kept: readonly number[]): PdfModule {
  const { keptPages: _old, ...rest } = m;
  const all = everyPage(m.pageCount);
  const whole = kept.length === all.length && kept.every((n, i) => n === all[i]);
  return whole ? rest : { ...rest, keptPages: [...kept] };
}

/** What Undo on the toast needs to put one page of an import back. */
export interface PdfPageUndo {
  /** The document page the import sits on, and where on it. */
  pageId: string;
  moduleIndex: number;
  /** The import as it was just before the delete. */
  module: PdfModule;
  /** The page taken out, by its number in the file. */
  page: number;
}

export interface PdfPageRemoved {
  pages: DocPage[];
  undo: PdfPageUndo;
  /** For the toast: the import's name, which of its pages this was on screen, and of how many. */
  name: string;
  n: number;
  of: number;
  /** It was the last page left, so the import itself is gone from the document. */
  importRemoved: boolean;
}

/**
 * One page of an import deleted: `page` is its number in the FILE. The other pages keep their
 * order and nothing else in the document moves. Deleting the last page left removes the import.
 * Null when there is nothing to do (no such import, or that page is already gone): the caller
 * then changes nothing.
 */
export function removePdfPage(
  pages: readonly DocPage[],
  moduleId: string,
  page: number,
): PdfPageRemoved | null {
  const a = findModule(pages, moduleId);
  if (!a) return null;
  const docPage = pages[a.pageIndex]!;
  const m = docPage.modules[a.moduleIndex]!;
  if (m.type !== "pdf") return null;
  const kept = keptPdfPages(m);
  const at = kept.indexOf(page);
  if (at < 0) return null;
  const left = kept.filter((n) => n !== page);
  return {
    pages: left.length
      ? updateModule(pages, m.id, (x) => (x.type === "pdf" ? withKeptPages(x, left) : x))
      : removeModule(pages, m.id),
    undo: { pageId: docPage.id, moduleIndex: a.moduleIndex, module: m, page },
    name: m.name,
    n: at + 1,
    of: kept.length,
    importRemoved: left.length === 0,
  };
}

/**
 * Undo of that delete: the page goes back among the import's pages where the file has it. When
 * the import itself is gone (its last page was deleted since), it comes back where it sat with
 * this one page: each later delete has an Undo of its own for its page. When the document page
 * it sat on is gone too, or the page is already back, nothing changes and the same list is
 * handed back.
 */
export function restorePdfPage(pages: readonly DocPage[], undo: PdfPageUndo): DocPage[] {
  const a = findModule(pages, undo.module.id);
  if (a) {
    const m = pages[a.pageIndex]!.modules[a.moduleIndex]!;
    if (m.type !== "pdf") return pages as DocPage[];
    const kept = keptPdfPages(m);
    if (kept.includes(undo.page) || undo.page < 1 || undo.page > Math.max(1, m.pageCount))
      return pages as DocPage[];
    const before = kept.findIndex((n) => n > undo.page);
    const next =
      before < 0
        ? [...kept, undo.page]
        : [...kept.slice(0, before), undo.page, ...kept.slice(before)];
    return updateModule(pages, m.id, (x) => (x.type === "pdf" ? withKeptPages(x, next) : x));
  }
  const pageIndex = pages.findIndex((p) => p.id === undo.pageId);
  if (pageIndex < 0) return pages as DocPage[];
  return addModule(pages, pageIndex, withKeptPages(undo.module, [undo.page]), undo.moduleIndex);
}

/** The toast after a delete: "Page 2 of “Plans” deleted", or just the name for a one-page import. */
export function pdfPageDeletedText(name: string, n: number, of: number): string {
  return of > 1 ? `Page ${n} of “${name}” deleted` : `“${name}” deleted`;
}

/** The bin on a sheet of an import: what it says it does. */
export function pdfPageDeleteTitle(name: string, n: number, of: number): string {
  return of > 1 ? `Delete page ${n} of “${name}”` : `Delete “${name}”`;
}

/**
 * The pages the PDF maker copies out of the stored file, as pdf-lib counts them (0 is the first),
 * in order: `filePages` is how many pages the file itself has when it is opened on the server.
 * An import with no list copies every page of the file, exactly as before Dec 2, 2026.
 */
export function pdfCopyIndices(
  m: { keptPages?: readonly number[] | undefined },
  filePages: number,
): number[] {
  if (!(filePages >= 1)) return [];
  return keptPdfPages({ pageCount: filePages, keptPages: m.keptPages }).map((n) => n - 1);
}
