/**
 * The words of a folded "Recently deleted" list (owner, Dec 2, 2026, of the audit's dead ends:
 * "9. go" for documents, "18. go" for customers). A delete question promised a way back and no
 * screen listed what was deleted. The two folds say the same things in the same way.
 * Pure: no screen and no database.
 */

/** The fold's name. */
export const RECENTLY_DELETED = "Recently deleted";

/** "Recently deleted (2)". */
export const recentlyDeletedLabel = (count: number): string => `${RECENTLY_DELETED} (${count})`;

/** "Deleted Dec 2" on the office's clock. */
export function deletedOnLine(deletedAt: string, tz: string = "America/New_York"): string {
  const d = new Date(deletedAt);
  if (Number.isNaN(d.getTime())) return "Deleted";
  return `Deleted ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })}`;
}

export const RESTORE = "Restore";
