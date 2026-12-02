/**
 * One module on the page, drawn at screen scale the way it prints: letterhead (logo left, text
 * right), body, two columns, the four photo layouts, the editable table, the pricing table from
 * the record, the signature lines, a rule and an inserted PDF. Every edit goes through the
 * reducer (updateModule), and a small toolbar at the module's top-right on hover moves, copies,
 * saves or deletes it.
 */
import { Fragment, useState } from "react";
import { toast } from "sonner";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  ImagePlus,
  Minus,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import {
  IN_PX,
  ITEM_GONE_HINT,
  NO_INSPECTION_HINT,
  photoGridCaption,
  PHOTOS_OFF_HINT,
  PICK_ITEM_HINT,
  pricingSourceFromVariables,
} from "@/lib/documents/editor-helpers";
import {
  CONTENT_WIDTH,
  photoGridHeading,
  photoGridHeadingShown,
  photoGridKey,
  repairItemData,
  repairItemKey,
  repairListData,
  repairListKey,
  repairThumbBox,
} from "@/lib/documents/pdf-layout";
import { keptPdfPages } from "@/lib/documents/pdf-kept-pages";
import { storedInspection } from "@/lib/documents/server-pure";
import {
  addModule,
  type DocModule,
  duplicateModule,
  MODULE_LABELS,
  type FullPhotoModule,
  type ImageRef,
  type LetterheadModule,
  moveModule,
  PHOTO_HEIGHT_MAX,
  PHOTO_SIZE_PRESETS,
  type PhotoGridModule,
  photoHeightOf,
  type PhotoHeightModule,
  type PhotoTextModule,
  type PriceLinesModule,
  type PricingTableModule,
  PT_PER_IN,
  removeModule,
  REPAIR_ITEM_SPACE_IN,
  REPAIR_ITEM_SPACE_MAX_IN,
  type RepairItemModule,
  repairItemSpaceOf,
  type RepairListModule,
  resolveCellText,
  type SignatureModule,
  type TableModule,
  type TextAlign,
  type TwoColumnsModule,
  type TwoPhotosModule,
  updateModule,
  withPhotoHeight,
  withRepairItemSpace,
} from "@/lib/documents/model";
import { moneyText, parseMoney, priceLinesTotal } from "@/lib/documents/price-lines";
import {
  inspectionItems,
  fullStatusText,
  INSPECTION_STATUS_TEXT,
  pricingRows,
  repairItemFullTitle,
  repairItemTitle,
  variableLabel,
} from "@/lib/documents/variables";
import { cn } from "@/lib/utils";
import { NumberField } from "@/components/ui/number-field";
import { Switch } from "@/components/ui/switch";

import { useEditorEnv } from "./editor-context";
import { DocImage, ImageSlot, MarkUpAffordance, PhotoPicker } from "./photo-picker";
import { RichText } from "./rich-text";

// ------------------------------------------------------------------------------- the frame

