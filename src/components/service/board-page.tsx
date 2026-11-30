/**
 * The Tech Board (docs/service-module-design.md §5.2): a week grid of technicians × days, like
 * CenterPoint's board, the Tech Board tab of the Service page (owner, Oct 5; it used to sit
 * folded above the ticket list). Drag an unassigned ticket from the left rail onto a cell
 * (= technician + day), drag between cells to reschedule, drag back onto the rail to unassign;
 * click a ticket to open it. Colour = stage, and on a Scheduled ticket where the tech is (stage-colors.ts, owner Oct 6:
 * CenterPoint's colour families; Done green with a check mark; the rail carries a legend and each of
 * its chips names its stage — owner, Oct 5: "color coded by status"). The rail lists Open /
 * Scheduled tickets missing a technician or a day, oldest first.
 *
 * Everyone with Service opens on it (owner, Oct 9: "make sure everyone who opens the service
 * page it opens on the tech board"); a technician-only user sees their own tickets on it (RLS).
 * Dispatch — the drag and drop, the "+" on a cell and New ticket — is a manager's and, since
 * Oct 9, the office's (`dispatchesTickets`; owner: "lets make office users able to create,
 * dispatch, and move a tickets date but make that activity logged" — the database logs every
 * ticket write to its History and a date move to its Timeline); assignServiceJob refuses anyone
 * else. Drag and drop on the week grid is native HTML5 (a mouse).
 *
 * On a phone the board is another screen (owner, Nov 17; lib/board-phone.ts,
 * components/service/board-phone.tsx): the week as day cards, tickets moved by holding and
 * dragging with a finger, and a tap opens the ticket's details over the board. It draws the same
 * tickets and makes the same single write (`assign` below).
 *
 * The date (owner, Nov 30, 2026: "when a ticket is dragged to a day it should become due on that
 * day. then if its unassigned it reclaims it previously assigned due date"): a drop on a day has
 * always set the ticket's date to that day. A ticket taken off its technician now gets back the
 * date it had before it was put on the board. The server does it (assignServiceJob;
 * lib/ticket-board-date.ts), on the desk and on a phone alike; this page only draws that date
 * while the save is on its way.
 *
 * Owner, Oct 9: a chip dropped on "Prev" / "Next" moves the ticket a week back or forward for
 * the same technician in one drag (one write, the stage stays Scheduled); a chip opens the
 * ticket with `?from=board&week=` so its Back returns to this week; the cell "+" is always
 * visible; the Unassigned rail reads by day (overdue, today, coming days, undated last).
 *
 * Owner, Nov 13: an Urgent or Emergency ticket (its labor rate) wears a badge and a stripe on
 * its card, and goes first: in a technician's day, and in the Unassigned rail ahead of the day
 * order. The "Finished, no technician" group keeps its own order (longest waiting first): that
 * work is done, so the rate no longer says who to send first; its cards still wear the badge.
 * Every second technician's row is a shade darker (board-rows.ts), to follow one person across.
 */
import { useMemo, useState, type DragEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useNavigate } from "@tanstack/react-router";
import { PhoneBoard } from "@/components/service/board-phone";
import { RateBadge } from "@/components/service/rate-badge";
import { ServiceTabs } from "@/components/service/service-tabs";
import { toast } from "sonner";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  Check,
  CheckCheck,
  ChevronRight,
  Inbox,
  Loader2,
  Plus,
} from "lucide-react";
import {
  FIELD_TONE_LABELS,
  RATE_TONES,
  STAGE_TONES,
  stageMark,
  ticketToneKey,
  type StageToneKey,
} from "@/lib/stage-colors";

