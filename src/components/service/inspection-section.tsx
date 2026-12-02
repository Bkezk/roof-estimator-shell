/**
 * Inspection tickets (owner, Sep 30; rules in src/lib/inspection.ts). On a ticket of type
 * Inspection — the office ticket page here; the tech's close-out has its own cards
 * (inspection-closeout.tsx) — the checklist, saved as it is answered (inspection-draft.ts
 * useInspectionDraft; owner, Oct 12: no manual save button — the one there was got lost on
 * Complete). Owner, Oct 26: "not every part needs a comment or status, just ones with problems" —
 * each row is one compact line (ChecklistRows): a tap on the label or the flag marks it an
 * Issue, and only a flagged row opens up to its note and its pictures (the close-out's camera,
 * and "From this inspection's other pictures" — inspection-item-photos.tsx). A subtle check
 * ticks a row OK by hand; N/A stays a small toggle. A row with no status reads as OK. Under the rows: Property inspected
 * (a date, "Today" on the phone's own day) and Property grade (A–F), saved with the checklist
 * (InspectionDetails). The findings note is the ticket's closing notes (one notes box; the
 * Close-out fold shows it); an older inspection's own notes still show, read-only. Once the
 * ticket is Done the office may turn it into a repair ticket (linked back to the inspection), a
 * bid (the estimator opens with the customer, site and findings prefilled) — or press "No action
 * needed". The choice is recorded on the ticket (service_jobs.inspection_outcome) and shown as
 * "Outcome: … — by <name>, <date>". Nothing is created automatically.
 *
 * `FromInspectionNote` is the "From inspection #6012" link on a ticket created from one.
 */
import { Fragment, useRef, useState } from "react";
import {
  PLAN_ROWS_GO_FIRST,
  PLAN_ROWS_WHY,
  ROW_NEEDS_ANSWER,
  isPlanInspection,
  planRowsLine,
  rowsToAnswer,
} from "@/lib/inspection-answers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Calculator,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Flag,
  Loader2,
  Wrench,
} from "lucide-react";

import { useAuth } from "@/lib/auth-store";
import { managesTickets } from "@/lib/access";
import type { ServiceJobRow } from "@/lib/service.functions";
import { listJobPhotos } from "@/lib/service-field.functions";
import { getTicketInspection } from "@/lib/service-inspection.functions";
import {
  answerInspectionOpportunity,
  createRepairFromInspection,
  getSourceInspection,
  clearInspectionOutcome,
  setInspectionOutcome,
  type OpportunityQuestion,
  type OutcomeRecord,
  type TicketInspection,
} from "@/lib/service-inspection.functions";
import { refreshOpportunity, sayOpportunityMove } from "@/lib/opportunity-move-toast";
import { TicketDuplicateDialog } from "@/components/service/ticket-duplicate-dialog";
import { isDuplicateAnswer, type TicketDuplicateAsk } from "@/lib/ticket-duplicate";
import {
  NO_ACTION_ANSWER_LABELS,
  NO_ACTION_ANSWERS,
  noActionAnswerNote,
  noActionQuestion,
  oppStillOpen,
  type NoActionAnswer,
} from "@/lib/ticket-moves";
import {
  pressStatus,
  INSPECTION_GRADES,
  ITEM_NOTE_MAX,
  bidPrefillFromInspection,
  fromInspectionLabel,
  inspectedLine,
  inspectionComplete,
  inspectionFindings,
  inspectionSummary,
  isFlagged,
  officePreselect,
  outcomeLine,
  parseInspection,
  photosOnItem,
  picturesButtonLabel,
  picturesButtonWords,
  rowPicturesOpen,
  rowShowsPicturesButton,
  visibleChecklist,
  type InspectionGrade,
  type InspectionItem,
} from "@/lib/inspection";
import { nextStepBox, REPAIR_DATE_LABEL, repairDateHint } from "@/lib/inspection-next-step";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Box } from "@/components/service/field-shared";
import { LastTimeLine } from "@/components/service/site-history";
import {
  inspectionKey,
  useInspectionDraft,
  type InspectionDraftState,
} from "@/components/service/inspection-draft";
import { ItemPhotoTools } from "@/components/service/inspection-item-photos";
import {
  errText,
  FIELD_READ,
  fieldKeys,
  localYmd,
  whenShort,
} from "@/components/service/field-utils";

/** The Inspection section; only on a ticket of type Inspection. */
export function InspectionSection({
  job,
  canEdit,
  officeOrAdmin,
}: {
  job: ServiceJobRow;
  canEdit: boolean;
  officeOrAdmin: boolean;
}) {
  if (job.service_type !== "inspection") return null;
  // The row carries the saved answers: the header needs no extra fetch.
  const saved = parseInspection(job.inspection);
  return (
    <Box
      title="Inspection"
      icon={ClipboardCheck}
      collapsible
      defaultOpen
      storageKey="inspection"
      summary={saved ? inspectionSummary(visibleChecklist(saved.items)) : "not started"}
    >
      <InspectionBody job={job} canEdit={canEdit} officeOrAdmin={officeOrAdmin} />
    </Box>
  );
}

