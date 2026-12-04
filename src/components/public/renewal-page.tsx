/**
 * The customer's renewal page (Dec 4, 2026; roof-care-auto-renew.ts): where automatic renewal is
 * turned off online, at any time before the renewal day, at no cost. Linked from every email
 * about the plan. A public page, no sign-in: the token belongs to one plan.
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";

import { PublicButton, PublicSheet } from "@/components/public/fields";
import { FLYER_HEAD } from "@/components/roof-care/flyer-look";
import { longDay } from "@/lib/followup-rules";
import { PUBLIC_TRY_AGAIN } from "@/lib/public-forms";
import { RENEWAL_PAGE_LEAD, RENEWAL_PAGE_TITLE } from "@/lib/roof-care-auto-renew";
import {
  publicRenewalOff,
  publicRenewalPage,
  RENEWAL_PAGE_CLOSED,
  type RenewalPageFacts,
} from "@/lib/roof-care-auto-renew.functions";

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : PUBLIC_TRY_AGAIN);

export function PublicRenewalPage({ token }: { token: string }) {
  const read = useServerFn(publicRenewalPage);
  const off = useServerFn(publicRenewalOff);
  const [facts, setFacts] = useState<RenewalPageFacts | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    read({ data: { token } })
      .then((f) => live && setFacts(f))
      .catch((e) => live && setProblem(errText(e)));
    return () => {
      live = false;
    };
  }, [read, token]);

  const turnOff = () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    off({ data: { token } })
      .then((r) => {
        setFacts(r.facts);
        setDone(r.message);
        setSure(false);
      })
      .catch((e) => setProblem(errText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <PublicSheet
      title={RENEWAL_PAGE_TITLE}
      lead={RENEWAL_PAGE_LEAD}
      footTitle="Questions about your plan?"
      data-public-page="renewal"
      data-renewal-state={facts?.state ?? (problem ? "problem" : "loading")}
    >
      {!facts && !problem && (
        <p className="flex items-center gap-2 text-base text-[var(--flyer-ink)]" role="status">
          <Loader2 className="h-5 w-5 animate-spin" /> One moment…
        </p>
      )}
      {facts?.state === "closed" && (
        <p className="text-base text-[var(--flyer-ink)]">{RENEWAL_PAGE_CLOSED}</p>
      )}
      {facts && facts.state !== "closed" && (
        <section className="space-y-2" data-renewal="plan">
          <h2 className={`${FLYER_HEAD} flyer-h2 text-[var(--jbk-blue)]`}>
            {facts.plan_name} plan
          </h2>
          <p className="text-base text-[var(--flyer-ink)]">
            {[facts.plan_label, facts.site].filter(Boolean).join(" · ")}
          </p>
          {facts.renews_on && (
            <p className="text-base text-[var(--flyer-ink)]">
              The plan year ends {longDay(facts.renews_on)}.
            </p>
          )}
          <p className="text-base font-semibold text-[var(--flyer-ink)]" data-renewal="status">
            {facts.state === "on"
              ? `Automatic renewal is on${facts.card ? `, with your ${facts.card}` : ""}.`
              : "Automatic renewal is off."}
          </p>
        </section>
      )}
      {done && (
        <p
          className="text-base font-semibold text-[var(--flyer-ink)]"
          role="status"
          data-renewal="done"
        >
          {done} We emailed you a copy.
        </p>
      )}
      {facts?.state === "on" &&
        (sure ? (
          <div className="space-y-3">
            <p className="text-base text-[var(--flyer-ink)]">
              Turn automatic renewal off? Your plan goes on to the end of its year.
            </p>
            <PublicButton
              type="button"
              disabled={busy}
              onClick={turnOff}
              data-action="renewal-off-sure"
            >
              {busy && <Loader2 className="mr-2 inline h-5 w-5 animate-spin" />}
              Yes, turn it off
            </PublicButton>
            <button
              type="button"
              className="min-h-11 text-base text-[var(--jbk-blue)] underline"
              onClick={() => setSure(false)}
            >
              Keep it on
            </button>
          </div>
        ) : (
          <PublicButton type="button" onClick={() => setSure(true)} data-action="renewal-off">
            Turn off automatic renewal
          </PublicButton>
        ))}
      {problem && (
        <p className="text-base font-semibold text-red-700" role="alert">
          {problem}
        </p>
      )}
    </PublicSheet>
  );
}
