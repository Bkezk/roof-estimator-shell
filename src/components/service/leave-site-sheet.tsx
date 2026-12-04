/**
 * The sheet Leave site opens (owner, Dec 4, 2026: "go on 2"; src/lib/coming-back.ts): "Not
 * finished, I'm coming back" with the next two working days and Pick a day, or "Just leaving for
 * now", which is Leave site as before. A bottom sheet with 44 px buttons, on a phone and a
 * computer alike. My tickets' clock banner and the ticket's own clock line both open it.
 */
import { useEffect, useState } from "react";
import { Loader2, LogOut } from "lucide-react";

import {
  COMING_BACK_MAX_DAYS,
  comingBackHint,
  comingBackPicks,
  comingBackProblem,
  LEAVE_COMING_BACK,
  LEAVE_JUST_LEAVING,
  LEAVE_TITLE,
} from "@/lib/coming-back";
import { officeDay, plusDays } from "@/lib/working-days";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export function LeaveSiteSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  number: number;
  busy: boolean;
  /** Leave: with the day he is coming back, or null for "Just leaving for now". */
  onConfirm: (backOn: string | null) => void;
}) {
  const today = officeDay(new Date());
  const picks = comingBackPicks(today);
  const [coming, setComing] = useState(true);
  const [day, setDay] = useState<string>(picks[0]!.day);
  const [typed, setTyped] = useState("");
  // Each opening starts on "coming back", the next working day.
  useEffect(() => {
    if (props.open) {
      setComing(true);
      setDay(comingBackPicks(officeDay(new Date()))[0]!.day);
      setTyped("");
    }
  }, [props.open]);
  const chosen = typed || day;
  const problem = coming ? comingBackProblem(chosen, today) : null;
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-xl" data-sheet="leave-site">
        <SheetHeader>
          <SheetTitle>{LEAVE_TITLE(props.number)}</SheetTitle>
          <SheetDescription>Your clock stops and the time is logged.</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 py-3" role="radiogroup" aria-label="Leaving">
          <div
            className={`space-y-3 rounded-lg border p-3 ${coming ? "border-2 border-primary" : ""}`}
          >
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base font-semibold">
              <input
                type="radio"
                name="leave-site"
                className="h-5 w-5"
                checked={coming}
                onChange={() => setComing(true)}
                data-choice="coming-back"
              />
              {LEAVE_COMING_BACK}
            </label>
            {coming && (
              <div className="space-y-2 pl-8">
                <div className="flex flex-wrap gap-2">
                  {picks.map((p) => (
                    <Button
                      key={p.day}
                      type="button"
                      className="h-11"
                      variant={!typed && day === p.day ? "default" : "outline"}
                      aria-pressed={!typed && day === p.day}
                      onClick={() => {
                        setDay(p.day);
                        setTyped("");
                      }}
                    >
                      {p.label}
                    </Button>
                  ))}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="leave-site-day" className="text-xs text-muted-foreground">
                    Or pick a day
                  </Label>
                  <Input
                    id="leave-site-day"
                    type="date"
                    className="h-11 w-48"
                    min={plusDays(today, 1)}
                    max={plusDays(today, COMING_BACK_MAX_DAYS)}
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground" data-line="coming-back-hint">
                  {problem ?? comingBackHint(chosen)}
                </p>
              </div>
            )}
          </div>
          <div className={`rounded-lg border p-3 ${!coming ? "border-2 border-primary" : ""}`}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
              <input
                type="radio"
                name="leave-site"
                className="h-5 w-5"
                checked={!coming}
                onChange={() => setComing(false)}
                data-choice="just-leaving"
              />
              {LEAVE_JUST_LEAVING}
            </label>
          </div>
        </div>
        <SheetFooter className="flex-row gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-12 flex-1"
            onClick={() => props.onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-12 flex-[2] font-semibold"
            disabled={props.busy || !!problem}
            data-action="leave-site"
            onClick={() => props.onConfirm(coming ? chosen : null)}
          >
            {props.busy ? (
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <LogOut className="mr-2 h-5 w-5" />
            )}
            Leave site
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
