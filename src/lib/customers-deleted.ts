/**
 * Deleted customers can be found again (owner, Dec 2, 2026, of the audit's dead ends: "18. go").
 *
 * The delete question says a customer "can be restored by an admin or a manager", and Restore
 * is on the deleted customer's own page, but no screen listed deleted customers: only an old
 * link reached one. Now the Customers list ends with a folded "Recently deleted" for admins
 * and managers, shown only when there is at least one: the name, the day and Restore.
 *
 * A customer that was merged into another is not listed: everything on it moved to the kept
 * one, it cannot be restored, and its own page already says where it went.
 * Pure: no screen and no database.
 */
import { type AccessLike, seesEveryone } from "@/lib/access";

/** Who sees the fold and may restore: an admin or a manager, as restoreAccount asks. */
export const seesDeletedCustomers = (p: AccessLike | null | undefined): boolean => seesEveryone(p);

export const DELETED_CUSTOMERS_NEEDS = "Only an admin or a manager can see the deleted customers";

/** A deleted customer as the fold shows it. */
export interface DeletedCustomer {
  id: string;
  name: string;
  deleted_at: string;
}

/** The rows the fold lists: deleted, never merged into another, newest first. */
export function deletedCustomersToList(
  rows: ReadonlyArray<{
    id: string;
    name: string;
    deleted_at: string | null;
    merged_into?: string | null | undefined;
  }>,
): DeletedCustomer[] {
  return rows
    .filter((r): r is typeof r & { deleted_at: string } => !!r.deleted_at && !r.merged_into)
    .map((r) => ({ id: r.id, name: r.name, deleted_at: r.deleted_at }))
    .sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : a.deleted_at > b.deleted_at ? -1 : 0));
}
