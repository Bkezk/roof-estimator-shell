/**
 * Typing a text object's words on the takeoff (owner, Dec 3, 2026: "build the text too", and
 * "Everything needs to be optimized to work on an iPad and phone as well"). Two ways, as the
 * ticket's Aerial does it:
 *
 *  - With a mouse (`TextInlineInput`): a box right on the plan where the words go, in their
 *    colour and weight. Enter or a click elsewhere keeps the words, Esc drops them.
 *  - On a touch screen (`TextEntrySheet`): a sheet pinned to the bottom of the screen, lifted
 *    onto the on-screen keyboard (src/lib/keyboard-inset.ts) so the box is never under the keys,
 *    with thumb-sized (44 px) buttons. The words show on the plan as they are typed; a tap on the
 *    plan moves a new text there. Nothing is kept until Add (or Save) is pressed.
 *
 * What finishing does (make, change, remove an emptied one, or nothing) is
 * src/lib/takeoff/text.ts `textFinish`; the viewer (./viewer.tsx) holds the words being typed.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";

import { sheetStyleFor } from "@/lib/keyboard-inset";
import { TEXT_MAX, inlineWidthCh } from "@/lib/takeoff/text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * The words typed right on the plan (a mouse). `left` / `top` are the anchor in the page box's
 * screen px (the left middle of the words). Enter or leaving the box keeps the words; Esc drops
 * them.
 */
export function TextInlineInput(props: {
  left: number;
  top: number;
  fontPx: number;
  color: string;
  value: string;
  isNew: boolean;
  onChange: (value: string) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div
      className="absolute z-10 -translate-y-1/2 select-text"
      style={{ left: props.left, top: props.top }}
      data-text-entry="inline"
    >
      <input
        ref={ref}
        aria-label={props.isNew ? "New text" : "Change the words"}
        placeholder="Type here"
        maxLength={TEXT_MAX}
        value={props.value}
        autoComplete="off"
        spellCheck
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={(e) => {
          // The drawing's keys (tool letters, Delete, Esc) never see what is typed here.
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            props.onDone();
          } else if (e.key === "Escape") {
            e.preventDefault();
            props.onCancel();
          }
        }}
        onBlur={() => props.onDone()}
        className="rounded border border-dashed border-white/80 bg-black/40 px-1 font-bold outline-none placeholder:text-white/60"
        style={{
          color: props.color,
          fontSize: props.fontPx,
          lineHeight: 1.2,
          textShadow: "0 0 3px #000, 0 0 3px #000",
          width: `${inlineWidthCh(props.value)}ch`,
        }}
      />
    </div>
  );
}

/**
 * The words typed in a sheet at the bottom of a touch screen, lifted onto the keyboard
 * (`keyboard` from hooks/use-keyboard-inset.ts). Add / Save keeps the words, Cancel drops them;
 * an existing text emptied and saved is removed (the viewer says so).
 */
export function TextEntrySheet(props: {
  value: string;
  isNew: boolean;
  keyboard: { bottom: number; visible: number };
  inputRef: RefObject<HTMLInputElement | null>;
  sheetRef?: RefObject<HTMLDivElement | null>;
  onChange: (value: string) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const ok = props.value.trim().length > 0;
  const { inputRef } = props;
  useLayoutEffect(() => {
    // Inside the tap that opened it, so a phone brings its keyboard up at once.
    inputRef.current?.focus();
  }, [inputRef]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={props.sheetRef}
      role="dialog"
      aria-label={props.isNew ? "New text" : "Change the words"}
      data-text-entry="sheet"
      className="fixed inset-x-0 bottom-0 z-50 max-h-[70vh] overflow-y-auto rounded-t-xl border-t bg-background px-3 pt-3 shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      style={sheetStyleFor(props.keyboard)}
    >
      <p className="text-base font-semibold">{props.isNew ? "New text" : "Change the words"}</p>
      <p className="text-xs text-muted-foreground">
        {props.isNew
          ? "Goes where you tapped. Tap the plan to move it."
          : "Clear the words and save to remove this text."}
      </p>
      <form
        className="space-y-2 pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok || !props.isNew) props.onDone();
        }}
      >
        <div className="flex gap-2">
          <Input
            ref={inputRef}
            aria-label="Words"
            className="h-[44px] text-base"
            maxLength={TEXT_MAX}
            value={props.value}
            placeholder="e.g. HVAC"
            autoComplete="off"
            enterKeyHint="done"
            onChange={(e) => props.onChange(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                props.onCancel();
              }
            }}
          />
          <Button
            type="submit"
            className="h-[44px] min-w-[44px] shrink-0 px-5"
            disabled={props.isNew && !ok}
            data-action="done"
          >
            <Check className="mr-1 h-4 w-4" />
            {props.isNew ? "Add" : "Save"}
          </Button>
        </div>
        <Button
          type="button"
          variant="ghost"
          className="h-[44px] w-full"
          onClick={props.onCancel}
          data-action="cancel"
        >
          <X className="mr-1 h-4 w-4" /> Cancel
        </Button>
      </form>
    </div>,
    document.body,
  );
}
