/**
 * The takeoff underlay: a plan-set PDF (rendered with pdf.js) or an aerial image. pdf.js is
 * loaded lazily and only in the browser — this app server-renders routes, and pdf.js must
 * never be evaluated on the server.
 *
 * For a PDF page it also reads the plan's own lines (`readPlanLines`, for snapping; see
 * ./plan-lines) and the sheet's scale notes (`readSheetScale`; see ./sheet-scale), each once per
 * page and cached per open document.
 */
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

import {
  buildPlanIndex,
  runChunked,
  walkOperatorList,
  type Matrix,
  type PlanIndex,
} from "./plan-lines";
import { joinTextItems, pickSheetScale, type ScaleNote, type TextItemLike } from "./sheet-scale";
import { pickSheetTitle, type SheetTitle } from "./sheet-title";

type PdfJs = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfJs> | null = null;

/**
 * pdf.js v6's modern build calls very new built-ins without guards (Map#getOrInsertComputed,
 * Uint8Array#toHex, Math.sumPrecise, Promise.withResolvers). A browser missing any of them gets
 * the package's legacy build instead (same API, polyfilled).
 */
function modernBuildSupported(): boolean {
  const has = (o: object, k: string) => typeof (o as Record<string, unknown>)[k] === "function";
  return (
    has(Map.prototype, "getOrInsertComputed") &&
    has(Uint8Array.prototype, "toHex") &&
    has(Math, "sumPrecise") &&
    has(Promise, "withResolvers")
  );
}

/** Import pdf.js (once) and point it at its worker. Browser only. */
export function loadPdfjs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, worker] = modernBuildSupported()
        ? await Promise.all([
            import("pdfjs-dist"),
            import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
          ])
        : await Promise.all([
            import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJs>,
            import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
          ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })().catch((e: unknown) => {
      pdfjsPromise = null;
      throw e;
    });
  }
  return pdfjsPromise;
}

/** Open a PDF from its bytes. The caller destroys it when done. */
export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjs();
  return pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
}

/** Release a PDF opened with `openPdf` (pdf.js v6 destroys through its loading task). */
export function closePdf(doc: PDFDocumentProxy): void {
  void doc.loadingTask.destroy().catch(() => {});
}

/** Page count of a PDF file (the New takeoff dialog). */
export async function pdfPageCount(file: Blob): Promise<number> {
  const doc = await openPdf(await file.arrayBuffer());
  try {
    return doc.numPages;
  } finally {
    closePdf(doc);
  }
}

export type UnderlaySource =
  { kind: "pdf"; doc: PDFDocumentProxy } | { kind: "image"; image: ImageBitmap };

/** Most pixels a rendered page canvas may hold (keeps big sheets at high zoom in memory). */
const MAX_CANVAS_PIXELS = 24_000_000;

export interface RenderedPage {
  /** Displayed size at zoom 1 (after the page's rotation). */
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
}

export interface RenderHandle {
  promise: Promise<RenderedPage>;
  cancel: () => void;
}

/**
 * Render one page of the underlay, rotated `rotation` quarter turns clockwise, into a fresh
 * offscreen canvas at `scale` device pixels per zoom-1 pixel (clamped to a pixel budget).
 */
export function renderUnderlayPage(
  source: UnderlaySource,
  pageIndex: number,
  rotation: number,
  scale: number,
): RenderHandle {
  let task: RenderTask | null = null;
  let cancelled = false;
  const promise = (async (): Promise<RenderedPage> => {
    const canvas = document.createElement("canvas");
    if (source.kind === "pdf") {
      const page = await source.doc.getPage(pageIndex + 1);
      if (cancelled) throw new Error("cancelled");
      const rot = pageRotation(page.rotate, rotation);
      const base = page.getViewport({ scale: 1, rotation: rot });
      const s = clampScale(scale, base.width, base.height);
      const vp = page.getViewport({ scale: s, rotation: rot });
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      task = page.render({ canvas, viewport: vp });
      await task.promise;
      return { width: base.width, height: base.height, canvas };
    }
    const img = source.image;
    const odd = rotation % 2 === 1;
    const width = odd ? img.height : img.width;
    const height = odd ? img.width : img.height;
    const s = clampScale(scale, width, height);
    canvas.width = Math.max(1, Math.floor(width * s));
    canvas.height = Math.max(1, Math.floor(height * s));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Saved and restored (Dec 3, 2026): the marked-up PDF draws its marks on this same canvas
      // in canvas pixels; a transform left behind here moved every mark off an aerial sheet.
      ctx.save();
      ctx.setTransform(s, 0, 0, s, 0, 0);
      ctx.translate(width / 2, height / 2);
      ctx.rotate((rotation * Math.PI) / 2);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      ctx.restore();
    }
    return { width, height, canvas };
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      task?.cancel();
    },
  };
}

