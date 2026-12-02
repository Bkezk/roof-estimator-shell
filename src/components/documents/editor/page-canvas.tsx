/**
 * The page canvas: a grey ground with one white US-Letter sheet per page (816 × 1056 px at 96
 * dpi, 0.75 in padding), a "Page N" tab above each like CenterPoint, the dotted page-break guide
 * at options.pageBreakIn inches when the footer is on, and under each sheet "Insert PDF" (the PDF
 * library dialog, with Upload PDF) and "Add Page" (inserts after that page). The sheet shrinks to
 * fit a narrow canvas. Clicking a sheet selects it (the Modules tab adds there); a module tile or
 * a saved snippet dragged from the Modules tab drops onto a sheet where the pointer is (owner,
 * Oct 28): a thin line shows the gap it will take while dragging, by the midpoint rule
 * (drop-index.ts). A snippet that holds a whole page drags the same way since Dec 2, 2026 and
 * lands as its modules in their order (snippet-drop.ts).
 * HTML5 drag does not fire on most phones; the tab's + buttons stay the touch path and add to
 * the bottom of the selected page (a page snippet's + adds a new page).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BookmarkPlus, FilePlus2, FileUp, Loader2, Trash2 } from "lucide-react";

import {
  continuedTabLabel,
  IMPORT_ACCEPT,
  importFileKind,
  MODULE_DRAG_TYPE,
  OTHER_IMPORT_TEXT,
  PUBLISHER_IMPORT_TEXT,
  breakOffsets,
  packIntoSegments,
  type SheetSegment,
  pageBreakPx,
  pageDomId,
  pageSheetInfos,
  pageTabLabel,
  pricingSourceFromVariables,
  SHEET_OF_ATTR,
  type SheetInfo,
  SHEET,
  sheetContentLimit,
  sheetScale,
  SNIPPET_DRAG_TYPE,
} from "@/lib/documents/editor-helpers";
import {
  CONTENT_WIDTH,
  contentHeightFor,
  type LayoutContext,
  MODULE_GAP,
} from "@/lib/documents/pdf-layout";
import {
  cutPx,
  type ModuleCut,
  paginatePage,
  printedPages,
  type ScreenSheet,
} from "@/lib/documents/screen-pagination";
import { displayVariables, pricingSource, storedInspection } from "@/lib/documents/server-pure";
import { variableLabel } from "@/lib/documents/variables";
import {
  addModule,
  addModules,
  addPage,
  canDeletePage,
  type DocModule,
  type DocOptions,
  type DocPage,
  insertPageSnippet,
  MAX_PAGES,
  MODULE_TYPES,
  type ModuleType,
  newId,
  newModule,
  newPdfModule,
} from "@/lib/documents/model";
import { docxModules, readDocx, wordImportToast } from "@/lib/documents/docx-import";
import { snippetById, snippetModules } from "@/lib/documents/snippet-drop";
import {
  deleteDocumentAsset,
  listDocumentAssets,
  uploadDocumentAsset,
  uploadDocumentImage,
} from "@/lib/documents.functions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { assetsKey, type DocumentAssetRow, errText } from "../document-types";
import { deletePageWithUndo } from "./delete-page";
import { dropIndexFromY } from "./drop-index";
import { type EditorEnv, useEditorEnv } from "./editor-context";
import { scrollToModule, scrollToPage } from "./editor-dom";
import { ModuleView } from "./module-view";
import { PdfSheets } from "./pdf-preview";
import { ScaledSheet } from "./scaled-sheet";

/** The print styles the rich text boxes need (Tailwind's preflight strips them). */
const DOC_PROSE_CSS = `
.document-sheet { font-family: Helvetica, Arial, sans-serif; font-size: 10.5pt; line-height: 1.35; }
.document-sheet .doc-prose p { margin: 0 0 4pt; min-height: 1.35em; }
.document-sheet .doc-prose p:has(> br:only-child) { min-height: 0; height: 6pt; line-height: 6pt; margin: 0; }
.document-sheet .doc-prose h1 { font-size: 18pt; font-weight: 700; margin: 6pt 0 3pt; line-height: 1.35; }
.document-sheet .doc-prose h2 { font-size: 14pt; font-weight: 700; margin: 6pt 0 3pt; line-height: 1.35; }
.document-sheet .doc-prose h3 { font-size: 12pt; font-weight: 700; margin: 6pt 0 3pt; line-height: 1.35; }
.document-sheet .doc-prose > :first-child { margin-top: 0; }
.document-sheet .doc-prose ul { list-style: disc; padding-left: 18pt; margin: 0; }
.document-sheet .doc-prose ol { list-style: decimal; padding-left: 18pt; margin: 0; }
.document-sheet .doc-prose li p { margin: 0 0 4pt; }
.document-sheet .doc-prose u { text-decoration: underline; }
.document-sheet .doc-prose .ProseMirror-selectednode { outline: 2px solid #60a5fa; }
.document-sheet .doc-prose strong { font-weight: 700; }
`;

