/**
 * The inspection close-out's own cards (owner, Oct 12; the steps are closeout-steps.ts
 * closeoutSteps("inspection"), the screen closeout.tsx):
 *
 *   step 2 · Checklist — the Aerial fold once (plain, inside the card; only with an address),
 *   then every checklist item as one compact line (inspection-section.tsx ChecklistRows; owner,
 *   Oct 26: only a problem needs a status or a note). A flagged item opens to its note, its
 *   camera (a photo of role "other" on no repair, `item_key` naming the item), its thumbnails
 *   (Detach puts one back among the ticket's loose photos) and "From this inspection's other
 *   pictures" (attach loose ticket pictures to the item — inspection-item-photos.tsx); under the rows the counts
 *   and whether the server has the answers (inspection-draft.ts: saved as you go, "Save now"
 *   when the signal dropped or nothing was flagged). No repair picker.
 *
 *   step 2 · Findings — one question first (Dec 4, 2026), "What does the roof need?", with three
 *   answers: "Nothing right now, it's in good shape" (service_jobs.notes_skipped_at, the old
 *   "Nothing to add" mark), "Repairs" (service_jobs.inspection.recommend_repairs) and "A new
 *   roof" (service_jobs.recommend_new_roof); one answer lets the technician go on. Then ONE
 *   optional note (the ticket's closing_notes) with an optional photo roll (role "other", no
 *   repair, no item), Property inspected and Property grade, saved with the checklist
 *   (inspection-section.tsx InspectionDetails).
 *
 * Photos are optional everywhere here: none is ever a gap. The camera is one hidden input and
 * one upload mutation for the whole flow (inspection-camera.ts useInspectionCamera), aimed at an
 * item or at the roll,
 * the same upload path as a repair's photo (shrinkPhoto → the service bucket → registerJobPhoto);
 * a failed upload keeps its file for "Retry upload", as on a repair. The photos show on the
 * ticket page's Repairs fold under "Other photos" (ticket-field-sections.tsx lists every photo
 * that is not a signature, loose ones under that heading).
 */
import { Camera, Check, CheckCircle2, Images, Loader2, RefreshCw } from "lucide-react";

import type { ServiceJobRow } from "@/lib/service.functions";
import type { JobPhotoRow } from "@/lib/service-field.functions";
import {
  inspectionComplete,
  photosOnItem,
  unattachedTicketPhotos,
  type InspectionItem,
} from "@/lib/inspection";
import { isPlanInspection } from "@/lib/inspection-answers";
import {
  ROOF_NEED_LABELS,
  ROOF_NEED_QUESTION,
  pressRoofNeed,
  type RoofNeed,
  type RoofNeedState,
} from "@/lib/closeout-steps";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AerialSection } from "@/components/service/aerial-markup";
import { PhotoThumb } from "@/components/service/field-shared";
import {
  ChecklistRows,
  ChecklistSavedLine,
  InspectionDetails,
} from "@/components/service/inspection-section";
import type { InspectionDraftState } from "@/components/service/inspection-draft";
import {
  FromTicketPhotosButton,
  ItemPhotoThumbs,
} from "@/components/service/inspection-item-photos";
import { useDeleteJobPhoto } from "@/components/service/item-photo-mutations";
import type {
  InspectionCamera,
  InspectionPhotoControls,
} from "@/components/service/inspection-camera";
import {
  PendingThumbs,
  UploadBadge,
  WaitingForSignalLine,
} from "@/components/service/picture-queue-ui";
import { errText } from "@/components/service/field-utils";

/**
 * The camera button with its count, the thumbnails, and a failed shot's Retry / Discard. On a
 * checklist item (`itemKey`) the thumbnails carry Detach and the row offers "From this
 * inspection's other pictures" (inspection-item-photos.tsx); the findings roll (no item) is the plain roll.
 */
