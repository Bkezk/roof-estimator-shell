/**
 * An inserted PDF on the canvas: each of its pages is a sheet of its own in the page lineup
 * (owner, Nov 10: "the pdf pages should just be in the page lineup normally" — it used to be one
 * sheet holding a grey bar with the file's name, then one tall sheet with every page stacked in
 * it). Each page is drawn with pdf.js (the Takeoff page's loader, browser only) to the sheet's
 * full width, edge to edge, as it prints: the server splices the PDF's own pages into the
 * export. The first PDF_PREVIEW_MAX_PAGES are drawn and the rest counted. The first sheet's tab
 * carries the module's Move up / Move down / Delete (the module has no body to hover).
 *
 * Dec 2, 2026 (owner: "when you import a document i wasnt able to delete individual pages at
 * least i want able to when i uploaded a multipage pdf"): the sheets are the pages of the file
 * that are LEFT (pdf-kept-pages.ts), and each has the bin a page has under it, at the right of
 * its tab: it deletes that one page, with Undo on the toast (delete-page.ts). The file is read
 * once for an import and each sheet keeps its drawing by the page's number in the file, so a
 * delete draws nothing again but the page that comes onto the canvas in its place.
 */
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronUp, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { closePdf, openPdf } from "@/components/takeoff/underlay";
import { Button } from "@/components/ui/button";
import {
  pageDomId,
  pageTabLabel,
  pdfPreviewPages,
  pdfSheetLabel,
  SHEET,
  SHEET_OF_ATTR,
} from "@/lib/documents/editor-helpers";
import {
  addModule,
  type DocPage,
  moveModule,
  type PdfModule,
  removeModule,
} from "@/lib/documents/model";
import { keptPdfPages, pdfPageDeleteTitle } from "@/lib/documents/pdf-kept-pages";
import { documentAssetUrl } from "@/lib/documents.functions";
import { cn } from "@/lib/utils";

import { deletePdfPageWithUndo } from "./delete-page";
import { useEditorEnv } from "./editor-context";
import { ScaledSheet } from "./scaled-sheet";

type OpenedPdf = Awaited<ReturnType<typeof openPdf>>;

