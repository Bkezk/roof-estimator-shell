/**
 * Work Overview's row actions (owner, Oct 15) — the pure rules; the page wires them to the
 * server functions in components/my-work-actions.tsx.
 *
 *   - A task row opens the task in place, in the TaskDialog (`taskOpensInPlace`): its old link
 *     led to the Prospecting map (a bare map for a task without a building — a dead link), so the
 *     map is a small "Open on map" link instead, only for a task that has a building
 *     (`taskMapHref`). Every other kind keeps its link. An unassigned task opens only for an
 *     admin or a manager (getTask refuses everyone else, a ticked office person included): for
 *     anyone else it is plain text with a hint, and Claim when they may (`unassignedTaskHint`).
 *   - A Done tick on a task row (`canEditWorkTask`): for whoever may change the task — the
 *     server's rule (setTaskStatus / saveTask: canSeeTask — the creator, the assignee, an
 *     attendee, or an admin / manager). The page knows a row's assignee, not its creator or
 *     attendees; on this page a plain user's tasks are the ones assigned to them, so the two
 *     rules agree for every row the page lists.
 *   - Drag an assigned ticket or task onto another calendar day to reschedule it (`dropPlan`):
 *     tickets for whoever dispatches (`dispatchesTickets`, the server's rule in
 *     assignServiceJob), tasks for whoever may change the task. Follow-ups, opportunities and
 *     bids are not moved this way; nobody's work is claimed by a drop instead (the aside). The
 *     plan carries what the row showed (Oct 21: the ticket's technician and day, the task's
 *     content stamp) so the server refuses a drop from a row someone changed in between, and a
 *     row whose move is still in flight is not dragged again (`canStartMove`).
 *   - "Assign to…" on an Unassigned row (`assignPlan`): a ticket to a technician for whoever
 *     dispatches; a task or an opportunity to a user for an admin or a manager (`seesEveryone`,
 *     the server's rule in assignTask / assignOpportunity).
 *   - The Calendar's Unassigned pane (owner, Oct 20) for whoever may act on nobody's work, not
 *     only claimers (`showUnassignedPane`, `paneHint`): a viewer who cannot Claim but may assign
 *     a row drags it onto a day and a small dialog assigns it for that day (`dropAssigns`;
 *     `assignPlan` with the day). Until then the pane showed only for `canClaim` viewers, so an
 *     admin, a manager or an unticked office dispatcher could dispatch from the List alone.
 *   - The toolbar's New ticket / New opportunity links (`newTicketHref`, NEW_OPPORTUNITY_HREF):
 *     from the Calendar the ticket carries the selected day.
 *   - A bid row's status changes in place (owner, Nov 13: "have the bid status be able to be
 *     updated on the work overview page like how you can assign unassigned jobs on tickets"):
 *     the Bids page's select on the row (`bidStatusHere`), with its two questions — the day for
 *     Won, the reason for Lost (`bidStatusAsks`). Work Overview lists draft bids only, so the row
 *     leaves once the status is anything else; the toast says where it went and offers Undo
 *     (`bidStatusToast`).
 */
import { canClaim, dispatchesTickets, seesEveryone, type AccessLike } from "@/lib/access";
import { dateMoveProblem } from "@/lib/followup-rules";
import { BID_STATUSES, STATUS_LABELS, type BidStatus } from "@/lib/bid-status";
import { ymdParts, type WorkItem, type WorkKind } from "@/lib/my-work";

/** The signed-in person as the rules read them: role, access, technician, and their id. */
export type Viewer = (AccessLike & { id?: string | null }) | null | undefined;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** The row's database id: the part of `key` after "<source>:". */
export const workId = (item: Pick<WorkItem, "key">): string =>
  item.key.slice(item.key.indexOf(":") + 1);

const isTicketKind = (k: WorkKind) => k === "ticket" || k === "inspection";

/**
 * Does the row open in place (the TaskDialog) rather than follow its link? Every task (owner,
 * Oct 15: "every task row opens the task in place"); the map is `taskMapHref`. One exception
 * (Oct 15, later): a task nobody is on opens only for a viewer who sees everyone's tasks — an
 * admin or a manager (`seesEveryone`), the server's rule in getTask (tasks.ts canSeeTask: the
 * creator, the assignee, an attendee, or an admin / manager). Oct 20: until then a viewer who
 * could Claim it (`canClaim`, a ticked office person) got the button too, and getTask refused
 * them ("Claim it first") — a dead button. Now they get the inert row with the hint and Claim,
 * like the office without the tick; an assigned task opens for its assignee as before.
 */
