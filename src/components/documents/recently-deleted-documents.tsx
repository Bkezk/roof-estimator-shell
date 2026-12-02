/**
 * "Recently deleted" at the foot of the Documents list of one ticket or one bid (owner, Dec 2,
 * 2026, of the audit's dead ends: "9. go"). Folded, and drawn only while there is at least one
 * deleted document, so a list with nothing deleted looks as it did. Each row: the title, the
 * day it was deleted, and Restore. An uploaded PDF is never listed: it was removed with its
 * file (lib/document-deleted.ts).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  deletedOnLine,
  DOCUMENT_RESTORED_TOAST,
  recentlyDeletedLabel,
  RESTORE,
} from "@/lib/document-deleted";
import { listDeletedDocuments, restoreDocument } from "@/lib/documents.functions";
import { Button } from "@/components/ui/button";

import { documentsKey, errText } from "./document-types";

export function RecentlyDeletedDocuments(props: {
  bidId?: string | undefined;
  serviceJobId?: string | undefined;
}) {
  const qc = useQueryClient();
  const listFn = useServerFn(listDeletedDocuments);
  const restoreFn = useServerFn(restoreDocument);
  const [open, setOpen] = useState(false);
  // Under the list's own key, so a delete or a restore that reads the list again reads this too.
  const key = [...documentsKey(props), "deleted"] as const;
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      listFn({
        data: props.bidId ? { bidId: props.bidId } : { serviceJobId: props.serviceJobId },
      }),
  });
  const restore = useMutation({
    mutationFn: (id: string) => restoreFn({ data: { id } }),
    onSuccess: () => {
      toast.success(DOCUMENT_RESTORED_TOAST);
      void qc.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (e) => toast.error(`The document was not restored: ${errText(e)}`),
  });
  const rows = q.data ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="rounded-md border text-sm" data-section="documents-deleted">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted"
        aria-expanded={open}
        data-action="show-deleted-documents"
        onClick={() => setOpen((v) => !v)}
      >
        <span>{recentlyDeletedLabel(rows.length)}</span>
        <span>{open ? "Hide" : "Show"}</span>
      </button>
      {open ? (
        <ul className="divide-y border-t">
          {rows.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-1.5" data-deleted-doc={d.id}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{d.title}</p>
                <p className="text-xs text-muted-foreground">{deletedOnLine(d.deleted_at)}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-action="restore-document"
                disabled={restore.isPending}
                onClick={() => restore.mutate(d.id)}
              >
                <RotateCcw className="h-4 w-4" />
                {RESTORE}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
