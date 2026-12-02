/**
 * "Recently deleted" at the foot of the Customers list (owner, Dec 2, 2026, of the audit's
 * dead ends: "18. go"). For admins and managers only, folded, and drawn only while there is at
 * least one deleted customer. Each row: the name (opens the customer's page, which is
 * read-only while it is deleted), the day it was deleted, and Restore: the same restore the
 * customer's own page uses. A customer merged into another is not listed
 * (lib/customers-deleted.ts).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth-store";
import { listDeletedAccounts, restoreAccount } from "@/lib/crm.functions";
import { seesDeletedCustomers } from "@/lib/customers-deleted";
import { deletedOnLine, recentlyDeletedLabel, RESTORE } from "@/lib/recently-deleted";
import { Button } from "@/components/ui/button";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RecentlyDeletedCustomers() {
  const { session, profile } = useAuth();
  const qc = useQueryClient();
  const listFn = useServerFn(listDeletedAccounts);
  const restoreFn = useServerFn(restoreAccount);
  const [open, setOpen] = useState(false);
  const may = seesDeletedCustomers(profile);
  // Under the list's own key ("accounts"), so a delete or a restore that reads the list again
  // reads this too.
  const q = useQuery({
    queryKey: ["accounts", "deleted"],
    queryFn: () => listFn(),
    enabled: !!session && may,
  });
  const restore = useMutation({
    mutationFn: (id: string) => restoreFn({ data: { id } }),
    onSuccess: (_r, id) => {
      toast.success("Customer restored");
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["account", id] });
      void qc.invalidateQueries({ queryKey: ["account-search"] });
      void qc.invalidateQueries({ queryKey: ["contacts", id] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
    },
    onError: (e) => toast.error(`Could not restore the customer: ${errText(e)}`),
  });
  const rows = q.data ?? [];
  if (!may || rows.length === 0) return null;
  return (
    <div className="rounded-lg border text-sm" data-section="customers-deleted">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm text-muted-foreground hover:bg-muted"
        aria-expanded={open}
        data-action="show-deleted-customers"
        onClick={() => setOpen((v) => !v)}
      >
        <span>{recentlyDeletedLabel(rows.length)}</span>
        <span className="text-xs">{open ? "Hide" : "Show"}</span>
      </button>
      {open ? (
        <ul className="divide-y border-t">
          {rows.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 px-4 py-2"
              data-deleted-customer={c.id}
            >
              <div className="min-w-0 flex-1">
                <Link
                  to="/customers/$id"
                  params={{ id: c.id }}
                  className="block truncate font-medium hover:underline"
                  title="Open this deleted customer. It is read-only until it is restored."
                >
                  {c.name}
                </Link>
                <p className="text-xs text-muted-foreground">{deletedOnLine(c.deleted_at)}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-action="restore-customer"
                disabled={restore.isPending}
                onClick={() => restore.mutate(c.id)}
              >
                <RotateCcw className="mr-1 h-4 w-4" />
                {RESTORE}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
