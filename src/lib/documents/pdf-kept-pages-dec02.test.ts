/**
 * Owner, Dec 2, 2026: "when you import a document i wasnt able to delete individual pages at
 * least i want able to when i uploaded a multipage pdf."
 *
 * An imported PDF is one module holding the library file; before, its pages were all or
 * nothing (the bin took the whole file out, the page's Delete took the whole page with it).
 * Now the module says which of the file's pages are left (`keptPages`), every place that draws
 * or counts them asks pdf-kept-pages.ts, and the made PDF copies only those pages.
 *
 * Each block fails on the code before: pdf-kept-pages.ts was not there, the schema dropped the
 * list on save, the screen and the server counted every page of the file, and neither the Pages
 * list nor the canvas had a Delete for one page of an import.
 */
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { editorReducer, EMPTY_EDITOR } from "@/components/documents/editor/editor-state";
import type { Database, Json } from "@/integrations/supabase/types";

import { renderDocumentPdf } from "./document-pdf.server";
import {
  PDF_PREVIEW_MAX_PAGES,
  pageSheetInfos,
  pdfPreviewPages,
  pdfSheetLabel,
  sheetDomIndex,
  sheetInfoLabel,
  sheetInfoPages,
  totalSheetPages,
} from "./editor-helpers";
import {
  type BodyModule,
  cloneModule,
  clonePages,
  DEFAULT_OPTIONS,
  type DocModule,
  type DocPage,
  duplicatePage,
  instantiatePages,
  moduleSchema,
  pageSnippetModules,
  pageSnippetSchema,
  pagesSchema,
  type PdfModule,
  richFromText,
} from "./model";
import type { LayoutContext } from "./pdf-layout";
import {
  keptPdfPages,
  pdfCopyIndices,
  pdfPageDeletedText,
  pdfPageDeleteTitle,
  removePdfPage,
  restorePdfPage,
  withKeptPages,
} from "./pdf-kept-pages";
import { paginatePage, printedPages } from "./screen-pagination";

const flat = (path: string) => readFileSync(path, "utf8").replace(/\s+/g, " ");

const ASSET = "00000000-0000-4000-8000-0000000000aa";
/** An import as it was saved before Dec 2, 2026: no list of pages at all. */
const plans = (pageCount = 4, keptPages?: number[]): PdfModule => ({
  id: "pdf1",
  type: "pdf",
  assetId: ASSET,
  name: "Plans",
  pageCount,
  ...(keptPages ? { keptPages } : {}),
});
const body = (id: string, text: string): BodyModule => ({
  id,
  type: "body",
  text: richFromText(text),
});
/** Page 1: a letter, then the import, then a closing line. Page 2: something else. */
const doc = (pdf: PdfModule = plans()): DocPage[] => [
  { id: "p1", modules: [body("a", "Letter"), pdf, body("b", "Closing")] },
  { id: "p2", modules: [body("c", "Another page")] },
];
const pdfOf = (pages: readonly DocPage[]): PdfModule | undefined =>
  pages.flatMap((p) => p.modules).find((m): m is PdfModule => m.type === "pdf");

describe("the pages of an import that are left", () => {
  it("an older document, with no list, has every page of the file", () => {
    expect(keptPdfPages(plans(4))).toEqual([1, 2, 3, 4]);
    expect(keptPdfPages(plans(1))).toEqual([1]);
    // A count that is not known reads as one page, as the canvas has always drawn it.
    expect(keptPdfPages(plans(0))).toEqual([1]);
  });

  it("with a list, only those pages, in the list's order", () => {
    expect(keptPdfPages(plans(4, [1, 3, 4]))).toEqual([1, 3, 4]);
    expect(keptPdfPages(plans(4, [4]))).toEqual([4]);
  });

  it("a number the file does not have, or one said twice, is left out", () => {
    expect(keptPdfPages(plans(4, [0, 2, 2, 9, 3, 1.5, -1]))).toEqual([2, 3]);
    expect(
      keptPdfPages({ pageCount: 3, keptPages: ["2", null, 3] as unknown as number[] }),
    ).toEqual([3]);
  });

  it("a list that names no page of the file reads as every page, never as none", () => {
    expect(keptPdfPages(plans(3, [7, 8]))).toEqual([1, 2, 3]);
    expect(keptPdfPages(plans(3, []))).toEqual([1, 2, 3]);
  });

  it("the list is taken off again when every page is back, so nothing is left unsaved", () => {
    expect(withKeptPages(plans(3), [1, 3])).toEqual(plans(3, [1, 3]));
    const whole = withKeptPages(plans(3, [1, 3]), [1, 2, 3]);
    expect(whole).toEqual(plans(3));
    expect("keptPages" in whole).toBe(false);
    expect(JSON.stringify(whole)).toBe(JSON.stringify(plans(3)));
  });
});