export function ModuleView(props: {
  module: DocModule;
  /** Its place on the page, for the toolbar's ▲ ▼ and for Undo after a delete. */
  index: number;
  count: number;
  pageIndex: number;
}) {
  const env = useEditorEnv();
  const m = props.module;
  // `text`: a keystroke in one of the module's text boxes — one undo step per box (editor-state).
  const set = (patch: (cur: DocModule) => DocModule, text = false) =>
    env.dispatch({
      type: "setPages",
      op: (pages) => updateModule(pages, m.id, patch),
      ...(text ? { text: m.id } : {}),
    });
  return (
    // tabIndex: a tap (no hover on a phone, Nov 6) focuses the module and shows its toolbar.
    <div
      className="group/module relative outline-none"
      data-module-id={m.id}
      data-module-type={m.type}
      tabIndex={-1}
    >
      <div
        className="absolute -top-3 right-0 z-10 hidden items-center gap-0.5 rounded-md border bg-popover p-0.5 text-popover-foreground shadow-md group-focus-within/module:flex group-hover/module:flex"
        role="toolbar"
        aria-label="Module"
      >
        <IconButton
          title="Move up"
          onClick={() => env.dispatch({ type: "setPages", op: (p) => moveModule(p, m.id, -1) })}
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton
          title="Move down"
          onClick={() => env.dispatch({ type: "setPages", op: (p) => moveModule(p, m.id, 1) })}
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton
          title="Duplicate"
          onClick={() => env.dispatch({ type: "setPages", op: (p) => duplicateModule(p, m.id) })}
        >
          <Copy className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton title="Save as snippet…" onClick={() => env.onSaveModule(m)}>
          <BookmarkPlus className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton
          title="Delete"
          className="text-destructive"
          onClick={() => {
            env.dispatch({ type: "setPages", op: (p) => removeModule(p, m.id) });
            // Nov 6: a delete used to be final. Undo puts the module back where it was.
            const { pageIndex, index } = props;
            toast(`${MODULE_LABELS[m.type]} deleted`, {
              action: {
                label: "Undo",
                onClick: () =>
                  env.dispatch({ type: "setPages", op: (p) => addModule(p, pageIndex, m, index) }),
              },
            });
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </IconButton>
      </div>
      <div className="rounded-sm outline-1 outline-transparent group-hover/module:outline-dashed group-hover/module:outline-neutral-300">
        <ModuleBody module={m} set={set} />
      </div>
    </div>
  );
}

function IconButton(props: {
  title: string;
  onClick: () => void;
  className?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={props.title}
      aria-label={props.title}
      className={cn("rounded p-1 hover:bg-accent hover:text-accent-foreground", props.className)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

type Setter = (patch: (cur: DocModule) => DocModule, text?: boolean) => void;

function ModuleBody({ module: m, set }: { module: DocModule; set: Setter }) {
  const env = useEditorEnv();
  // The document's Photos checkbox off (Oct 28: a view switch — the module and its pictures stay
  // in the pages and come back when it is ticked): a picture module shows one muted line in its
  // place so it can still be moved or deleted, and Photo on left / right keeps its text, full
  // width. The PDF prints nothing for the line (pdf-layout.ts LayoutContext.photos).
  if (!env.options.photos) {
    switch (m.type) {
      case "fullPhoto":
      case "twoPhotos":
      case "photoGrid":
        return <PicturesHidden />;
      case "photoLeft":
      case "photoRight":
        return <PhotoText m={m} set={set} hidden />;
      default:
        break;
    }
  }
  switch (m.type) {
    case "letterhead":
      return <Letterhead m={m} set={set} />;
    case "body":
      return (
        <RichText
          key={m.id}
          value={m.text}
          placeholder="Type here, or / for a variable"
          onChange={(text) => set((c) => ({ ...c, text }) as DocModule, true)}
        />
      );
    case "twoColumns":
      return <TwoColumns m={m} set={set} />;
    case "fullPhoto":
      return <FullPhoto m={m} set={set} />;
    case "photoLeft":
    case "photoRight":
      return <PhotoText m={m} set={set} />;
    case "twoPhotos":
      return <TwoPhotos m={m} set={set} />;
    case "table":
      return <Table m={m} set={set} />;
    case "pricingTable":
      return <PricingTable m={m} set={set} />;
    case "priceLines":
      return <PriceLines m={m} set={set} />;
    case "signature":
      return <Signature m={m} set={set} />;
    case "hr":
      return <hr className="my-2 border-t border-neutral-800 dark:border-neutral-800" />;
    case "photoGrid":
      return <PhotoGrid m={m} set={set} />;
    case "repairList":
      return <RepairList m={m} set={set} />;
    case "repairItem":
      return <RepairItem m={m} set={set} />;
    case "pdf":
      return (
        // Only until the page's layout is measured: the canvas then draws the PDF's pages as
        // sheets of their own (pdf-preview.tsx PdfSheets).
        <div className="flex items-center gap-3 rounded-md bg-neutral-100 px-3 py-4 text-sm text-neutral-700 dark:bg-neutral-100 dark:text-neutral-700">
          <FileText className="h-5 w-5 shrink-0" />
          <span className="flex-1">
            Inserted PDF: <span className="font-medium">{m.name}</span>, {keptPdfPages(m).length}{" "}
            {keptPdfPages(m).length === 1 ? "page" : "pages"}
          </span>
          <span className="text-xs text-neutral-500">Prints as its own pages</span>
        </div>
      );
  }
}

/** What a picture module shows on the canvas while the document's Photos checkbox is off (never printed). */
function PicturesHidden() {
  return (
    <div
      className="rounded-sm border border-dashed border-neutral-300 px-3 py-1.5 text-xs italic text-neutral-500 dark:border-neutral-300 dark:text-neutral-500"
      data-photos-hidden
    >
      {PHOTOS_OFF_HINT}
    </div>
  );
}

/**
 * The Photo Grid (phase 2): two or three cells a row, each a picture (the picker) over a caption
 * line; cells are added one at a time or all the ticket's photos at once (captions from the
 * checklist item each was taken for, else blank), and removed with ×.
 */
function PhotoGrid({ m, set }: { m: PhotoGridModule; set: Setter }) {
  const env = useEditorEnv();
  const patch = (f: (g: PhotoGridModule) => PhotoGridModule) => set((c) => f(c as PhotoGridModule));
  const insp = storedInspection(env.variables);
  const [adding, setAdding] = useState(false);
  const setCell = (i: number, cell: Partial<PhotoGridModule["images"][number]>) =>
    patch((g) => ({ ...g, images: g.images.map((c, k) => (k === i ? { ...c, ...cell } : c)) }));
  const removeCell = (i: number) =>
    patch((g) => ({ ...g, images: g.images.filter((_, k) => k !== i) }));
  const addAll = () =>
    patch((g) => {
      const have = new Set(
        g.images.map((c) => (c.image.kind === "ticketPhoto" ? c.image.photoId : "")),
      );
      const fresh = env.photos
        .filter((p) => !have.has(p.id))
        .map((p) => ({
          // With its marks when it has any; the document's Marks checkbox decides whether they
          // show (Oct 28), so the pick is the same whichever way the box is.
          image: { kind: "ticketPhoto" as const, photoId: p.id, marks: p.hasMarks },
          caption: photoGridCaption(p, insp),
        }));
      return { ...g, images: [...g.images, ...fresh] };
    });
  return (
    <div className="group/grid">
      <div className="mb-1 hidden items-center gap-3 text-xs text-neutral-500 group-hover/grid:flex">
        <span className="flex items-center gap-1">
          Columns
          {([2, 3] as const).map((n) => (
            <button
              key={n}
              type="button"
              className={cn(
                "rounded px-1.5 py-0.5 hover:bg-neutral-200",
                m.columns === n && "bg-neutral-200 font-semibold dark:bg-neutral-200",
              )}
              title={`${n} pictures a row`}
              aria-pressed={m.columns === n}
              onClick={() => patch((g) => ({ ...g, columns: n }))}
            >
              {n}
            </button>
          ))}
        </span>
        <PhotoSizeControl module={m} set={set} what="each picture" />
        {env.photos.length > 0 ? (
          <button
            type="button"
            className="underline hover:text-neutral-800 dark:hover:text-neutral-800"
            title="One cell per ticket photo not already in the grid"
            onClick={addAll}
          >
            Add all ticket photos
          </button>
        ) : null}
        <button
          type="button"
          className="ml-auto flex items-center gap-1 underline hover:text-neutral-800 dark:hover:text-neutral-800"
          title="Add an empty cell and pick its picture"
          onClick={() => setAdding(true)}
        >
          <Plus className="h-3 w-3" /> Add picture
        </button>
      </div>
      {/* The grid's own heading (Nov 23; owner: "4 go"): drawn only over pictures, as the PDF
          prints it (pdf-layout.ts layoutPhotoGrid). With Photos off the whole module is one
          muted line (ModuleBody), and with no picture in the grid the heading waits. */}
      {m.heading !== undefined &&
        (photoGridHeadingShown(m, true) || (m.images.length > 0 && m.heading.trim() === "") ? (
          <input
            type="text"
            aria-label="Heading over these pictures"
            title="The heading over these pictures. It prints only when a picture is under it."
            placeholder="Heading over these pictures (leave blank for none)"
            maxLength={200}
            data-grid-heading
            className="mb-1.5 w-full border-0 bg-transparent p-0 text-[16px] font-bold text-neutral-900 outline-none placeholder:font-normal placeholder:text-neutral-400 focus:ring-0 dark:text-neutral-900"
            value={m.heading}
            onChange={(e) => patch((g) => ({ ...g, heading: e.target.value }))}
          />
        ) : photoGridHeading(m) ? (
          <p
            className="mb-1 text-xs italic text-neutral-500 dark:text-neutral-500"
            data-grid-heading-waits
          >
            The heading “{photoGridHeading(m)}” prints once a picture is here.
          </p>
        ) : null)}
      {m.images.length === 0 ? (
        <button
          type="button"
          className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-sm border-2 border-dashed border-neutral-300 text-neutral-500 hover:border-neutral-400"
          title="Pick the first picture"
          onClick={() => setAdding(true)}
        >
          <ImagePlus className="h-6 w-6" />
          <span className="text-sm">Photo Grid: add pictures</span>
        </button>
      ) : (
        <div
          className="grid gap-2.5"
          style={{ gridTemplateColumns: `repeat(${m.columns}, minmax(0, 1fr))` }}
        >
          {m.images.map((cell, i) => (
            // Each cell may start a new sheet: the cells of one row share a top (page-canvas cuts
            // a tall grid between rows; Oct 29).
            <div key={i} className="group/cell relative" data-break="">
              <ImageSlot
                image={cell.image}
                sizeKey={photoGridKey(m.id, i)}
                // The cell's 4:3 box, or the owner's size (Oct 28) at screen scale.
                className={cn("bg-transparent", photoHeightOf(m) === 0 && "aspect-[1.33]")}
                heightPx={photoHeightOf(m) > 0 ? Math.round(photoHeightOf(m) * IN_PX) : undefined}
                onChange={(image) => (image ? setCell(i, { image }) : removeCell(i))}
              />
              <button
                type="button"
                className="absolute left-1 top-1 hidden rounded bg-popover p-0.5 text-popover-foreground shadow group-hover/cell:block"
                title="Remove this cell"
                aria-label="Remove this cell"
                onClick={() => removeCell(i)}
              >
                <X className="h-3 w-3" />
              </button>
              <Caption value={cell.caption} onChange={(caption) => setCell(i, { caption })} />
            </div>
          ))}
        </div>
      )}
      <PhotoPicker
        open={adding}
        onOpenChange={setAdding}
        value={null}
        onPick={(image) => {
          if (image) patch((g) => ({ ...g, images: [...g.images, { image, caption: "" }] }));
          setAdding(false);
        }}
      />
    </div>
  );
}

/**
 * The Repair List (phase 2): the inspection's issues (or every item, as the module was saved —
 * owner, Oct 28: the "All checklist items" and "Show pictures" switches are gone, "we can select
 * them on generation and I think it'll cause more problems than fix") from the document's
 * snapshot — editable cells once "Edit rows" copies them, "Undo edits" after — and each row's
 * ticket photos as thumbnails under it while the document's Photos checkbox is on. With no
 * snapshot on a document it says so in a plain line and points at Refresh data.
 */
function RepairList({ m, set }: { m: RepairListModule; set: Setter }) {
  const env = useEditorEnv();
  const patch = (f: (t: RepairListModule) => RepairListModule) =>
    set((c) => f(c as RepairListModule));
  const insp = storedInspection(env.variables);
  const data = repairListData(m, insp, env.options.photos);
  const editing = m.rows !== null;
  // What "Split into items" would make (the flagged items, or every item when `allItems`).
  const splitItems = inspectionItems(insp, m.allItems);
  // The thumbnail box as the PDF draws it (points → screen px), so both agree on the size.
  const box = repairThumbBox(m, CONTENT_WIDTH);
  const thumbStyle = {
    width: Math.round((box.thumbW / PT_PER_IN) * IN_PX),
    height: Math.round((box.thumbH / PT_PER_IN) * IN_PX),
  };
  const setCell = (r: number, c: number, v: string) =>
    patch((t) => ({
      ...t,
      rows: (t.rows ?? data.rows).map((row, ri) =>
        ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row,
      ),
    }));
  const addRow = () =>
    patch((t) => ({
      ...t,
      rows: [...(t.rows ?? data.rows), Array<string>(data.columns.length).fill("")],
    }));
  const removeRow = (r: number) =>
    patch((t) => ({ ...t, rows: (t.rows ?? data.rows).filter((_, i) => i !== r) }));
  // Always shown — a small muted settings row above the table (the PDF never draws it): the
  // thumbnails' size while the document's Photos checkbox is on, then Edit rows / Undo edits,
  // all at the LEFT with room kept at the right (pr-36) for the module's floating toolbar (Move
  // up … Delete sits top-right), which used to cover the links (owner, Oct 28).
  const toolbar = (
    <div
      className="mb-1 flex flex-wrap items-center gap-3 pr-36 text-xs text-neutral-500 dark:text-neutral-500"
      data-repair-settings
    >
      {env.options.photos ? <PhotoSizeControl module={m} set={set} what="the thumbnails" /> : null}
      {editing ? (
        <button
          type="button"
          className="underline hover:text-neutral-800 dark:hover:text-neutral-800"
          title="Throw away the typed changes and go back to the ticket's own findings"
          onClick={() => patch((t) => ({ ...t, rows: null }))}
        >
          Undo edits
        </button>
      ) : (
        <button
          type="button"
          className="underline hover:text-neutral-800 dark:hover:text-neutral-800"
          title="Copy the rows so they can be edited by hand"
          onClick={() => patch((t) => ({ ...t, rows: data.rows.map((r) => [...r]) }))}
        >
          Edit rows
        </button>
      )}
      {env.mode === "document" ? (
        // Owner, Oct 28: one Checklist item module per item, so each can be moved and spaced on
        // its own (a template keeps its Repair List; the split happens on the document).
        <button
          type="button"
          className="underline hover:text-neutral-800 disabled:cursor-not-allowed disabled:no-underline disabled:opacity-60 dark:hover:text-neutral-800"
          disabled={!insp || !splitItems.length}
          title={
            !insp
              ? "Nothing to split yet — click Refresh data on the Variables tab to pull in the inspection's findings"
              : !splitItems.length
                ? "Nothing to split — this list has no items"
                : "Replace this list with one Checklist item per item, so each can be moved and spaced on its own"
          }
          onClick={() => {
            if (insp) env.dispatch({ type: "splitRepairList", moduleId: m.id, inspection: insp });
          }}
          data-split-items
        >
          Split into items
        </button>
      ) : null}
    </div>
  );
  if (!insp)
    return (
      <div className="group/repairs">
        {toolbar}
        {env.mode === "template" ? (
          <div className="rounded-md bg-neutral-100 px-3 py-4 text-sm text-neutral-700 dark:bg-neutral-100 dark:text-neutral-700">
            Repair List: the inspection&apos;s findings print here
          </div>
        ) : (
          // Owner, Oct 28: a plain, visible line that says what to do (the PDF prints nothing here).
          <p className="text-sm text-neutral-700 dark:text-neutral-700" data-no-inspection>
            {NO_INSPECTION_HINT}
          </p>
        )}
      </div>
    );
  return (
    <div className="group/repairs">
      {toolbar}
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {data.columns.map((col, c) => (
              <th
                key={c}
                className="border border-neutral-300 bg-neutral-100 px-2 py-1 text-left font-semibold dark:bg-neutral-100"
              >
                {col.title}
              </th>
            ))}
            {editing ? <th className="w-6 border-0 p-0" /> : null}
          </tr>
        </thead>
        <tbody>
          {data.rows.length === 0 ? (
            <tr>
              <td
                colSpan={data.columns.length}
                className="border border-neutral-300 px-2 py-2 text-center text-xs text-neutral-500"
              >
                {m.allItems ? "No checklist items" : "No issues found"}
              </td>
            </tr>
          ) : (
            data.rows.map((row, r) => {
              const ids = data.photoIds[r] ?? [];
              return (
                <Fragment key={r}>
                  {/* An item's row, and each thumbnail line under it, may start a new sheet. */}
                  <tr data-break="">
                    {data.columns.map((_, c) => (
                      <td key={c} className="border border-neutral-300 px-2 py-1 align-top">
                        {editing ? (
                          <input
                            className={paperInput}
                            value={row[c] ?? ""}
                            onChange={(e) => setCell(r, c, e.target.value)}
                          />
                        ) : (
                          <span>{resolveCellText(row[c] ?? "", env.variables, variableLabel)}</span>
                        )}
                      </td>
                    ))}
                    {editing ? (
                      <td className="w-6 border-0 p-0">
                        <button
                          type="button"
                          className="hidden rounded p-0.5 text-neutral-500 hover:bg-neutral-200 group-hover/repairs:block"
                          title="Remove row"
                          onClick={() => removeRow(r)}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                  {ids.length ? (
                    <tr>
                      <td
                        colSpan={data.columns.length + (editing ? 1 : 0)}
                        className="border border-t-0 border-neutral-300 px-2 py-1.5"
                      >
                        <div className="flex flex-wrap gap-2" data-repair-photos={r}>
                          {ids.map((photoId, pi) => (
                            // A fixed box, so the marks overlay sits on the picture, not the cell:
                            // 1.6 × 1.2 in, or the owner's size (Oct 28; pdf-layout repairThumbBox).
                            <div
                              key={photoId}
                              style={thumbStyle}
                              data-repair-photo={photoId}
                              data-break=""
                            >
                              {/* Mark up on hover / tap / double-click (owner, Oct 28): the same
                                  launcher and dialog as a picture slot; marks save on the ticket. */}
                              <MarkUpAffordance
                                image={{ kind: "ticketPhoto", photoId, marks: env.options.marks }}
                                onChange={() => {}}
                                doubleClick
                                className="h-full w-full"
                              >
                                <DocImage
                                  image={{ kind: "ticketPhoto", photoId, marks: env.options.marks }}
                                  sizeKey={repairListKey(m.id, r, pi)}
                                  className="h-full w-full rounded-sm"
                                />
                              </MarkUpAffordance>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
      {editing ? (
        <button
          type="button"
          className="mt-1 hidden items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800 group-hover/repairs:flex dark:hover:text-neutral-800"
          title="Add a row"
          onClick={addRow}
        >
          <Plus className="h-3 w-3" /> Add row
        </button>
      ) : null}
    </div>
  );
}

/**
 * A Checklist item (owner, Oct 28: "manipulate each checklist item box so i can have space
 * between them or one for each page"): one item from the document's inspection snapshot, drawn as
 * the PDF prints it — the name in bold (with " · OK" / " · N/A" when it is not an issue), the
 * note, its ticket photos as thumbnails while the document's Photos is on, then the gap below.
 * The name and note are typed over on the paper (a typed text is kept; "Undo edits" goes back
 * to the ticket's own, which Refresh data keeps current). Its settings: the item, the thumbnail
 * size and "Space below". An item gone from the inspection says so in a muted line (the PDF
 * prints nothing); no snapshot at all points at Refresh data like the Repair List.
 */
function RepairItem({ m, set }: { m: RepairItemModule; set: Setter }) {
  const env = useEditorEnv();
  const patch = (f: (t: RepairItemModule) => RepairItemModule) =>
    set((c) => f(c as RepairItemModule));
  const insp = storedInspection(env.variables);
  const data = repairItemData(m, insp);
  // The thumbnail box as the PDF draws it (points → screen px), so both agree on the size.
  const box = repairThumbBox(m, CONTENT_WIDTH);
  const thumbStyle = {
    width: Math.round((box.thumbW / PT_PER_IN) * IN_PX),
    height: Math.round((box.thumbH / PT_PER_IN) * IN_PX),
  };
  // The flagged items first — the usual pick — then the rest of the checklist.
  const choices = insp
    ? [...inspectionItems(insp, false), ...insp.items.filter((i) => i.status !== "issue")]
    : [];
  const picked = choices.some((i) => i.id === m.itemId);
  const edited = m.label !== null || m.note !== null;
  const settings = (
    <div
      className="mb-1 flex flex-wrap items-center gap-3 pr-36 text-xs text-neutral-500 dark:text-neutral-500"
      data-repair-item-settings
    >
      {insp ? (
        <span className="flex items-center gap-1">
          Item
          <select
            className="h-6 max-w-56 rounded border border-neutral-300 bg-transparent px-1 text-xs text-neutral-700 dark:text-neutral-700"
            aria-label="Checklist item"
            title="Which checklist item this box prints"
            value={m.itemId}
            onChange={(e) => {
              const itemId = e.target.value;
              // A new item starts from the ticket's own text.
              patch((t) => ({ ...t, itemId, label: null, note: null }));
            }}
          >
            {picked ? null : (
              <option value={m.itemId}>
                {m.itemId ? "(no longer on the inspection)" : "Choose an item…"}
              </option>
            )}
            {choices.map((i) => (
              <option key={i.id} value={i.id}>
                {m.showStatus
                  ? repairItemFullTitle(i.label, i.status)
                  : repairItemTitle(i.label, i.status)}
              </option>
            ))}
          </select>
        </span>
      ) : null}
      {env.options.photos ? <PhotoSizeControl module={m} set={set} what="the thumbnails" /> : null}
      <span className="flex items-center gap-1" data-space-below>
        Space below
        <NumberField
          value={m.spaceBelowIn ?? 0}
          min={0}
          max={REPAIR_ITEM_SPACE_MAX_IN}
          step="0.25"
          inputMode="decimal"
          placeholder={String(REPAIR_ITEM_SPACE_IN)}
          title={`The gap under this item in inches; blank = ${REPAIR_ITEM_SPACE_IN}`}
          className="h-6 w-16 bg-transparent px-1 text-xs"
          onChange={(v) => patch((t) => withRepairItemSpace(t, v))}
        />
        in
      </span>
      {edited ? (
        <button
          type="button"
          className="underline hover:text-neutral-800 dark:hover:text-neutral-800"
          title="Throw away the typed text and go back to the ticket's own"
          onClick={() => patch((t) => ({ ...t, label: null, note: null }))}
        >
          Undo edits
        </button>
      ) : null}
    </div>
  );
  if (!insp)
    return (
      <div>
        {settings}
        {env.mode === "template" ? (
          <div className="rounded-md bg-neutral-100 px-3 py-4 text-sm text-neutral-700 dark:bg-neutral-100 dark:text-neutral-700">
            Checklist item: one of the inspection&apos;s findings prints here
          </div>
        ) : (
          <p className="text-sm text-neutral-700 dark:text-neutral-700" data-no-inspection>
            {NO_INSPECTION_HINT}
          </p>
        )}
      </div>
    );
  if (!data)
    return (
      <div>
        {settings}
        <p className="text-sm italic text-neutral-500 dark:text-neutral-500" data-item-gone>
          {m.itemId ? ITEM_GONE_HINT : PICK_ITEM_HINT}
        </p>
      </div>
    );
  const noteLines = data.note.split("\n").length;
  return (
    <div className="group/item">
      {settings}
      <div className="flex items-baseline text-sm">
        <input
          className={cn(paperInput, "font-semibold")}
          aria-label="Item name"
          title="The item's name as it prints"
          value={data.label}
          onChange={(e) => patch((t) => ({ ...t, label: e.target.value }))}
        />
        {m.showStatus || (data.status && data.status !== "issue") ? (
          // `showStatus` (the Care plan report, Nov 23): every row says its result, an issue's too,
          // and a row nobody answered says "Not checked", as the PDF does.
          <span className="shrink-0 pr-1 font-semibold" data-item-status>
            {` · ${m.showStatus ? fullStatusText(data.status) : INSPECTION_STATUS_TEXT[data.status ?? "ok"]}`}
          </span>
        ) : null}
      </div>
      <textarea
        className={cn(paperInput, "resize-none text-sm leading-snug")}
        aria-label="Note"
        title="The note under the item's name"
        placeholder="Note"
        rows={Math.max(1, noteLines)}
        value={data.note}
        onChange={(e) => patch((t) => ({ ...t, note: e.target.value }))}
      />
      {env.options.photos && data.photoIds.length ? (
        <div className="mt-1 flex flex-wrap gap-2" data-item-photos>
          {data.photoIds.map((photoId, pi) => (
            // A fixed box, as the Repair List's: the marks overlay sits on the picture.
            // Each thumbnail line may start a new sheet (the ones of one line share a top).
            <div key={photoId} style={thumbStyle} data-item-photo={photoId} data-break="">
              <MarkUpAffordance
                image={{ kind: "ticketPhoto", photoId, marks: env.options.marks }}
                onChange={() => {}}
                doubleClick
                className="h-full w-full"
              >
                <DocImage
                  image={{ kind: "ticketPhoto", photoId, marks: env.options.marks }}
                  sizeKey={repairItemKey(m.id, pi)}
                  className="h-full w-full rounded-sm"
                />
              </MarkUpAffordance>
            </div>
          ))}
        </div>
      ) : null}
      {/* The gap below, as the PDF prints it (inches → px), so the sheet packs the same way. */}
      <div style={{ height: Math.round(repairItemSpaceOf(m) * IN_PX) }} aria-hidden data-space />
    </div>
  );
}

// --------------------------------------------------------------------------------- pieces

const paperInput =
  "w-full rounded-sm border border-transparent bg-transparent px-1 py-0.5 text-inherit outline-none placeholder:text-neutral-400 hover:border-neutral-300 focus:border-neutral-400";

/**
 * The picture size of a photo module (owner, Oct 28: "resize the photo on the document editor" —
 * every ticket and bid document): a Size select — Natural (the module's own shape), Small 1.5 in,
 * Medium 2.5 in, Large 4 in — beside the exact box in inches (blank = natural, as Full Photo's
 * Height). A size that matches no preset reads "Custom". Writes through withPhotoHeight, so
 * "natural" leaves the key out of the saved JSON.
 */
function PhotoSizeControl({
  module: m,
  set,
  what,
}: {
  module: PhotoHeightModule;
  set: Setter;
  /** What the size applies to, for the tooltip ("each picture", "the thumbnails"). */
  what: string;
}) {
  const h = photoHeightOf(m);
  const preset = PHOTO_SIZE_PRESETS.find((p) => p.heightIn === h);
  const selectValue = h === 0 ? "natural" : preset ? String(preset.heightIn) : "custom";
  const apply = (heightIn: number) =>
    set((c) => withPhotoHeight(c as PhotoHeightModule, heightIn) as DocModule);
  return (
    <span className="flex items-center gap-1" data-photo-size={m.type}>
      Size
      <select
        className="h-6 rounded border border-neutral-300 bg-transparent px-1 text-xs text-neutral-700 dark:text-neutral-700"
        aria-label="Picture size"
        title={`How tall ${what} print${h > 0 ? ` (${h} in)` : " (the picture's own shape)"}`}
        value={selectValue}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "natural") apply(0);
          else if (v !== "custom") apply(Number(v));
        }}
      >
        <option value="natural">Natural</option>
        {PHOTO_SIZE_PRESETS.map((p) => (
          <option key={p.heightIn} value={String(p.heightIn)}>
            {p.label} ({p.heightIn} in)
          </option>
        ))}
        {selectValue === "custom" ? <option value="custom">Custom</option> : null}
      </select>
      <NumberField
        value={h}
        min={0}
        max={PHOTO_HEIGHT_MAX}
        step="0.5"
        inputMode="decimal"
        placeholder="auto"
        title="Exact height in inches; blank keeps the picture's shape"
        className="h-6 w-16 bg-transparent px-1 text-xs"
        onChange={apply}
      />
      in
    </span>
  );
}

function Caption(props: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      className={cn(paperInput, "mt-1 text-center text-xs italic")}
      placeholder="Caption"
      title="Caption under the picture"
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

function Letterhead({ m, set }: { m: LetterheadModule; set: Setter }) {
  return (
    <div className="flex items-start gap-6">
      <div className="group/logo relative w-56 shrink-0">
        {m.logo ? (
          <DocImage
            image={{ kind: "logo" }}
            sizeKey={`${m.id}:0`}
            className="h-20 w-full object-left"
            alt="JBK logo"
          />
        ) : (
          <div className="h-20 w-full rounded-sm border border-dashed border-neutral-300 text-center text-xs leading-[5rem] text-neutral-400">
            No logo
          </div>
        )}
        <label className="absolute -bottom-5 left-0 hidden items-center gap-1 text-xs text-neutral-500 group-hover/logo:flex">
          <Switch
            checked={m.logo}
            onCheckedChange={(logo) => set((c) => ({ ...c, logo }) as DocModule)}
            title="Print the logo"
          />
          Logo
        </label>
      </div>
      <div className="min-w-0 flex-1">
        <RichText
          key={m.id}
          value={m.text}
          placeholder="Company block"
          onChange={(text) => set((c) => ({ ...c, text }) as DocModule, true)}
        />
      </div>
    </div>
  );
}

function TwoColumns({ m, set }: { m: TwoColumnsModule; set: Setter }) {
  return (
    <div className="grid grid-cols-2 gap-6">
      <RichText
        key={`${m.id}-l`}
        value={m.left}
        placeholder="Left column"
        onChange={(left) => set((c) => ({ ...c, left }) as DocModule, true)}
      />
      <RichText
        key={`${m.id}-r`}
        value={m.right}
        placeholder="Right column"
        onChange={(right) => set((c) => ({ ...c, right }) as DocModule, true)}
      />
    </div>
  );
}

function FullPhoto({ m, set }: { m: FullPhotoModule; set: Setter }) {
  const heightPx = m.heightIn > 0 ? Math.round(m.heightIn * IN_PX) : undefined;
  return (
    <div className="group/photo">
      <ImageSlot
        image={m.image}
        sizeKey={`${m.id}:0`}
        heightPx={heightPx}
        onChange={(image) => set((c) => ({ ...c, image }) as DocModule)}
      />
      <div className="flex items-center gap-2">
        <Caption
          value={m.caption}
          onChange={(caption) => set((c) => ({ ...c, caption }) as DocModule)}
        />
        <label
          className="hidden shrink-0 items-center gap-1 text-xs text-neutral-500 group-hover/photo:flex"
          title="Printed height in inches; blank keeps the picture's shape"
        >
          Height
          <NumberField
            value={m.heightIn}
            min={0}
            max={9}
            step="0.5"
            inputMode="decimal"
            placeholder="auto"
            className="h-6 w-16 bg-transparent px-1 text-xs"
            onChange={(heightIn) => set((c) => ({ ...c, heightIn }) as DocModule)}
          />
          in
        </label>
      </div>
    </div>
  );
}

function PhotoText({
  m,
  set,
  hidden = false,
}: {
  m: PhotoTextModule;
  set: Setter;
  /** The document's Photos checkbox is off: the text alone, full width, under the hidden-pictures line. */
  hidden?: boolean | undefined;
}) {
  const heightPx = photoHeightOf(m) > 0 ? Math.round(photoHeightOf(m) * IN_PX) : undefined;
  if (hidden)
    return (
      <div className="space-y-2">
        <PicturesHidden />
        <RichText
          key={m.id}
          value={m.text}
          placeholder="Text beside the photo"
          onChange={(t) => set((c) => ({ ...c, text: t }) as DocModule, true)}
        />
      </div>
    );
  const photo = (
    <div className="group/photo w-[45%] shrink-0">
      <ImageSlot
        image={m.image}
        sizeKey={`${m.id}:0`}
        heightPx={heightPx}
        onChange={(image) => set((c) => ({ ...c, image }) as DocModule)}
      />
      <Caption
        value={m.caption}
        onChange={(caption) => set((c) => ({ ...c, caption }) as DocModule)}
      />
      <div className="hidden items-center gap-2 text-xs text-neutral-500 group-hover/photo:flex">
        <PhotoSizeControl module={m} set={set} what="the picture" />
      </div>
    </div>
  );
  const text = (
    <div className="min-w-0 flex-1">
      <RichText
        key={m.id}
        value={m.text}
        placeholder="Text beside the photo"
        onChange={(t) => set((c) => ({ ...c, text: t }) as DocModule, true)}
      />
    </div>
  );
  return (
    <div className="flex items-start gap-6">
      {m.type === "photoLeft" ? (
        <>
          {photo}
          {text}
        </>
      ) : (
        <>
          {text}
          {photo}
        </>
      )}
    </div>
  );
}

function TwoPhotos({ m, set }: { m: TwoPhotosModule; set: Setter }) {
  const setImage = (i: 0 | 1, image: ImageRef | null) =>
    set((c) => {
      const cur = c as TwoPhotosModule;
      const images: [ImageRef | null, ImageRef | null] = [cur.images[0], cur.images[1]];
      images[i] = image;
      return { ...cur, images };
    });
  const setCaption = (i: 0 | 1, caption: string) =>
    set((c) => {
      const cur = c as TwoPhotosModule;
      const captions: [string, string] = [cur.captions[0], cur.captions[1]];
      captions[i] = caption;
      return { ...cur, captions };
    });
  const heightPx = photoHeightOf(m) > 0 ? Math.round(photoHeightOf(m) * IN_PX) : undefined;
  return (
    <div className="group/photos">
      <div className="mb-1 hidden items-center gap-2 text-xs text-neutral-500 group-hover/photos:flex">
        <PhotoSizeControl module={m} set={set} what="both pictures" />
      </div>
      <div className="grid grid-cols-2 gap-6">
        {([0, 1] as const).map((i) => (
          <div key={i}>
            <ImageSlot
              image={m.images[i]}
              sizeKey={`${m.id}:${i}`}
              heightPx={heightPx}
              onChange={(img) => setImage(i, img)}
            />
            <Caption value={m.captions[i]} onChange={(v) => setCaption(i, v)} />
          </div>
        ))}
      </div>
    </div>
  );
}

const alignClass: Record<TextAlign, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};
const NEXT_ALIGN: Record<TextAlign, TextAlign> = { left: "center", center: "right", right: "left" };
const AlignIcon = ({ align }: { align: TextAlign }) =>
  align === "left" ? (
    <AlignLeft className="h-3 w-3" />
  ) : align === "center" ? (
    <AlignCenter className="h-3 w-3" />
  ) : (
    <AlignRight className="h-3 w-3" />
  );

function Table({ m, set }: { m: TableModule; set: Setter }) {
  const env = useEditorEnv();
  const patch = (f: (t: TableModule) => TableModule) => set((c) => f(c as TableModule));
  const cols = m.columns.length;
  const setCell = (r: number, c: number, v: string) =>
    patch((t) => ({
      ...t,
      rows: t.rows.map((row, ri) => (ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row)),
    }));
  const addRow = () => patch((t) => ({ ...t, rows: [...t.rows, Array<string>(cols).fill("")] }));
  const removeRow = (r: number) => patch((t) => ({ ...t, rows: t.rows.filter((_, i) => i !== r) }));
  const addColumn = () =>
    patch((t) => ({
      ...t,
      columns: [...t.columns, { title: "", align: "left" }],
      rows: t.rows.map((row) => [...row, ""]),
    }));
  const removeColumn = (c: number) =>
    patch((t) => ({
      ...t,
      columns: t.columns.filter((_, i) => i !== c),
      rows: t.rows.map((row) => row.filter((_, i) => i !== c)),
    }));
  const toggleAlign = (c: number) =>
    patch((t) => ({
      ...t,
      columns: t.columns.map((col, i) =>
        i === c ? { ...col, align: NEXT_ALIGN[col.align] } : col,
      ),
    }));
  const hasHeader = m.columns.some((c) => c.title.trim());
  return (
    <div className="group/table">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className={cn(!hasHeader && "opacity-60 group-hover/table:opacity-100")}>
            {m.columns.map((col, c) => (
              <th
                key={c}
                className={cn(
                  "border border-neutral-300 bg-neutral-100 p-0 font-semibold dark:bg-neutral-100",
                  alignClass[col.align],
                )}
              >
                <div className="flex items-center">
                  <input
                    className={cn(paperInput, "font-semibold", alignClass[col.align])}
                    placeholder="Heading"
                    title="Column heading (blank in every column = no header row)"
                    value={col.title}
                    onChange={(e) =>
                      patch((t) => ({
                        ...t,
                        columns: t.columns.map((x, i) =>
                          i === c ? { ...x, title: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                  <span className="hidden shrink-0 items-center group-hover/table:flex">
                    <button
                      type="button"
                      className="rounded p-0.5 text-neutral-500 hover:bg-neutral-200"
                      title={`Align: ${col.align} (click to change)`}
                      onClick={() => toggleAlign(c)}
                    >
                      <AlignIcon align={col.align} />
                    </button>
                    {cols > 1 ? (
                      <button
                        type="button"
                        className="rounded p-0.5 text-neutral-500 hover:bg-neutral-200"
                        title="Remove column"
                        onClick={() => removeColumn(c)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ) : null}
                  </span>
                </div>
              </th>
            ))}
            <th className="w-6 border-0 p-0">
              <button
                type="button"
                className="hidden rounded p-0.5 text-neutral-500 hover:bg-neutral-200 group-hover/table:block"
                title="Add column"
                onClick={addColumn}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {m.rows.map((row, r) => (
            <tr key={r}>
              {m.columns.map((col, c) => (
                <td key={c} className={cn("border border-neutral-300 p-0", alignClass[col.align])}>
                  <input
                    className={cn(paperInput, alignClass[col.align])}
                    title={
                      row[c]?.includes("{{")
                        ? `Prints: ${resolveCellText(row[c] ?? "", env.variables, variableLabel)}`
                        : "Cell ({{key}} prints a variable)"
                    }
                    value={row[c] ?? ""}
                    onChange={(e) => setCell(r, c, e.target.value)}
                  />
                </td>
              ))}
              <td className="w-6 border-0 p-0">
                <button
                  type="button"
                  className="hidden rounded p-0.5 text-neutral-500 hover:bg-neutral-200 group-hover/table:block"
                  title="Remove row"
                  onClick={() => removeRow(r)}
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        className="mt-1 hidden items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800 group-hover/table:flex"
        title="Add a row"
        onClick={addRow}
      >
        <Plus className="h-3 w-3" /> Add row
      </button>
    </div>
  );
}

/**
 * Price lines (owner, Nov 2): a description and a price per row, typed; the Total row adds the
 * prices up as they are typed (price-lines.ts). A price that is not a number ("TBD") prints as
 * typed and adds nothing. The Total label can be renamed.
 */
function PriceLines({ m, set }: { m: PriceLinesModule; set: Setter }) {
  const env = useEditorEnv();
  const patch = (f: (t: PriceLinesModule) => PriceLinesModule) =>
    set((c) => f(c as PriceLinesModule));
  const setRow = (r: number, k: "description" | "price", v: string) =>
    patch((t) => ({ ...t, rows: t.rows.map((row, i) => (i === r ? { ...row, [k]: v } : row)) }));
  const addRow = () => patch((t) => ({ ...t, rows: [...t.rows, { description: "", price: "" }] }));
  const removeRow = (r: number) => patch((t) => ({ ...t, rows: t.rows.filter((_, i) => i !== r) }));
  const total = priceLinesTotal(m.rows);
  return (
    <div className="group/price" data-module="price-lines">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className="border border-neutral-300 bg-neutral-100 px-1 py-0.5 text-left font-semibold dark:bg-neutral-100">
              Description
            </th>
            <th className="w-32 border border-neutral-300 bg-neutral-100 px-1 py-0.5 text-right font-semibold dark:bg-neutral-100">
              Price
            </th>
            <th className="w-6 border-0 p-0" />
          </tr>
        </thead>
        <tbody>
          {m.rows.map((row, r) => {
            const n = parseMoney(row.price);
            return (
              <tr key={r}>
                <td className="border border-neutral-300 p-0">
                  <input
                    className={paperInput}
                    placeholder="What is done"
                    title={
                      row.description.includes("{{")
                        ? `Prints: ${resolveCellText(row.description, env.variables, variableLabel)}`
                        : "Description ({{key}} prints a variable)"
                    }
                    value={row.description}
                    onChange={(e) => setRow(r, "description", e.target.value)}
                  />
                </td>
                <td className="border border-neutral-300 p-0">
                  <input
                    className={cn(paperInput, "text-right")}
                    placeholder="0.00"
                    inputMode="decimal"
                    title={
                      row.price.trim() && n === null
                        ? "Not a number: prints as typed and adds nothing to the total"
                        : n === null
                          ? "A price; the Total adds them up"
                          : `Prints ${moneyText(n)}`
                    }
                    value={row.price}
                    onChange={(e) => setRow(r, "price", e.target.value)}
                  />
                </td>
                <td className="w-6 border-0 p-0">
                  <button
                    type="button"
                    className="hidden rounded p-0.5 text-neutral-500 hover:bg-neutral-200 group-hover/price:block"
                    title="Remove row"
                    onClick={() => removeRow(r)}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            );
          })}
          <tr className="font-semibold">
            <td className="border border-neutral-300 p-0">
              <input
                className={cn(paperInput, "font-semibold")}
                title="The total row's label"
                value={m.totalLabel}
                onChange={(e) => patch((t) => ({ ...t, totalLabel: e.target.value }))}
              />
            </td>
            <td
              className="border border-neutral-300 px-1 py-0.5 text-right tabular-nums"
              title="Adds up the prices above"
              data-price-total
            >
              {moneyText(total)}
            </td>
            <td className="w-6 border-0 p-0" />
          </tr>
        </tbody>
      </table>
      <button
        type="button"
        className="mt-1 hidden items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800 group-hover/price:flex"
        title="Add a line"
        onClick={addRow}
      >
        <Plus className="h-3 w-3" /> Add line
      </button>
    </div>
  );
}

function PricingTable({ m, set }: { m: PricingTableModule; set: Setter }) {
  const env = useEditorEnv();
  const patch = (f: (t: PricingTableModule) => PricingTableModule) =>
    set((c) => f(c as PricingTableModule));
  const live = pricingRows(
    pricingSourceFromVariables(env.variables, env.mode === "template"),
    m.mode,
    m.showSections,
  );
  const rows = m.rows ?? live.rows;
  const editing = m.rows !== null;
  const setCell = (r: number, c: number, v: string) =>
    patch((t) => ({
      ...t,
      rows: (t.rows ?? live.rows).map((row, ri) =>
        ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row,
      ),
    }));
  const right = (c: number) => c === 2 || c === live.columns.length - 1;
  return (
    <div className="group/pricing">
      <div className="mb-1 hidden items-center gap-3 text-xs text-neutral-500 group-hover/pricing:flex">
        <span title="From the document's checkbox (With prices)">
          Prices: {m.mode === "total" ? "with" : "without"}
        </span>
        <label className="flex items-center gap-1">
          <Switch
            checked={m.showSections}
            onCheckedChange={(showSections) => patch((t) => ({ ...t, showSections }))}
            title="One row per roof section"
          />
          Show sections
        </label>
        <span className="ml-auto flex items-center gap-2">
          {editing ? (
            <button
              type="button"
              className="underline hover:text-neutral-800"
              title="Back to the record's rows"
              onClick={() => patch((t) => ({ ...t, rows: null }))}
            >
              Reset
            </button>
          ) : (
            <button
              type="button"
              className="underline hover:text-neutral-800"
              title="Copy the rows so they can be edited by hand"
              onClick={() => patch((t) => ({ ...t, rows: live.rows.map((r) => [...r]) }))}
            >
              Edit rows
            </button>
          )}
        </span>
      </div>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {live.columns.map((col, c) => (
              <th
                key={c}
                className={cn(
                  "border border-neutral-300 bg-neutral-100 px-2 py-1 font-semibold dark:bg-neutral-100",
                  right(c) ? "text-right" : "text-left",
                )}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={live.columns.length}
                className="border border-neutral-300 px-2 py-2 text-center text-xs text-neutral-500"
              >
                {m.mode === "none" && !m.showSections
                  ? "Nothing to show: prices are off and sections are hidden"
                  : "No roof sections on this record yet"}
              </td>
            </tr>
          ) : (
            rows.map((row, r) => {
              const total = row[0] === "Total";
              return (
                <tr key={r} className={cn(total && "font-semibold")}>
                  {live.columns.map((_, c) => (
                    <td
                      key={c}
                      className={cn(
                        "border border-neutral-300 px-2 py-1",
                        right(c) ? "text-right" : "text-left",
                      )}
                    >
                      {editing ? (
                        <input
                          className={cn(paperInput, right(c) ? "text-right" : "text-left")}
                          value={row[c] ?? ""}
                          onChange={(e) => setCell(r, c, e.target.value)}
                        />
                      ) : (
                        <span>{resolveCellText(row[c] ?? "", env.variables, variableLabel)}</span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

function Signature({ m, set }: { m: SignatureModule; set: Setter }) {
  const patch = (f: (t: SignatureModule) => SignatureModule) => set((c) => f(c as SignatureModule));
  return (
    <div className="group/sig mt-6">
      <div
        className="grid gap-x-10 gap-y-8"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}
      >
        {m.lines.map((line, i) => (
          <div key={i} className="relative">
            <div className="h-8 border-b border-neutral-800 dark:border-neutral-800" />
            <div className="flex items-center">
              <input
                className={cn(paperInput, "text-xs")}
                placeholder="Line label"
                title="What goes on this line"
                value={line}
                onChange={(e) =>
                  patch((t) => ({
                    ...t,
                    lines: t.lines.map((x, j) => (j === i ? e.target.value : x)),
                  }))
                }
              />
              {m.lines.length > 1 ? (
                <button
                  type="button"
                  className="hidden rounded p-0.5 text-neutral-500 hover:bg-neutral-200 group-hover/sig:block"
                  title="Remove line"
                  onClick={() => patch((t) => ({ ...t, lines: t.lines.filter((_, j) => j !== i) }))}
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="mt-1 hidden items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800 group-hover/sig:flex"
        title="Add a signature line"
        onClick={() => patch((t) => ({ ...t, lines: [...t.lines, ""] }))}
      >
        <Plus className="h-3 w-3" /> Add line
      </button>
    </div>
  );
}