export function taskOpensInPlace(
  item: Pick<WorkItem, "kind" | "unassigned">,
  viewer?: Viewer,
): boolean {
  if (item.kind !== "task") return false;
  if (!item.unassigned) return true;
  return seesEveryone(viewer);
}

/**
 * The muted line under an unassigned task row that does not open (`taskOpensInPlace`): for a
 * viewer who may Claim it (the row shows Claim), and for one who may not (Oct 20: the ticked
 * office person used to get a button that failed; the wording now fits both).
 */
export const UNASSIGNED_TASK_HINT_CLAIM = "Claim it to open it, or ask a manager to assign it";
export const UNASSIGNED_TASK_HINT =
  "Claim it if you are ticked Technician, or ask a manager to assign it";
export const unassignedTaskHint = (canClaimIt: boolean): string =>
  canClaimIt ? UNASSIGNED_TASK_HINT_CLAIM : UNASSIGNED_TASK_HINT;

/** A task's "Open on map" link: its building on the Prospecting map; null without a building. */
export const taskMapHref = (item: Pick<WorkItem, "kind" | "href">): string | null =>
  item.kind === "task" && /[?&]building=/.test(item.href) ? item.href : null;

/**
 * May the viewer change this task (tick it Done, move its day)? An admin or a manager, or its
 * assignee — the page's reading of the server's canSeeTask (see the file comment). A row of any
 * other kind: no.
 */
export function canEditWorkTask(
  item: Pick<WorkItem, "kind" | "assigneeId">,
  viewer: Viewer,
): boolean {
  if (!viewer || item.kind !== "task") return false;
  if (seesEveryone(viewer)) return true;
  return !!viewer.id && !!item.assigneeId && item.assigneeId === viewer.id;
}

/** What `dropPlan` and `assignPlan` read of a row. */
export type ActionIn = Pick<
  WorkItem,
  | "key"
  | "kind"
  | "date"
  | "assigneeId"
  | "unassigned"
  | "done"
  | "needsAuth"
  | "toInvoice"
  | "stamp"
>;

/**
 * May the viewer drag this row onto another calendar day? Assigned work still to be done only:
 * an Open / Scheduled ticket for whoever dispatches, a task for whoever may change it. Not
 * nobody's work (a drop claims that), not a finished ticket, not one waiting to be authorized or
 * invoiced (the office's queues, not a schedule), and never a follow-up, an opportunity or a bid.
 */
export function canMoveWork(item: ActionIn, viewer: Viewer): boolean {
  if (!viewer || item.unassigned || item.done || item.needsAuth || item.toInvoice) return false;
  if (isTicketKind(item.kind)) return dispatchesTickets(viewer);
  if (item.kind === "task") return canEditWorkTask(item, viewer);
  return false;
}

/**
 * What a drop on a calendar day does: a ticket keeps its technician and takes the day.
 * `expectTechnicianId` (Oct 21, the seventh audit): the technician the row showed — up to five
 * minutes old — which the server must still find on the ticket, or it refuses (TICKET_CHANGED)
 * instead of writing that old technician back over a reassignment made in between.
 * `expectDate` (Oct 21, the eighth audit): the day the row showed (null: none), which the server
 * must still find too — the technician guard alone let a drop from a stale page write its day
 * over one somebody had just moved. `expectStamp` (the same audit): a task's content stamp as
 * listed, so moveTaskDate refuses a task ticked Done or changed in between (TASK_CHANGED);
 * absent when the row carried none, and then the move is unguarded as before.
 */
export type DropPlan =
  | {
      kind: "ticket";
      id: string;
      technicianId: string;
      expectTechnicianId: string;
      expectDate: string | null;
      date: string;
    }
  | { kind: "task"; id: string; date: string; expectStamp?: string };