describe("deleting one page of an import", () => {
  it("takes out that page only; the others keep their order and nothing else moves", () => {
    const before = doc();
    const r = removePdfPage(before, "pdf1", 2)!;
    expect(pdfOf(r.pages)!.keptPages).toEqual([1, 3, 4]);
    expect(r.importRemoved).toBe(false);
    expect([r.name, r.n, r.of]).toEqual(["Plans", 2, 4]);
    // The file's own page count is not touched: the stored file is not rewritten.
    expect(pdfOf(r.pages)!.pageCount).toBe(4);
    expect(pdfOf(r.pages)!.assetId).toBe(ASSET);
    // The letter, the closing line and the other page are where they were.
    expect(r.pages[0]!.modules.map((m) => m.id)).toEqual(["a", "pdf1", "b"]);
    expect(r.pages[0]!.modules[0]).toBe(before[0]!.modules[0]);
    expect(r.pages[1]).toBe(before[1]);
    // What was handed in is not changed.
    expect(pdfOf(before)!.keptPages).toBeUndefined();
    expect(pagesSchema.safeParse(r.pages).success).toBe(true);
  });

  it("several, one after the other", () => {
    let pages = doc();
    pages = removePdfPage(pages, "pdf1", 1)!.pages;
    const second = removePdfPage(pages, "pdf1", 3)!;
    // Page 3 of the file was the second page left of three.
    expect([second.n, second.of]).toEqual([2, 3]);
    pages = second.pages;
    expect(keptPdfPages(pdfOf(pages)!)).toEqual([2, 4]);
    expect(pdfOf(pages)!.keptPages).toEqual([2, 4]);
  });

  it("the last page left takes the import out; the page it sat on stays", () => {
    let pages = doc(plans(2));
    pages = removePdfPage(pages, "pdf1", 1)!.pages;
    const last = removePdfPage(pages, "pdf1", 2)!;
    expect(last.importRemoved).toBe(true);
    expect([last.n, last.of]).toEqual([1, 1]);
    expect(pdfOf(last.pages)).toBeUndefined();
    expect(last.pages.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(last.pages[0]!.modules.map((m) => m.id)).toEqual(["a", "b"]);
    // A one-page import goes the same way, and a page that held nothing else is left empty.
    const alone: DocPage[] = [{ id: "p", modules: [plans(1)] }];
    const gone = removePdfPage(alone, "pdf1", 1)!;
    expect(gone.importRemoved).toBe(true);
    expect(gone.pages).toEqual([{ id: "p", modules: [] }]);
  });

  it("nothing to do is said as nothing: no such import, a page already gone, another module", () => {
    expect(removePdfPage(doc(), "nope", 1)).toBeNull();
    expect(removePdfPage(doc(plans(4, [1, 3])), "pdf1", 2)).toBeNull();
    expect(removePdfPage(doc(), "pdf1", 9)).toBeNull();
    expect(removePdfPage(doc(), "a", 1)).toBeNull();
  });

  it("what the toast and the bin say", () => {
    expect(pdfPageDeletedText("Plans", 2, 4)).toBe("Page 2 of “Plans” deleted");
    expect(pdfPageDeletedText("Award letter", 1, 1)).toBe("“Award letter” deleted");
    expect(pdfPageDeleteTitle("Plans", 3, 4)).toBe("Delete page 3 of “Plans”");
    expect(pdfPageDeleteTitle("Award letter", 1, 1)).toBe("Delete “Award letter”");
  });
});

describe("Undo brings a page back", () => {
  it("where the file has it, whatever was deleted since", () => {
    const start = doc();
    const first = removePdfPage(start, "pdf1", 2)!;
    const second = removePdfPage(first.pages, "pdf1", 1)!;
    expect(keptPdfPages(pdfOf(second.pages)!)).toEqual([3, 4]);
    // The first delete's Undo, pressed after the second delete: page 2 goes before 3.
    const back = restorePdfPage(second.pages, first.undo);
    expect(pdfOf(back)!.keptPages).toEqual([2, 3, 4]);
    // Then the second delete's Undo: every page is back and the list is gone.
    const all = restorePdfPage(back, second.undo);
    expect(JSON.stringify(all)).toBe(JSON.stringify(start));
  });

  it("the import comes back where it sat when its last page was deleted", () => {
    const start = doc(plans(1));
    const gone = removePdfPage(start, "pdf1", 1)!;
    const back = restorePdfPage(gone.pages, gone.undo);
    expect(back[0]!.modules.map((m) => m.id)).toEqual(["a", "pdf1", "b"]);
    expect(JSON.stringify(back)).toBe(JSON.stringify(start));
  });

  it("an earlier Undo after the import is gone brings back that one page, not all of them", () => {
    const start = doc(plans(2));
    const first = removePdfPage(start, "pdf1", 1)!;
    const last = removePdfPage(first.pages, "pdf1", 2)!;
    const back = restorePdfPage(last.pages, first.undo);
    expect(keptPdfPages(pdfOf(back)!)).toEqual([1]);
    expect(back[0]!.modules.map((m) => m.id)).toEqual(["a", "pdf1", "b"]);
    expect(JSON.stringify(restorePdfPage(back, last.undo))).toBe(JSON.stringify(start));
  });

  it("changes nothing when the page is back already, or its document page is gone", () => {
    const start = doc();
    const r = removePdfPage(start, "pdf1", 2)!;
    expect(restorePdfPage(start, r.undo)).toBe(start);
    const gone = removePdfPage(doc(plans(1)), "pdf1", 1)!;
    const other: DocPage[] = [{ id: "p2", modules: [] }];
    expect(restorePdfPage(other, gone.undo)).toBe(other);
  });

  it("in the editor a delete is one undo step, and undone leaves nothing to save", () => {
    const loaded = editorReducer(EMPTY_EDITOR, {
      type: "load",
      doc: { title: "Made-up proposal", pages: doc(), options: { ...DEFAULT_OPTIONS } },
    });
    const del = (s: typeof loaded, page: number) =>
      editorReducer(s, {
        type: "setPages",
        op: (p) => removePdfPage(p, "pdf1", page)?.pages ?? (p as DocPage[]),
      });
    const one = del(loaded, 3);
    expect(one.past).toHaveLength(1);
    expect(one.dirty).toBe(true);
    expect(keptPdfPages(pdfOf(one.pages)!)).toEqual([1, 2, 4]);
    // Ctrl+Z: the pages as they were.
    const undone = editorReducer(one, { type: "undo" });
    expect(undone.pages).toBe(loaded.pages);
    expect(undone.dirty).toBe(false);
    // Redo: the page is gone again.
    expect(keptPdfPages(pdfOf(editorReducer(undone, { type: "redo" }).pages)!)).toEqual([1, 2, 4]);
    // The toast's Undo is a change of its own, and it too leaves nothing to save.
    const r = removePdfPage(loaded.pages, "pdf1", 3)!;
    const byToast = editorReducer(one, {
      type: "setPages",
      op: (p) => restorePdfPage(p, r.undo),
    });
    expect(byToast.past).toHaveLength(2);
    expect(byToast.dirty).toBe(false);
    // A delete of a page that is already gone is no step.
    expect(del(one, 3)).toBe(one);
  });
});

describe("the list is kept wherever a document goes", () => {
  it("a save keeps it; an older document has none and reads as before", () => {
    const saved = moduleSchema.parse(plans(4, [1, 3, 4]));
    expect(saved).toEqual(plans(4, [1, 3, 4]));
    const old = moduleSchema.parse(plans(4));
    expect("keptPages" in old).toBe(false);
    expect(keptPdfPages(old as PdfModule)).toEqual([1, 2, 3, 4]);
    // What a save writes is what was sent: pages, a revision and a restore all go through this.
    const pages = removePdfPage(doc(), "pdf1", 2)!.pages;
    expect(pagesSchema.parse(pages)).toEqual(pages);
  });

  it("a list that is not page numbers is refused", () => {
    expect(moduleSchema.safeParse({ ...plans(4), keptPages: [] }).success).toBe(false);
    expect(moduleSchema.safeParse({ ...plans(4), keptPages: [0] }).success).toBe(false);
    expect(moduleSchema.safeParse({ ...plans(4), keptPages: [1.5] }).success).toBe(false);
    expect(moduleSchema.safeParse({ ...plans(4), keptPages: "1" }).success).toBe(false);
  });

  it("a copy of the module, of the page and of the whole document carries it", () => {
    const pdf = plans(4, [2, 4]);
    expect((cloneModule(pdf) as PdfModule).keptPages).toEqual([2, 4]);
    expect(pdfOf(clonePages(doc(pdf)))!.keptPages).toEqual([2, 4]);
    expect(pdfOf(duplicatePage(doc(pdf), "p1").slice(1, 2))!.keptPages).toEqual([2, 4]);
    // A template's pages made into a new document.
    expect(pdfOf(instantiatePages(doc(pdf), DEFAULT_OPTIONS))!.keptPages).toEqual([2, 4]);
    // The copy is its own list: changing one does not change the other.
    const copy = cloneModule(pdf) as PdfModule;
    copy.keptPages!.push(1);
    expect(pdf.keptPages).toEqual([2, 4]);
  });

  it("a whole-page snippet made from a page with an import carries it, and is stored with it", () => {
    const mods = pageSnippetModules(doc(plans(4, [1, 4]))[0]!)!;
    const pdf = mods.find((m): m is PdfModule => m.type === "pdf")!;
    expect(pdf.keptPages).toEqual([1, 4]);
    expect(pdf.id).not.toBe("pdf1");
    const stored = pageSnippetSchema.parse(mods) as DocModule[];
    expect(stored.find((m): m is PdfModule => m.type === "pdf")!.keptPages).toEqual([1, 4]);
  });
});

describe("the sheets on screen follow", () => {
  const ctx = {} as LayoutContext;

  it("the page numbers count the pages that are left", () => {
    const only = (pdf: PdfModule) => paginatePage([pdf], ctx, 500);
    expect(only(plans(4)).sheets).toEqual([{ parts: [{ id: "pdf1" }], pdfPages: 4 }]);
    expect(only(plans(4, [1, 3, 4])).sheets[0]!.pdfPages).toBe(3);
    expect(printedPages(only(plans(4, [2])).sheets)).toBe(1);
    expect(printedPages(only(plans(0)).sheets)).toBe(1);
  });

  it("the Pages list has a line for each page left, numbered as they now are", () => {
    const infos = pageSheetInfos([
      {},
      { pdf: { id: "pdf1", name: "Plans", pageCount: 4, keptPages: [1, 3, 4] } },
    ]);
    expect(infos).toEqual([
      { kind: "page" },
      { kind: "pdf", name: "Plans", n: 1, of: 3, moduleId: "pdf1", page: 1 },
      { kind: "pdf", name: "Plans", n: 2, of: 3, moduleId: "pdf1", page: 3 },
      { kind: "pdf", name: "Plans", n: 3, of: 3, moduleId: "pdf1", page: 4 },
    ]);
    expect(infos.slice(1).map(sheetInfoLabel)).toEqual([
      "Plans, page 1 of 3",
      "Plans, page 2 of 3",
      "Plans, page 3 of 3",
    ]);
    expect(sheetInfoPages(infos)).toBe(4);
    expect(totalSheetPages(["p1", "p2"], { p1: infos })).toBe(5);
    // The tab over a sheet says the same.
    expect(pdfSheetLabel("Page 1", "Plans", 2, 3)).toBe("Page 1 · Plans, page 2 of 3");
  });

  it("one page left reads as the file's name alone, like a one-page import", () => {
    const infos = pageSheetInfos([
      { pdf: { id: "pdf1", name: "Plans", pageCount: 4, keptPages: [3] } },
    ]);
    expect(infos).toEqual([{ kind: "pdf", name: "Plans", n: 1, of: 1, moduleId: "pdf1", page: 3 }]);
    expect(sheetInfoLabel(infos[0]!)).toBe("Plans");
  });

  it("an older document shows every page, as before", () => {
    const infos = pageSheetInfos([{ pdf: { id: "pdf1", name: "Plans", pageCount: 3 } }]);
    expect(infos.map((s) => (s.kind === "pdf" ? s.page : null))).toEqual([1, 2, 3]);
    expect(infos.map(sheetInfoLabel)).toEqual([
      "Plans, page 1 of 3",
      "Plans, page 2 of 3",
      "Plans, page 3 of 3",
    ]);
  });

  it("a page past the ones drawn can be picked too, and comes onto the canvas after a delete", () => {
    const long = PDF_PREVIEW_MAX_PAGES + 2;
    const all = pageSheetInfos([{}, { pdf: { id: "pdf1", name: "Manual", pageCount: long } }, {}]);
    const pdfLines = all.filter((s) => s.kind === "pdf");
    expect(pdfLines).toHaveLength(long);
    expect(pdfLines.filter((s) => s.kind === "pdf" && s.drawn === false)).toHaveLength(2);
    expect(pdfLines.at(-1)).toEqual({
      kind: "pdf",
      name: "Manual",
      n: long,
      of: long,
      moduleId: "pdf1",
      page: long,
      drawn: false,
    });
    // On the canvas: the page, twelve sheets, ONE note for the two not drawn, then the text.
    expect(sheetDomIndex(all, 0)).toBe(0);
    expect(sheetDomIndex(all, 1)).toBe(1);
    expect(sheetDomIndex(all, PDF_PREVIEW_MAX_PAGES)).toBe(PDF_PREVIEW_MAX_PAGES);
    expect(sheetDomIndex(all, PDF_PREVIEW_MAX_PAGES + 1)).toBe(PDF_PREVIEW_MAX_PAGES + 1);
    expect(sheetDomIndex(all, PDF_PREVIEW_MAX_PAGES + 2)).toBe(PDF_PREVIEW_MAX_PAGES + 1);
    expect(sheetDomIndex(all, PDF_PREVIEW_MAX_PAGES + 3)).toBe(PDF_PREVIEW_MAX_PAGES + 2);
    // Two deleted: the twelve that are left are all drawn, the last two of the file among them.
    const left = keptPdfPages({ pageCount: long }).filter((n) => n !== 1 && n !== 5);
    expect(pdfPreviewPages(left.length)).toEqual({ shown: PDF_PREVIEW_MAX_PAGES, more: 0 });
    const after = pageSheetInfos([
      { pdf: { id: "pdf1", name: "Manual", pageCount: long, keptPages: left } },
    ]);
    expect(after.some((s) => s.kind === "pdf" && s.drawn === false)).toBe(false);
    expect(after.at(-1)).toMatchObject({ n: PDF_PREVIEW_MAX_PAGES, page: long });
  });
});

describe("the made PDF leaves the deleted pages out", () => {
  it("the page list handed to the PDF maker", () => {
    // pdf-lib counts from 0: pages 1, 3 and 4 of the file.
    expect(pdfCopyIndices(plans(4, [1, 3, 4]), 4)).toEqual([0, 2, 3]);
    expect(pdfCopyIndices(plans(4, [4]), 4)).toEqual([3]);
    // An older document: every page of the file, exactly as before.
    expect(pdfCopyIndices(plans(4), 4)).toEqual([0, 1, 2, 3]);
    // The file as it is opened decides what exists: a page it does not have is not asked for.
    expect(pdfCopyIndices(plans(9, [2, 9]), 4)).toEqual([1]);
    expect(pdfCopyIndices(plans(4), 0)).toEqual([]);
  });

  /** A library file of four pages, each a different width so it can be told apart afterwards. */
  const WIDTHS = [210, 220, 230, 240];
  async function fileBytes(): Promise<Uint8Array> {
    const file = await PDFDocument.create();
    for (const w of WIDTHS) file.addPage([w, 300]);
    return file.save();
  }
  function chain<T>(result: T) {
    const c: unknown = new Proxy(function () {}, {
      get(_t, key) {
        if (key === "then")
          return (onF: (v: T) => unknown, onR: (e: unknown) => unknown) =>
            Promise.resolve(result).then(onF, onR);
        return () => c;
      },
      apply() {
        return c;
      },
    });
    return c;
  }
  /** A stand-in client whose library holds that one file. */
  async function client() {
    const bytes = await fileBytes();
    return {
      from: () =>
        chain({ data: [{ id: ASSET, storage_path: "library/made-up.pdf" }], error: null }),
      storage: {
        from: () => ({
          download: async (path: string) =>
            path === "library/made-up.pdf"
              ? { data: { arrayBuffer: async () => bytes.buffer.slice(0) }, error: null }
              : { data: null, error: { message: "not found" } },
        }),
      },
    } as unknown as SupabaseClient<Database>;
  }
  const widths = async (pages: DocPage[], footer = false) => {
    const out = await PDFDocument.load(
      await renderDocumentPdf(await client(), {
        pages: pages as unknown as Json,
        options: { ...DEFAULT_OPTIONS, footer } as unknown as Json,
        variables: {} as Json,
      }),
    );
    return out.getPages().map((p) => Math.round(p.getWidth()));
  };

  it("an import with a page deleted prints the pages that are left, in order, and no other", async () => {
    // The letter (612 wide), the file without its page 2, the closing line, then page 2.
    expect(await widths(doc(plans(4, [1, 3, 4])))).toEqual([612, 210, 230, 240, 612, 612]);
    // Several deleted.
    expect(await widths(doc(plans(4, [4])))).toEqual([612, 240, 612, 612]);
  });

  it("an older document prints every page of the file, as before", async () => {
    expect(await widths(doc(plans(4)))).toEqual([612, 210, 220, 230, 240, 612, 612]);
  });

  it("what is saved after a delete on screen is what prints, footer and page count with it", async () => {
    const saved = pagesSchema.parse(removePdfPage(doc(), "pdf1", 3)!.pages);
    const printed = await widths(saved, true);
    expect(printed).toEqual([612, 210, 220, 240, 612, 612]);
    // The screen counts the same number of pages for the same document.
    const onScreen = saved.reduce(
      (n, p) => n + printedPages(paginatePage(p.modules, stubCtx(), 600).sheets),
      0,
    );
    expect(onScreen).toBe(printed.length);
  });

  /** A layout context good enough to count sheets: every character is five points wide. */
  function stubCtx(): LayoutContext {
    return {
      width: 504,
      measure: (text, _font, size) => text.length * size * 0.5,
      vars: {},
      labelOf: (k) => k,
      image: () => null,
      pricing: { bid: null } as unknown as LayoutContext["pricing"],
      inspection: null,
      marks: true,
      photos: true,
      itemPerPage: false,
    };
  }
});

describe("a page of an import has the page Delete control", () => {
  const route = flat("src/components/documents/editor-screen.tsx");
  const canvas = flat("src/components/documents/editor/page-canvas.tsx");
  const sheets = flat("src/components/documents/editor/pdf-preview.tsx");
  const helper = flat("src/components/documents/editor/delete-page.ts");

  it("in the Pages list: the same three dots and the same red Delete as a page", () => {
    // The line of a page of an import has the menu; the line of a continued sheet has none.
    const rows = route.slice(
      route.indexOf("{sheets.map((sheet, k) =>"),
      route.indexOf("{chips.length ? ("),
    );
    expect(rows).toContain(
      '{sheet.kind === "pdf" && sheet.moduleId && sheet.page ? ( <PdfPageMenu',
    );
    expect(rows).toContain(
      'deletePdfPageWithUndo( dispatch, state.pages, sheet.moduleId ?? "", sheet.page ?? 0, )',
    );
    const menu = route.slice(
      route.indexOf("function PdfPageMenu("),
      route.indexOf("function StartOverPicker("),
    );
    expect(menu).toContain('title="Page menu"');
    expect(menu).toContain("<MoreVertical ");
    expect(menu).toContain("data-pdf-page-menu={props.filePage}");
    expect(menu).toContain(
      '<DropdownMenuItem className="text-destructive" data-action="delete-pdf-page" onClick={props.onDelete} > <Trash2 className="h-4 w-4" /> Delete </DropdownMenuItem>',
    );
    // A normal page's own Delete is where it was, said the same way.
    expect(route).toContain("onClick={() => deletePageWithUndo(dispatch, state.pages, page)}");
    expect(route).toContain('<Trash2 className="h-4 w-4" /> Delete </DropdownMenuItem>');
  });

  it("the canvas tells the list which import and which page of the file each line is", () => {
    expect(canvas).toContain(
      "{ pdf: { id: pm.id, name: pm.name, pageCount: pm.pageCount, keptPages: pm.keptPages } }",
    );
    expect(canvas).toContain("docPage={props.page}");
  });

  it("on the canvas: every sheet of an import has the bin a page has, for that one page", () => {
    const at = sheets.indexOf('data-action="delete-pdf-page"');
    expect(at).toBeGreaterThan(-1);
    const button = sheets.slice(sheets.lastIndexOf("<Button", at), sheets.indexOf("</Button>", at));
    // Inside the loop over the sheets, not only on the first one.
    expect(sheets.lastIndexOf("{drawn.map((n, k) => (", at)).toBeGreaterThan(-1);
    expect(sheets.slice(sheets.lastIndexOf("{k === 0 && (", at), at)).toContain("</span> )}");
    expect(button).toContain('variant="outline"');
    expect(button).toContain("text-muted-foreground hover:text-destructive");
    expect(button).toContain("data-pdf-page={n}");
    expect(button).toContain(
      "title={`${pdfPageDeleteTitle(m.name, k + 1, kept.length)}. Undo is offered right after.`}",
    );
    expect(button).toContain("aria-label={pdfPageDeleteTitle(m.name, k + 1, kept.length)}");
    expect(button).toContain(
      "onClick={() => deletePdfPageWithUndo(env.dispatch, [props.docPage], m.id, n)}",
    );
    expect(button).toContain('<Trash2 className="h-4 w-4" />');
    // The page's own bin is the model: same look.
    const pageBin = canvas.slice(
      canvas.lastIndexOf("<Button", canvas.indexOf('data-action="delete-page"')),
      canvas.indexOf("</Button>", canvas.indexOf('data-action="delete-page"')),
    );
    expect(pageBin).toContain('variant="outline"');
    expect(pageBin).toContain("text-muted-foreground hover:text-destructive");
  });

  it("the sheets are the pages that are left, and the tab and the count say so", () => {
    expect(sheets).toContain("const kept = keptPdfPages(m);");
    expect(sheets).toContain("const { shown, more } = pdfPreviewPages(kept.length);");
    expect(sheets).toContain("const drawn = kept.slice(0, Math.max(1, shown));");
    expect(sheets).toContain(
      "{pdfSheetLabel(pageTabLabel(props.pageIndex), m.name, k + 1, kept.length)}",
    );
    // Each sheet is kept by its page's number in the file, and draws that page of the file.
    expect(sheets).toContain("key={n}");
    expect(sheets).toContain("const page = await file.getPage(n);");
    expect(sheets).not.toContain("m.pageCount");
    // The pages not drawn are counted, and the note says where one of them is deleted.
    expect(sheets).toContain("use its line in the Pages list on the Document tab.");
  });

  it("the delete is the one way, with Undo on the toast, like a page", () => {
    const fn = helper.slice(helper.indexOf("export function deletePdfPageWithUndo("));
    expect(fn).toContain("const removed = removePdfPage(pages, moduleId, filePage);");
    expect(fn).toContain("if (!removed) return;");
    expect(fn).toContain('type: "setPages"');
    expect(fn).toContain("toast(pdfPageDeletedText(removed.name, removed.n, removed.of), {");
    expect(fn).toContain('label: "Undo",');
    expect(fn).toContain("restorePdfPage(p, undo)");
    // Nothing is asked first, as for a page.
    expect(fn).not.toContain("confirm");
  });

  it("the screen's numbering and the PDF maker both ask the one rule", () => {
    expect(flat("src/lib/documents/screen-pagination.ts")).toContain(
      "pdfPages: keptPdfPages(seg.module).length",
    );
    const server = flat("src/lib/documents/document-pdf.server.ts");
    expect(server).toContain("const left = pdfCopyIndices(seg.module, asset.getPageCount());");
    expect(server).toContain("const copied = await pdf.copyPages(asset, left);");
    expect(server).not.toContain("asset.getPageIndices()");
  });

  it("the whole import still moves up and down and is taken out as before; its pages get no new order", () => {
    expect(sheets).toContain('title="Move this PDF up"');
    expect(sheets).toContain('title="Move this PDF down"');
    expect(sheets).toContain("op: (p) => moveModule(p, m.id, -1)");
    expect(sheets).toContain('title="Take this PDF out of the document (it stays in the library)"');
    // The only thing a sheet of an import can do to its own page is delete it.
    expect(sheets.split("deletePdfPageWithUndo(")).toHaveLength(2);
    expect(sheets).not.toContain("withKeptPages(");
  });
});