function InspectionBody({
  job,
  canEdit,
  officeOrAdmin,
}: {
  job: ServiceJobRow;
  canEdit: boolean;
  officeOrAdmin: boolean;
}) {
  const draft = useInspectionDraft(job, { enabled: true, readOnly: !canEdit });
  const { session } = useAuth();
  const photosFn = useServerFn(listJobPhotos);
  // The ticket's photos (the same key as the Photos fold): a flagged row shows its pictures and
  // offers the inspection's other ones ("From this inspection's other pictures").
  const photos = useQuery({
    queryKey: fieldKeys.photos(job.id),
    queryFn: () => photosFn({ data: { id: job.id } }),
    enabled: !!session,
    ...FIELD_READ,
  });
  if (draft.error)
    return (
      <p className="text-sm text-destructive">
        Could not load the inspection: {errText(draft.error)}
      </p>
    );
  if (!draft.data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the checklist…
      </p>
    );
  const legacyNotes = draft.data.inspection?.notes.trim() ?? "";
  return (
    <div className="space-y-3">
      <ChecklistRows
        items={draft.items}
        readOnly={!canEdit}
        onChange={draft.setItem}
        jobId={job.id}
        // A Roof Care plan's inspection not finished yet: every row needs its answer (Nov 23).
        needAnswers={isPlanInspection(job) && !inspectionComplete(job.stage)}
        photoCount={(item) => photosOnItem(photos.data ?? [], item.id).length}
        extra={(item: InspectionItem) => (
          <ItemPhotoTools
            jobId={job.id}
            itemKey={item.id}
            itemLabel={item.label}
            photos={photos.data ?? []}
            items={draft.items}
            ticketNumber={job.number}
            canEdit={canEdit}
          />
        )}
      />
      <InspectionDetails draft={draft} canEdit={canEdit} idPrefix={`insp-${job.id}`} />
      {legacyNotes && (
        <p className="whitespace-pre-line rounded-md bg-muted/40 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Inspection notes: </span>
          {legacyNotes}
        </p>
      )}
      <ChecklistSavedLine draft={draft} canEdit={canEdit} />
      {/* The buttons wait only for answers on their way (Dec 2, 2026): a checklist that was never
          saved is not "still saving", or a finished inspection with none would keep them off. */}
      {officeOrAdmin && <OfficeActions job={job} data={draft.data} dirty={draft.unsent} />}
    </div>
  );
}

/**
 * A checklist label with a place to break after each slash ("Gutters/downspouts"). On every
 * screen since Nov 23: the labelled Pictures button left the label less room on the office's
 * narrow column too, and a break is only taken when the label does not fit on one line.
 */
function slashBreaks(label: string): React.ReactNode {
  const parts = label.split("/");
  if (parts.length < 2) return label;
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </Fragment>
  ));
}

/**
 * The checklist rows, controlled (owner, Oct 26: "not every part needs a comment or status, just
 * ones with problems"). Each row is one compact line: the label (a tap flags it ↔ unflags it,
 * status "issue" ↔ null), a small Issue flag, a subtle OK check and an N/A toggle. Only a
 * flagged row opens up to its note ("What and where") and `extra` — the pictures: the close-out's
 * camera and thumbnails, the office's "From this inspection's other pictures". A row with no status reads as OK; a row
 * ticked OK (by hand, or on an older save) shows a quiet check; N/A greys the label. Both screens
 * render the checklist with this. With `jobId`, each row ends with what an earlier ticket at this
 * property found for that item ("Last time: Jun 12 — …" and its photo; owner, Oct 21,
 * site-history.tsx LastTimeLine) — photos carry the item's id as item_key.
 *
 * Pictures on any row (owner, Nov 20: "for the inspections we need to be able to add pictures
 * even if the section is good and has a checkmark, it needs to be available via opening the
 * camera or from camera roll just like the repairs are"). Every row ends with a Pictures button
 * (since Nov 23 it says "Pictures", and "Pictures (2)" once the row has some: a bare camera was
 * missed). On a row that is not an issue it opens the
 * same `extra` an issue row has — the camera, From my photos, From this inspection's other
 * pictures (only when there are some), the
 * thumbnails — and nothing else: no note is asked and the row's answer is not touched, so a good
 * row stays good. A row that already has pictures shows them without a press. `photoCount`
 * gives each row's count; without `extra` there is no button.
 */
