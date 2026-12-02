/**
 * The offer to mark a project's other bids Unused, for a screen (owner, Dec 2, 2026: "go on 5
 * but show the bids that will be marked unused."). Every screen where a bid can become Won uses
 * this one hook: the Project Bids list, the estimator, Work Overview, the Trade Bids list and
 * the trade bid screen.
 *
 * A screen calls `offer(bidId)` once its bid is saved as Won, and draws `dialog` once anywhere
 * on the page. The server is asked for the project's other bids (bid-siblings.functions.ts
 * listBidSiblings). None: nothing is shown, as before. Some: the one popup lists them
 * (components/bid-siblings-dialog.tsx), every tick on to start. Nothing is changed until its
 * button is pressed. What the server marked and what it refused are both said, each in its own
 * toast. The rule and every word are lib/bid-siblings.ts.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  markedToasts,
  SIBLINGS_NOT_READ,
  type SiblingsAsk,
  type SiblingsMarked,
} from "@/lib/bid-siblings";
import { listBidSiblings, markBidSiblingsUnused } from "@/lib/bid-siblings.functions";
import { refreshOpportunity, sayOpportunityKept } from "@/lib/opportunity-move-toast";
import { BidSiblingsDialog } from "@/components/bid-siblings-dialog";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * `offer(bidId)` after the bid became Won, and `dialog` to draw. `onDone` is told what the
 * server did, for a screen that keeps something of its own to refresh (the estimator's "From
 * opportunity" line).
 */
export function useMarkOthersUnused(opts?: { onDone?: (done: SiblingsMarked) => void }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listBidSiblings);
  const markFn = useServerFn(markBidSiblingsUnused);
  const [ask, setAsk] = useState<SiblingsAsk | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const offer = (wonBidId: string) => {
    listFn({ data: { id: wonBidId } })
      .then((found) => {
        if (!found.siblings.length) return;
        setTicked(new Set(found.siblings.map((s) => s.id)));
        setAsk(found);
      })
      // The bid is Won either way; that the others could not be looked up is said, not hidden.
      .catch((e: unknown) => toast.error(`${SIBLINGS_NOT_READ} ${errText(e)}`));
  };

  const mark = async () => {
    if (!ask || busy || ticked.size === 0) return;
    setBusy(true);
    try {
      const done = await markFn({ data: { id: ask.won.id, ids: [...ticked] } });
      const said = markedToasts(done);
      for (const line of said.ok) toast.success(line);
      for (const line of said.errors) toast.error(line, { duration: 15_000 });
      sayOpportunityKept(done);
      // Every list that shows a bid's status, and each marked bid's own cached row.
      for (const key of ["bids", "trade-bids", "my-work", "work-chain"])
        void qc.invalidateQueries({ queryKey: [key] });
      for (const b of done.marked) {
        void qc.invalidateQueries({ queryKey: ["bid", b.id] });
        void qc.invalidateQueries({ queryKey: ["trade-bid", b.id] });
      }
      if (done.followed) refreshOpportunity(qc, done.followed.id);
      opts?.onDone?.(done);
      setAsk(null);
    } catch (e) {
      // Nothing was marked (the bid is no longer Won, or the server could not be reached). The
      // popup stays, so the person can try again or leave.
      toast.error(errText(e), { duration: 15_000 });
    } finally {
      setBusy(false);
    }
  };

  const dialog = (
    <BidSiblingsDialog
      ask={ask}
      ticked={ticked}
      busy={busy}
      onTick={(id, on) =>
        setTicked((prev) => {
          const next = new Set(prev);
          if (on) next.add(id);
          else next.delete(id);
          return next;
        })
      }
      onMark={() => void mark()}
      onLeave={() => setAsk(null)}
    />
  );
  return { offer, dialog };
}