/**
 * The move a drop on `day` makes, or null when there is nothing to do (the same day) or the
 * viewer may not (`canMoveWork`). A ticket: assignServiceJob with its technician unchanged and
 * the new day (a date-only move keeps Scheduled and is logged on the ticket), guarded by the
 * technician and the day the row showed (`expectTechnicianId`, `expectDate`); a task:
 * moveTaskDate (its time of day kept), guarded by the stamp the row showed (`expectStamp`).
 */
export function dropPlan(item: ActionIn, day: string, viewer: Viewer): DropPlan | null {
  if (!YMD.test(day) || item.date === day || !canMoveWork(item, viewer)) return null;
  const id = workId(item);
  if (isTicketKind(item.kind))
    return item.assigneeId
      ? {
          kind: "ticket",
          id,
          technicianId: item.assigneeId,
          expectTechnicianId: item.assigneeId,
          expectDate: item.date,
          date: day,
        }
      : null;
  return { kind: "task", id, date: day, ...(item.stamp ? { expectStamp: item.stamp } : {}) };
}

/**
 * May a drag of this row start now (Oct 21, the eighth audit)? Not while a change to it — its
 * move, its claim — is still in flight: until the list refetched, a second drop sent a second
 * move (two toasts, and the second refused as a change by the first). The hook asks before it
 * marks a cell draggable and before it sends a plan; `busy` is its set of in-flight row ids.
 */
export const canStartMove = (busy: ReadonlySet<string>, id: string): boolean => !busy.has(id);

export type AssignKind = "ticket" | "task" | "opportunity";

/**
 * Which roster an Unassigned row's "Assign to…" needs, or null when the viewer may not assign
 * it: a ticket's technicians for whoever dispatches (`dispatchesTickets`), a task's or an
 * opportunity's users for an admin or a manager (`seesEveryone`). Only nobody's work: an
 * assigned row has its person.
 */
export function assignKind(item: ActionIn, viewer: Viewer): AssignKind | null {
  if (!viewer || !item.unassigned || item.done) return null;
  if (isTicketKind(item.kind)) return dispatchesTickets(viewer) ? "ticket" : null;
  if (item.kind === "task" || item.kind === "opportunity")
    return seesEveryone(viewer) ? item.kind : null;
  return null;
}

/**
 * What "Assign to…" sends: a ticket keeps its day (assignServiceJob needs one; a ticket without
 * one gets no plan until a day is given — assignNeedsDay) unless a day is given; a task or an opportunity carries `date` only when a day is given (Oct 20: a drop on a
 * calendar day). An opportunity's `dateKept`: the day was NOT sent because the viewer may not
 * move a stored expected close (followup-rules dateMoveProblem, the rule claimOpportunity
 * applies) — the toast says the date stayed.
 */
export type AssignPlan =
  | { kind: "ticket"; id: string; technicianId: string; date: string }
  | { kind: "task"; id: string; assignee: string; date?: string }
  | { kind: "opportunity"; id: string; assignee: string; date?: string; dateKept?: true };

/**
 * Does "Assign to…" on this Unassigned row need a day first (Nov 2, the audit's finding 3)? An
 * unassigned ticket without a date: assignServiceJob requires one, and the List's pick used to
 * send `date: null` and fail ("Pick a date — every ticket needs a follow-up date"). The page
 * opens the assign-for-a-day dialog instead (the Calendar's), with a day input set to today.
 */
export const assignNeedsDay = (item: Pick<WorkItem, "kind" | "unassigned" | "date">): boolean =>
  isTicketKind(item.kind) && !!item.unassigned && !item.date;

/**
 * The assignment picking `userId` on an Unassigned row makes; null when not allowed. `day`
 * (Oct 20: the row dropped on a calendar day) overrides the item's own date: a ticket is
 * scheduled for it, a task is due on it, an opportunity's expected close becomes it where the
 * viewer may move that date (else `dateKept`).
 */