export function ChecklistRows({
  items,
  readOnly,
  onChange,
  extra,
  photoCount,
  jobId,
  needAnswers = false,
}: {
  items: readonly InspectionItem[];
  readOnly: boolean;
  onChange: (id: string, patch: Partial<InspectionItem>) => void;
  /**
   * A Roof Care plan's inspection that is not finished yet (owner, Nov 23: "3 go"): every row
   * needs OK, Issue or N/A. A row with no answer is marked, the notice above the rows says how
   * many are left and why, and its button goes to the first one. Off on every other ticket,
   * where a row left blank reads as OK.
   */
  needAnswers?: boolean | undefined;
  extra?: ((item: InspectionItem) => React.ReactNode) | undefined;
  /** How many pictures a row has (and has going up): the number on its Pictures button. */
  photoCount?: ((item: InspectionItem) => number) | undefined;
  /** The ticket, for the "Last time" line under each item. */
  jobId?: string | undefined;
}) {
  // Flagged rows folded by a press on Issue or the label (owner, Oct 28): the flag, the red and
  // the note's first line stay; the note box and the pictures hide until pressed again. Screen
  // state only — a row opens again on the next visit.
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleFold = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // A row's pictures, on a row that is not an issue (Nov 20): what the person pressed, by row.
  // Not pressed yet: open when the row has pictures, closed when it has none.
  const [picsPressed, setPicsPressed] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  // The rows a plan's inspection still waits for, and the way to the first of them.
  const rowsBox = useRef<HTMLDivElement>(null);
  const open = needAnswers ? rowsToAnswer(items) : [];
  const goFirst = () => {
    const row = rowsBox.current?.querySelector<HTMLElement>("[data-row-needs-answer]");
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.querySelector<HTMLElement>("[data-answer='ok']")?.focus({ preventScroll: true });
  };
  if (items.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        The checklist is empty. A manager or admin adds its items on Setup › Inspection checklist.
      </p>
    );
  return (
    <div className="space-y-1.5" ref={rowsBox}>
      {needAnswers && (
        <div
          className="space-y-1 rounded-md border border-amber-500/60 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/30"
          data-line="plan-rows"
          data-open={open.length}
          role="status"
        >
          <p>{PLAN_ROWS_WHY}</p>
          {open.length > 0 ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
              <span data-line="plan-rows-left">{planRowsLine(open)}</span>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-10"
                  data-action="plan-rows-first"
                  onClick={goFirst}
                >
                  {PLAN_ROWS_GO_FIRST}
                </Button>
              )}
            </p>
          ) : (
            <p className="font-medium" data-line="plan-rows-done">
              Every row has an answer.
            </p>
          )}
        </div>
      )}
      <ol className="space-y-1.5">
        {items.map((item) => {
          const needsAnswer = needAnswers && item.status === null;
          const flagged = isFlagged(item);
          const ok = item.status === "ok";
          const na = item.status === "na";
          const closed = flagged && folded.has(item.id);
          const pictures = photoCount ? Math.max(0, photoCount(item)) : 0;
          const picsOpen = rowPicturesOpen({
            flagged,
            folded: closed,
            pressed: picsPressed.get(item.id),
            count: pictures,
          });
          // Somebody who cannot edit sees the button only where there is something to look at.
          // An issue row that is open already shows its camera and pictures under the note, so a
          // Pictures button there did nothing when pressed (owner, Nov 23: "this is a bit
          // confusing, if issue is selected its already opened up"). It is drawn only where a
          // press does something: on a row that is not an issue, and on an issue row folded shut.
          const picsButton =
            !!extra && (!readOnly || pictures > 0) && rowShowsPicturesButton(flagged, closed);
          const pressPictures = () => {
            // An issue row's pictures are in its own fold: the button opens a folded one.
            if (flagged) {
              if (closed) toggleFold(item.id);
              return;
            }
            setPicsPressed((prev) => new Map(prev).set(item.id, !picsOpen));
          };
          const set = (pressed: NonNullable<InspectionItem["status"]>) => {
            const r = pressStatus(item.status, pressed);
            if (r.fold) toggleFold(item.id);
            else if (r.status !== item.status) onChange(item.id, { status: r.status });
          };
          return (
            <li
              key={item.id}
              data-row={flagged ? "issue" : (item.status ?? "clear")}
              data-row-needs-answer={needsAnswer ? "yes" : undefined}
              className={`space-y-2 rounded-md border px-2 py-1 ${flagged ? "border-red-300 bg-red-50/40 dark:border-red-900/60 dark:bg-red-950/20" : needsAnswer ? "border-amber-500/70 dark:border-amber-500/60" : ""}`}
            >
              {/* A narrow phone (Nov 20; found at 320 px): the label could not get narrower than its
                longest word, so the row was wider than the card and the result buttons ran about
                42 px off the edge. Under 390 px the label may now shrink, and a long word breaks
                after its slash ("Gutters/ downspouts"). Under 350 px the buttons also drop to a
                line of their own when the label and they do not fit side by side. From 390 px up
                not one of these classes applies: nothing changes.
                Later that day each row got a fourth button, Pictures: the label may now narrow
                and break after its slash on any phone (under 640 px), and the buttons drop to
                their own line under 390 px (it was 350), so no word is ever cut in two. */}
              {/* Nov 23 (owner: "we should also be able to add pictures to checked marked good
                items"): the Pictures button was a bare camera and was missed, so it now carries
                its word. That makes the buttons wider, so the rule is no longer a screen width:
                the label keeps room for its words (9.5rem), and wherever the label and the
                buttons do not fit side by side the buttons take a line of their own, to the
                right. On the narrowest phones the buttons may fold onto two lines themselves.
                Nothing ever runs past the card and no word is cut in two. */}
              <div className="flex flex-wrap items-center gap-1" data-line="checklist-row">
                <button
                  type="button"
                  className="flex min-h-10 min-w-[9.5rem] flex-1 items-center gap-2 rounded-md px-1 text-left font-medium disabled:cursor-default"
                  aria-pressed={flagged}
                  aria-label={
                    flagged
                      ? `${item.label}: ${closed ? "open" : "fold"}`
                      : `${item.label}: flag an issue`
                  }
                  aria-expanded={flagged ? !closed : undefined}
                  disabled={readOnly}
                  onClick={() => set("issue")}
                >
                  {flagged ? (
                    <Flag
                      className="h-4 w-4 shrink-0 fill-red-600 text-red-600 dark:fill-red-400 dark:text-red-400"
                      aria-hidden
                    />
                  ) : ok ? (
                    <Check
                      className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden
                    />
                  ) : (
                    <span className="h-4 w-4 shrink-0" aria-hidden />
                  )}
                  <span
                    data-line="checklist-label"
                    className={`min-w-0 [overflow-wrap:break-word] ${na ? "text-muted-foreground line-through" : ""}`}
                  >
                    {slashBreaks(item.label)}
                  </span>
                  {flagged &&
                    (closed ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    ) : (
                      <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    ))}
                </button>
                <div
                  className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-0.5"
                  role="group"
                  aria-label={`${item.label}: result`}
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-pressed={ok}
                    aria-label={`${item.label}: OK`}
                    title={
                      needAnswers
                        ? "OK: nothing wrong with this part"
                        : "Tick OK (optional — a row with nothing flagged reads as OK)"
                    }
                    data-answer="ok"
                    disabled={readOnly}
                    className={`h-[44px] w-[44px] p-0 ${ok ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground/60"}`}
                    onClick={() => set("ok")}
                  >
                    <Check className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-pressed={flagged}
                    aria-label={`${item.label}: issue`}
                    disabled={readOnly}
                    className={`h-[44px] px-2.5 ${flagged ? "border-transparent bg-red-600 text-white hover:bg-red-600/90" : ""}`}
                    onClick={() => set("issue")}
                  >
                    <Flag className="mr-1 h-3.5 w-3.5" aria-hidden /> Issue
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-pressed={na}
                    aria-label={`${item.label}: not applicable`}
                    disabled={readOnly}
                    className={`h-[44px] px-2 text-xs ${na ? "bg-slate-600 text-white hover:bg-slate-600/90 dark:bg-slate-500" : "text-muted-foreground"}`}
                    onClick={() => set("na")}
                  >
                    N/A
                  </Button>
                  {picsButton && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={picturesButtonLabel(item.label, pictures)}
                      aria-expanded={picsOpen}
                      aria-pressed={picsOpen}
                      title={
                        picsOpen
                          ? "Close this part's pictures"
                          : "Pictures for this part: the camera, or pictures already on the phone"
                      }
                      data-action="row-pictures"
                      data-count={pictures}
                      data-open={picsOpen ? "yes" : "no"}
                      // Open: the button is filled, so it reads as the thing that is open and that
                      // a second press closes.
                      className={`h-[44px] min-w-[44px] gap-1 px-2 text-xs ${picsOpen ? "border-transparent bg-primary font-semibold text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : pictures > 0 ? "border-primary/50 font-semibold text-primary" : ""}`}
                      onClick={pressPictures}
                    >
                      <Camera className="h-4 w-4 shrink-0" aria-hidden />
                      <span data-line="row-pictures-words">{picturesButtonWords(pictures)}</span>
                    </Button>
                  )}
                </div>
              </div>
              {flagged && !closed ? (
                <div className="space-y-2 pb-1">
                  <Input
                    aria-label={`${item.label}: note`}
                    className="h-10 text-base"
                    placeholder="What and where"
                    maxLength={ITEM_NOTE_MAX}
                    value={item.note}
                    disabled={readOnly}
                    onChange={(e) => onChange(item.id, { note: e.target.value })}
                  />
                  {extra?.(item)}
                </div>
              ) : (
                item.note && (
                  <p
                    className={`px-1 pb-1 text-sm text-muted-foreground ${closed ? "truncate" : "whitespace-pre-line"}`}
                  >
                    {item.note}
                  </p>
                )
              )}
              {!flagged && extra && picsOpen && (
                // A row that is not an issue: its pictures and the two ways to add one, and no
                // note box. Nothing here changes the row's answer.
                <div className="pb-1" data-row-pictures={item.id}>
                  {extra(item)}
                </div>
              )}
              {needsAnswer && (
                <p
                  className="px-1 pb-1 text-xs font-medium text-amber-700 dark:text-amber-400"
                  data-line="row-needs-answer"
                >
                  {ROW_NEEDS_ANSWER}
                </p>
              )}
              {jobId && <LastTimeLine jobId={jobId} itemKey={item.id} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Property inspected and Property grade (owner, Oct 26; CenterPoint's Property Inspected /
 * Property Grade). The date starts blank; "Today" fills the phone's own calendar day
 * (field-utils.ts localYmd — never UTC's). The grade is A B C D F as segmented buttons, none
 * pressed until chosen; pressing the chosen one clears it. Both save with the checklist.
 */
export function InspectionDetails({
  draft,
  canEdit,
  idPrefix,
}: {
  draft: InspectionDraftState;
  canEdit: boolean;
  idPrefix: string;
}) {
  const dateId = `${idPrefix}-inspected-on`;
  // Oct 28 (owner: a tighter Findings step on the phone): the labels sit in the row — "Inspected"
  // with the date and Today, "Grade" with A–F — instead of a line above each.
  return (
    <div
      className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6"
      data-section="inspection-details"
    >
      <div className="flex items-center gap-2">
        <Label htmlFor={dateId} className="w-[4.25rem] shrink-0 sm:w-auto">
          Inspected
        </Label>
        <Input
          id={dateId}
          type="date"
          aria-label="Property inspected"
          className="h-10 w-[150px]"
          value={draft.inspectedOn}
          disabled={!canEdit}
          onChange={(e) => draft.setInspectedOn(e.target.value)}
        />
        {canEdit && (
          <Button
            type="button"
            variant="outline"
            className="h-10 px-3"
            onClick={() => draft.setInspectedOn(localYmd())}
          >
            Today
          </Button>
        )}
      </div>
      <div
        className="flex items-center gap-2"
        role="group"
        aria-label="Property grade"
        data-section="inspection-grade"
      >
        <span className="w-[4.25rem] shrink-0 text-sm font-medium sm:w-auto" aria-hidden>
          Grade
        </span>
        <div className="flex gap-1">
          {INSPECTION_GRADES.map((g) => (
            <GradeButton
              key={g}
              grade={g}
              active={draft.grade === g}
              disabled={!canEdit}
              onClick={() => draft.setGrade(draft.grade === g ? null : g)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function GradeButton({
  grade,
  active,
  disabled,
  onClick,
}: {
  grade: InspectionGrade;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-pressed={active}
      aria-label={`Grade ${grade}`}
      disabled={disabled}
      className={`h-10 w-10 text-base font-semibold ${active ? "border-transparent bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
      onClick={onClick}
    >
      {grade}
    </Button>
  );
}

/**
 * The line under the checklist: the counts ("2 issues · 7 OK", "No issues · 9 OK"), the
 * inspected day and grade when set ("Inspected Oct 20 · Grade D"), then whether the server has
 * what is on screen — "saved <when> by <who>", "saving…", or "not saved yet" with a Save now
 * button (the autosave tries again on the next change too; this is for a tech watching the
 * signal come back — and, since Oct 26, for a roof with nothing to flag: the untouched checklist
 * is not on the server until it is sent).
 */
export function ChecklistSavedLine({
  draft,
  canEdit,
}: {
  draft: InspectionDraftState;
  canEdit: boolean;
}) {
  const rec = draft.data?.inspection;
  const savedText =
    draft.state === "saving"
      ? "saving…"
      : draft.saved
        ? rec?.saved_at
          ? `saved ${whenShort(rec.saved_at)}${rec.saved_by ? ` by ${rec.saved_by}` : ""}`
          : ""
        : "not saved yet";
  const details = inspectedLine({
    inspected_on: draft.inspectedOn || null,
    grade: draft.grade,
  });
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          {inspectionSummary(draft.items)}
          {details ? ` · ${details}` : ""}
          {savedText ? ` · ${savedText}` : ""}
        </span>
        {canEdit && !draft.saved && draft.state !== "saving" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => void draft.saveNow()}
          >
            Save now
          </Button>
        )}
      </div>
      {canEdit && !draft.hasRecord && draft.state !== "saving" && (
        <p>
          Flag only what has a problem — every other row reads as OK. Nothing to flag? Save the
          checklist as it stands.
        </p>
      )}
    </div>
  );
}

type RepairType = "repair" | "warranty" | "other";
const asRepairType = (v: string): RepairType =>
  v === "warranty" ? "warranty" : v === "other" ? "other" : "repair";

/**
 * From a completed inspection: a repair ticket, a bid, or "No action needed" (the office's
 * choice; owner, Oct 12). Whichever is pressed is recorded on the ticket and shown as
 * "Outcome: Repair ticket #N / Bid <name> / No action needed — by <name>, <date>".
 *
 * A finished inspection with no saved checklist is offered the same three (owner, Dec 2, 2026:
 * "go with 1 on the inspection set to done with no checklist saved"), under one line that says
 * no checklist was saved. What the box shows is lib/inspection-next-step.ts nextStepBox.
 */
function OfficeActions({
  job,
  data,
  dirty,
}: {
  job: ServiceJobRow;
  data: TicketInspection;
  dirty: boolean;
}) {
  const { can, profile } = useAuth();
  // A repair ticket is a new ticket: a manager's (owner, Oct 1). Create bid stays Estimate's.
  const manager = managesTickets(profile);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const createFn = useServerFn(createRepairFromInspection);
  const outcomeFn = useServerFn(setInspectionOutcome);
  const clearFn = useServerFn(clearInspectionOutcome);
  // Those the opportunity's own rule lets read it get "Open" on the toast that names it.
  const canOpenOpportunity = can("customers") || can("estimate");
  const [type, setType] = useState<RepairType>("repair");
  // Every ticket has a date (owner, Oct 1): the repair ticket gets its day here.
  const [date, setDate] = useState("");
  const inFlight = useRef(false);
  const landedOutcome = (o: OutcomeRecord) => {
    qc.setQueryData<TicketInspection>(inspectionKey(job.id), (old) =>
      old ? { ...old, outcome: o } : old,
    );
    void qc.invalidateQueries({ queryKey: inspectionKey(job.id) });
    void qc.invalidateQueries({ queryKey: fieldKeys.job(job.id) });
    void qc.invalidateQueries({ queryKey: fieldKeys.events(job.id) });
  };
  // The same ticket made twice (owner, Dec 1, 2026: "if someone makes the same ticket for the
  // same property within 24 hours we need a popup that says are you sure so we dont duplicate
  // tickets unintentionally."). The server made nothing and answered with what it found: the
  // popup asks, and "Make it anyway" sends the same request again with the person's yes.
  const [sameAsk, setSameAsk] = useState<TicketDuplicateAsk | null>(null);
  const create = useMutation({
    mutationFn: (v: { confirmDuplicate?: boolean } | void) =>
      createFn({
        data: {
          id: job.id,
          service_type: type,
          scheduled_date: date,
          ...(v?.confirmDuplicate ? { confirm_duplicate: true } : {}),
        },
      }),
    onSuccess: (row) => {
      // Not a ticket: the question. Nothing was made; the popup asks it.
      if (isDuplicateAnswer(row)) {
        setSameAsk(row.duplicate_ask);
        return;
      }
      setSameAsk(null);
      void qc.invalidateQueries({ queryKey: inspectionKey(job.id) });
      void qc.invalidateQueries({ queryKey: ["service-jobs"] });
      void qc.invalidateQueries({ queryKey: fieldKeys.job(job.id) });
      void qc.invalidateQueries({ queryKey: fieldKeys.events(job.id) });
      const said = row.existing
        ? `This inspection already has repair ticket #${row.number}`
        : `Repair ticket #${row.number} created`;
      toast.success(said, {
        action: {
          label: "Open",
          onClick: () => void navigate({ to: "/service", search: { id: row.id } }),
        },
      });
      // The repair ticket wins the inspection's opportunity (owner, Nov 13): said out loud.
      void qc.invalidateQueries({ queryKey: ["work-chain"] });
      sayOpportunityMove(row, {
        qc,
        open: canOpenOpportunity
          ? (id) => void navigate({ to: "/opportunities", search: { id } })
          : undefined,
        saved: `Repair ticket #${row.number} was created`,
      });
    },
    onError: (e) => toast.error(`Could not create the repair ticket: ${errText(e)}`),
    // "Make it anyway" was refused: the popup goes, so the reason is in sight. Nothing was made.
    onSettled: (_row, e) => {
      if (e) setSameAsk(null);
    },
  });
  const record = useMutation({
    mutationFn: (outcome: "none") => outcomeFn({ data: { id: job.id, outcome } }),
    onSuccess: (o) => {
      landedOutcome(o);
      if (o.outcome === "none") toast.success("Recorded: no action needed");
    },
    onError: (e) => toast.error(`Could not record the outcome: ${errText(e)}`),
  });
  // Taking "No action needed" back (owner, Nov 18, of the audit): a manager's, as pressing it is.
  const takeBack = useMutation({
    mutationFn: () => clearFn({ data: { id: job.id } }),
    onSuccess: () => {
      qc.setQueryData<TicketInspection>(inspectionKey(job.id), (old) =>
        old ? { ...old, outcome: null } : old,
      );
      void qc.invalidateQueries({ queryKey: inspectionKey(job.id) });
      void qc.invalidateQueries({ queryKey: fieldKeys.job(job.id) });
      void qc.invalidateQueries({ queryKey: fieldKeys.events(job.id) });
      toast.success("Taken back: nothing is chosen for this inspection now");
    },
    onError: (e) => toast.error(`Could not take it back: ${errText(e)}`),
  });
  const ins = data.inspection;
  // A finished inspection with no saved checklist is offered the same three choices (owner, Dec
  // 2, 2026: "go with 1 on the inspection set to done with no checklist saved"): the bid is
  // prefilled from the ticket alone, so Create bid is a live link there too.
  const bidPrefill = bidPrefillFromInspection(
    {
      number: job.number,
      customer_name: job.customer_name,
      account_id: job.account_id,
      site_id: job.site_id,
      site_name: job.site_name,
      site: data.site,
    },
    // The findings note is the ticket's closing notes (one notes box, Oct 12); an older
    // inspection's own notes still win when it has them (inspection.ts inspectionFindings, the
    // same rule the repair ticket's text is made from).
    inspectionFindings(ins, job.closing_notes),
  );
  // The office's choice, preselected from the technician's recommendation (owner, Nov 13).
  const pre = officePreselect(
    {
      recommend_repairs: ins?.recommend_repairs ?? false,
      recommend_new_roof: job.recommend_new_roof,
    },
    data.closed_out_by,
  );
  const outcome = data.outcome;
  // What the box shows (lib/inspection-next-step.ts): the buttons come with Done, with or
  // without a saved checklist.
  const box = nextStepBox({
    stage: job.stage,
    checklistSaved: ins !== null,
    outcome: outcome?.outcome ?? null,
  });
  const outcomeDetail =
    outcome?.outcome === "repair_ticket"
      ? data.created[0]
        ? `#${data.created[0].number}`
        : null
      : outcome?.outcome === "bid"
        ? (data.bids.at(-1)?.name ?? bidPrefill.pfName)
        : null;
  return (
    <div className="space-y-2 rounded-md border border-dashed p-3 text-sm">
      <p className="font-medium">After the inspection</p>
      {outcome && (
        <p className="flex items-center gap-1.5 font-medium" data-line="inspection-outcome">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          {outcomeLine({
            outcome: outcome.outcome,
            detail: outcomeDetail,
            by: outcome.by,
            when: outcome.at ? whenShort(outcome.at) : null,
          })}
          {/* A mis-press is taken back here (owner, Nov 18): a manager's or an admin's. */}
          {outcome.outcome === "none" && manager && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={takeBack.isPending}
              onClick={() => takeBack.mutate()}
              data-action="take-back-no-action"
            >
              {takeBack.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
              Take back
            </Button>
          )}
        </p>
      )}
      {box.waits ? (
        <p className="text-muted-foreground">
          When the ticket is Done, a repair ticket or a bid can be started from it — or neither.
        </p>
      ) : (
        <>
          {/* Done with no checklist saved (owner, Dec 2, 2026): one line, and the same three
              buttons under it. Before, this was all the box said, and there was no button. */}
          {box.noChecklist && (
            <p className="text-amber-700 dark:text-amber-400" data-line="no-checklist">
              {box.noChecklist}
            </p>
          )}
          <p className="text-muted-foreground">
            Only if the customer wants the work: nothing is created until you press a button.
          </p>
          {dirty && (
            <p className="text-amber-700 dark:text-amber-400">
              The checklist is still saving — a moment.
            </p>
          )}
          {pre.line && (
            <p className="font-medium" data-line="technician-recommended">
              {pre.line}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {manager && (
              <>
                <Select value={type} onValueChange={(v) => setType(asRepairType(v))}>
                  <SelectTrigger className="h-10 w-[130px]" aria-label="Repair ticket type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="repair">Repair</SelectItem>
                    <SelectItem value="warranty">Warranty</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
                {/* Owner, Dec 2, 2026 ("3. go"): the box had no name on it, and Create repair
                    ticket stays grey until a day is picked. It is the day the repair is to be
                    done, and the label says so. The box still starts blank. */}
                <label
                  className="flex items-center gap-2 text-muted-foreground"
                  data-field="repair-date"
                >
                  <span>{REPAIR_DATE_LABEL}</span>
                  <Input
                    type="date"
                    className="h-10 w-[170px] text-foreground"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  variant={pre.repair ? "default" : "outline"}
                  className="h-10"
                  data-action="create-repair-ticket"
                  data-preselected={pre.repair ? "true" : undefined}
                  disabled={dirty || create.isPending || !date}
                  onClick={() => {
                    // One request at a time, even for a double click before the re-render
                    // disables the button (the server returns the existing ticket anyway).
                    if (inFlight.current || create.isPending) return;
                    inFlight.current = true;
                    create.mutate(undefined, {
                      onSettled: () => {
                        inFlight.current = false;
                      },
                    });
                  }}
                >
                  {create.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Wrench className="mr-2 h-4 w-4" />
                  )}
                  Create repair ticket
                </Button>
              </>
            )}
            {!manager && !can("estimate") && (
              <span className="text-muted-foreground">A manager creates the repair ticket.</span>
            )}
            {can("estimate") &&
              (dirty ? (
                <Button
                  type="button"
                  variant={pre.bid ? "default" : "outline"}
                  className="h-10"
                  data-action="create-bid"
                  data-preselected={pre.bid ? "true" : undefined}
                  disabled
                >
                  <Calculator className="mr-2 h-4 w-4" /> Create bid
                </Button>
              ) : (
                <Button
                  asChild
                  variant={pre.bid ? "default" : "outline"}
                  className="h-10"
                  data-action="create-bid"
                  data-preselected={pre.bid ? "true" : undefined}
                >
                  <Link
                    to="/estimate"
                    // The ticket rides along (owner, Nov 9): the estimator's first save links the
                    // bid back (bids.from_job_id) and records the outcome; backing out without
                    // saving records nothing.
                    search={{ ...bidPrefill, inspection: job.id }}
                  >
                    <Calculator className="mr-2 h-4 w-4" /> Create bid
                  </Link>
                </Button>
              ))}
            {/* Black (owner, Nov 3): the one that closes the matter without another ticket. When
                the technician recommended something (owner, Nov 13) that choice is the black one
                and this stands beside it, outlined: still one press away. */}
            {/* A manager's or an admin's (owner, Nov 18, of the audit): it takes the inspection
                off the Owner page's list. The office sees why the button is not theirs. */}
            {manager ? (
              <Button
                type="button"
                variant={pre.line ? "outline" : "default"}
                className="h-10"
                disabled={dirty || record.isPending || outcome?.outcome === "none"}
                onClick={() => record.mutate("none")}
                data-action="no-action-needed"
              >
                {record.isPending && record.variables === "none" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                )}
                No action needed
              </Button>
            ) : (
              <p
                className="self-center text-xs text-muted-foreground"
                data-note="no-action-managers"
              >
                “No action needed” is a manager’s to choose.
              </p>
            )}
          </div>
          {/* Why Create repair ticket is grey (owner, Dec 2, 2026: "3. go"): one line under the
              row while the date box is empty, gone once a day is picked. Only where the box is
              (a manager's). */}
          {manager && repairDateHint(date) && (
            <p className="text-muted-foreground" data-line="repair-date-needed">
              {repairDateHint(date)}
            </p>
          )}
        </>
      )}
      {/* A repair ticket that looks like one made in the last 24 hours (owner, Dec 1, 2026). */}
      <TicketDuplicateDialog
        ask={sameAsk}
        busy={create.isPending}
        onMake={() => create.mutate({ confirmDuplicate: true })}
        onCancel={() => setSameAsk(null)}
      />
      <OpportunityAfterNoAction jobId={job.id} opportunity={data.opportunity ?? null} />
      {(data.created.length > 0 || data.bids.length > 0) && (
        <p data-line="created-from-inspection">
          Created from this inspection:{" "}
          {data.created.map((t, i) => (
            <span key={t.id}>
              {i > 0 && ", "}
              <Link to="/service" search={{ id: t.id }} className="underline underline-offset-2">
                #{t.number}
              </Link>
            </span>
          ))}
          {/* Bids started from it (bids.from_job_id; owner, Nov 9), each with its status. */}
          {data.bids.map((b, i) => (
            <span key={b.id}>
              {(i > 0 || data.created.length > 0) && ", "}
              bid{" "}
              <Link to="/estimate" search={{ bid: b.id }} className="underline underline-offset-2">
                {b.name}
              </Link>{" "}
              ({b.status.charAt(0).toUpperCase() + b.status.slice(1)})
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** Is the office still owed an answer about this inspection's opportunity? */
const opportunityAsked = (o: OpportunityQuestion | null | undefined): o is OpportunityQuestion =>
  !!o && !o.answer && oppStillOpen(o.status);

/**
 * After "No action needed" on an inspection that came from an opportunity still open (owner, Nov
 * 13): the outcome is recorded as before, and the office is asked here, in plain words, what
 * happens to the opportunity — mark it Lost, mark it No response, or leave it open. Nothing is
 * closed without that answer. (An opportunity's own Lost asks for no reason, so neither does
 * this.) Once answered, one line says what was chosen.
 */
function OpportunityAfterNoAction({
  jobId,
  opportunity,
}: {
  jobId: string;
  opportunity: OpportunityQuestion | null;
}) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const answerFn = useServerFn(answerInspectionOpportunity);
  const answer = useMutation({
    mutationFn: (a: NoActionAnswer) => answerFn({ data: { id: jobId, answer: a } }),
    onSuccess: (r) => {
      qc.setQueryData<TicketInspection>(inspectionKey(jobId), (old) =>
        old?.opportunity
          ? { ...old, opportunity: { ...old.opportunity, answer: r.answer, status: r.status } }
          : old,
      );
      void qc.invalidateQueries({ queryKey: inspectionKey(jobId) });
      void qc.invalidateQueries({ queryKey: fieldKeys.events(jobId) });
      if (r.move) {
        sayOpportunityMove(
          { opportunity_move: r.move },
          {
            qc,
            open:
              can("customers") || can("estimate")
                ? (id) => void navigate({ to: "/opportunities", search: { id } })
                : undefined,
            saved: "The answer was recorded",
          },
        );
      } else if (r.answer === "open") {
        toast.success("The opportunity stays open");
      } else {
        if (opportunity) refreshOpportunity(qc, opportunity.id);
        toast.message("The opportunity was already closed, so nothing changed");
      }
    },
    onError: (e) => toast.error(`Could not record the answer: ${errText(e)}`),
  });
  if (!opportunity) return null;
  const answered = opportunity.answer;
  if (answered)
    return (
      <p className="text-muted-foreground" data-line="opportunity-answer">
        {noActionAnswerNote(answered, opportunity.title)}
      </p>
    );
  // Closed by someone on the opportunity itself: nothing left to ask.
  if (!oppStillOpen(opportunity.status)) return null;
  return (
    <div
      role="group"
      aria-label="What happens to the opportunity"
      data-question="opportunity-after-no-action"
      className="space-y-2 rounded-md border border-amber-500/60 bg-amber-500/10 p-3"
    >
      <p className="font-medium">{noActionQuestion(opportunity.title)}</p>
      <div className="flex flex-wrap gap-2">
        {NO_ACTION_ANSWERS.map((a) => (
          <Button
            key={a}
            type="button"
            variant="outline"
            className="h-10 bg-background"
            disabled={answer.isPending}
            data-answer={a}
            onClick={() => answer.mutate(a)}
          >
            {answer.isPending && answer.variables === a && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {NO_ACTION_ANSWER_LABELS[a]}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** "From inspection #6012" on a ticket that was created from an inspection. */
/**
 * The banner at the top of a Done inspection with no outcome yet (owner, Nov 2: "the create
 * repair ticket should be somewhere more noticeable"): the same three choices the Inspection
 * section offers, under the ticket's title where they cannot be missed. Gone once an outcome is
 * recorded (the section keeps the "Outcome: …" line).
 */
export function InspectionNextStep({
  job,
  officeOrAdmin,
}: {
  job: ServiceJobRow;
  officeOrAdmin: boolean;
}) {
  const { session } = useAuth();
  const getFn = useServerFn(getTicketInspection);
  const applies =
    job.service_type === "inspection" && officeOrAdmin && inspectionComplete(job.stage);
  // The saved record, on the same key the Inspection section's draft keeps current (a save
  // there lands here too). Not a second draft of its own: one the owner saw (Nov 3) was started
  // before the close-out saved and said "still saving" until the page was reloaded.
  const q = useQuery({
    queryKey: inspectionKey(job.id),
    queryFn: () => getFn({ data: { id: job.id } }),
    enabled: !!session && applies,
    ...FIELD_READ,
  });
  if (!applies || !q.data) return null;
  // "No action needed" was pressed and the opportunity it came from is still open (owner, Nov
  // 13): the question is asked up here too, where the button was, until it is answered.
  if (q.data.outcome)
    return opportunityAsked(q.data.opportunity) ? (
      <div data-banner="inspection-opportunity" className="text-sm">
        <OpportunityAfterNoAction jobId={job.id} opportunity={q.data.opportunity} />
      </div>
    ) : null;
  return (
    <div
      role="status"
      data-banner="inspection-next"
      className="space-y-2 rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-sm"
    >
      <p className="flex items-center gap-2 font-medium">
        <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden /> The inspection is done — what
        happens next?
      </p>
      {/* `dirty` is the section's own autosave guard; the server's record is what is read. */}
      <OfficeActions job={job} data={q.data} dirty={false} />
    </div>
  );
}

export function FromInspectionNote({ job }: { job: ServiceJobRow }) {
  const { session } = useAuth();
  const getFn = useServerFn(getSourceInspection);
  const src = job.from_job_id ?? null;
  const q = useQuery({
    queryKey: ["service-source-inspection", src],
    queryFn: () => getFn({ data: { id: src! } }),
    enabled: !!session && !!src,
    staleTime: 10 * 60_000,
  });
  if (!src) return null;
  return (
    <p className="flex items-center gap-1.5 text-sm">
      <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
      {q.data ? (
        <Link to="/service" search={{ id: q.data.id }} className="underline underline-offset-2">
          {fromInspectionLabel(q.data.number)}
        </Link>
      ) : (
        <span className="text-muted-foreground">From an inspection</span>
      )}
    </p>
  );
}
