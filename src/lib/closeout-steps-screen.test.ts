/**
 * The close-out screen as seven steps (owner, Oct 9; the rules are in closeout-steps.test.ts):
 * the strip under the header, the sections in step order (Time above Notes now), locked steps
 * as one muted line, the Complete bar gated to step 7, the "Nothing used" mark, the toast when
 * a step unlocks, and the crew box still the gate. Each pin fails on the one-scroll screen.
 * Later that day the step became the card (StepCard, the strip one line of dots, done steps
 * folded — closeout-layout-oct9.test.ts); the pins here describe that shape.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/service/closeout.tsx", "utf8");
const form = src.slice(src.indexOf("function CloseoutForm("), src.indexOf("// (b) Repairs"));
const at = (needle: string) => {
  const i = form.indexOf(needle);
  expect(i, needle).toBeGreaterThan(-1);
  return i;
};

describe("the step strip", () => {
  it("sits first in the form: the headline, then the seven titles ticked / highlighted / locked", () => {
    expect(src).toContain('from "@/lib/closeout-steps"');
    expect(src).toContain("function StepStrip({");
    // The SHOWN open step (owner, Oct 9, later: the step the tech is inside stays open).
    expect(form).toMatch(
      // (Owner, Oct 15: the clock's line sits above the strip while the clock runs on this ticket.)
      // (Nov 19: the strip also takes the card on the screen and the pick; service-one-card-nov19.test.ts.)
      /<div className="space-y-5">\s*\{\/\* The clock on this ticket \(owner, Oct 15\)[\s\S]*?<StepStrip\s+statuses=\{statuses\}\s+open=\{shownOpen\}\s+serviceType=\{job\.service_type\}/,
    );
    const strip = src.slice(
      src.indexOf("function StepStrip({"),
      src.indexOf("function StepCard({"),
    );
    expect(strip).toContain("{stepHeadline(open, serviceType)}");
    expect(strip).toContain('aria-label="Close-out steps"');
    expect(strip).toContain('aria-current={status === "current" ? "step" : undefined}');
    expect(strip).toContain('disabled={status === "locked"}');
    // Done: a tick. Locked: a lock and the "what unlocks it" line. Current: the number (the full
    // list behind the chevron; the one-line dots are pinned in closeout-layout-oct9.test.ts).
    expect(strip).toMatch(/status === "done" \? \(\s*<CheckCircle2/);
    expect(strip).toMatch(/status === "locked" \? \(\s*<Lock/);
    expect(strip).toContain('{status === "locked" && (');
    expect(strip).toContain("{step.unlocks}");
    // Phone width: titles truncate, except the current one.
    expect(strip).toContain('className={status === "current" ? "block" : "block truncate"}');
  });
  it("the state is derived from the ticket, the reads, the materials and the Nothing used mark", () => {
    expect(form).toContain("const stepState: StepState = {");
    expect(form).toContain("crewAnswered: !waiting,");
    expect(form).toContain("serviceType: job.service_type,");
    expect(form).toContain("repairs: repairsQ.data ?? [],");
    expect(form).toContain("photos: photosQ.data ?? [],");
    expect(form).toContain("materialsTouched: (materialsQ.data ?? []).length > 0 || nothingUsed,");
    expect(form).toContain(
      "timeHours: (timeQ.data ?? []).reduce((sum, r) => sum + Number(r.hours), 0),",
    );
    // Owner, Oct 15: the labor clock on this ticket, or an older ticket's On site stamp (onSiteAt).
    expect(form).toContain("onSiteAt,\n");
    expect(form).toContain("closingNotes: draft.closing_notes,");
    expect(form).toContain("signaturePath: job.signature_path,");
    expect(form).toContain("const open = firstOpenStep(stepState);");
    expect(form).toMatch(/queryKey: fieldKeys\.materials\(job\.id\),[\s\S]*?\.\.\.FIELD_READ,/);
  });
});

describe("the sections in step order", () => {
  it("1 crew, 2 extras + repairs (before), 3 repairs (work), 4 materials + POs + Nothing used, 5 time, 6 notes, 7 signature, then Complete", () => {
    const order = [
      '{...card("crew")}',
      "<CrewBox job={job} embedded />",
      '{...card("before")}',
      // Nov 4 (bug 9 of the Nov 3 review): the X follows the field edit lock.
      "<TicketExtras job={job} canEdit={extrasEditable} />",
      'phase="before"',
      '{...card("work")}',
      'phase="work"',
      '{...card("materials")}',
      "<MaterialsSection jobId={job.id} />",
      "<PurchaseOrdersSection jobId={job.id} field />",
      "Nothing used on this ticket",
      '{...card("time")}',
      '<Section title="Time">',
      "<TimeEntries",
      // (Dec 4, 2026: the travel estimate is a hook held by the form, handed to TimeEntries.)
      "travel={travel}",
      '{...card("notes")}',
      '<Section title="Notes">',
      '{...card("signature")}',
      '<Section title="Signature">',
      "<SignatureSection job={job} />",
      // (Nov 18: the bar's class has a name, PINNED_BAR; workflow-bar-nov18.test.ts.)
      "<div className={PINNED_BAR} data-pinned-bar>",
      "<AlertDialogTitle>Before you finish</AlertDialogTitle>",
    ];
    const positions = order.map(at);
    for (let i = 1; i < positions.length; i++)
      expect(positions[i], `${order[i - 1]} before ${order[i]}`).toBeGreaterThan(positions[i - 1]!);
    // Time is above Notes now (it used to follow it).
    expect(at('<Section title="Time">')).toBeLessThan(at('<Section title="Notes">'));
    // Every step is one card (StepCard; the per-step props come from card(id)). Since Oct 12 the
    // inspection flow adds its two cards (checklist, findings) in place of Before / The work
    // (inspection-flow.test.ts): nine StepCards in the source, seven on a repair ticket.
    for (const id of [
      "crew",
      "before",
      "work",
      "materials",
      "time",
      "notes",
      "signature",
      "checklist",
      "findings",
    ])
      expect(form.match(new RegExp(`\\{\\.\\.\\.card\\("${id}"\\)\\}`, "g"))).toHaveLength(1);
    expect(form.match(/<StepCard/g)).toHaveLength(9);
  });
  it("a locked step is not on the screen (one muted line until Nov 19); open ones are the card, the current one with the accent bar", () => {
    const slot = src.slice(
      src.indexOf("function StepCard({"),
      src.indexOf("function CloseoutForm("),
    );
    // Nov 19 (owner: "only show the card we are currently on"): the locked line left the list.
    // What unlocks a step is on its number and in the step list (the strip, above).
    expect(slot).not.toMatch(/if \(status === "locked"\)\s*return \(\s*<p/);
    expect(slot).not.toContain("lockedLine(");
    expect(slot).toContain("if (!cardInPage(shown, status)) return null;");
    expect(slot).toContain("{children}");
    // Owner, Oct 9 (later): the ring-offset frame around a Section card read as a box in a box;
    // the step is the card now, with a left accent bar while current.
    expect(slot).not.toContain("ring-offset-4");
    expect(slot).toMatch(/status === "current" \? "border-l-4 border-primary" : ""/);
    expect(slot).toContain("aria-label={`Step ${step.n} · ${step.title}`}");
    expect(slot).toContain("id={stepAnchor(id)}");
  });
  it("the repairs section knows its step: the picker, Remove and quantity in Before; What was wrong, What you did in The work", () => {
    expect(src).toContain('const before = phase === "before";');
    expect(src).toContain('title={before ? "Repairs" : "The work"}');
    // The "N added" / "N of N done" aside sits on the step card's header (the form).
    expect(form).toContain("<span>{repairRows.length} added</span>");
    expect(form).toMatch(/\{workDone\} of \{repairRows\.length\} done/);
    expect(src).toContain("No repairs on the ticket — add them in step 2.");
    expect(src).toContain("{before && !confirmRemove && (");
    expect(src).toMatch(
      /\{before && \(\s*<div className="flex items-center gap-2">\s*<Label className="text-sm text-muted-foreground">Quantity<\/Label>/,
    );
    expect(src).toMatch(
      // (Dec 4, 2026: the label says "optional" beside it.)
      /\{!before && \(\s*<>\s*<div className="space-y-1">\s*<Label\s*className="flex items-center justify-between gap-2 text-sm"\s*htmlFor=\{`\$\{repair\.id\}-problem`\}\s*>\s*What was wrong\s*<span[^>]*>optional<\/span>\s*<\/Label>/,
    );
    // The picker's reads are step 2's only.
    expect(src.match(/enabled: !!session && before,/g)).toHaveLength(2);
    expect(src).toContain("enabled: !!session && before && q.length >= 2,");
  });
});

describe("the Complete bar", () => {
  it("completes only from step 7; before that it says Finish step N and scrolls there", () => {
    expect(form).toContain(
      'const stepToFinish = open === null || open === "signature" ? null : open;',
    );
    // Owner, Oct 9 (later): Finish step N also makes that step the one the tech is on (goTo), so
    // its card is current and expanded when the scroll lands (closeout-next-step.test.ts).
    expect(form).toContain("onClick={stepToFinish ? () => goTo(stepToFinish) : pressComplete}");
    expect(form).toContain('variant={stepToFinish ? "secondary" : "default"}');
    expect(form).toMatch(
      /\{stepToFinish\s*\?\s*finishStepLabel\(stepToFinish, job\.service_type\)\s*:\s*finished\s*\?\s*"Finish"\s*:\s*"Complete"\}/,
    );
    // The Before-you-finish dialog, Retry and Complete anyway stay.
    expect(form).toContain("Complete anyway");
    expect(form).toMatch(/\{unread && \(\s*<Button/);
  });
});

describe("the Nothing used mark (step 4)", () => {
  it("is a button under the materials and POs while nothing is logged; pressed, a ticked line with Undo", () => {
    // Oct 12–28 an inspection showed the mark pre-set; since Oct 28 the materials card is not on
    // an inspection at all (inspection-flow.test.ts), so the mark is the repair flow's alone.
    expect(form).toMatch(/\{\(materialsQ\.data \?\? \[\]\)\.length === 0 &&\s*\(nothingUsed \? \(/);
    expect(form).toMatch(/\{!inspection && \(\s*<StepCard\s+\{\.\.\.card\("materials"\)\}/);
    // Pressed, the mark is also the step's Next (Nov 3, review item 18).
    expect(form).toMatch(/markNothingUsed\(true\);\s*goNext\("materials"\);/);
    expect(form).toContain("onClick={() => markNothingUsed(false)}");
    expect(form.match(/Nothing used on this ticket/g)).toHaveLength(2);
  });
  it("lives on the ticket (nothing_used_at) through the text draft's save since Nov 3; an old phone mark is read once and cleared on Complete", () => {
    expect(src).toContain("nothing_used: !!j.nothing_used_at || readMark(nothingUsedKey(j.id)),");
    expect(src).toContain("const nothingUsed = draft.nothing_used;");
    expect(src).toContain("nothing_used: d.nothing_used,");
    // The old localStorage mark is read as a fallback only, and removed when the ticket completes.
    expect(src).toContain('window.localStorage.getItem(key) === "1"');
    expect(src).not.toContain('window.localStorage.setItem(key, "1")');
    expect(form).toMatch(/clearDraft\(job\.id\);\s*clearMark\(nothingUsedKey\(job\.id\)\);/);
  });
});

describe("no toast when a step unlocks (owner, Oct 9, later: the tech presses Next step)", () => {
  it("the reads still settle first; the unlock toast and its scroll are gone — closeout-next-step.test.ts has the button", () => {
    // Since Oct 12 an inspection's checklist read settles with the rest.
    expect(form).toMatch(
      // (Nov 19: a Roof Care plan inspection's cleaning questions settle with them.)
      /const ready =\s*!\[repairsQ, photosQ, timeQ, materialsQ\]\.some\(\(q\) => q\.isLoading\) &&\s*!insp\.loading &&[\s\S]*?!\(planVisitId && cleaningQ\.isLoading\);/,
    );
    expect(form).not.toContain("prevOpen");
    expect(form).not.toContain("unlockToast(");
    expect(form).not.toContain("engagedNow");
    expect(src).toMatch(
      /function jumpTo\(id: StepId\) \{\s*document\s*\.getElementById\(stepAnchor\(id\)\)\s*\?\.scrollIntoView\?\.\(\{ block: "start", behavior: "smooth" \}\);/,
    );
    expect(src).not.toContain("function isTyping(");
  });
});

describe("the crew box is still the gate (step 1)", () => {
  it("nothing after it renders until the question is answered; the reads then settle before the steps show", () => {
    expect(form).toContain("const waiting = crewQuestionPending(job);");
    // Oct 28: not on an inspection — its flow has no crew step, and nothing waits on it there.
    // Nov 18: the one thing under the card while waiting is the bar of the two Roof Care
    // buttons (owner: "im not seeing the two buttons here"). No step of the ticket shows.
    expect(form).toMatch(
      /\{!inspection && \(\s*<StepCard \{\.\.\.card\("crew"\)\} icon=\{Users\}>\s*<CrewBox job=\{job\} embedded \/>\s*<\/StepCard>\s*\)\}[^]{0,500}?\{\(\(waiting && !inspection\) \|\| !ready\) && <PlanBar job=\{job\} \/>\}\s*\{waiting && !inspection \? null : !ready \? \(/,
    );
    // Owner, Oct 9 (later): the paragraph under step 1 repeated the strip and the crew card's
    // own line; while waiting, nothing renders below the card.
    expect(form).not.toContain("Check-in details, photos, repairs and the rest open");
    expect(form).toMatch(
      /\{waiting && !inspection \? null : !ready \? \(\s*<p[^>]*>\s*<Loader2 className="h-4 w-4 animate-spin" \/> Loading the ticket…/,
    );
    // The crew answer is step 1's rule, nothing more.
    expect(form).toContain("crewAnswered: !waiting,");
  });
});