export function assignPlan(
  item: ActionIn,
  userId: string,
  viewer: Viewer,
  day?: string | null,
): AssignPlan | null {
  const kind = assignKind(item, viewer);
  if (!kind || !userId) return null;
  const onDay = day && YMD.test(day) ? day : null;
  const id = workId(item);
  // A ticket needs a day (Nov 2): none from the row and none given is no plan — the page asks
  // for the day first (assignNeedsDay) rather than sending a plan the server refuses.
  if (kind === "ticket") {
    const date = onDay ?? item.date;
    return date ? { kind, id, technicianId: userId, date } : null;
  }
  if (!onDay) return { kind, id, assignee: userId };
  if (kind === "task") return { kind, id, assignee: userId, date: onDay };
  const kept = !!dateMoveProblem({
    profile: viewer,
    oldYmd: item.date,
    newYmd: onDay,
    kind: "opportunity",
  });
  return kept
    ? { kind, id, assignee: userId, dateKept: true }
    : { kind, id, assignee: userId, date: onDay };
}

/**
 * The "Assigned to …" toast (Oct 20): with the day it was dropped on, or — an opportunity whose
 * expected close the viewer may not move — the date that stayed.
 */
export function assignedToast(name: string, day: string | null, kept: string | null): string {
  if (kept) return `Assigned to ${name} — its expected close stays ${monthDay(kept)}`;
  return day ? `Assigned to ${name} for ${monthDay(day)}` : `Assigned to ${name}`;
}

/** The toast's second line when the assigned ticket leaves the viewer's own Work Overview. */
export const ASSIGNED_TICKET_NOTE = "It now shows on the Service board";

/**
 * What the "Assigned to …" toast adds (Oct 20): a dispatcher without the Technician tick sees
 * only their own tickets on Work Overview, so a ticket they just handed out leaves their list at
 * once — the toast says where it went and an "Open" action opens it on the Service board. For
 * whoever sees everyone's work (an admin, a manager) the ticket stays listed under its new
 * person, and a task or an opportunity is listed for them either way: nothing to add.
 */
export function assignedToastExtra(
  viewer: Viewer,
  plan: Pick<AssignPlan, "kind" | "id">,
): { description: string; action: { label: string; href: string } } | null {
  if (plan.kind !== "ticket" || seesEveryone(viewer)) return null;
  return {
    description: ASSIGNED_TICKET_NOTE,
    action: { label: "Open", href: `/service?id=${encodeURIComponent(plan.id)}` },
  };
}

/**
 * Does the Calendar show the Unassigned pane (owner, Oct 20)? For whoever may act on nobody's
 * work: a claimer (`canClaim`) always — their Oct 8 pane, "Nothing waiting." included — and
 * otherwise whoever may assign at least one of the unassigned rows listed (`assignKind`: an
 * admin or a manager any of them, an unticked office dispatcher a ticket). A viewer who can do
 * neither (sales, a technician-only user, the office with only nobody's tasks in the list) has
 * no pane: the List's Unassigned column is where they read it.
 */
export function showUnassignedPane(items: readonly ActionIn[], viewer: Viewer): boolean {
  if (!viewer) return false;
  if (canClaim(viewer)) return true;
  return items.some((i) => !!i.unassigned && assignKind(i, viewer) !== null);
}

/**
 * Does this Unassigned row show Claim (owner, Nov 18: "go ahead and get rid of the claim button
 * since the dropdown establishes the same thing")? Only where the row has no "Assign to…":
 * picking yourself there puts you on it exactly as Claim did, so the two sat side by side doing
 * one job. A ticket always has the dropdown for anyone who could claim it, so a ticket never
 * shows Claim. A task or an opportunity has the dropdown only for an admin or a manager; a
 * ticked office person has no dropdown there, and Claim is still their one way to take it.
 * A drop on a calendar day still takes it for yourself, as before.
 */
export const claimShows = (item: ActionIn, viewer: Viewer): boolean =>
  !!item.unassigned && canClaim(viewer) && assignKind(item, viewer) === null;

/** A claimer with the dropdown on every row (an admin or a manager ticked Technician). */
export const PANE_HINT_TAKE = "Drag one onto a day to take it and put it there, or use Assign to.";
/** A ticked office person: the dropdown on tickets, Claim on tasks and opportunities. */
export const PANE_HINT_CLAIM =
  "Drag one onto a day to take it and put it there. A ticket has Assign to; a task or an opportunity has Claim.";
export const PANE_HINT_ASSIGN = "Drag one onto a day to assign it for that day, or use Assign to.";

/** The pane's helper line: a claimer's drop claims, anyone else's drop assigns (`dropAssigns`). */
export const paneHint = (viewer: Viewer): string =>
  canClaim(viewer) ? (seesEveryone(viewer) ? PANE_HINT_TAKE : PANE_HINT_CLAIM) : PANE_HINT_ASSIGN;

