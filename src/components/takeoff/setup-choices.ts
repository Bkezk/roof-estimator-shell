/**
 * The choices a takeoff's roof questions offer (roof system, mil, colour, sheet size, adhesive,
 * deck), read from the estimator's own price and labor tables. Shared by the Setup tab and the
 * "Before the bid" popup on Create bid (Dec 3, 2026), so both always offer the same lists.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { useAuth } from "@/lib/auth-store";
import { getEngineAdminData } from "@/lib/engine.functions";
import { attachedWithOptions, STANDARD_DECK_ORDER } from "@/lib/engine/adapters";
import { LEGACY_ROOF_SYSTEM_IDS } from "@/lib/engine/fastener-spacing";
import type { TakeoffSetup } from "@/lib/takeoff/model";

export type Opt = { value: string; label: string };
export const opts = (xs: readonly (string | number)[]): Opt[] =>
  xs.map((x) => ({ value: String(x), label: String(x) }));

export function useSetupChoices(setup: TakeoffSetup) {
  const { session } = useAuth();
  const getAdminFn = useServerFn(getEngineAdminData);
  const { data: admin } = useQuery({
    queryKey: ["engine-admin"],
    queryFn: () => getAdminFn(),
    enabled: !!session,
    staleTime: 5 * 60_000,
  });
  const systems = useMemo(() => {
    const fromAdmin = admin
      ? [...new Set(Object.keys(admin.labor).map((k) => k.split("|")[0]!))]
      : [];
    return opts(fromAdmin.length ? fromAdmin : Object.keys(LEGACY_ROOF_SYSTEM_IDS));
  }, [admin]);
  const colors = useMemo(() => {
    const set = new Set<string>();
    for (const byTier of Object.values(admin?.priceMatrix ?? {}))
      for (const byColor of Object.values(byTier ?? {}))
        for (const c of Object.keys(byColor ?? {})) set.add(c);
    return opts(set.size ? [...set] : ["White", "Gray", "Tan"]);
  }, [admin]);
  const decks = opts(admin?.deckOrder.length ? admin.deckOrder : [...STANDARD_DECK_ORDER]);
  const combo =
    setup.roofSystem &&
    admin?.labor[
      `${setup.roofSystem}|${setup.attachment === "adhered" ? "adhesive" : "mechanical"}`
    ];
  const mils = Object.keys((combo && combo.thicknessLaborByMil) || {})
    .map(Number)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const thicknesses = opts(mils.length ? mils : [40, 50, 60]);
  const sheetSizes = combo ? Object.keys(combo.sheetSizeMultiByLabel) : [];
  const adhesives = attachedWithOptions(admin, setup.roofSystem ?? "Duro-Last", "roof")
    .filter((o) => o.attachment === "adhered")
    .map((o) => o.adhesiveName);
  return { admin, systems, colors, decks, thicknesses, sheetSizes, adhesives };
}
