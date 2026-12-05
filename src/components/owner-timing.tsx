/**
 * The Owner page's Timing tab (owner, Dec 4, 2026: "go on 2, 4, 5, 6, 7"; "I'm trying to add more
 * relevant data but not overwhelm"). It opens on three things only: a tile each for tickets,
 * opportunities and bids, what is open now by age, and By person folded shut. A tapped tile opens
 * where its days go; a tapped colour lists what is in it. The numbers are worked out by
 * src/lib/owner-timing.ts and read by getOwnerTiming (owner-timing.functions.ts).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";

import { useAuth } from "@/lib/auth-store";
import { visibleToOwner } from "@/lib/owner-view";
import { getOwnerTiming } from "@/lib/owner-timing.functions";
import {
  AGE_BANDS,
  changeText,
  daysText,
  FEW,
  PERIOD_LABELS,
  PERSON_WORDS,
  shareChangeText,
  shareText,
  TILE_WORDS,
  type BidOverdue,
  TIMING_PERIODS,
  type AgeBand,
  type KindTiming,
  type OpenItem,
  type TimingKind,
  type TimingPeriod,
} from "@/lib/owner-timing";
import { TYPE_LABELS, type ServiceType } from "@/lib/service.functions";
import { Button } from "@/components/ui/button";

const KINDS: TimingKind[] = ["ticket", "opportunity", "bid"];
/**
 * Dec 4, 2026 (owner: "make the bid info on the timing page reflect the percent of bids going
 * overdue rather than the open to close dates"): bids are measured by the share sent after
 * their due day (owner-timing.ts bidOverdue), not by days, so they are not in Open now by age.
 */
const AGED: TimingKind[] = ["ticket", "opportunity"];
const BAND_COLOUR: Record<AgeBand, string> = {
  week: "bg-sky-500 text-slate-950 dark:text-slate-950",
  month: "bg-amber-400 text-slate-950 dark:text-slate-950",
  older: "bg-red-400 text-slate-950 dark:text-slate-950",
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A link that moves inside the app on a plain click (as the Needs attention rows do). */
function Go(props: { href: string; children: React.ReactNode; className?: string }) {
  const navigate = useNavigate();
  return (
    <a
      href={props.href}
      className={props.className ?? "underline-offset-2 hover:underline"}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        void navigate({ href: props.href });
      }}
    >
      {props.children}
    </a>
  );
}

function Tile(props: { k: KindTiming; open: boolean; onTap: () => void }) {
  const { k } = props;
  const w = TILE_WORDS[k.kind];
  const change = changeText(k.typical, k.before.typical);
  return (
    <button
      type="button"
      aria-pressed={props.open}
      data-tile={k.kind}
      onClick={props.onTap}
      className={`flex flex-col gap-1 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/40 ${
        props.open ? "border-2 border-primary" : ""
      }`}
    >
      <span className="text-sm text-muted-foreground">
        {w.name} · {w.what}
      </span>
      <span className="text-3xl font-bold leading-tight" data-line="typical">
        {daysText(k.typical)}
      </span>
      {change && <span className="text-sm">{change}</span>}
      <span className="text-xs text-muted-foreground">
        {k.count
          ? `Typical of ${k.count} ${w.done}${k.count < FEW ? ", few yet" : ""}. ${
              props.open ? "Open below." : "Tap for the steps."
            }`
          : `None ${w.done} in this period.`}
      </span>
    </button>
  );
}

/** The Bids tile (Dec 4, 2026): the share of bids due in the period that went overdue. */
function BidTile(props: { o: BidOverdue; open: boolean; onTap: () => void }) {
  const { o } = props;
  const change = shareChangeText(o, o.before);
  return (
    <button
      type="button"
      aria-pressed={props.open}
      data-tile="bid"
      onClick={props.onTap}
      className={`flex flex-col gap-1 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/40 ${
        props.open ? "border-2 border-primary" : ""
      }`}
    >
      <span className="text-sm text-muted-foreground">Bids · sent after their due day</span>
      <span className="text-3xl font-bold leading-tight" data-line="share">
        {shareText(o.late, o.count)}
      </span>
      {change && <span className="text-sm">{change}</span>}
      <span className="text-xs text-muted-foreground">
        {o.count
          ? `${o.late} of ${o.count} bids due in this period${o.count < FEW ? ", few yet" : ""}. ${
              props.open ? "Open below." : "Tap for the late ones."
            }`
          : "No bid was due in this period."}
      </span>
    </button>
  );
}

