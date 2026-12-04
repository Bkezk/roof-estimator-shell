import { createFileRoute } from "@tanstack/react-router";

import { PublicRenewalPage } from "@/components/public/renewal-page";
import { publicShareMeta } from "@/lib/public-share";

// A Roof Care customer's renewal page (Dec 4, 2026): turn automatic renewal off online. A public
// page, no sign-in (components/auth-gate.tsx lets a path that is exactly /renewal/<token>
// through). The token is a long random one that belongs to one plan; the address is in emails.
export const Route = createFileRoute("/renewal/$token")({
  head: () => ({
    meta: [
      { title: "Your Roof Care plan's renewal | JBK Commercial Roofing" },
      ...publicShareMeta({
        title: "Your Roof Care plan's renewal | JBK Commercial Roofing",
        description: "The renewal page for your Roof Care plan from JBK Commercial Roofing.",
      }),
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: RenewalRoute,
});

function RenewalRoute() {
  const { token } = Route.useParams();
  return <PublicRenewalPage token={token} />;
}
