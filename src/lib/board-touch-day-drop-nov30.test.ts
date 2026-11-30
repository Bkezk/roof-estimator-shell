/**
 * The phone Tech Board: drag an unassigned ticket onto a day, then pick the technician (owner,
 * Nov 30, 2026: "also for the tech board for mobile, can we have the setup we have now but you
 * drag the unassigned ticket to the day and when you drop it on the day the techs pop up and you
 * select the tech then. then you can drag it back off if you want or tap it to change like it is
 * now. also when a ticket is dragged to a day it should become due on that day. then if its
 * unassigned it reclaims it previously assigned due date.").
 *
 * Before: a held ticket brought up a block of every technician that covered the lower two
 * thirds of the screen, the days with it; the ticket was carried to a technician in that block.
 * A ticket nobody had, dropped on a day, only took the day and stayed in the tray. Now the days
 * stay on the screen while a ticket is held, and:
 *
 *   1. an unassigned ticket is dragged by touch onto a day (hold, then move; a swipe scrolls, a
 *      tap opens the ticket as before);
 *   2. on the drop the technicians pop up; a tap on one assigns it; Cancel changes nothing;
 *      nothing is written until a technician is tapped;
 *   3. a ticket on the board is dragged back off onto the Unassigned tray, and a tap still opens
 *      it to change it;
 *   4. a ticket on the board dropped on another day moves there and keeps its technician, with
 *      no pop-up (the desk's drag within a technician's row does the same);
 *   5. and 6. the date: lib/ticket-board-date-nov30.test.ts. Here: the words that say it.
 *
 *  rules   lib/board-phone.ts (dropOutcome, askPlan, askTitle, askWords, moveWords, moveSummary)
 *          lib/hold-drag.ts (hold against scroll: unchanged, pinned here)
 *  screen  components/service/board-phone.tsx (WhoGets), components/service/board-page.tsx
 *
 * On the code before, every test here fails except the ones marked "as before".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ASK_HELP,
  PHONE_BOARD_HINT,
  RAIL_KEY,
  askPlan,
  askTitle,
  askWords,
  dayKey,
  dropOutcome,
  moveSummary,
  moveWords,
  parseDropKey,
  planDrop,
} from "@/lib/board-phone";
import { HOLD_MS, SLOP_PX, carried, lift, move, press, release } from "@/lib/hold-drag";
import { assignedStage } from "@/lib/service-schedule";

const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");
const phoneSrc = read("src/components/service/board-phone.tsx");
const phone = flat(phoneSrc);
const page = flat(read("src/components/service/board-page.tsx"));

const GARRY = "11111111-1111-4111-8111-111111111111";
const TYLER = "22222222-2222-4222-8222-222222222222";
const DUE = "2026-12-01"; // Tuesday
const THU = "2026-12-03";
const FRI = "2026-12-04";
const inTray = { stage: "open", technician_id: null, scheduled_date: DUE };
const onGarry = { stage: "scheduled", technician_id: GARRY, scheduled_date: THU };
const on = (key: string) => parseDropKey(key);

describe("1 and 2. an unassigned ticket dropped on a day asks who gets it", () => {
  it("the drop writes nothing: it asks, for that day", () => {
    expect(dropOutcome(inTray, on(dayKey(THU)))).toEqual({ kind: "ask", ymd: THU });
  });
  it("on the day it is already due too: it still has nobody", () => {
    // Before: a drop that changed nothing did nothing, so this drop was a put-back.
    expect(planDrop(inTray, on(dayKey(DUE)))).toBeNull();
    expect(dropOutcome(inTray, on(dayKey(DUE)))).toEqual({ kind: "ask", ymd: DUE });
  });
  it("a ticket with no date yet asks as well", () => {
    expect(
      dropOutcome({ stage: "open", technician_id: null, scheduled_date: null }, on(dayKey(FRI))),
    ).toEqual({ kind: "ask", ymd: FRI });
  });
  it("a tap on a technician is the one write: that technician, the day dropped on", () => {
    const plan = askPlan(inTray, THU, TYLER);
    expect(plan).toEqual({ technician_id: TYLER, scheduled_date: THU });
    // The server's own stage rule takes it: Scheduled.
    expect(assignedStage("open", plan!.technician_id, plan!.scheduled_date)).toBe("scheduled");
    // On the day it was due: still a write (it gets a technician).
    expect(askPlan(inTray, DUE, TYLER)).toEqual({ technician_id: TYLER, scheduled_date: DUE });
  });
  it("back on the tray it came from, or over nothing: nothing happens", () => {
    expect(dropOutcome(inTray, on(RAIL_KEY))).toBeNull();
    expect(dropOutcome(inTray, null)).toBeNull();
    expect(dropOutcome(inTray, on(""))).toBeNull();
  });
  it("a ticket that is Done or later neither moves nor asks", () => {
    expect(
      dropOutcome({ stage: "done", technician_id: null, scheduled_date: DUE }, on(dayKey(THU))),
    ).toBeNull();
  });
  it("the pop-up's title says the ticket and the day", () => {
    expect(askTitle(6090, "2026-12-04")).toBe("Who gets #6090 on Friday, Dec 4?");
    expect(askTitle(6071, "2026-11-30")).toBe("Who gets #6071 on Monday, Nov 30?");
  });
  it("the held ticket says what letting go on a day will do", () => {
    expect(askWords(THU)).toEqual({ main: "Put on Thu, Dec 3", sub: "Then pick the technician" });
  });
});

describe("3 and 4. a ticket that is on the board", () => {
  it("3. dropped on the Unassigned tray it is taken off, one write, as before", () => {
    expect(dropOutcome(onGarry, on(RAIL_KEY))).toEqual({
      kind: "move",
      plan: { technician_id: null, scheduled_date: THU },
    });
  });
  it("4. dropped on another day it moves there and keeps its technician: no pop-up", () => {
    expect(dropOutcome(onGarry, on(dayKey(FRI)))).toEqual({
      kind: "move",
      plan: { technician_id: GARRY, scheduled_date: FRI },
    });
  });
  it("dropped on its own day nothing happens", () => {
    expect(dropOutcome(onGarry, on(dayKey(THU)))).toBeNull();
  });
  it("a ticket that has a technician but no day yet takes the day and keeps the technician", () => {
    expect(
      dropOutcome({ stage: "open", technician_id: GARRY, scheduled_date: null }, on(dayKey(FRI))),
    ).toEqual({ kind: "move", plan: { technician_id: GARRY, scheduled_date: FRI } });
  });
  it("a week earlier or later is as before", () => {
    expect(dropOutcome(onGarry, on("next-week"))).toEqual({
      kind: "move",
      plan: { technician_id: GARRY, scheduled_date: "2026-12-10" },
    });
    expect(dropOutcome(inTray, on("next-week"))).toBeNull();
  });
});

describe("5 and 6. the words say where the date goes", () => {
  const kept = { ...onGarry, date_before_board: DUE };
  it("taken off, with a date kept from before it was put on the board: it says the date it goes back to", () => {
    expect(
      moveWords(kept, { technician_id: null, scheduled_date: THU }, null, "Garry Peters"),
    ).toEqual({ main: "Take it off Garry Peters", sub: "Unassigned, back to Tue, Dec 1" });
    expect(moveSummary(6090, null, { technician_id: null, scheduled_date: THU }, DUE)).toBe(
      "Ticket #6090 is unassigned, back to Tue, Dec 1.",
    );
  });
  it("taken off with nothing kept: the day stays, in the words as before", () => {
    expect(
      moveWords(onGarry, { technician_id: null, scheduled_date: THU }, null, "Garry Peters"),
    ).toEqual({ main: "Take it off Garry Peters", sub: "Unassigned, still Thu, Dec 3" });
    expect(moveSummary(6090, null, { technician_id: null, scheduled_date: THU })).toBe(
      "Ticket #6090 is unassigned, still set for Thu, Dec 3.",
    );
    expect(moveSummary(6090, null, { technician_id: null, scheduled_date: THU }, null)).toBe(
      "Ticket #6090 is unassigned, still set for Thu, Dec 3.",
    );
  });
  it("taken off and given another day in the same step: that day, in the words as before", () => {
    expect(
      moveWords(kept, { technician_id: null, scheduled_date: FRI }, null, "Garry Peters"),
    ).toEqual({ main: "Take it off Garry Peters", sub: "Unassigned, moves to Fri, Dec 4" });
  });
  it("a move on the board says nothing about the kept date", () => {
    expect(
      moveWords(
        kept,
        { technician_id: GARRY, scheduled_date: FRI },
        "Garry Peters",
        "Garry Peters",
      ),
    ).toEqual({ main: "Move to Fri, Dec 4", sub: "Stays with Garry Peters" });
    expect(moveSummary(6090, "Garry Peters", { technician_id: GARRY, scheduled_date: FRI })).toBe(
      "Ticket #6090: Garry Peters, Fri, Dec 4.",
    );
  });
  it("given out from the pop-up: the line once it is saved, as before", () => {
    expect(moveSummary(6090, "Tyler Mitchell", askPlan(inTray, THU, TYLER)!)).toBe(
      "Ticket #6090: Tyler Mitchell, Thu, Dec 3.",
    );
  });
  it("the board draws the date given back at once, and says it once the save is done", () => {
    // (Nov 30, 2026, later, the audit's fault 10: these three read "scheduled_date:
    // dateGivenBack(j, a) ?? a.scheduled_date,", "say: moveSummary(job.number, name, plan,
    // dateGivenBack(job, plan))," and an import of dateGivenBack alone. A ticket that had no
    // date when it was put on now goes back to none, drawn and said the same way:
    // ticket-no-date-fix-nov30.test.ts.)
    expect(page).toContain(
      "scheduled_date: noDateGivenBack(j, a) ? null : (dateGivenBack(j, a) ?? a.scheduled_date),",
    );
    expect(page).toContain(
      "say: moveSummary( job.number, name, plan, dateGivenBack(job, plan), noDateGivenBack(job, plan), ),",
    );
    expect(page).toContain(
      'import { dateGivenBack, noDateGivenBack } from "@/lib/ticket-board-date";',
    );
  });
});

describe("hold against scroll against tap: as before, pinned", () => {
  it("a third of a second, a thumb's wobble", () => {
    expect(HOLD_MS).toBe(320);
    expect(SLOP_PX).toBe(10);
  });
  it("a finger that moves before the hold time is a scroll: nothing lifts, the page is not blocked", () => {
    const r = move(press(100, 500), 100, 500 - SLOP_PX - 1);
    expect(r).toMatchObject({ cancel: true, prevent: false });
    // The hold time passing afterwards lifts nothing.
    expect(lift(r.state).phase).toBe("idle");
  });
  it("a finger that stays inside the wobble and holds lifts the ticket; the page then stops scrolling", () => {
    const still = move(press(100, 500), 104, 506);
    expect(still).toMatchObject({ cancel: false, prevent: false });
    const held = lift(still.state);
    expect(held.phase).toBe("dragging");
    expect(move(held, 120, 300)).toMatchObject({ cancel: false, prevent: true });
    expect(release(held)).toEqual({ drop: true, tap: false });
  });
  it("a finger that lifts before the hold time is a tap", () => {
    expect(release(press(100, 500))).toEqual({ drop: false, tap: true });
  });
  it("a ticket let go where it lifted is put back: no pop-up opens under a still finger", () => {
    expect(carried(100, 500, 103, 504)).toBe(false);
    expect(carried(100, 500, 100, 380)).toBe(true);
  });
});

describe("the screen", () => {
  it("1. the days are the targets, and no block of technicians comes up under a held ticket", () => {
    expect(phone).toContain("data-drop={p.dispatch ? dayKey(d) : undefined}");
    expect(phone).not.toContain("data-board-dock");
    expect(phone).not.toContain("showDock");
    // A copy of the ticket follows the finger and says what letting go will do.
    expect(phone).toContain("data-board-ghost");
    expect(phone).toContain(
      "const dropOut = dragged ? dropOutcome(dragged, parseDropKey(p.over)) : null;",
    );
    expect(phone).toContain('dropOut?.kind === "ask" ? askWords(dropOut.ymd)');
    // The day under the finger lights.
    expect(phone).toMatch(/p\.over === key \? overClass/);
  });
  it("2. the drop asks: it only opens the pop-up, and the move waits for a tap", () => {
    expect(phone).toContain(
      'if (job && out?.kind === "ask") setAsk({ id, ymd: out.ymd }); else if (job && out?.kind === "move") p.onMove(job, out.plan);',
    );
    // In the drop handler nothing but that one line can write.
    const drop = phone.slice(
      phone.indexOf("onDrop: (id, key) => {"),
      phone.indexOf("onEnd: () => {"),
    );
    expect(drop.match(/p\.onMove\(/g)).toHaveLength(1);
  });
  it("2. the pop-up: the title, every technician a big button in the board's order, how busy that day is", () => {
    const who = phone.slice(
      phone.indexOf("function WhoGets("),
      phone.indexOf("function TicketPeek("),
    );
    expect(who).toContain("{askTitle(j.number, props.ymd)}");
    expect(who).toContain("{props.techRows.map((t) => (");
    expect(who).toContain("data-ask-tech={t.id}");
    expect(who).toContain("onClick={() => props.onPick(t.id)}");
    expect(who).toContain("min-h-[56px]");
    expect(who).toContain("{dockNote(props.countOn(t.id, props.ymd), false)}");
    // The board's own list, in its own order (board-page.tsx sorts the technicians by name).
    expect(phone).toContain("techRows={p.techRows}");
    expect(page).toContain(".sort((a, b) => a.name.localeCompare(b.name));");
    // A screen reader hears what a tap and Cancel do.
    expect(who).toContain('<SheetDescription className="sr-only">{ASK_HELP}</SheetDescription>');
    expect(ASK_HELP).toBe("Tap a technician to give them the ticket. Cancel leaves it unassigned.");
  });
  it("2. a tap on a technician is the board's own single write, then the pop-up closes", () => {
    expect(phone).toContain(
      "onPick={(techId) => { const plan = askPlan(asking.job, asking.ymd, techId); setAsk(null); if (plan) p.onMove(asking.job, plan); }}",
    );
    expect(phone).not.toMatch(/import[^;]*assignServiceJob/);
    expect(phone).not.toContain("useMutation");
  });
  it("2. Cancel, the X and a tap outside only close it: the ticket stays unassigned and unchanged", () => {
    const who = phone.slice(
      phone.indexOf("function WhoGets("),
      phone.indexOf("function TicketPeek("),
    );
    expect(who).toMatch(/data-ask="cancel" onClick=\{props\.onClose\} > Cancel <\/Button>/);
    expect(who).toContain("<Sheet open onOpenChange={(open) => !open && props.onClose()}>");
    expect(phone).toContain("onClose={() => setAsk(null)}");
    // Nothing in the pop-up writes but the technician's button.
    expect(who.match(/props\.onPick\(/g)).toHaveLength(1);
    expect(who).not.toContain("onMove");
  });
  it("2. it is only up for a ticket that is still nobody's, for a person who may move tickets", () => {
    expect(phone).toContain(
      "ask && askJob && p.dispatch && movableOnBoard(askJob) && !askJob.technician_id",
    );
    // Given out by somebody else meanwhile: the pop-up goes away and nothing is written.
    expect(phone).toContain("const askGone = !!ask && !asking;");
    expect(phone).toContain("if (askGone) setAsk(null);");
  });
  it("3. the tray is still the target that takes a ticket off, and says so only to a ticket that has a technician", () => {
    expect(phone).toContain("data-drop={p.dispatch ? RAIL_KEY : undefined}");
    expect(phone).toContain('{dragging && dragged?.technician_id ? "Drop here to unassign"');
  });
  it("3. a tap still opens the ticket to change it, as before", () => {
    expect(phone).toContain("onClick={() => props.onOpen(j.id)}");
    expect(phone).toContain("onOpen={setPeekId}");
    expect(phone).toContain('data-peek="move"');
    expect(phone).toContain('data-peek="save-move"');
    expect(phone).toContain('{[...techOptions, { id: "", name: "Nobody" }].map((t) => {');
  });
  it("the line under the heading says the new way, in two plain sentences", () => {
    expect(PHONE_BOARD_HINT).toBe(
      "Hold an unassigned ticket, drag it onto a day and pick the technician. Tap a ticket to change it, or drag it back to Unassigned.",
    );
  });
  it("the desk board is as it was: its own drag, its own targets, no pop-up", () => {
    expect(page).toContain("onDrop={(e) => props.dropOn(e, r.id, d)}");
    expect(page).toContain("onDrop={(e) => dropOn(e, null, null)}");
    expect(page).toContain("scheduled_date: ymd ?? job.scheduled_date,");
    expect(page).not.toContain("WhoGets");
    expect(page).not.toContain("askTitle");
  });
});
