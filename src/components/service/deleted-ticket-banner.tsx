/**
 * The banner at the top of a deleted ticket, on the office's ticket page and in the workflow
 * (owner, Dec 2, 2026: "16. go"; the words are lib/ticket-deleted.ts). A deleted ticket opened
 * from a notice, a bookmark or a void invoice's note looked like any other ticket. Now it says
 * so, in the look of the trade bid's own "This bid was deleted" note, with Restore for the
 * people who may restore today (a manager or an admin: the same server function Recently
 * deleted on the Tickets list uses). The page under it is read-only.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RotateCcw, TriangleAlert } from "lucide-react";

import { useAuth } from "@/lib/auth-store";
import { managesTickets } from "@/lib/access";
import { restoreServiceJob } from "@/lib/service.functions";
import { deletedTicketLine, deletedTicketNote } from "@/lib/ticket-deleted";
import { Button } from "@/components/ui/button";

/** The trade bid screen's note (trade-bid-screen.tsx NOTE), so the two read as one. */
const NOTE =
  "flex flex-wrap items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200";

export function DeletedTicketBanner({
  job,
}: {
  job: {
    id: string;
    number: number;
    deleted_at: string | null;
    updated_by_name?: string | null;
  };
}) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const restoreFn = useServerFn(restoreServiceJob);
  const mayRestore = managesTickets(profile);
  const restore = useMutation({
    mutationFn: () => restoreFn({ data: { id: job.id } }),
    onSuccess: () => {
      toast.success(`Ticket #${job.number} restored`);
      void qc.invalidateQueries({ queryKey: ["service-job", job.id] });
      void qc.invalidateQueries({ queryKey: ["service-jobs"] });
      void qc.invalidateQueries({ queryKey: ["service-jobs-deleted"] });
      void qc.invalidateQueries({ queryKey: ["service-today"] });
    },
    onError: (e) =>
      toast.error(`Could not restore the ticket: ${e instanceof Error ? e.message : String(e)}`),
  });
  const line = deletedTicketLine(job);
  if (!line) return null;
  return (
    <div role="status" className={NOTE} data-deleted-ticket>
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1">
        <span className="font-medium">{line}</span> {deletedTicketNote(mayRestore)}
      </p>
      {mayRestore && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-10"
          data-restore-ticket
          disabled={restore.isPending}
          onClick={() => restore.mutate()}
        >
          {restore.isPending ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <RotateCcw className="mr-1 h-4 w-4" />
          )}
          Restore
        </Button>
      )}
    </div>
  );
}