function clampScale(scale: number, width: number, height: number): number {
  const max = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height));
  return Math.max(0.1, Math.min(scale, max));
}

/** The page's rotation as pdf.js takes it: its own /Rotate plus the takeoff's quarter turns. */
function pageRotation(pageRotate: number, rotation: number): number {
  return (((pageRotate + rotation * 90) % 360) + 360) % 360;
}

/** Plan lines per open document: page index → the rotation read and its (shared) result. */
const planCache = new WeakMap<
  PDFDocumentProxy,
  Map<number, { rotation: number; promise: Promise<PlanIndex> }>
>();

/**
 * The plan's own lines on one PDF page, in the page units the underlay is drawn in at
 * `rotation`, indexed for snapping. Read once per page; a new rotation replaces the cached read.
 * The walk runs in slices so the page stays responsive.
 */
export function readPlanLines(
  doc: PDFDocumentProxy,
  pageIndex: number,
  rotation: number,
): Promise<PlanIndex> {
  let byPage = planCache.get(doc);
  if (!byPage) {
    byPage = new Map();
    planCache.set(doc, byPage);
  }
  const cache = byPage;
  const hit = cache.get(pageIndex);
  if (hit && hit.rotation === rotation) return hit.promise;
  const promise = (async () => {
    const [pdfjs, page] = await Promise.all([loadPdfjs(), doc.getPage(pageIndex + 1)]);
    const vp = page.getViewport({ scale: 1, rotation: pageRotation(page.rotate, rotation) });
    const list = await page.getOperatorList();
    const geometry = await runChunked(
      walkOperatorList(list.fnArray, list.argsArray, vp.transform as Matrix, pdfjs.OPS),
    );
    return runChunked(buildPlanIndex(geometry));
  })();
  cache.set(pageIndex, { rotation, promise });
  // A failed read is not kept, so opening the page again tries again.
  promise.catch(() => {
    if (cache.get(pageIndex)?.promise === promise) cache.delete(pageIndex);
  });
  return promise;
}

/** What a sheet's text says about its scale (note positions in PDF user space). */
export interface SheetScaleRead {
  scale: ScaleNote | null;
  choices: ScaleNote[];
}

const sheetCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<SheetScaleRead>>>();

/** The scale notes in one PDF page's text; read once per page per open document. */
export function readSheetScale(doc: PDFDocumentProxy, pageIndex: number): Promise<SheetScaleRead> {
  let byPage = sheetCache.get(doc);
  if (!byPage) {
    byPage = new Map();
    sheetCache.set(doc, byPage);
  }
  const cache = byPage;
  const hit = cache.get(pageIndex);
  if (hit) return hit;
  const promise = (async () => {
    const page = await doc.getPage(pageIndex + 1);
    const content = await page.getTextContent();
    const items: TextItemLike[] = [];
    for (const it of content.items) if ("str" in it) items.push(it);
    const { text, starts } = joinTextItems(items);
    return pickSheetScale(text, starts);
  })();
  cache.set(pageIndex, promise);
  promise.catch(() => {
    if (cache.get(pageIndex) === promise) cache.delete(pageIndex);
  });
  return promise;
}

const titleCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<SheetTitle>>>();

/** The sheet number and title in one PDF page's text (./sheet-title); read once per page. */
export function readSheetTitle(doc: PDFDocumentProxy, pageIndex: number): Promise<SheetTitle> {
  let byPage = titleCache.get(doc);
  if (!byPage) {
    byPage = new Map();
    titleCache.set(doc, byPage);
  }
  const cache = byPage;
  const hit = cache.get(pageIndex);
  if (hit) return hit;
  const promise = (async () => {
    const page = await doc.getPage(pageIndex + 1);
    const content = await page.getTextContent();
    const items: TextItemLike[] = [];
    for (const it of content.items) if ("str" in it) items.push(it);
    const [x0, y0, x1, y1] = page.view;
    return pickSheetTitle(items, Number(x1) - Number(x0), Number(y1) - Number(y0));
  })();
  cache.set(pageIndex, promise);
  promise.catch(() => {
    if (cache.get(pageIndex) === promise) cache.delete(pageIndex);
  });
  return promise;
}

/**
 * A point in PDF user space (a text item's origin) in the page units the underlay is drawn in
 * at `rotation`, and the displayed page size.
 */
export async function pdfPointToPage(
  doc: PDFDocumentProxy,
  pageIndex: number,
  rotation: number,
  at: [number, number] | null,
): Promise<{ at: [number, number] | null; width: number; height: number }> {
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale: 1, rotation: pageRotation(page.rotate, rotation) });
  const p = at ? vp.convertToViewportPoint(at[0], at[1]) : null;
  return {
    at: p ? [Number(p[0]), Number(p[1])] : null,
    width: vp.width,
    height: vp.height,
  };
}