export function PageCanvas(props: {
  pages: DocPage[];
  options: DocOptions;
  selectedPageId: string | null;
}) {
  const env = useEditorEnv();
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pdfFor, setPdfFor] = useState<number | null>(null);
  // "Import Word" (owner, Nov 10): the page the picked .docx goes after, and the read in flight.
  const wordAfter = useRef(0);
  const [importing, setImporting] = useState(false);
  const uploadImageFn = useServerFn(uploadDocumentImage);
  const importWord = async (file: File) => {
    if (props.pages.length >= MAX_PAGES) {
      toast.error(`A document holds ${MAX_PAGES} pages at most. Delete a page first.`);
      return;
    }
    setImporting(true);
    try {
      const read = await readDocx(new Uint8Array(await file.arrayBuffer()));
      const skipped = [...read.skipped];
      const owner = env.documentId
        ? { documentId: env.documentId }
        : env.templateId
          ? { templateId: env.templateId }
          : null;
      // Each picture is stored with this document (or template), like an uploaded one.
      const refs: Array<{ path: string; width: number; height: number } | null> = [];
      for (const b of read.blocks) {
        if (b.kind !== "image") continue;
        if (!owner) {
          refs.push(null);
          continue;
        }
        try {
          let bin = "";
          for (let k = 0; k < b.image.bytes.length; k += 0x8000)
            bin += String.fromCharCode(...b.image.bytes.subarray(k, k + 0x8000));
          refs.push(
            await uploadImageFn({
              data: {
                ...owner,
                fileName: b.image.name,
                base64: btoa(bin),
                width: b.image.width,
                height: b.image.height,
              },
            }),
          );
        } catch (e) {
          refs.push(null);
          skipped.push(`a picture that could not be stored (${errText(e)})`);
        }
      }
      if (!owner && refs.length)
        skipped.push("its pictures (save this template once, then import the file again)");
      const modules = docxModules(
        read.blocks,
        (k) => refs[k] ?? null,
        () => newId(),
      );
      if (!modules.length) throw new Error("nothing in it could be brought across");
      const landed = insertPageSnippet(props.pages, wordAfter.current, modules);
      if (!landed) throw new Error(`a document holds ${MAX_PAGES} pages at most`);
      env.dispatch({ type: "setPages", op: () => landed.pages });
      toast.success(wordImportToast(file.name, landed.index + 1, skipped), { duration: 15000 });
      window.setTimeout(() => scrollToPage(landed.pageId), 80);
    } catch (e) {
      toast.error(`Could not import the Word document: ${errText(e)}`, { duration: 12000 });
    } finally {
      setImporting(false);
    }
  };
  // How many sheets each page takes on screen (its modules packed up to the page break), so
  // the sheets' running numbers match what prints.
  const [sheetCounts, setSheetCounts] = useState<Record<string, number>>({});
  const onSheetCount = useCallback((pageId: string, n: number) => {
    setSheetCounts((prev) => (prev[pageId] === n ? prev : { ...prev, [pageId]: n }));
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setScale(sheetScale(el.clientWidth)));
    ro.observe(el);
    setScale(sheetScale(el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const guide = pageBreakPx(props.options);
  let running = 0;
  return (
    <div
      ref={hostRef}
      // overflow-x: below SHEET_SCALE_MIN the sheet is wider than a phone and scrolls sideways.
      className="min-h-full overflow-x-auto bg-muted/40 px-4 py-4"
      data-document-canvas
    >
      <style>{DOC_PROSE_CSS}</style>
      <div
        className="mx-auto flex flex-col items-center gap-6"
        style={{ width: SHEET.width * scale }}
      >
        {props.pages.map((page, i) => {
          const startNumber = running + 1;
          running += Math.max(1, sheetCounts[page.id] ?? 1);
          return (
            <div key={page.id} className="w-full">
              <PageSheets
                page={page}
                index={i}
                selected={props.selectedPageId === page.id}
                guide={guide}
                scale={scale}
                startNumber={startNumber}
                onSheetCount={onSheetCount}
              />
              <div className="mt-2 flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  title="Bring a file in after this page: a PDF (its pages print as they are), or a Word document (it becomes a page you can edit). A PDF already in the library can be picked too."
                  disabled={importing}
                  onClick={() => setPdfFor(i)}
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileUp className="h-4 w-4" />
                  )}
                  Import document
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  title="Add a blank page after this one"
                  onClick={() =>
                    env.dispatch({
                      type: "setPages",
                      op: (pages) => {
                        const next = addPage(pages, i + 1);
                        return next;
                      },
                    })
                  }
                >
                  <FilePlus2 className="h-4 w-4" />
                  Add Page
                </Button>
                <div className="ml-auto flex items-center gap-2">
                  {env.onSavePage && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      title={`Save page ${i + 1} as a snippet: the whole page, to add again as a new page from the Modules tab`}
                      disabled={page.modules.length === 0}
                      onClick={() => env.onSavePage?.(page)}
                    >
                      <BookmarkPlus className="h-4 w-4" />
                      Save page as snippet
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="px-2 text-muted-foreground hover:text-destructive"
                    data-action="delete-page"
                    title={`Delete page ${i + 1}. Undo is offered right after.`}
                    aria-label={`Delete page ${i + 1}`}
                    disabled={!canDeletePage(props.pages, page)}
                    onClick={() => deletePageWithUndo(env.dispatch, props.pages, page)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <InsertPdfDialog
        open={pdfFor !== null}
        onOpenChange={(o) => {
          if (!o) setPdfFor(null);
        }}
        onWord={(file) => {
          wordAfter.current = pdfFor ?? 0;
          setPdfFor(null);
          void importWord(file);
        }}
        onInsert={(asset) => {
          const at = pdfFor ?? 0;
          env.dispatch({
            type: "setPages",
            op: (pages) =>
              addModule(
                pages,
                at,
                newPdfModule({ id: asset.id, name: asset.name, pageCount: asset.page_count }),
              ),
          });
          setPdfFor(null);
          toast.success("PDF inserted");
        }}
      />
    </div>
  );
}

/** The gap between modules on a sheet, in px: the PDF's MODULE_GAP (10 pt) at 96 dpi. */
const MODULE_GAP_PX = (MODULE_GAP * 4) / 3;

/**
 * One page's sheets: its modules are measured as they render and packed up to the page break
 * (owner, Oct 26: "the page breaks should start a new page to see what it looks like rather
 * than have it continue the page"); what does not fit starts the next sheet, labelled "Page N ·
 * continued". A picture module (a Checklist item, a Repair List, a Photo Grid) is cut between
 * its rows where the PDF cuts it, and continues on the next sheet (owner, Oct 29: "when the page
 * breaks and a new page starts it should reflect that in the visual"); the rows that may start a
 * sheet carry `data-break` (module-view.tsx). A text module is never split on screen (the PDF
 * splits text more finely, so a long letter may print on fewer pages than it shows here); one
 * taller than a sheet stays with what precedes it and overflows the sheet (editor-helpers.ts
 * packIntoSegments).
 */
function PageSheets(props: {
  page: DocPage;
  index: number;
  selected: boolean;
  guide: number | null;
  scale: number;
  startNumber: number;
  onSheetCount: (pageId: string, n: number) => void;
}) {
  const env = useEditorEnv();
  const [heights, setHeights] = useState<Record<string, number>>({});
  // Where each module may be cut across sheets (px from its top; Oct 29, packIntoSegments).
  const [breaks, setBreaks] = useState<Record<string, number[]>>({});
  const observer = useRef<ResizeObserver | null>(null);
  const elements = useRef(new Map<string, HTMLDivElement>());
  const measureRef = useCallback((id: string) => {
    return (el: HTMLDivElement | null) => {
      const prev = elements.current.get(id);
      if (prev && prev !== el) observer.current?.unobserve(prev);
      if (!el) {
        elements.current.delete(id);
        return;
      }
      elements.current.set(id, el);
      if (typeof ResizeObserver === "undefined") return;
      if (!observer.current)
        observer.current = new ResizeObserver((entries) => {
          setHeights((cur) => {
            let next = cur;
            for (const e of entries) {
              const mid = (e.target as HTMLElement).dataset["measureId"];
              const h = (e.target as HTMLElement).offsetHeight;
              if (mid && next[mid] !== h) next = { ...next, [mid]: h };
            }
            return next;
          });
          setBreaks((cur) => {
            let next = cur;
            for (const e of entries) {
              const target = e.target as HTMLElement;
              const mid = target.dataset["measureId"];
              if (!mid) continue;
              const box = target.getBoundingClientRect();
              const scale = target.offsetHeight > 0 ? box.height / target.offsetHeight : 1;
              const tops = Array.from(target.querySelectorAll<HTMLElement>("[data-break]")).map(
                (b) => b.getBoundingClientRect().top,
              );
              const offs = breakOffsets(box.top, tops, scale);
              const was = next[mid] ?? [];
              if (was.length !== offs.length || was.some((v, i) => v !== offs[i]))
                next = { ...next, [mid]: offs };
            }
            return next;
          });
        });
      observer.current.observe(el);
    };
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);

  // The PDF's own pagination (Nov 6, screen-pagination.ts) once its text metrics have loaded:
  // the same layout context the server builds — the variables, the pictures' sizes as the
  // canvas reported them, the pricing and inspection sources, the options.
  const ctx = useMemo<LayoutContext | null>(() => {
    if (!env.measure) return null;
    const measure = env.measure;
    return {
      width: CONTENT_WIDTH,
      measure,
      vars: displayVariables(env.variables),
      labelOf: variableLabel,
      image: (_ref, key) => env.imageSizes[key] ?? null,
      pricing:
        env.mode === "template"
          ? pricingSourceFromVariables(env.variables, true)
          : pricingSource(env.variables),
      inspection: storedInspection(env.variables),
      marks: env.options.marks,
      photos: env.options.photos,
      itemPerPage: env.options.itemPerPage,
    };
  }, [env.measure, env.variables, env.imageSizes, env.mode, env.options]);
  const screen = useMemo(
    () => (ctx ? paginatePage(props.page.modules, ctx, contentHeightFor(env.options)) : null),
    [ctx, props.page.modules, env.options],
  );

  const limit = sheetContentLimit(env.options);
  /** A part's cut, from points in the PDF to pixels in the module as drawn (cutPx). */
  const px = (id: string, cut: ModuleCut): number => {
    const el = elements.current.get(id);
    const h = heights[id] ?? el?.offsetHeight ?? 0;
    return cutPx(cut, screen?.totals[id] ?? 0, h, el ? locateCut(el, cut, props.scale) : {});
  };
  const sheets: ScreenSheet[] = screen
    ? screen.sheets
    : // Until the metrics load: packed by the heights measured on screen, as before.
      packIntoSegments(
        props.page.modules.map((m) => ({
          id: m.id,
          height: heights[m.id],
          breaks: breaks[m.id],
          // "One checklist item per page": every Checklist item starts a sheet (the PDF, a page).
          breakBefore: m.type === "repairItem" && env.options.itemPerPage,
        })),
        limit,
        MODULE_GAP_PX,
      ).map((segs) => ({ parts: segs.map((seg) => ({ id: seg.id, px: seg })) }));
  const groups: SheetSegment[][] = sheets.map((sheet) =>
    sheet.parts.map((part) => {
      if (part.px) return part.px;
      if (part.from === undefined && part.to === undefined) return { id: part.id };
      const h = heights[part.id] ?? elements.current.get(part.id)?.offsetHeight ?? 0;
      return {
        id: part.id,
        from: part.from ? px(part.id, part.from) : 0,
        to: part.to ? px(part.id, part.to) : h,
      };
    }),
  );
  const printed = printedPages(sheets);
  const { onSheetCount } = props;
  const pageId = props.page.id;
  useEffect(() => {
    onSheetCount(pageId, printed);
  }, [printed, pageId, onSheetCount]);
  // Every sheet of this page, for the Document tab's Pages list (an inserted PDF: one per page).
  const infos = pageSheetInfos(
    sheets.map((sheet) => {
      const id = sheet.pdfPages ? sheet.parts[0]?.id : undefined;
      const pm = id ? props.page.modules.find((x) => x.id === id) : undefined;
      // The import itself and the pages of it that are left (Dec 2, 2026): the list then has a
      // line, with its own Delete, for every one of them (editor-helpers.ts pageSheetInfos).
      return pm?.type === "pdf"
        ? { pdf: { id: pm.id, name: pm.name, pageCount: pm.pageCount, keptPages: pm.keptPages } }
        : {};
    }),
  );
  const infoKey = JSON.stringify(infos);
  const { onSheets } = env;
  useEffect(() => {
    onSheets?.(pageId, JSON.parse(infoKey) as SheetInfo[]);
  }, [infoKey, pageId, onSheets]);
  /** The printed page number each sheet starts at (an inserted PDF takes its own pages). */
  const numbers: number[] = [];
  sheets.reduce((n, sheet) => {
    numbers.push(n);
    return n + (sheet.pdfPages ?? 1);
  }, props.startNumber);

  return (
    <>
      {groups.map((segments, part) => {
        // An inserted PDF: each of its pages is a sheet of its own in the lineup.
        const pdfId = sheets[part]?.pdfPages ? sheets[part]!.parts[0]?.id : undefined;
        const pdfAt = pdfId ? props.page.modules.findIndex((x) => x.id === pdfId) : -1;
        const pdf = pdfAt >= 0 ? props.page.modules[pdfAt] : undefined;
        if (pdf?.type === "pdf")
          return (
            <PdfSheets
              key={pdf.id}
              module={pdf}
              pageId={props.page.id}
              docPage={props.page}
              pageIndex={props.index}
              moduleIndex={pdfAt}
              first={part === 0}
              selected={props.selected}
              scale={props.scale}
            />
          );
        return (
          <div
            key={part}
            className={part > 0 ? "mt-4" : undefined}
            {...{ [SHEET_OF_ATTR]: props.page.id }}
          >
            <div className="mb-1 flex items-end gap-2">
              <button
                type="button"
                className={cn(
                  "rounded-t-md border border-b-0 px-3 py-1 text-xs font-medium",
                  props.selected
                    ? "bg-card text-card-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
                title="Select this page (the Modules tab adds here)"
                onClick={() => env.dispatch({ type: "selectPage", pageId: props.page.id })}
              >
                {sheets[part]?.pdfPages
                  ? `${pageTabLabel(props.index)} · inserted PDF`
                  : continuedTabLabel(props.index, part)}
              </button>
              {part === 0 && props.page.modules.length === 0 ? (
                <span className="pb-1 text-xs text-muted-foreground">
                  Empty page — add a module from the Modules tab
                </span>
              ) : null}
            </div>
            <ScaledSheet scale={props.scale}>
              <Sheet
                page={props.page}
                index={props.index}
                part={part}
                segments={segments}
                measureRef={measureRef}
                printedNumber={numbers[part] ?? props.startNumber + part}
                selected={props.selected}
                guide={props.guide}
              />
            </ScaledSheet>
          </div>
        );
      })}
    </>
  );
}

/**
 * Where a PDF cut falls inside a module as drawn (layout px from the module's top; the sheet is
 * shown scaled, so client rects are divided by `scale`): a text cut names a block and a wrapped
 * line, found in the one text box the module draws; rows that may start a sheet (`[data-break]`)
 * give their tops for the nearest-row rule (screen-pagination.ts cutPx).
 */
function locateCut(
  el: HTMLElement,
  cut: ModuleCut,
  scale: number,
): { linePx?: number | undefined; rowTops?: number[] | undefined } {
  const k = scale > 0 ? scale : 1;
  const top = el.getBoundingClientRect().top;
  const out: { linePx?: number | undefined; rowTops?: number[] | undefined } = {};
  const boxes = el.querySelectorAll(".ProseMirror");
  if (cut.block !== undefined && boxes.length === 1) {
    const blocks = boxes[0]!.querySelectorAll<HTMLElement>("p, h1, h2, h3, hr");
    const block = blocks[cut.block];
    if (block) {
      const lineH = parseFloat(getComputedStyle(block).lineHeight) || 0;
      out.linePx = (block.getBoundingClientRect().top - top) / k + (cut.line ?? 0) * lineH;
    }
  }
  const rows = Array.from(el.querySelectorAll<HTMLElement>("[data-break]")).map(
    (r) => (r.getBoundingClientRect().top - top) / k,
  );
  if (rows.length) out.rowTops = rows;
  return out;
}

function Sheet(props: {
  page: DocPage;
  index: number;
  /** Which sheet of the page this is (0 = the first; the Pages list scrolls to it). */
  part: number;
  /** The modules on this sheet; a cut one is the part from `from` to `to` px (packIntoSegments). */
  segments: SheetSegment[];
  measureRef: (id: string) => (el: HTMLDivElement | null) => void;
  printedNumber: number;
  selected: boolean;
  guide: number | null;
}) {
  const env = useEditorEnv();
  const columnRef = useRef<HTMLDivElement>(null);
  // While a tile or a snippet is dragged over this sheet: the page index it would take and the
  // insertion line's top, in sheet px (null when nothing hovers).
  const [drop, setDrop] = useState<{ at: number; top: number } | null>(null);
  const placed = props.segments
    .map((seg) => ({ seg, i: props.page.modules.findIndex((m) => m.id === seg.id) }))
    .filter((x) => x.i >= 0);
  const shown = placed.map((x) => x.i);

  /** The gap under the pointer: which page index a drop inserts at, and where the line draws. */
  const dropTarget = (clientY: number): { at: number; top: number } => {
    const column = columnRef.current;
    const wrappers = column
      ? Array.from(column.querySelectorAll<HTMLElement>(":scope > [data-module-id]"))
      : [];
    const k = dropIndexFromY(
      clientY,
      wrappers.map((w) => {
        const r = w.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      }),
    );
    // k counts this sheet's wrappers; the page index is the k-th shown module's, or after the last.
    const at = k < shown.length ? shown[k]! : shown.length ? shown[shown.length - 1]! + 1 : 0;
    const before = wrappers[k];
    const last = wrappers[wrappers.length - 1];
    const top = before
      ? before.offsetTop - MODULE_GAP_PX / 2
      : last
        ? last.offsetTop + last.offsetHeight + MODULE_GAP_PX / 2
        : (column?.offsetTop ?? SHEET.pad);
    return { at, top };
  };

  return (
    <div
      id={props.part === 0 ? pageDomId(props.page.id) : undefined}
      // The paper: white with black ink in both themes (dark-mode.test.ts allowlist).
      className={cn(
        "document-sheet relative bg-white text-black shadow-md ring-1 ring-black/10",
        props.selected && "ring-2 ring-primary",
        drop !== null && "ring-2 ring-primary ring-offset-2",
      )}
      style={{ width: SHEET.width, minHeight: SHEET.height, padding: SHEET.pad }}
      onMouseDown={() => {
        if (!props.selected) env.dispatch({ type: "selectPage", pageId: props.page.id });
      }}
      onDragOver={(e) => {
        if (!carriesModule(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        const next = dropTarget(e.clientY);
        setDrop((cur) => (cur && cur.at === next.at && cur.top === next.top ? cur : next));
      }}
      onDragLeave={(e) => {
        // Moving onto a child fires this too; the line stays until the pointer leaves the sheet.
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setDrop(null);
      }}
      onDrop={(e) => {
        setDrop(null);
        if (!carriesModule(e.dataTransfer)) return;
        e.preventDefault();
        const { at } = dropTarget(e.clientY);
        let modules: DocModule[] | null;
        try {
          modules = droppedModules(e.dataTransfer, env.snippets);
        } catch (err) {
          toast.error(errText(err));
          return;
        }
        if (!modules?.length) return;
        const dropped = modules;
        // One change to the pages whatever was dropped (a tile, a one-module snippet, a page
        // snippet's modules in their order), so Undo takes the whole drop back in one step.
        env.dispatch({
          type: "setPages",
          op: (pages) => addModules(pages, props.index, dropped, at),
        });
        env.dispatch({ type: "selectPage", pageId: props.page.id });
        window.setTimeout(() => scrollToModule(dropped[0]!.id), 50);
      }}
    >
      {drop !== null ? (
        <div
          data-drop-line
          className="pointer-events-none absolute z-10 h-0.5 rounded-full bg-sky-500 dark:bg-sky-400"
          style={{ top: drop.top - 1, left: SHEET.pad, right: SHEET.pad }}
          title="The module lands here"
        />
      ) : null}
      {props.guide !== null ? (
        // The band under the page break is the printed page's own empty bottom (the footer
        // sits at the foot of the paper): shaded with its name (owner, Nov 6: "visually why
        // not just start a new page there"), so it reads as margin, not as room to type.
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 border-t-2 border-dotted border-sky-400 bg-neutral-100 dark:bg-neutral-100"
          style={{ top: props.guide }}
          title="Page break: nothing prints below this line but the footer"
          data-footer-area
        >
          <span className="absolute right-2 -top-4 text-[10px] text-sky-500">page break</span>
          <span className="absolute left-1/2 top-2 -translate-x-1/2 text-[10px] uppercase tracking-wide text-neutral-400">
            footer area · nothing prints here
          </span>
        </div>
      ) : null}
      <div ref={columnRef} className="flex flex-col" style={{ gap: MODULE_GAP_PX }}>
        {placed.map(({ seg, i }) => {
          const m = props.page.modules[i]!;
          const from = seg.from ?? 0;
          const cut = seg.to !== undefined;
          // The part of a module cut across sheets (Oct 29): a window `to - from` tall onto the
          // whole module, shifted up by `from`. Only the first part is measured — a later one is a
          // second copy drawn for its rows, and measuring it would feed the packing back on itself.
          return (
            <div
              key={`${m.id}:${from}`}
              data-module-id={m.id}
              data-segment={from > 0 ? "continued" : undefined}
              // overflow: clip, not hidden — a hidden box still scrolls to keep the caret in
              // view while typing, which showed the module's tail in its first part (Nov 6).
              style={cut ? { height: seg.to! - from, overflow: "clip" } : undefined}
            >
              <div
                ref={from === 0 ? props.measureRef(m.id) : undefined}
                data-measure-id={from === 0 ? m.id : undefined}
                style={from > 0 ? { transform: `translateY(-${from}px)` } : undefined}
              >
                <ModuleView
                  module={m}
                  index={i}
                  count={props.page.modules.length}
                  pageIndex={props.index}
                />
              </div>
            </div>
          );
        })}
        {props.page.modules.length === 0 ? (
          <div className="rounded-sm border-2 border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-400">
            Drop a module here, or use + on the Modules tab.
          </div>
        ) : null}
      </div>
      {env.options.footer ? (
        <div className="pointer-events-none absolute bottom-6 left-0 right-0 flex justify-between px-[72px] text-[9pt] text-neutral-500">
          <span>{env.variables["account.name"] ?? ""}</span>
          <span>Page {props.printedNumber}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Whether a drag carries something the sheet takes: a Modules tab tile or a saved snippet. */
function carriesModule(dt: DataTransfer): boolean {
  const types = Array.from(dt.types);
  return types.includes(MODULE_DRAG_TYPE) || types.includes(SNIPPET_DRAG_TYPE);
}

/**
 * What a drop carries, in the order it lands: a fresh module of a tile's type (a PDF goes
 * through Insert PDF), or fresh copies (new ids, like the row's +) of what the saved snippet
 * holds whose id the drag names: its one module, or a page snippet's modules in their order
 * (owner, Dec 2, 2026: "you should be able to click and drag to place snippets like the other
 * modules"; snippet-drop.ts). Null when the drag was not one of ours; throws when the snippet
 * is no longer in the list.
 */
function droppedModules(dt: DataTransfer, snippets: EditorEnv["snippets"]): DocModule[] | null {
  const type = dt.getData(MODULE_DRAG_TYPE);
  if (type) {
    if (!(MODULE_TYPES as readonly string[]).includes(type) || type === "pdf") return null;
    return [newModule(type as ModuleType)];
  }
  const snippetId = dt.getData(SNIPPET_DRAG_TYPE);
  if (snippetId) return snippetModules(snippetById(snippets, snippetId));
  return null;
}

/** The PDF library: pick one to insert, or upload another. */
export function InsertPdfDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (asset: DocumentAssetRow) => void;
  /** A Word document was picked: it becomes a new page (the canvas reads it). */
  onWord: (file: File) => void;
}) {
  const qc = useQueryClient();
  const listFn = useServerFn(listDocumentAssets);
  const uploadFn = useServerFn(uploadDocumentAsset);
  const deleteFn = useServerFn(deleteDocumentAsset);
  const fileRef = useRef<HTMLInputElement>(null);
  const assets = useQuery({
    queryKey: assetsKey,
    queryFn: () => listFn(),
    enabled: props.open,
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(new Error("Could not read the file"));
        r.onload = () => {
          const s = String(r.result ?? "");
          resolve(s.slice(s.indexOf(",") + 1));
        };
        r.readAsDataURL(file);
      });
      return uploadFn({ data: { name: file.name.replace(/\.pdf$/i, ""), base64 } });
    },
    onSuccess: async (row) => {
      await qc.invalidateQueries({ queryKey: assetsKey });
      toast.success("PDF added to the library");
      props.onInsert(row);
    },
    onError: (e) => toast.error(`Could not upload the PDF: ${errText(e)}`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: assetsKey }),
    onError: (e) => toast.error(`Could not delete the PDF: ${errText(e)}`),
  });
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import document</DialogTitle>
          <DialogDescription>
            Upload a PDF or a Word document, or pick a PDF already in the library. A PDF comes in as
            its own pages, printed as they are. A Word document (.docx) becomes a new page you can
            edit. For a Publisher file, export it to PDF in Publisher first.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {assets.isLoading ? (
            <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading the library…
            </div>
          ) : assets.isError ? (
            <div className="p-2 text-sm text-destructive">
              Could not load the library: {errText(assets.error)}
            </div>
          ) : (assets.data ?? []).length === 0 ? (
            <div className="p-2 text-sm text-muted-foreground">
              The library is empty. Upload a file below.
            </div>
          ) : (
            (assets.data ?? []).map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-accent/50"
              >
                <button
                  type="button"
                  className="flex flex-1 items-center gap-2 text-left"
                  title="Insert this PDF"
                  onClick={() => props.onInsert(a)}
                >
                  <FileUp className="h-4 w-4 text-muted-foreground" />
                  <span className="flex-1 truncate">{a.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.page_count} {a.page_count === 1 ? "page" : "pages"} ·{" "}
                    {Math.max(1, Math.round(a.size_bytes / 1024))} KB
                  </span>
                </button>
                <button
                  type="button"
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  title="Delete from the library (documents that already use it keep it)"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(a.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
        <DialogFooter>
          <input
            ref={fileRef}
            type="file"
            accept={IMPORT_ACCEPT}
            className="hidden"
            data-input="import-document"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const kind = importFileKind(f.name, f.type);
              if (kind === "pdf") upload.mutate(f);
              else if (kind === "word") props.onWord(f);
              else
                toast.error(kind === "publisher" ? PUBLISHER_IMPORT_TEXT : OTHER_IMPORT_TEXT, {
                  duration: 20000,
                });
            }}
          />
          <Button
            type="button"
            variant="outline"
            title="A PDF goes into the library and is inserted; a Word document becomes a new page"
            disabled={upload.isPending}
            onClick={() => fileRef.current?.click()}
          >
            {upload.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileUp className="h-4 w-4" />
            )}
            Upload file
          </Button>
          <Button type="button" variant="ghost" onClick={() => props.onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
