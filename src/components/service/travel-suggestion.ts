/**
 * The Time step's travel estimate (Dec 4, 2026): the rule and the hook the close-out holds,
 * handed to field-shared.tsx TimeEntries as `travel`. Kept out of field-shared.tsx so that file
 * exports only components.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth-store";
import {
  estimateTravel,
  listTimeEntries,
  saveTimeEntry,
  type TimeEntryRow,
} from "@/lib/service-field.functions";
import type { TravelEstimate } from "@/lib/travel-estimate";
import { FIELD_READ, fieldKeys, localYmd } from "@/components/service/field-utils";

/**
 * The travel estimate on the close-out's Time step (Dec 4, 2026, owner: "go on 3"; before, a
 * prefilled form whose "Add travel" had to be pressed, and technicians did not see that they had
 * to). While the ticket has no Travel line and the clock was not used, the server's office → site
 * estimate (estimateTravel) waits on the step and saves itself when Next is pressed
 * (`saveIfPending`), or before Complete. "No travel" (`dismiss`) puts it away for this visit.
 * With the clock used (a running clock, an On site stamp or a line the clock wrote) there is no
 * estimate at all: the clock logs the time.
 */
export interface TravelSuggestion {
  /** The estimate that saves itself; null when there is none (or it was put away). */
  estimate: TravelEstimate | null;
  dismiss: () => void;
  /** Writes the estimate as the ticket's Travel line; does nothing when there is none. */
  saveIfPending: () => Promise<void>;
  saving: boolean;
  /**
   * "Change hours" is open: the hours typed there are saved by its own "Add travel", never by
   * Next or Complete, which would write the estimate over them. Meanwhile nothing saves itself.
   */
  changing: boolean;
  setChanging: (on: boolean) => void;
}

/** Whether the travel estimate is offered: no Travel line, no clock, not put away. */
export const travelOffered = (o: {
  editable: boolean;
  clockUsed: boolean;
  rows: readonly Pick<TimeEntryRow, "kind" | "source">[];
  dismissed: boolean;
}) =>
  o.editable &&
  !o.clockUsed &&
  !o.dismissed &&
  !o.rows.some((r) => r.kind === "travel" || r.source === "clock");

export function useTravelSuggestion(
  jobId: string,
  o: { editable: boolean; clockUsed: boolean; defaultHelpers: number },
): TravelSuggestion {
  const { session } = useAuth();
  const qc = useQueryClient();
  const listFn = useServerFn(listTimeEntries);
  const travelFn = useServerFn(estimateTravel);
  const saveFn = useServerFn(saveTimeEntry);
  const q = useQuery({
    queryKey: fieldKeys.time(jobId),
    queryFn: () => listFn({ data: { id: jobId } }),
    enabled: !!session,
    ...FIELD_READ,
  });
  const [dismissed, setDismissed] = useState(false);
  const [changing, setChanging] = useState(false);
  const offered =
    q.isSuccess &&
    travelOffered({ editable: o.editable, clockUsed: o.clockUsed, rows: q.data, dismissed });
  // The office and the site do not move, so an hour's freshness is plenty.
  const travel = useQuery({
    queryKey: fieldKeys.travelEstimate(jobId),
    queryFn: () => travelFn({ data: { id: jobId } }),
    enabled: !!session && offered,
    staleTime: 60 * 60_000,
  });
  const estimate = offered ? (travel.data ?? null) : null;
  const save = useMutation({
    mutationFn: (e: TravelEstimate) =>
      saveFn({
        data: {
          service_job_id: jobId,
          kind: "travel",
          hours: Math.round(e.hours * 4) / 4,
          helper_count: o.defaultHelpers,
          on_date: localYmd(),
          note: e.note,
        },
      }),
    onSuccess: (row) => {
      qc.setQueryData<TimeEntryRow[]>(fieldKeys.time(jobId), (old) => [...(old ?? []), row]);
    },
  });
  return {
    estimate,
    dismiss: () => setDismissed(true),
    saveIfPending: async () => {
      if (!estimate || changing) return;
      await save.mutateAsync(estimate);
    },
    saving: save.isPending,
    changing,
    setChanging,
  };
}
