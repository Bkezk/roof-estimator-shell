/**
 * The one line at the top of a ticket, back from a Roof Care plan's card payment page (owner,
 * Dec 2, 2026: "6. go"; the rule and the words are lib/roof-care-card-return.ts).
 *
 * It reads the marker in the address once, hands it back to be taken out (so a reload does not
 * say the line again), and then asks the server where the plan stands before it says anything
 * about a payment. Green only for a plan that has started. While the payment company has not
 * told the site yet it says so, asks again a few times, and turns green by itself.
 */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";

import {
  CARD_RETURN_WORDS,
  cardReturnLooks,
  cardReturnNextLook,
  cardReturnTone,
  cardReturnUnread,
  cardReturnView,
  type CardPlanState,
  type CardReturn,
} from "@/lib/roof-care-card-return";
import { planCardReturn } from "@/lib/roof-care-checkout.functions";

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : String(e));

const TONE = {
  green: "border-emerald-600/40 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  plain: "bg-muted/40 text-muted-foreground",
} as const;

export function CardReturnLine({
  jobId,
  card,
  plan,
  narrow,
  onRead,
}: {
  jobId: string;
  /** The marker as the address holds it; both absent once it has been taken out. */
  card: CardReturn | undefined;
  plan: string | undefined;
  /** In the workflow, whose column is narrow: the line keeps to it. */
  narrow: boolean;
  /** The marker has been read: the page takes it out of the address. */
  onRead: () => void;
}) {
  const qc = useQueryClient();
  const readFn = useServerFn(planCardReturn);
  // What the address said, kept here once: the address itself no longer says it afterwards.
  const [back, setBack] = useState<{ card: CardReturn; plan: string } | null>(null);
  const [state, setState] = useState<CardPlanState | null>(null);
  const [looksDone, setLooksDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!card || !plan) return;
    setBack({ card, plan });
    setState(null);
    setLooksDone(false);
    setProblem(null);
    onRead();
    // Only when the address brings a marker: `onRead` is the page's own and may be new each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, plan]);

  useEffect(() => {
    if (!back) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const look = () => {
      readFn({ data: { job_id: jobId, plan_id: back.plan } })
        .then((r) => {
          if (!live) return;
          setState(r.state);
          setProblem(null);
          if (r.state === "started") {
            // The plan on this ticket is read again, so its button and its card say in force.
            void qc.invalidateQueries({ queryKey: ["roof-care-plans"] });
            return;
          }
          if (!cardReturnLooks(back.card, r.state)) return;
          const next = cardReturnNextLook(n);
          n += 1;
          if (next.looksDone) setLooksDone(true);
          if (next.wait != null) timer = setTimeout(look, next.wait);
        })
        .catch((e) => {
          if (live) setProblem(errText(e));
        });
    };
    look();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [back, jobId, readFn, qc]);

  if (!back) return null;
  const width = narrow ? "mx-auto w-full max-w-[640px]" : "w-full";
  if (problem)
    return (
      <p
        role="alert"
        className={`${width} mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive`}
        data-card-return="unread"
      >
        {cardReturnUnread(problem)}
      </p>
    );
  const view = cardReturnView(back.card, state, looksDone);
  if (!view) return null;
  return (
    <p
      role="status"
      className={`${width} mb-3 flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${TONE[cardReturnTone(view)]}`}
      data-card-return={view}
    >
      {view === "confirming" && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
      {CARD_RETURN_WORDS[view]}
    </p>
  );
}
