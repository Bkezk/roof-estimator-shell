/**
 * "Are you sure?" before the same ticket is made twice (owner, Dec 1, 2026: "if someone makes
 * the same ticket for the same property within 24 hours we need a popup that says are you sure
 * so we dont duplicate tickets unintentionally.").
 *
 * One popup for every path where a person makes a ticket (the ticket form, and the repair
 * ticket from an inspection). The server found a ticket of the same type made for the same
 * property in the last 24 hours and made nothing: this says what it found, in one sentence, and
 * offers three things. Open the ticket already there, make the new one anyway, or cancel. The
 * rule and every word are lib/ticket-duplicate.ts.
 */
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";

import { isFieldOnly } from "@/lib/access";
import { useAuth } from "@/lib/auth-store";
import {
  DUPLICATE_CANCEL,
  DUPLICATE_MAKE,
  DUPLICATE_TITLE,
  duplicateOpenLabel,
  duplicateOpenSearch,
  duplicateSentence,
  type TicketDuplicateAsk,
} from "@/lib/ticket-duplicate";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";

export function TicketDuplicateDialog({
  ask,
  busy,
  onMake,
  onCancel,
}: {
  /** The server's question; null while there is none (the popup is closed). */
  ask: TicketDuplicateAsk | null;
  /** "Make it anyway" was pressed and the request is on its way. */
  busy: boolean;
  /** Send the same request again, with the person's yes. */
  onMake: () => void;
  /** Close the popup. Nothing was made. */
  onCancel: () => void;
}) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  // The words stay while the popup closes, so it does not empty before it is gone.
  const [shown, setShown] = useState<TicketDuplicateAsk | null>(ask);
  if (ask && ask !== shown) setShown(ask);
  const newest = shown?.tickets[0];
  return (
    <AlertDialog
      open={!!ask}
      onOpenChange={(o) => {
        if (!o && !busy) onCancel();
      }}
    >
      <AlertDialogContent data-dialog="ticket-duplicate">
        <AlertDialogHeader>
          <AlertDialogTitle>{DUPLICATE_TITLE}</AlertDialogTitle>
          <AlertDialogDescription className="text-foreground" data-line="ticket-duplicate">
            {shown ? duplicateSentence(shown, new Date()) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} data-action="duplicate-cancel">
            {DUPLICATE_CANCEL}
          </AlertDialogCancel>
          {/* The ticket already there is the lit button, so the easy press is the safe one: making
              a second ticket is the plain one (the main session, Dec 1, after seeing it on a
              phone, where the last button is on top). */}
          <AlertDialogAction
            className={buttonVariants({ variant: "outline" })}
            disabled={busy}
            data-action="duplicate-make"
            onClick={(e) => {
              // The popup stays until the server has answered: it closes when the ticket is made.
              e.preventDefault();
              onMake();
            }}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {DUPLICATE_MAKE}
          </AlertDialogAction>
          {newest && (
            <Button
              type="button"
              disabled={busy}
              data-action="duplicate-open"
              onClick={() => {
                onCancel();
                void navigate({
                  to: "/service",
                  search: duplicateOpenSearch(isFieldOnly(profile), newest.id),
                });
              }}
            >
              {duplicateOpenLabel(newest.number)}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