/**
 * Does dropping this Unassigned row on a day open the assign dialog (Oct 20)? For a viewer who
 * cannot Claim (a claimer's drop claims it for that day, as since Oct 8) but may assign that
 * kind. A viewer who can do neither does not drag the row at all.
 */
export const dropAssigns = (item: ActionIn, viewer: Viewer): boolean =>
  !canClaim(viewer) && assignKind(item, viewer) !== null;

/** May the viewer drag this Unassigned row from the pane: a claimer, or an assigner of its kind. */
export const dragsFromPane = (item: ActionIn, viewer: Viewer): boolean =>
  canClaim(viewer) || assignKind(item, viewer) !== null;

/** The toolbar's New ticket: a blank ticket, dated on the Calendar's selected day when given. */
export const newTicketHref = (day?: string | null): string =>
  day && YMD.test(day) ? `/service?new=1&date=${day}` : "/service?new=1";

/** The toolbar's New opportunity: a blank one. */
export const NEW_OPPORTUNITY_HREF = "/opportunities?new=1";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Oct 21" for a YYYY-MM-DD day (the "Moved to …" toast). */
export function monthDay(ymd: string): string {
  const [, m, d] = ymdParts(ymd);
  return `${MONTHS[m - 1] ?? "?"} ${d}`;
}

/** The suffix of the move toast when the ticket's follow-up hold ended with the move. */
export const HOLD_ENDED_SUFFIX = " — its hold was ended";

/**
 * The "Moved to …" toast (Oct 20): a held ticket dragged to another day loses its hold —
 * followup_sync_upsert clears snoozed_until on a date move and reports `snooze_cleared` — and
 * until now the drop said nothing about it (assignServiceJob dropped the sync's answer). The
 * drag is not blocked; the toast says what happened: "Moved to Oct 22 — its hold was ended".
 */
export const movedToast = (day: string, snoozeCleared: boolean): string =>
  `Moved to ${monthDay(day)}${snoozeCleared ? HOLD_ENDED_SUFFIX : ""}`;

// ---- a bid row's status (owner, Nov 13) ------------------------------------------------------

/**
 * Does this row carry the status select? Every bid row: the server lists bids only for a viewer
 * with Estimate access (my-work.functions.ts), the people the Bids page's own select is for.
 */
export const bidStatusHere = (item: Pick<WorkItem, "kind">): boolean => item.kind === "bid";

/** The select's choices, in the Bids page's order, with its labels. */
export const BID_STATUS_CHOICES: { value: BidStatus; label: string }[] = BID_STATUSES.map((v) => ({
  value: v,
  label: STATUS_LABELS[v],
}));

/**
 * What a pick needs before it is saved, as on the Bids page: Won asks the day it was won, Lost
 * asks why; Submitted (and Draft) save at once, and so does Unused (owner, Dec 1, 2026: "bid
 * variations that werent necessarily lost": it is not a loss, so no reason is asked).
 */
export const bidStatusAsks = (status: BidStatus): "day" | "reason" | null =>
  status === "won" ? "day" : status === "lost" ? "reason" : null;

/** Said under the toast once a bid is no longer a draft: the row has left this page. */
export const BID_LEFT_WORK_OVERVIEW =
  "Work Overview lists draft bids only. This one is on the Bids page now.";

/**
 * The toast after a status change: the Bids page's "Status: Submitted", and where the row went
 * when it is no longer a draft (with Undo, which sets it back to Draft). After an Undo that also
 * took the opportunity back (the audit, finding 4: Undo left it Lost / Won / Quoted), the toast
 * says where the opportunity stands again: `opportunityBackTo` is its status label.
 */
export function bidStatusToast(
  status: BidStatus,
  opportunityBackTo: string | null = null,
): {
  title: string;
  description: string | null;
  undo: boolean;
} {
  const left = status !== "draft";
  return {
    title: `Status: ${STATUS_LABELS[status]}`,
    description: left
      ? BID_LEFT_WORK_OVERVIEW
      : opportunityBackTo
        ? `Its opportunity is back to ${opportunityBackTo}.`
        : null,
    undo: left,
  };
}
