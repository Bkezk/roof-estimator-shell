/**
 * The technician dock on the phone Tech Board (owner, Nov 19: "assigning service to the tech via
 * the tech board on mobile isnt great think of ways to improve it to drag and drop assigning
 * better").
 *
 * What was wrong: about three technicians fit on a phone between the day buttons and the tray.
 * A ticket bound for anyone further down had to be held at the edge of the list until the page
 * crept to them. So, while a ticket was held, every technician was a target in a block on the
 * tray's top edge, an inch or two from the finger.
 *
 * Nov 30, 2026: the block is gone, at the owner's word ("can we have the setup we have now but
 * you drag the unassigned ticket to the day and when you drop it on the day the techs pop up and
 * you select the tech then"). It covered the lower two thirds of the screen, the days with it,
 * and the days are where a held ticket now goes. The technicians pop up after the drop instead
 * (board-touch-day-drop-nov30.test.ts). What this file still holds: a technician's day is one
 * write (the pop-up's tap makes it), the note under a technician's name, the board's own write,
 * and the put-back rule. The tests of the block's size, its room and its place on the screen
 * were taken out with it, each named below where it stood.
 *
 *  rules   lib/board-phone.ts (planDrop, dockNote)
 *  screen  components/service/board-phone.tsx
 *  write   components/service/board-page.tsx movePhone: the board's own single write, unchanged
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SLOP_PX, carried } from "./hold-drag";
import * as rules from "./board-phone";
import { cellKey, dockNote, parseDropKey, planDrop } from "./board-phone";

const flat = (s: string) => s.replace(/\s+/g, " ");
const phone = flat(readFileSync("src/components/service/board-phone.tsx", "utf8"));
const page = flat(readFileSync("src/components/service/board-page.tsx", "utf8"));
const hook = flat(readFileSync("src/hooks/use-hold-drag.ts", "utf8"));

const TECH = "d6ae5586-a27e-4146-89cd-d8f5242e7828";
const OTHER = "42f66d51-de7e-4a22-a2c3-4fac91d40f54";
const DAY = "2026-11-19";

// (Nov 30, 2026: this read "a dock target is a technician's day, like any row". The dock is
// gone; a technician's day is still the one write a tap in the pop-up makes, by the same rule.)
describe("a technician's day is one write, whoever asks for it", () => {
  const drop = (job: Parameters<typeof planDrop>[0]) =>
    planDrop(job, parseDropKey(cellKey(TECH, DAY)));
  it("an unassigned ticket with no day gets that technician and the day on the board", () => {
    expect(drop({ stage: "open", technician_id: null, scheduled_date: null })).toEqual({
      technician_id: TECH,
      scheduled_date: DAY,
    });
  });
  it("a ticket that has a technician but no day goes to this one, that day", () => {
    expect(drop({ stage: "open", technician_id: OTHER, scheduled_date: null })).toEqual({
      technician_id: TECH,
      scheduled_date: DAY,
    });
  });
  it("a key is a key: a ticket another technician has would go to this one, the same single write", () => {
    expect(drop({ stage: "scheduled", technician_id: OTHER, scheduled_date: DAY })).toEqual({
      technician_id: TECH,
      scheduled_date: DAY,
    });
  });
  it("on the technician who has it that day, nothing changes and nothing is written", () => {
    expect(drop({ stage: "scheduled", technician_id: TECH, scheduled_date: DAY })).toBeNull();
  });
  it("a ticket that is Done or later does not move either", () => {
    expect(drop({ stage: "done", technician_id: OTHER, scheduled_date: DAY })).toBeNull();
  });
  // (Nov 30, 2026: this read "the dock's own key is empty: a finger let go between two
  // technicians drops on nothing", and also expected the dock's `data-drop=""` on the screen.
  // The rule about an empty key stands; the dock it protected is no longer drawn.)
  it("an empty key is no target: a finger let go over nothing drops on nothing", () => {
    expect(parseDropKey("")).toBeNull();
    expect(planDrop({ stage: "open", technician_id: null, scheduled_date: null }, null)).toBeNull();
    expect(hook).toContain('closest("[data-drop]")');
    expect(hook).toContain('hit?.getAttribute("data-drop") || null');
  });
});

// (Nov 30, 2026: three groups stood here. "which ticket gets the dock" (dockFor), "every
// technician fits on the screen" (dockRoom, dockHeight, dockColumns, dockScroll, the DOCK_
// sizes) and the dock's own line of words (dockTitle: "Drop on a technician · Thu, Nov 19").
// All of it measured or worded a block that is not drawn any more. In their place, one test
// that it is really gone, so it is not half left behind.)
describe("the block of technicians under a held ticket is gone (Nov 30, 2026)", () => {
  it("nothing of it is drawn, measured or scrolled for", () => {
    expect(phone).not.toContain("data-board-dock");
    expect(phone).not.toContain("data-dock-days");
    expect(phone).not.toContain("data-dock-tech");
    expect(phone).not.toContain("showDock");
    expect(phone).not.toContain("dockSpace");
    expect(phone).not.toContain("useLayoutEffect");
    expect(phone).not.toContain("window.scrollBy");
  });
  it("its sizes and its line of words are out of the rules too", () => {
    for (const name of [
      "dockFor",
      "dockRoom",
      "dockHeight",
      "dockColumns",
      "dockScroll",
      "dockTitle",
      "DOCK_ROW_PX",
      "DOCK_GAP_PX",
      "DOCK_HEAD_PX",
      "DOCK_DAYS_PX",
    ])
      expect(name in rules, name).toBe(false);
  });
  it("the page scrolls under a held ticket down to the tray, which is a target itself", () => {
    // Until Nov 30: "(dock.current ?? tray.current)?.getBoundingClientRect().top".
    expect(phone).toContain(
      "bottomEdge: () => tray.current?.getBoundingClientRect().top ?? window.innerHeight,",
    );
  });
});

describe("the words", () => {
  it("under each name: who has it now, else how loaded that technician's day is", () => {
    expect(dockNote(2, true)).toBe("has it now");
    expect(dockNote(0, false)).toBe("free");
    expect(dockNote(1, false)).toBe("1 ticket");
    expect(dockNote(3, false)).toBe("3 tickets");
  });
});

describe("the screen", () => {
  // (Nov 30, 2026: four tests of the dock's place, targets, edge and measuring stood here; see
  // the group above. This one read "a drop on the dock takes the same road as every other drop:
  // one plan, the board's own write" and pinned "const plan = job ? planDrop(job,
  // parseDropKey(key)) : null;". A drop is now `dropOutcome`: a move goes the same road, and a
  // ticket nobody has, on a day, asks who gets it first.)
  it("every move takes the same road: one plan, the board's own write", () => {
    expect(phone).toContain("const out = job ? dropOutcome(job, parseDropKey(key)) : null;");
    expect(phone).toContain('else if (job && out?.kind === "move") p.onMove(job, out.plan);');
    expect(phone).not.toMatch(/import[^;]*assignServiceJob/);
    expect(phone).not.toContain("useMutation");
    // The board's write: the same server function the desk grid calls, with its rules and notices.
    expect(page).toContain("onMove={movePhone}");
    expect(
      /const movePhone = [\s\S]{0,400}?assign\.mutate\(\{ job, technician_id: plan\.technician_id,/.test(
        page,
      ),
    ).toBe(true);
    // (Nov 30, 2026, the audit's fault 9: it read "assignFn({ data: { id: a.job.id,
    // technician_id: a.technician_id, scheduled_date: a.scheduled_date }, })". The same write
    // now also says what the screen showed of the ticket, so a move from a board that is behind
    // is refused: board-stale-move-fix-nov30.test.ts.)
    expect(page).toContain(
      "assignFn({ data: { id: a.job.id, technician_id: a.technician_id, scheduled_date: a.scheduled_date, ...moveGuard(a.job), }, })",
    );
    expect(page).toContain("const assignFn = useServerFn(assignServiceJob);");
  });
  // (Nov 20: the technician rows are gone from the page at the owner's word, and with them
  // their target "data-drop={p.dispatch ? key : undefined}". The days are cards now.)
  it("everything that worked before is still there: the days, the tray, the details pop-up", () => {
    expect(phone).toContain("data-drop={p.dispatch ? dayKey(d) : undefined}");
    expect(phone).toContain("data-drop={p.dispatch ? RAIL_KEY : undefined}");
    // Nov 20, later: the pop-up's Move button is gone; its choices are open at once.
    expect(phone).toContain('data-peek="move"');
    expect(phone).toContain('data-peek="save-move"');
  });
});

describe("a ticket let go where it lifted is put back", () => {
  it("the finger has to carry it past the slop for the drop to count", () => {
    expect(carried(100, 600, 100, 600)).toBe(false);
    expect(carried(100, 600, 104, 606)).toBe(false);
    expect(carried(100, 600, 100, 600 - SLOP_PX)).toBe(false);
    expect(carried(100, 600, 100, 600 - SLOP_PX - 1)).toBe(true);
    expect(carried(100, 600, 180, 420)).toBe(true);
  });
  it("the hook asks before it drops: the open tray folds under a still finger", () => {
    // Before: lifting a ticket out of the open tray and letting go without moving dropped it on
    // whichever technician's row the folding tray uncovered under the finger. (Since Nov 30 it
    // is a day card the folding tray uncovers; the rule is as needed as it was.)
    expect(hook).toContain("liftAt = { x: state.x, y: state.y };");
    expect(hook).toContain(
      "finish(drop && !!liftAt && carried(liftAt.x, liftAt.y, state.x, state.y));",
    );
    // Still not a tap: the details pop-up does not open on a put-back.
    expect(hook).toContain("if (drop && ev.cancelable) ev.preventDefault();");
  });
});