const dayWords = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

/** Under the tapped Bids tile: the bids that went overdue, the latest due first. */
function LateBids({ o }: { o: BidOverdue }) {
  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4"
      aria-label="Bids that went overdue"
      data-part="late-bids"
    >
      <h2 className="text-base font-semibold">Bids that went overdue</h2>
      <p className="text-sm text-muted-foreground">
        A bid is overdue when it is sent after its due day, is still a draft once its due day has
        passed, or is marked Lost from draft after its due day.{" "}
        {o.overdueNow > 0
          ? `${o.overdueNow} ${o.overdueNow === 1 ? "draft is" : "drafts are"} past due right now.`
          : "No draft is past due right now."}
      </p>
      {o.list.length ? (
        <ul className="divide-y rounded-md border text-sm">
          {o.list.map((b) => (
            <li key={b.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-3 py-2">
              <Go href={b.url} className="min-w-0 truncate underline-offset-2 hover:underline">
                {b.label}
              </Go>
              <span className="shrink-0 text-muted-foreground">
                Due {dayWords(b.due)} ·{" "}
                {b.sent
                  ? `sent ${dayWords(b.sent)}`
                  : b.lostFromDraft
                    ? "marked Lost, never Sent"
                    : "not sent yet"}{" "}
                ·{" "}
                <span className="font-semibold text-foreground">
                  {b.daysLate} {b.daysLate === 1 ? "day" : "days"} late
                </span>
                {b.person ? ` · ${b.person}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">None went overdue in this period.</p>
      )}
    </section>
  );
}

function Steps({ k }: { k: KindTiming }) {
  const shown = k.steps.filter((s) => s.typical !== null);
  const sum = shown.reduce((a, s) => a + (s.typical ?? 0), 0);
  const slowest = shown.reduce<(typeof shown)[number] | null>(
    (m, s) => (!m || (s.typical ?? 0) > (m.typical ?? 0) ? s : m),
    null,
  );
  const colours = ["bg-sky-400", "bg-violet-300", "bg-emerald-300"];
  return (
    <section
      className="space-y-4 rounded-xl border bg-card p-4"
      aria-label="Where the days go"
      data-part="steps"
    >
      <h2 className="text-base font-semibold">
        Where {TILE_WORDS[k.kind].name.toLowerCase()} spend their days
      </h2>
      {shown.length && sum > 0 ? (
        <>
          <div className="flex h-10 overflow-hidden rounded-md text-xs font-semibold text-slate-950 dark:text-slate-950">
            {shown.map((s, i) => (
              <span
                key={s.name}
                className={`flex min-w-0 items-center truncate px-2 ${colours[i % colours.length]}`}
                style={{ flex: Math.max(s.typical ?? 0, sum * 0.08) }}
                title={`${s.name}: ${daysText(s.typical)}`}
              >
                {s.name} · {daysText(s.typical)}
              </span>
            ))}
          </div>
          <ul className="grid gap-1 text-sm sm:grid-cols-3">
            {k.steps.map((s) => (
              <li key={s.name}>
                <span className="text-muted-foreground">{s.name}:</span>{" "}
                <span className="font-semibold">{daysText(s.typical)}</span>
                <span className="text-xs text-muted-foreground">
                  {" "}
                  ({s.count} {s.count === 1 ? "one" : "of them"})
                </span>
              </li>
            ))}
          </ul>
          {slowest && shown.length > 1 && (
            <p className="text-sm text-muted-foreground">
              The longest step this period is {slowest.name}.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No steps to show in this period yet.</p>
      )}
      {k.kind === "ticket" && k.groups.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm" data-table="ticket-types">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="border-b px-2 py-2 font-medium">Ticket type</th>
                <th className="border-b px-2 py-2 font-medium">Closed</th>
                <th className="border-b px-2 py-2 font-medium">Typical</th>
                <th className="border-b px-2 py-2 font-medium">Average</th>
                <th className="border-b px-2 py-2 font-medium">Slowest</th>
              </tr>
            </thead>
            <tbody>
              {k.groups.map((g) => (
                <tr key={g.group} className="border-b last:border-0">
                  <td className="px-2 py-2">
                    {TYPE_LABELS[g.group as ServiceType] ?? g.group}
                    {g.count < FEW && (
                      <span className="ml-1 text-xs text-muted-foreground">few yet</span>
                    )}
                  </td>
                  <td className="px-2 py-2 tabular-nums">{g.count}</td>
                  <td className="px-2 py-2 font-semibold">{daysText(g.typical)}</td>
                  <td className="px-2 py-2">{daysText(g.average)}</td>
                  <td className="px-2 py-2">
                    {g.slowest && (
                      <Go href={g.slowest.url}>
                        {g.slowest.label} · {daysText(g.slowest.days)}
                      </Go>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Typical is the middle one, so one very slow job does not pull it up. The average was{" "}
        {daysText(k.average).toLowerCase()}.
      </p>
    </section>
  );
}

function OpenByAge(props: { kinds: Record<TimingKind, KindTiming> }) {
  const [picked, setPicked] = useState<{ kind: TimingKind; band: AgeBand } | null>(null);
  const list: OpenItem[] = picked ? props.kinds[picked.kind].open[picked.band] : [];
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-label="Open now, by age">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Open now, by age</h2>
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {AGE_BANDS.map((b) => (
            <span key={b.key} className="inline-flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-sm ${BAND_COLOUR[b.key]}`} />
              {b.label}
            </span>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-[7.5rem_1fr_4.5rem] items-center gap-x-3 gap-y-2 text-sm">
        {AGED.map((kind) => {
          const k = props.kinds[kind];
          const total = AGE_BANDS.reduce((a, b) => a + k.open[b.key].length, 0);
          return (
            <div key={kind} className="contents" data-age-row={kind}>
              <span>{TILE_WORDS[kind].name}</span>
              <div className="flex h-8 overflow-hidden rounded-md bg-muted text-xs font-semibold">
                {total === 0 ? (
                  <span className="flex items-center px-2 font-normal text-muted-foreground">
                    Nothing open
                  </span>
                ) : (
                  AGE_BANDS.map((b) => {
                    const n = k.open[b.key].length;
                    if (!n) return null;
                    const on = picked?.kind === kind && picked.band === b.key;
                    return (
                      <button
                        key={b.key}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${TILE_WORDS[kind].name}: ${n} ${b.label.toLowerCase()}`}
                        data-band={b.key}
                        className={`flex min-w-8 items-center px-2 ${BAND_COLOUR[b.key]} ${
                          on ? "ring-2 ring-inset ring-foreground" : ""
                        }`}
                        style={{ flex: n }}
                        onClick={() => setPicked(on ? null : { kind, band: b.key })}
                      >
                        {n}
                      </button>
                    );
                  })
                )}
              </div>
              <span className="text-right text-muted-foreground">{total} open</span>
            </div>
          );
        })}
      </div>
      {picked ? (
        <div className="space-y-1" data-part="age-list">
          <p className="text-sm font-semibold">
            {TILE_WORDS[picked.kind].name},{" "}
            {AGE_BANDS.find((b) => b.key === picked.band)!.label.toLowerCase()}
          </p>
          <ul className="divide-y rounded-md border text-sm">
            {list.map((o) => (
              <li key={o.id} className="flex justify-between gap-3 px-3 py-2">
                <Go href={o.url} className="min-w-0 truncate underline-offset-2 hover:underline">
                  {o.label}
                </Go>
                <span className="shrink-0 text-muted-foreground">{daysText(o.ageDays)} old</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Tap a colour to see those items.</p>
      )}
    </section>
  );
}

function ByPerson(props: { kinds: Record<TimingKind, KindTiming>; bids: BidOverdue }) {
  const [kind, setKind] = useState<TimingKind>("ticket");
  const k = props.kinds[kind];
  const w = PERSON_WORDS[kind];
  const bids = kind === "bid";
  return (
    <details className="rounded-xl border bg-card" data-part="by-person">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 py-3 text-base font-semibold">
        By person
        <span className="text-sm font-normal text-muted-foreground">Show</span>
      </summary>
      <div className="space-y-3 border-t p-4">
        <div
          className="inline-flex rounded-md border p-0.5"
          role="group"
          aria-label="By person for"
        >
          {KINDS.map((x) => (
            <Button
              key={x}
              size="sm"
              variant={x === kind ? "default" : "ghost"}
              aria-pressed={x === kind}
              onClick={() => setKind(x)}
            >
              {TILE_WORDS[x].name}
            </Button>
          ))}
        </div>
        {bids ? (
          props.bids.people.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm" data-table="bid-people">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="border-b px-2 py-2 font-medium">Started by</th>
                    <th className="border-b px-2 py-2 font-medium">Bids due</th>
                    <th className="border-b px-2 py-2 font-medium">Went overdue</th>
                    <th className="border-b px-2 py-2 font-medium">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {props.bids.people.map((p) => (
                    <tr key={p.id} className="border-b last:border-0">
                      <td className="px-2 py-2">{p.name}</td>
                      <td className="px-2 py-2 tabular-nums">{p.due}</td>
                      <td className="px-2 py-2 tabular-nums">{p.late}</td>
                      <td className="px-2 py-2 font-semibold">{shareText(p.late, p.due)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No bid was due in this period.</p>
          )
        ) : k.people.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm" data-table="people">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="border-b px-2 py-2 font-medium">{w.who}</th>
                  <th className="border-b px-2 py-2 font-medium">{w.closed}</th>
                  <th className="border-b px-2 py-2 font-medium">{w.typical}</th>
                  <th className="border-b px-2 py-2 font-medium">Open now</th>
                  <th className="border-b px-2 py-2 font-medium">Over a month old</th>
                </tr>
              </thead>
              <tbody>
                {k.people.map((p) => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="px-2 py-2">{p.name}</td>
                    <td className="px-2 py-2 tabular-nums">{p.closed}</td>
                    <td className="px-2 py-2 font-semibold">{daysText(p.typical)}</td>
                    <td className="px-2 py-2 tabular-nums">{p.open}</td>
                    <td className="px-2 py-2 tabular-nums">{p.older}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nobody to show yet.</p>
        )}
      </div>
    </details>
  );
}

export function OwnerTiming() {
  const { session, profile } = useAuth();
  const fn = useServerFn(getOwnerTiming);
  const [period, setPeriod] = useState<TimingPeriod>(90);
  const [openKind, setOpenKind] = useState<TimingKind | null>(null);
  const q = useQuery({
    queryKey: ["owner-timing", period],
    queryFn: () => fn({ data: { period } }),
    enabled: !!session && visibleToOwner(profile),
    refetchOnWindowFocus: true,
  });
  return (
    <div className="space-y-5" data-tab="timing">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          How long tickets and opportunities take from made to closed, how many bids went past their
          due day, and what is waiting now.
        </p>
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Period">
          {TIMING_PERIODS.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={p === period ? "default" : "ghost"}
              aria-pressed={p === period}
              onClick={() => setPeriod(p)}
            >
              {PERIOD_LABELS[p]}
            </Button>
          ))}
        </div>
      </div>
      {q.error ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          Could not load the timing: {errText(q.error)}
        </p>
      ) : !q.data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {KINDS.map((kind) =>
              kind === "bid" ? (
                <BidTile
                  key={kind}
                  o={q.data.bidsOverdue}
                  open={openKind === kind}
                  onTap={() => setOpenKind(openKind === kind ? null : kind)}
                />
              ) : (
                <Tile
                  key={kind}
                  k={q.data.kinds[kind]}
                  open={openKind === kind}
                  onTap={() => setOpenKind(openKind === kind ? null : kind)}
                />
              ),
            )}
          </div>
          {openKind === "bid" ? (
            <LateBids o={q.data.bidsOverdue} />
          ) : (
            openKind && <Steps k={q.data.kinds[openKind]} />
          )}
          <OpenByAge kinds={q.data.kinds} />
          <ByPerson kinds={q.data.kinds} bids={q.data.bidsOverdue} />
        </>
      )}
    </div>
  );
}
