/**
 * "Coming back" on Leave site (owner, Dec 4, 2026: "We need a way to keep things from being
 * untouched and overdue and notifying people when work is being done on the ticket", then "go on
 * 2"). A technician leaving a job that is not finished books the day he is coming back: the
 * ticket's date moves there and its reminders follow, so it is not overdue in the meantime.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { boardDateWrite } from "./ticket-board-date";
import {
  COMING_BACK_MAX_DAYS,
  comingBackHint,
  comingBackNote,
  comingBackPicks,
  comingBackProblem,
  comingBackToast,
  shortDay,
} from "./coming-back";

const read = (p: string) => readFileSync(p, "utf8");

describe("the quick picks are the next two working days", () => {
  it("a Thursday: tomorrow Friday, then Monday", () => {
    expect(comingBackPicks("2026-12-03")).toEqual([
      { day: "2026-12-04", label: "Tomorrow, Fri" },
      { day: "2026-12-07", label: "Mon, Dec 7" },
    ]);
  });
  it("a Friday: Monday is not tomorrow, so it is named by its day", () => {
    expect(comingBackPicks("2026-12-04")).toEqual([
      { day: "2026-12-07", label: "Mon, Dec 7" },
      { day: "2026-12-08", label: "Tue, Dec 8" },
    ]);
  });
});

describe("the day must be after today and within the limit", () => {
  it("today, a past day, a blank and a broken day are refused in words", () => {
    expect(comingBackProblem("2026-12-04", "2026-12-04")).toBe(
      "The day you are coming back must be after today.",
    );
    expect(comingBackProblem("2026-12-01", "2026-12-04")).toBe(
      "The day you are coming back must be after today.",
    );
    expect(comingBackProblem("", "2026-12-04")).toBe("Pick the day you are coming back.");
    expect(comingBackProblem("2026-13-45", "2026-12-04")).toBe("Pick the day you are coming back.");
  });
  it(`up to ${COMING_BACK_MAX_DAYS} days ahead, and a weekend day is allowed when picked`, () => {
    expect(comingBackProblem("2026-12-05", "2026-12-04")).toBeNull();
    expect(comingBackProblem("2027-03-04", "2026-12-04")).toBeNull();
    expect(comingBackProblem("2027-03-05", "2026-12-04")).toBe(
      `The day you are coming back must be within ${COMING_BACK_MAX_DAYS} days.`,
    );
  });
});

describe("the words", () => {
  it("the activity line, the hint and the toast", () => {
    expect(shortDay("2026-12-05")).toBe("Sat, Dec 5");
    expect(comingBackNote("2026-12-07", "2026-12-04")).toBe(
      "Not finished on Fri, Dec 4. Coming back Mon, Dec 7.",
    );
    expect(comingBackHint("2026-12-07")).toBe(
      "The ticket moves to Mon, Dec 7. No overdue reminders until then.",
    );
    expect(comingBackToast(6058, "2026-12-07")).toBe("#6058 moved to Mon, Dec 7. See you then.");
  });
});

describe("the date is the stated day", () => {
  it("a ticket the board had kept a date for takes the return day, and the kept date is done with", () => {
    expect(
      boardDateWrite(
        {
          stage: "scheduled",
          technician_id: "t",
          scheduled_date: "2026-11-20",
          date_before_board: "2026-11-01",
        },
        { technician_id: "t", scheduled_date: "2026-12-07" },
        "form",
      ),
    ).toEqual({ scheduled_date: "2026-12-07", kept: null });
  });
});

describe("the server", () => {
  const field = read("src/lib/service-field.functions.ts");
  const svc = read("src/lib/service.functions.ts");
  it("setFieldStatus takes back_on with Leave site only, and checks the day before anything is written", () => {
    expect(field).toContain("back_on: z");
    expect(field).toContain(
      'if (data.to !== "leave") throw new Error("A return day goes only with Leave site.");',
    );
    expect(field.indexOf("comingBackProblem(data.back_on, officeDay(at))")).toBeLessThan(
      field.indexOf("const p = await me(context);"),
    );
    expect(field).toContain(
      "if (!t.changed && !job.field_status && !data.back_on) return unchanged(t);",
    );
    expect(field).toContain("await moveTicketForReturn(sb, row, data.back_on, officeDay(at), {");
  });
  it("the move: an open ticket only, the stated date, both activity lines, the reminders resynced", () => {
    const body = svc.slice(svc.indexOf("export async function moveTicketForReturn"));
    expect(body).toContain('if (job.stage !== "open" && job.stage !== "scheduled")');
    expect(body).toContain('"form",');
    expect(body).toContain("withKeptDate(");
    expect(body).toContain(
      "await logTicketDateMove(sb, row.id, job.scheduled_date, row.scheduled_date, actor);",
    );
    expect(body).toContain("note: comingBackNote(day, today),");
    expect(body).toContain("await syncTicketFollowup(row, actor, sb, job.stage, job);");
  });
});

describe("both Leave site buttons open the sheet", () => {
  it("My tickets' clock banner and the ticket's own clock line", () => {
    for (const f of [
      "src/components/service/today-page.tsx",
      "src/components/service/closeout.tsx",
    ]) {
      const s = read(f);
      expect(s).toContain("onClick={() => setLeaving(true)}");
      expect(s).toContain("<LeaveSiteSheet");
      expect(s).not.toContain('press.mutate("leave")}\n');
    }
  });
});