function PhotoRoll({
  photos,
  allPhotos,
  itemKey,
  items,
  camera,
  label,
  jobId,
  ticketNumber,
  compact,
  heading,
  children,
}: {
  /** The roll's own photos (the item's, or the loose ones on the findings step). */
  photos: JobPhotoRow[];
  /** Every photo on the ticket (the item's pictures and the loose ones to attach). */
  allPhotos: readonly JobPhotoRow[];
  itemKey: string | null;
  /** The checklist rows, for the "also on …" labels (a picture on several items, Oct 28). */
  items?: readonly InspectionItem[] | undefined;
  camera: InspectionPhotoControls;
  label: string;
  jobId: string;
  ticketNumber: number;
  compact?: boolean | undefined;
  /**
   * Compact findings layout (owner, Oct 28): the camera button sits at the right of this
   * heading, `children` (the notes box) goes under it, the thumbnails under that — and no
   * "Optional" word, nothing on that step is required.
   */
  heading?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const delPhoto = useDeleteJobPhoto(jobId);
  // The pictures still going up (the portal's one queue): grey placeholders until each row lands.
  const placeholders = (
    <PendingThumbs
      entries={camera.pending}
      size={compact ? "sm" : undefined}
      onRetry={camera.onRetry}
      onDiscard={camera.onDiscard}
    />
  );
  const button = (
    <Button
      type="button"
      variant="outline"
      // A thumb (44 px) in the row too, as the repairs' camera buttons are (Nov 20).
      className={compact ? "h-[44px] px-3 text-sm" : "h-11 text-base"}
      onClick={camera.onPhoto}
      aria-label={`${label}: photo`}
    >
      <Camera className={compact ? "mr-1 h-4 w-4" : "mr-2 h-5 w-5"} />
      Photo{photos.length ? ` (${photos.length})` : ""}
    </Button>
  );
  return (
    <div className="space-y-2">
      {heading && (
        <div className="flex items-center justify-between gap-2" data-line="roll-heading">
          {heading}
          <div className="flex shrink-0 items-center gap-2">
            {button}
            <UploadBadge n={camera.uploading} />
          </div>
        </div>
      )}
      {children}
      {itemKey ? (
        <>
          <ItemPhotoThumbs
            jobId={jobId}
            itemKey={itemKey}
            itemLabel={label}
            photos={allPhotos}
            items={items}
            ticketNumber={ticketNumber}
            canEdit
            compact={compact}
          />
          {camera.pending.length > 0 && <div className="flex flex-wrap gap-2">{placeholders}</div>}
        </>
      ) : (
        (photos.length > 0 || camera.pending.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {photos.map((p) => (
              <PhotoThumb
                key={p.id}
                photo={p}
                size={compact ? "sm" : undefined}
                deleting={delPhoto.isPending && delPhoto.variables === p.id}
                onDelete={() => delPhoto.mutate(p.id)}
                canAnnotate
                ticketNumber={ticketNumber}
              />
            ))}
            {placeholders}
          </div>
        )
      )}
      {!heading && (
        <div className="flex flex-wrap items-center gap-2">
          {button}
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center gap-1 px-1 text-sm text-primary underline-offset-2 hover:underline"
            data-line="from-my-photos"
            onClick={camera.onPick}
          >
            <Images className="h-4 w-4" aria-hidden />
            From my photos
          </button>
          <UploadBadge n={camera.uploading} />
          {itemKey && (
            <FromTicketPhotosButton
              jobId={jobId}
              itemKey={itemKey}
              itemLabel={label}
              photos={allPhotos}
              items={items}
              compact={compact}
            />
          )}
          <span className="text-xs text-muted-foreground">Optional</span>
        </div>
      )}
      <WaitingForSignalLine n={camera.waitingForSignal} />
      {camera.pending
        .filter((p) => p.status === "failed")
        .map((p) => (
          <div
            key={p.id}
            className="flex flex-wrap items-center gap-2 text-sm"
            data-line="photo-failed"
          >
            <span className="text-destructive">
              The photo did not upload{p.error ? `: ${p.error}` : ""}
            </span>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={() => camera.onRetry(p.id)}
            >
              <RefreshCw className="mr-1 h-4 w-4" /> Retry upload
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-10"
              onClick={() => camera.onDiscard(p.id)}
            >
              Discard
            </Button>
          </div>
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Step 2 · Checklist

/**
 * The ticket's photos on a checklist item (`item_keys` includes it — a photo may be on several,
 * Oct 28) or, for the findings roll (null), on no item at all: role "other", on no repair.
 */
const itemPhotos = (photos: readonly JobPhotoRow[], itemKey: string | null) =>
  itemKey === null ? unattachedTicketPhotos(photos) : photosOnItem(photos, itemKey);

export function InspectionChecklistStep({
  job,
  draft,
  photos,
  camera,
}: {
  job: ServiceJobRow;
  draft: InspectionDraftState;
  photos: readonly JobPhotoRow[];
  camera: InspectionCamera;
}) {
  return (
    <section className="space-y-3" aria-label="Checklist">
      <AerialSection job={job} canEdit plain />
      {draft.error ? (
        <p className="text-sm text-destructive">
          Could not load the checklist: {errText(draft.error)}
        </p>
      ) : !draft.data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the checklist…
        </p>
      ) : (
        <>
          <ChecklistRows
            items={draft.items}
            readOnly={false}
            onChange={draft.setItem}
            jobId={job.id}
            // A Roof Care plan's inspection not finished yet: every row needs its answer (owner,
            // Nov 23: "3 go"). The step waits for them (closeout.tsx, inspection-answers.ts).
            needAnswers={isPlanInspection(job) && !inspectionComplete(job.stage)}
            // Pictures on any row (Nov 20): the row's own, with the ones still going up.
            photoCount={(item) =>
              itemPhotos(photos, item.id).length + camera.controls(item.id).pending.length
            }
            extra={(item: InspectionItem) => (
              <PhotoRoll
                photos={itemPhotos(photos, item.id)}
                allPhotos={photos}
                itemKey={item.id}
                items={draft.items}
                camera={camera.controls(item.id, item.label)}
                label={item.label}
                jobId={job.id}
                ticketNumber={job.number}
                compact
              />
            )}
          />
          <ChecklistSavedLine draft={draft} canEdit />
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Step 3 · Findings

export function InspectionFindingsStep({
  job,
  draft,
  notes,
  onNotes,
  need,
  onNeed,
  photos,
  camera,
}: {
  job: ServiceJobRow;
  /** The checklist draft: Inspected / Grade save with it (owner, Oct 26). */
  draft: InspectionDraftState;
  /** The ticket's closing_notes draft (closeout.tsx TextDraft): the one notes box. */
  notes: string;
  onNotes: (v: string) => void;
  /**
   * The answer to "What does the roof need?" (Dec 4, 2026, owner: "go on 5"): nothing right now
   * (the ticket's notes_skipped_at), repairs (the hidden "Recommend repairs" row), a new roof
   * (service_jobs.recommend_new_roof). closeout-steps.ts pressRoofNeed says what a press does.
   */
  need: RoofNeedState;
  onNeed: (next: RoofNeedState) => void;
  photos: readonly JobPhotoRow[];
  camera: InspectionCamera;
}) {
  return (
    <section className="space-y-3" aria-label="Additional findings">
      <fieldset className="space-y-2" data-section="roof-need">
        <legend className="mb-2 text-base font-semibold">{ROOF_NEED_QUESTION}</legend>
        {ROOF_NEEDS.map((k) => (
          <RoofNeedButton
            key={k}
            label={ROOF_NEED_LABELS[k]}
            on={need[k]}
            onPress={() => onNeed(pressRoofNeed(need, k))}
          />
        ))}
      </fieldset>
      <PhotoRoll
        photos={itemPhotos(photos, null)}
        allPhotos={photos}
        itemKey={null}
        camera={camera.controls(null, "Additional findings")}
        label="Additional findings"
        jobId={job.id}
        ticketNumber={job.number}
        heading={
          <Label htmlFor="co-findings">
            Anything the checklist didn't cover{" "}
            <span className="text-xs font-normal text-muted-foreground">optional</span>
          </Label>
        }
      >
        <Textarea
          id="co-findings"
          rows={4}
          className="text-base"
          placeholder="Type, or use the keyboard's microphone"
          value={notes}
          onChange={(e) => onNotes(e.target.value)}
        />
      </PhotoRoll>
      <InspectionDetails draft={draft} canEdit idPrefix="co" />
    </section>
  );
}

const ROOF_NEEDS: readonly RoofNeed[] = ["nothing", "repairs", "roof"];

/** One answer: a full-width press-to-pick button with a tick when picked (44 px and up). */
function RoofNeedButton({
  label,
  on,
  onPress,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={on}
      data-roof-need={label}
      className={`h-auto min-h-12 w-full justify-start whitespace-normal px-3 py-2 text-left text-base leading-tight ${
        on
          ? "border-2 border-primary bg-primary/10 font-semibold hover:bg-primary/15"
          : "font-medium"
      }`}
      onClick={onPress}
    >
      {on && <Check className="mr-2 h-5 w-5 shrink-0" aria-hidden />}
      {label}
    </Button>
  );
}
