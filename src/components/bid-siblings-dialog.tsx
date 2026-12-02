/**
 * The popup that offers a project's other bids as Unused (owner, Dec 2, 2026: "go on 5 but show
 * the bids that will be marked unused."). ONE popup for every screen where a bid can become
 * Won; a screen gets it through the hook in components/bid-siblings-offer.tsx.
 *
 * It lists the bids, each with a tick, its name, its status, its total as the Bids list shows a
 * total, and the few words of why it is on the list. The button counts the ticks and is off at
 * none; the other button only closes. The rule and every word are lib/bid-siblings.ts.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";

import {
  followForTicks,
  siblingTotal,
  siblingWhy,
  UNUSED_OFFER_LEAVE,
  UNUSED_OFFER_TITLE,
  unusedOfferButton,
  unusedOfferLine,
  type SiblingsAsk,
} from "@/lib/bid-siblings";
import { asBidStatus, STATUS_BADGE_CLASSES, STATUS_LABELS } from "@/lib/bid-status";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function BidSiblingsDialog({
  ask,
  ticked,
  busy,
  onTick,
  onMark,
  onLeave,
}: {
  /** What the server found; null while there is nothing to ask (the popup is closed). */
  ask: SiblingsAsk | null;
  ticked: ReadonlySet<string>;
  /** The button was pressed and the request is on its way. */
  busy: boolean;
  onTick: (id: string, on: boolean) => void;
  onMark: () => void;
  /** Close the popup. Nothing was changed. */
  onLeave: () => void;
}) {
  // The words stay while the popup closes, so it does not empty before it is gone.
  const [shown, setShown] = useState<SiblingsAsk | null>(ask);
  if (ask && ask !== shown) setShown(ask);
  const n = shown ? shown.siblings.filter((s) => ticked.has(s.id)).length : 0;
  const follows = shown ? followForTicks(shown, ticked) : null;
  return (
    <Dialog
      open={!!ask}
      onOpenChange={(o) => {
        if (!o && !busy) onLeave();
      }}
    >
      <DialogContent className="sm:max-w-md" data-dialog="bid-siblings">
        <DialogHeader>
          <DialogTitle>{UNUSED_OFFER_TITLE}</DialogTitle>
          <DialogDescription>{shown ? unusedOfferLine(shown.won.name) : ""}</DialogDescription>
        </DialogHeader>
        <ul
          className="max-h-[50vh] min-w-0 divide-y overflow-y-auto rounded-md border"
          data-list="bid-siblings"
        >
          {(shown?.siblings ?? []).map((s) => {
            const st = asBidStatus(s.status);
            return (
              <li key={s.id} data-sibling={s.id}>
                <label className="flex cursor-pointer items-start gap-3 p-3">
                  <Checkbox
                    className="mt-0.5"
                    checked={ticked.has(s.id)}
                    disabled={busy}
                    onCheckedChange={(v) => onTick(s.id, v === true)}
                    aria-label={`Mark ${s.name} Unused`}
                    data-sibling-tick
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block break-words text-sm font-medium" data-sibling-name>
                      {s.name}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-medium",
                          STATUS_BADGE_CLASSES[st],
                        )}
                        data-sibling-status
                      >
                        {STATUS_LABELS[st]}
                      </span>
                      <span className="tabular-nums text-foreground" data-sibling-total>
                        {siblingTotal(s.grand_total)}
                      </span>
                      <span data-sibling-why>{siblingWhy(s.reasons)}</span>
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {follows && (
          <p className="text-sm" data-line="opportunity-follows">
            {follows}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onLeave}
            data-action="siblings-leave"
          >
            {UNUSED_OFFER_LEAVE}
          </Button>
          <Button
            type="button"
            disabled={busy || n === 0}
            onClick={onMark}
            data-action="siblings-mark"
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {unusedOfferButton(n)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