import { useAuth } from "@/lib/auth-store";
import { dispatchesTickets } from "@/lib/access";
import {
  NEXT_WEEK_KEY,
  PHONE_BOARD_HINT,
  PHONE_BOARD_HINT_READ,
  PREV_WEEK_KEY,
  moveGuard,
  moveSummary,
  type MovePlan,
} from "@/lib/board-phone";
import { cellTone, rowHeaderTone, shadedRow } from "@/lib/board-rows";
import { weekLabel } from "@/lib/board-week";
import { dateGivenBack, noDateGivenBack } from "@/lib/ticket-board-date";
import {
  assignedStage,
  boardDay,
  finishedUnassigned,
  inStageSince,
  shiftDays,
  sortUnassigned,
} from "@/lib/service-schedule";
import {
  assignServiceJob,
  listBoardJobs,
  SERVICE_STAGES,
  STAGE_LABELS,
  type ServiceJobListRow as ServiceJobWithTech,
  type ServiceStage,
} from "@/lib/service.functions";
import { listTechnicians } from "@/lib/auth.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { chipBadge, chipDescription, chipFacts, chipPlace, chipTitleLines } from "@/lib/board-chip";
import { sortCell } from "@/lib/rate-urgency";
import { plainErrText } from "@/lib/plain-error";
import { usePhoneBoard } from "@/hooks/use-phone-board";

const errText = plainErrText;
const asStage = (s: string): ServiceStage =>
  (SERVICE_STAGES as readonly string[]).includes(s) ? (s as ServiceStage) : "open";

// ---- Local calendar days (YYYY-MM-DD), never UTC midnight --------------------------------------
const pad = (n: number) => String(n).padStart(2, "0");
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromYmd = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** The Monday of the week holding `d`. */
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const shortDay = (ymd: string) =>
  fromYmd(ymd).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const openedOn = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Only Open / Scheduled tickets move on the board; Done and later are the tech's / billing's. */
const movable = (j: ServiceJobWithTech) => {
  const s = asStage(j.stage);
  return s === "open" || s === "scheduled";
};
/** The stage the server will set on a drop (assignServiceJob's rule), for the optimistic view. */
const stageAfter = (j: ServiceJobWithTech, tech: string | null, date: string | null) =>
  assignedStage(j.stage, tech, date);

/** The technician's phone page (its route is built separately). */
const DRAG_TYPE = "application/x-service-ticket";

interface Row {
  id: string;
  name: string;
}
interface Assign {
  job: ServiceJobWithTech;
  technician_id: string | null;
  technician_name: string | null;
  scheduled_date: string | null;
  /** Said once the move is saved (the phone board: the ticket may have left the screen). */
  say?: string;
}

export function BoardPage({ week }: { week?: string | undefined }) {
  return <Board week={week} />;
}