export function PdfSheets(props: {
  module: PdfModule;
  /** The page it sits on, and where on it (for Undo after a delete). */
  pageId: string;
  /** That page itself: deleting one page of the import works out its Undo from it. */
  docPage: DocPage;
  pageIndex: number;
  moduleIndex: number;
  /** True when this is the page's first sheet (it then carries the page's DOM id). */
  first: boolean;
  selected: boolean;
  scale: number;
}) {
  const env = useEditorEnv();
  const m = props.module;
  const urlFn = useServerFn(documentAssetUrl);
  /** Each sheet's frame, by its page's number in the file. */
  const frames = useRef(new Map<number, HTMLDivElement>());
  const [file, setFile] = useState<OpenedPdf | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  /** The file pages whose sheet has its drawing (the others say "Opening"). */
  const [painted, setPainted] = useState<readonly number[]>([]);
  // The pages of the file still in the document, and the first of them, which are drawn.
  const kept = keptPdfPages(m);
  const { shown, more } = pdfPreviewPages(kept.length);
  const drawn = kept.slice(0, Math.max(1, shown));
  const drawnKey = drawn.join(",");

  // The file, read once for an import.
  useEffect(() => {
    let live = true;
    let opened: OpenedPdf | null = null;
    setState("loading");
    setFile(null);
    setPainted([]);
    for (const f of frames.current.values()) f.replaceChildren();
    void (async () => {
      const { url } = await urlFn({ data: { id: m.assetId } });
      const res = await fetch(url);
      if (!res.ok) throw new Error(`the file could not be read (${res.status})`);
      const doc = await openPdf(await res.arrayBuffer());
      if (!live) {
        closePdf(doc);
        return;
      }
      opened = doc;
      setFile(doc);
    })().catch((e: unknown) => {
      if (!live) return;
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    });
    return () => {
      live = false;
      if (opened) closePdf(opened);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read per inserted PDF
  }, [m.assetId]);

  // The sheets that have no drawing yet: all of them at first, then only a page that came onto
  // the canvas (one past the twelfth after a delete, or one brought back by Undo).
  useEffect(() => {
    if (!file) return;
    let live = true;
    // A page brought back by Undo has a fresh, empty sheet: it says "Opening" until it is drawn.
    setPainted((cur) => {
      const still = cur.filter((n) => !!frames.current.get(n)?.firstChild);
      return still.length === cur.length ? cur : still;
    });
    void (async () => {
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      for (const n of drawnKey.split(",").map(Number)) {
        const frame = frames.current.get(n);
        if (!frame || frame.firstChild) continue;
        if (n >= 1 && n <= file.numPages) {
          const page = await file.getPage(n);
          if (!live) return;
          const base = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: (SHEET.width / base.width) * sharp });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(vp.width));
          canvas.height = Math.max(1, Math.floor(vp.height));
          canvas.style.width = "100%";
          canvas.style.height = "auto";
          canvas.style.display = "block";
          canvas.setAttribute("data-pdf-page", String(n));
          canvas.setAttribute("aria-label", `Page ${n} of ${m.name}`);
          await page.render({ canvas, viewport: vp }).promise;
          if (!live) return;
          frames.current.get(n)?.replaceChildren(canvas);
        }
        setPainted((cur) => (cur.includes(n) ? cur : [...cur, n]));
      }
      if (live) setState("ready");
    })().catch((e: unknown) => {
      if (!live) return;
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the name only labels the drawing
  }, [file, drawnKey]);

  const select = () => {
    if (!props.selected) env.dispatch({ type: "selectPage", pageId: props.pageId });
  };
  const tool = "rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground";
  return (
    <>
      {drawn.map((n, k) => (
        <div
          // By the page's number in the file: a sheet keeps its drawing when another is deleted.
          key={n}
          className={!props.first || k > 0 ? "mt-4" : undefined}
          data-pdf-sheet={k + 1}
          data-pdf-file-page={n}
          {...{ [SHEET_OF_ATTR]: props.pageId }}
          data-module-type={k === 0 ? "pdf" : undefined}
        >
          <div className="mb-1 flex items-end gap-2">
            <button
              type="button"
              className={cn(
                "min-w-0 truncate rounded-t-md border border-b-0 px-3 py-1 text-xs font-medium",
                props.selected
                  ? "bg-card text-card-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
              title="Select this page (the Modules tab adds here)"
              onClick={() => env.dispatch({ type: "selectPage", pageId: props.pageId })}
            >
              {pdfSheetLabel(pageTabLabel(props.pageIndex), m.name, k + 1, kept.length)}
            </button>
            {k === 0 && (
              <span className="flex items-center gap-0.5 pb-0.5" role="toolbar" aria-label="PDF">
                <button
                  type="button"
                  className={tool}
                  title="Move this PDF up"
                  onClick={() =>
                    env.dispatch({ type: "setPages", op: (p) => moveModule(p, m.id, -1) })
                  }
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className={tool}
                  title="Move this PDF down"
                  onClick={() =>
                    env.dispatch({ type: "setPages", op: (p) => moveModule(p, m.id, 1) })
                  }
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className={cn(tool, "hover:text-destructive")}
                  title="Take this PDF out of the document (it stays in the library)"
                  onClick={() => {
                    env.dispatch({ type: "setPages", op: (p) => removeModule(p, m.id) });
                    const { pageIndex, moduleIndex } = props;
                    toast(`“${m.name}” taken out`, {
                      action: {
                        label: "Undo",
                        onClick: () =>
                          env.dispatch({
                            type: "setPages",
                            op: (p) => addModule(p, pageIndex, m, moduleIndex),
                          }),
                      },
                    });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
            {/* The bin a page has under it, here for this one page of the import (Dec 2, 2026). */}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mb-0.5 ml-auto h-7 shrink-0 px-2 text-muted-foreground hover:text-destructive"
              data-action="delete-pdf-page"
              data-pdf-page={n}
              title={`${pdfPageDeleteTitle(m.name, k + 1, kept.length)}. Undo is offered right after.`}
              aria-label={pdfPageDeleteTitle(m.name, k + 1, kept.length)}
              onClick={() => deletePdfPageWithUndo(env.dispatch, [props.docPage], m.id, n)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <ScaledSheet scale={props.scale}>
            <div
              id={props.first && k === 0 ? pageDomId(props.pageId) : undefined}
              // The paper: white in both themes, like every sheet (dark-mode.test.ts allowlist).
              className={cn(
                "document-sheet relative overflow-hidden bg-white text-black shadow-md ring-1 ring-black/10 dark:bg-white dark:text-black",
                props.selected && "ring-2 ring-primary",
              )}
              style={{ width: SHEET.width, minHeight: SHEET.height }}
              onMouseDown={select}
            >
              <div
                ref={(el) => {
                  if (el) frames.current.set(n, el);
                  else frames.current.delete(n);
                }}
              />
              {state !== "error" && !painted.includes(n) && (
                <p className="absolute left-6 top-6 flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Opening “{m.name}”…
                </p>
              )}
              {state === "error" && k === 0 && (
                <p className="absolute left-6 right-6 top-6 text-sm text-red-700">
                  “{m.name}” could not be shown here ({error}). It still prints with the document,{" "}
                  {kept.length} {kept.length === 1 ? "page" : "pages"}.
                </p>
              )}
            </div>
          </ScaledSheet>
        </div>
      ))}
      {more > 0 && (
        <p
          className="mt-2 text-xs text-muted-foreground"
          data-pdf-more={more}
          {...{ [SHEET_OF_ATTR]: props.pageId }}
        >
          “{m.name}” has {more} more {more === 1 ? "page" : "pages"} not drawn here. All of them
          print. To delete one of them, use its line in the Pages list on the Document tab.
        </p>
      )}
    </>
  );
}
