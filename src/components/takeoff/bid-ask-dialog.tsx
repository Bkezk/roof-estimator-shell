/**
 * "Before the bid": the popup Create bid opens when the takeoff's Setup has not said the roof, or
 * a drain has no boot and ring (owner, Dec 3, 2026: "go with A and include the drains"). The rules
 * and words are src/lib/takeoff/bid-ask.ts; the roof questions are the Setup tab's own
 * (`RoofMembraneGroup`, `DeckTypeField`), the drain picks the Setup tab's drain defaults.
 */
import { useEffect, useState } from "react";
import { FilePlus2 } from "lucide-react";

import { BID_ASK_ROOF, BID_ASK_TITLE, bidAskProblem, drainsLine } from "@/lib/takeoff/bid-ask";
import type { TakeoffSetup } from "@/lib/takeoff/model";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { DrainFields } from "./drain-fields";
import { DeckTypeField, RoofMembraneGroup } from "./setup-tab";
import { withDrainPick, type DrainPicks } from "./shapes";

export function BidAskDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  setup: TakeoffSetup;
  /** How many drains have no boot and ring (0: the drains part is not shown). */
  drains: number;
  /** Create bid with these answers: the Setup as answered and the drains' picks. */
  onDone: (setup: TakeoffSetup, picks: DrainPicks) => void;
}) {
  const [draft, setDraft] = useState<TakeoffSetup>(props.setup);
  const [picks, setPicks] = useState<DrainPicks>(props.setup.drain ?? {});
  // Each opening starts from the takeoff's Setup as it is.
  useEffect(() => {
    if (props.open) {
      setDraft(props.setup);
      setPicks(props.setup.drain ?? {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);
  const problem = bidAskProblem(draft);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-dialog="bid-ask">
        <DialogHeader>
          <DialogTitle>{BID_ASK_TITLE}</DialogTitle>
          <DialogDescription>{BID_ASK_ROOF}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <RoofMembraneGroup setup={draft} onChange={setDraft} />
          <section className="space-y-2 rounded-md border p-3">
            <h3 className="text-sm font-semibold">Deck</h3>
            <div className="grid grid-cols-2 gap-2">
              <DeckTypeField setup={draft} onChange={setDraft} />
            </div>
          </section>
          {props.drains > 0 && (
            <section className="space-y-2 rounded-md border p-3" data-part="drains">
              <h3 className="text-sm font-semibold">Drains</h3>
              <p className="text-xs text-muted-foreground">{drainsLine(props.drains)}</p>
              <DrainFields
                idPrefix="bid-ask-drain"
                value={picks}
                onChange={(k, v) => setPicks(withDrainPick(picks, k, v))}
              />
            </section>
          )}
          {problem && (
            <p className="text-sm font-medium text-destructive" role="alert">
              {problem}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            className="h-11 sm:h-9"
            onClick={() => props.onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="h-11 sm:h-9"
            disabled={!!problem}
            data-action="bid-ask-done"
            onClick={() => {
              const setup: TakeoffSetup = { ...draft };
              if (Object.keys(picks).length) setup.drain = picks;
              props.onDone(setup, picks);
            }}
          >
            <FilePlus2 className="mr-1 h-4 w-4" /> Create bid
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