function Board({ week }: { week?: string | undefined }) {
  const { session, profile } = useAuth();
  // Dispatch is a manager's and the office's (owner, Oct 1 / Oct 9); a technician reads the board.
  const dispatch = dispatchesTickets(profile);
  // A phone gets its own board (owner, Nov 17); undefined until the browser has said which.
  const phone = usePhoneBoard();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const listFn = useServerFn(listBoardJobs);
  const techFn = useServerFn(listTechnicians);
  const assignFn = useServerFn(assignServiceJob);

  const today = toYmd(new Date());
  const monday = mondayOf(week ? fromYmd(week) : new Date());
  const days = Array.from({ length: 7 }, (_, i) => toYmd(addDays(monday, i)));
  // The week's own read (listBoardJobs: every assigned ticket in the week at any stage, plus the
  // Unassigned rail), under "service-jobs" so every ticket change refreshes it too.
  const boardKey = ["service-jobs", "board", days[0]!, days[6]!] as const;
  const jobsQ = useQuery({
    queryKey: boardKey,
    queryFn: () => listFn({ data: { from: days[0]!, to: days[6]! } }),
    enabled: !!session,
  });
  const techsQ = useQuery({
    queryKey: ["technicians"],
    queryFn: () => techFn(),
    enabled: !!session,
    staleTime: 5 * 60_000,
  });

  const goWeek = (d: Date | null) => {
    void navigate({
      to: "/service/board",
      search: d ? { week: toYmd(mondayOf(d)) } : {},
      replace: true,
    });
  };

  const [search, setSearch] = useState("");
  const [showOthers, setShowOthers] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  /** The drop target under the pointer: "rail" or "<techId>|<ymd>". */
  const [over, setOver] = useState<string | null>(null);

  const assign = useMutation({
    // Every move says what this screen showed of the ticket (Nov 30, 2026, the audit's fault 9;
    // lib/board-phone.ts moveGuard): who had it and on which day, or that nobody had it. A move
    // from a board that is behind is refused, said in the toast below, and the board reads
    // itself again (onSettled).
    mutationFn: (a: Assign) =>
      assignFn({
        data: {
          id: a.job.id,
          technician_id: a.technician_id,
          scheduled_date: a.scheduled_date,
          ...moveGuard(a.job),
        },
      }),
    onMutate: async (a) => {
      await qc.cancelQueries({ queryKey: boardKey });
      const prev = qc.getQueryData<ServiceJobWithTech[]>(boardKey);
      qc.setQueryData<ServiceJobWithTech[]>(boardKey, (old) =>
        (old ?? []).map((j) =>
          j.id === a.job.id
            ? {
                ...j,
                technician_id: a.technician_id,
                technician_name: a.technician_name,
                // Taken off its technician, it goes back to the date it had before it was put
                // on the board (Nov 30, 2026): drawn at once, as the server will write it. One
                // that had no date then goes back to none.
                scheduled_date: noDateGivenBack(j, a)
                  ? null
                  : (dateGivenBack(j, a) ?? a.scheduled_date),
                stage: stageAfter(j, a.technician_id, a.scheduled_date),
              }
            : j,
        ),
      );
      return { prev };
    },
    onError: (e, a, ctx) => {
      if (ctx?.prev) qc.setQueryData(boardKey, ctx.prev);
      toast.error(`Could not move ticket #${a.job.number}: ${errText(e)}`, { duration: 10_000 });
    },
    onSuccess: (row, a) => {
      qc.setQueryData<ServiceJobWithTech[]>(boardKey, (old) =>
        (old ?? []).map((j) => (j.id === row.id ? row : j)),
      );
      if (a.say) toast.success(a.say);
    },
    onSettled: (_r, _e, a) => {
      void qc.invalidateQueries({ queryKey: ["service-jobs"] });
      void qc.invalidateQueries({ queryKey: ["service-job", a.job.id] });
      void qc.invalidateQueries({ queryKey: ["account"] });
      void qc.invalidateQueries({ queryKey: ["followups"] });
    },
  });

  const jobs = useMemo(() => jobsQ.data ?? [], [jobsQ.data]);
  const techs = useMemo(() => techsQ.data ?? [], [techsQ.data]);
  // A finished ticket sits on the day it was completed, not its scheduled date (owner, Oct 15;
  // service-schedule.ts boardDay).
  const inWeek = (j: ServiceJobWithTech) => {
    const day = boardDay(j);
    return !!j.technician_id && !!day && day >= days[0]! && day <= days[6]!;
  };

  // Rows: the technicians, then (folded) anyone else holding a ticket this week — an office
  // user, or a former technician no longer on the roster.
  const techRows: Row[] = techs
    .filter((t) => t.technician)
    .map((t) => ({ id: t.id, name: t.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const techIds = new Set(techRows.map((r) => r.id));
  const otherRows: Row[] = [];
  for (const j of jobs) {
    if (
      !inWeek(j) ||
      techIds.has(j.technician_id!) ||
      otherRows.some((r) => r.id === j.technician_id)
    )
      continue;
    const t = techs.find((x) => x.id === j.technician_id);
    otherRows.push({
      id: j.technician_id!,
      name: t?.name ?? j.technician_name ?? "Former assignee",
    });
  }
  otherRows.sort((a, b) => a.name.localeCompare(b.name));
  const nameOf = (id: string) =>
    techRows.find((r) => r.id === id)?.name ?? otherRows.find((r) => r.id === id)?.name ?? null;

  // A technician's day: Emergency, then Urgent, then the rest, by ticket number within each
  // (owner, Nov 13; rate-urgency.ts sortCell). It used to be the ticket number alone.
  const cellJobs = (techId: string, ymd: string) =>
    sortCell(jobs.filter((j) => j.technician_id === techId && boardDay(j) === ymd));

  const q = search.trim().toLowerCase();
  const unassigned = jobs
    .filter((j) => movable(j) && (!j.technician_id || !j.scheduled_date))
    .filter((j) => {
      if (!q) return true;
      return [
        `#${j.number}`,
        j.customer_name,
        j.site_name,
        j.site_address,
        j.description,
        j.po_number,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  // Emergency, then Urgent, then the rest (owner, Nov 13); within each by day (owner, Oct 9):
  // overdue, today, the coming days, undated last; within a day the oldest created first.
  const rail = sortUnassigned(unassigned);
  const unassignedTotal = jobs.filter(
    (j) => movable(j) && (!j.technician_id || !j.scheduled_date),
  ).length;
  // Finished with nobody's name on them (owner, Nov 3, review item 9): Done, Authorized or
  // Invoiced tickets with no technician sat in no cell and not in the rail, so the board hid
  // them. Listed under the rail, longest in their stage first; the search narrows them too.
  const finished = finishedUnassigned(jobs).filter((j) => {
    if (!q) return true;
    return [`#${j.number}`, j.customer_name, j.site_name, j.site_address, j.description]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
  const finishedTotal = finishedUnassigned(jobs).length;

  // ---- Drag and drop ---------------------------------------------------------------------------
  const dragged = dragId ? jobs.find((j) => j.id === dragId) : undefined;
  const startDrag = (e: DragEvent, j: ServiceJobWithTech) => {
    if (!dispatch) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(DRAG_TYPE, j.id);
    e.dataTransfer.setData("text/plain", `#${j.number}`);
    e.dataTransfer.effectAllowed = "move";
    setDragId(j.id);
  };
  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };
  const allowDrop = (e: DragEvent, key: string) => {
    if (!dragged && !e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (over !== key) setOver(key);
  };
  const leave = (e: DragEvent, key: string) => {
    // Ignore leaving into a child of the same target.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (over === key) setOver(null);
  };
  const dropOn = (e: DragEvent, techId: string | null, ymd: string | null) => {
    e.preventDefault();
    if (!dispatch) return;
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId;
    endDrag();
    const job = jobs.find((j) => j.id === id);
    if (!job || !movable(job)) return;
    if (job.technician_id === techId && job.scheduled_date === ymd) return;
    // Onto the rail: unassign (no technician). The drop sends the ticket's own day, since
    // every ticket has a date (owner, Oct 1); the server gives it back the date it had before it
    // was put on the board, when it has one (owner, Nov 30, 2026; lib/ticket-board-date.ts).
    assign.mutate({
      job,
      technician_id: techId,
      technician_name: techId ? nameOf(techId) : null,
      scheduled_date: ymd ?? job.scheduled_date,
    });
  };
  // A chip dropped on Prev / Next (owner, Oct 9): the same technician, the same weekday, a week
  // earlier or later — one write (assignServiceJob), the stage stays Scheduled. Only a ticket
  // that is on the grid (a technician and a day) can move a week.
  const dropWeek = (e: DragEvent, weeks: -1 | 1) => {
    e.preventDefault();
    if (!dispatch) return;
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId;
    endDrag();
    const job = jobs.find((j) => j.id === id);
    if (!job || !movable(job) || !job.technician_id || !job.scheduled_date) return;
    assign.mutate({
      job,
      technician_id: job.technician_id,
      technician_name: job.technician_name,
      scheduled_date: shiftDays(job.scheduled_date, weeks * 7),
    });
  };
  // The phone board's move (a finger's drop, or Move in the details pop-up): the same write.
  const movePhone = (job: ServiceJobWithTech, plan: MovePlan) => {
    const name = plan.technician_id
      ? (nameOf(plan.technician_id) ??
        (plan.technician_id === job.technician_id ? job.technician_name : null))
      : null;
    assign.mutate({
      job,
      technician_id: plan.technician_id,
      technician_name: name,
      scheduled_date: plan.scheduled_date,
      // Unassigned and its day left alone: the line says the date it went back to (Nov 30), or
      // that it has no date again.
      say: moveSummary(
        job.number,
        name,
        plan,
        dateGivenBack(job, plan),
        noDateGivenBack(job, plan),
      ),
    });
  };
  const weekDropClass = (key: string) =>
    over === key ? "border-primary bg-primary/10 ring-2 ring-primary" : "";

  const loading = jobsQ.isLoading || techsQ.isLoading;
  const error = jobsQ.error ?? techsQ.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <CalendarDays className="h-6 w-6" /> Tech Board
          </h1>
          <p className="text-sm text-muted-foreground">
            {phone
              ? dispatch
                ? PHONE_BOARD_HINT
                : PHONE_BOARD_HINT_READ
              : dispatch
                ? "Drag a ticket onto a technician's day to schedule it; drag it back to the left to unassign. Click a ticket to open it."
                : "Who is where this week. Click a ticket to open it."}
          </p>
          <div className="mt-2">
            <ServiceTabs />
          </div>
        </div>
        {dispatch && (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild>
              <Link to="/service" search={{ new: 1 }}>
                <Plus className="mr-1 h-4 w-4" /> New ticket
              </Link>
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous week"
          data-drop={dispatch ? PREV_WEEK_KEY : undefined}
          className={`${weekDropClass("prev-week")} ${phone ? "h-[44px] px-3" : ""}`}
          title={
            dispatch ? "Previous week. Drop a ticket here to move it a week earlier." : undefined
          }
          onClick={() => goWeek(addDays(monday, -7))}
          onDragOver={(e) => allowDrop(e, "prev-week")}
          onDragLeave={(e) => leave(e, "prev-week")}
          onDrop={(e) => dropWeek(e, -1)}
        >
          <ChevronLeft className="h-4 w-4" /> Prev
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={days.includes(today)}
          className={phone ? "h-[44px] px-3" : undefined}
          onClick={() => goWeek(null)}
        >
          This week
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="Next week"
          data-drop={dispatch ? NEXT_WEEK_KEY : undefined}
          className={`${weekDropClass("next-week")} ${phone ? "h-[44px] px-3" : ""}`}
          title={dispatch ? "Next week. Drop a ticket here to move it a week later." : undefined}
          onClick={() => goWeek(addDays(monday, 7))}
          onDragOver={(e) => allowDrop(e, "next-week")}
          onDragLeave={(e) => leave(e, "next-week")}
          onDrop={(e) => dropWeek(e, 1)}
        >
          Next <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="ml-1 text-sm font-medium">{weekLabel(days[0]!, days[6]!)}</span>
        {assign.isPending && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
          </span>
        )}
      </div>

      {error ? (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          Could not load the board ({errText(error)}). Try refreshing, or sign in again.
        </p>
      ) : loading || phone === undefined || !jobsQ.data || !techsQ.data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the board…
        </p>
      ) : phone ? (
        <PhoneBoard
          days={days}
          today={today}
          jobs={jobs}
          techRows={techRows}
          otherRows={otherRows}
          rail={rail}
          finished={finished}
          unassignedTotal={unassignedTotal}
          finishedTotal={finishedTotal}
          search={search}
          onSearch={setSearch}
          dispatch={dispatch}
          cellJobs={cellJobs}
          onMove={movePhone}
          dragId={dragId}
          over={over}
          onDragId={setDragId}
          onOver={setOver}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* Unassigned rail — above the grid on a phone. */}
          <aside
            aria-label="Unassigned tickets"
            className={`flex max-h-[70vh] min-w-0 flex-col gap-2 rounded-lg border p-3 transition-colors lg:max-h-[calc(100vh-14rem)] ${
              over === "rail" ? "border-primary bg-primary/5" : "bg-muted/30"
            }`}
            onDragOver={(e) => allowDrop(e, "rail")}
            onDragLeave={(e) => leave(e, "rail")}
            onDrop={(e) => dropOn(e, null, null)}
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Inbox className="h-4 w-4" /> Unassigned
              <span className="text-xs font-normal text-muted-foreground">{unassignedTotal}</span>
            </h2>
            <StageLegend
              stages={[
                "open",
                "scheduled",
                "en_route",
                "on_site",
                "done",
                "authorized",
                "invoiced",
                "closed",
              ]}
            />
            <p
              className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground"
              data-legend="rate"
            >
              <RateBadge kind="emergency" />
              <RateBadge kind="urgent" />
              <span>go first, then by day.</span>
            </p>
            <Input
              type="search"
              placeholder="Search #, customer, property…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 bg-background"
            />
            <div className="-mr-1 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {unassigned.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {unassignedTotal === 0
                    ? "Every open ticket has a technician and a day."
                    : "No unassigned tickets match."}
                </p>
              ) : (
                rail.map((j) => (
                  <TicketChip
                    key={j.id}
                    job={j}
                    detail
                    week={days[0]!}
                    drag={dispatch}
                    dragging={dragId === j.id}
                    onDragStart={startDrag}
                    onDragEnd={endDrag}
                  />
                ))
              )}
              {finishedTotal > 0 && (
                <section
                  className="space-y-1.5 border-t pt-2"
                  aria-label="Finished tickets with no technician"
                  data-rail="finished-unassigned"
                >
                  <h3 className="text-xs font-semibold">
                    Finished, no technician
                    <span className="ml-1 font-normal text-muted-foreground">{finishedTotal}</span>
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Waiting on the office: authorize, invoice or close. Click one to open it.
                  </p>
                  {finished.length === 0 ? (
                    <p className="py-2 text-center text-xs text-muted-foreground">
                      No finished tickets match.
                    </p>
                  ) : (
                    finished.map((j) => (
                      <TicketChip
                        key={j.id}
                        job={j}
                        detail
                        since
                        week={days[0]!}
                        drag={false}
                        dragging={false}
                        onDragStart={startDrag}
                        onDragEnd={endDrag}
                      />
                    ))
                  )}
                </section>
              )}
            </div>
          </aside>

          {/* Week grid — scrolls sideways on a phone. */}
          <div className="overflow-x-auto rounded-lg border">
            <div
              className="grid min-w-[980px]"
              style={{ gridTemplateColumns: "150px repeat(7, minmax(110px, 1fr))" }}
              role="grid"
              aria-label={`Tech Board, week of ${weekLabel(days[0]!, days[6]!)}`}
            >
              <div className="sticky left-0 z-10 border-b bg-background p-2 text-xs font-medium text-muted-foreground">
                Technician
              </div>
              {days.map((d, i) => (
                <div
                  key={d}
                  role="columnheader"
                  className={`border-b border-l p-2 text-center text-xs ${
                    d === today ? "bg-primary/10 font-semibold text-primary" : "font-medium"
                  }`}
                >
                  <div>{DAY_NAMES[i]}</div>
                  <div className={d === today ? "" : "text-muted-foreground"}>{shortDay(d)}</div>
                </div>
              ))}

              {techRows.length === 0 && (
                <div className="col-span-8 border-b p-4 text-sm text-muted-foreground">
                  No technicians yet. An admin marks people as technicians on Admin › Settings ›
                  Users &amp; access.
                </div>
              )}
              {techRows.map((r, i) => (
                <BoardRow
                  key={r.id}
                  row={r}
                  shaded={shadedRow(i)}
                  days={days}
                  today={today}
                  over={over}
                  dragId={dragId}
                  dispatch={dispatch}
                  cellJobs={cellJobs}
                  allowDrop={allowDrop}
                  leave={leave}
                  dropOn={dropOn}
                  startDrag={startDrag}
                  endDrag={endDrag}
                />
              ))}

              {otherRows.length > 0 && (
                <>
                  <button
                    type="button"
                    className="col-span-8 flex items-center gap-2 border-b bg-muted/40 px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wide hover:bg-muted"
                    aria-expanded={showOthers}
                    onClick={() => setShowOthers((v) => !v)}
                  >
                    {showOthers ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Others
                    <span className="font-normal normal-case text-muted-foreground">
                      {otherRows.length} with tickets this week
                    </span>
                  </button>
                  {showOthers &&
                    otherRows.map((r, i) => (
                      <BoardRow
                        key={r.id}
                        row={r}
                        shaded={shadedRow(i)}
                        days={days}
                        today={today}
                        over={over}
                        dragId={dragId}
                        dispatch={dispatch}
                        cellJobs={cellJobs}
                        allowDrop={allowDrop}
                        leave={leave}
                        dropOn={dropOn}
                        startDrag={startDrag}
                        endDrag={endDrag}
                      />
                    ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BoardRow(props: {
  row: Row;
  /** Every second row is a shade off the page (owner, Nov 13; board-rows.ts). */
  shaded: boolean;
  days: string[];
  today: string;
  over: string | null;
  dragId: string | null;
  /** A manager or the office: chips drag, cells take drops and carry the "+" (owner, Oct 1 / Oct 9). */
  dispatch: boolean;
  cellJobs: (techId: string, ymd: string) => ServiceJobWithTech[];
  allowDrop: (e: DragEvent, key: string) => void;
  leave: (e: DragEvent, key: string) => void;
  dropOn: (e: DragEvent, techId: string | null, ymd: string | null) => void;
  startDrag: (e: DragEvent, j: ServiceJobWithTech) => void;
  endDrag: () => void;
}) {
  const { row: r } = props;
  return (
    <>
      <div
        role="rowheader"
        data-shaded={props.shaded ? "1" : undefined}
        className={`sticky left-0 z-10 truncate border-b p-2 text-sm font-medium ${rowHeaderTone(props.shaded)}`}
        title={r.name}
      >
        {r.name}
      </div>
      {props.days.map((d) => {
        const key = `${r.id}|${d}`;
        const items = props.cellJobs(r.id, d);
        return (
          <div
            key={d}
            role="gridcell"
            aria-label={`${r.name}, ${shortDay(d)}`}
            className={`group relative min-h-[76px] space-y-1 border-b border-l p-1.5 pb-7 transition-colors ${cellTone(
              { shaded: props.shaded, today: d === props.today, over: props.over === key },
            )}`}
            onDragOver={(e) => props.allowDrop(e, key)}
            onDragLeave={(e) => props.leave(e, key)}
            onDrop={(e) => props.dropOn(e, r.id, d)}
          >
            {items.map((j) => (
              <TicketChip
                key={j.id}
                job={j}
                week={props.days[0]!}
                drag={props.dispatch}
                dragging={props.dragId === j.id}
                onDragStart={props.startDrag}
                onDragEnd={props.endDrag}
              />
            ))}
            {props.dispatch && (
              <Link
                to="/service"
                search={{ new: 1, tech: r.id, date: d }}
                // Always visible (owner, Oct 9); it used to appear on hover only on a desktop.
                className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-md border bg-card text-muted-foreground shadow-sm hover:text-foreground"
                title={`New ticket for ${r.name} on ${shortDay(d)}`}
                aria-label={`New ticket for ${r.name} on ${shortDay(d)}`}
                draggable={false}
              >
                <Plus className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        );
      })}
    </>
  );
}

/** One ticket on the board: "#6001 Customer · description", coloured by stage. */
/** What the chip colours mean (owner, Oct 5): one swatch per stage, in board order. */
function StageLegend({ stages }: { stages: readonly StageToneKey[] }) {
  return (
    <ul
      className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground"
      aria-label="Colours"
    >
      {stages.map((s) => (
        <li key={s} className="flex items-center gap-1">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-sm border ${STAGE_TONES[s].chip}`}
            aria-hidden
          />
          {s === "en_route" || s === "on_site" ? FIELD_TONE_LABELS[s] : STAGE_LABELS[s]}
        </li>
      ))}
    </ul>
  );
}

function TicketChip(props: {
  job: ServiceJobWithTech;
  /** The rail's chips also say what is already set (a technician without a day, or the reverse). */
  detail?: boolean;
  /** The Finished group: the chip prints when the ticket entered its stage — the date the group is ordered by (owner, Nov 6: the scheduled date made the order look random). */
  since?: boolean;
  /** The week on the board (its Monday): the ticket's Back link returns here (owner, Oct 9). */
  week: string;
  /** May this viewer drag it (a manager or the office)? */
  drag: boolean;
  dragging: boolean;
  onDragStart: (e: DragEvent, j: ServiceJobWithTech) => void;
  onDragEnd: () => void;
}) {
  const j = props.job;
  const stage = asStage(j.stage);
  const canDrag = props.drag && (stage === "open" || stage === "scheduled");
  const toneKey = ticketToneKey({ stage, field_status: j.field_status });
  const mark = stageMark(stage);
  const partial = props.since
    ? `since ${openedOn(inStageSince(j))} · no technician`
    : props.detail
      ? j.technician_id
        ? `${j.technician_name ?? "Assigned"} · no day`
        : j.scheduled_date
          ? `${shortDay(j.scheduled_date)} · no technician`
          : null
      : null;
  // The card's lines (owner, Oct 13: "more details on the items shown on the calendar week"):
  // the property, then Type · arrival window, then the description. An Urgent or Emergency
  // ticket wears its badge above them (owner, Nov 13), so the facts line leaves the rate out.
  const badge = chipBadge(j);
  const place = chipPlace(j);
  const facts = chipFacts(j, { rate: false });
  const description = chipDescription(j);
  const title = [
    ...chipTitleLines(j),
    STAGE_LABELS[stage],
    canDrag ? "Drag to schedule · click to open" : "Click to open",
  ].join("\n");
  return (
    <Link
      to="/service"
      search={{ id: j.id, from: "board", week: props.week }}
      draggable={canDrag}
      onDragStart={canDrag ? (e) => props.onDragStart(e, j) : (e) => e.preventDefault()}
      onDragEnd={props.onDragEnd}
      title={title}
      className={`block rounded-md border px-1.5 py-1 text-xs leading-snug shadow-sm transition-opacity hover:ring-1 hover:ring-primary/50 ${
        STAGE_TONES[toneKey].chip
      } ${badge ? RATE_TONES[badge.kind].stripe : ""} ${canDrag ? "cursor-grab active:cursor-grabbing" : ""} ${props.dragging ? "opacity-40" : ""}`}
    >
      {badge && (
        <span className="mb-0.5 block">
          <RateBadge kind={badge.kind} />
        </span>
      )}
      <span className="line-clamp-2">
        {mark === "check" && (
          <Check className="mr-0.5 inline h-3.5 w-3.5 align-[-2px]" aria-label="Done" />
        )}
        {mark === "double-check" && (
          <CheckCheck className="mr-0.5 inline h-3.5 w-3.5 align-[-2px]" aria-label="Authorized" />
        )}
        <span className="font-semibold">#{j.number}</span> {j.customer_name}
      </span>
      {place && <span className="mt-0.5 block truncate text-[11px] opacity-80">{place}</span>}
      {facts.length > 0 && (
        <span className="mt-0.5 block truncate text-[11px] font-medium">{facts.join(" · ")}</span>
      )}
      {description && (
        <span className="mt-0.5 line-clamp-2 text-[11px] opacity-80">{description}</span>
      )}
      {props.detail && (
        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
          <span className="font-medium">{STAGE_LABELS[stage]}</span>
          {` · ${partial ?? `opened ${openedOn(j.created_at)}`}`}
        </span>
      )}
    </Link>
  );
}
