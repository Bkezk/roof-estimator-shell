-- Duro-Bond TPO's own labor numbers (owner, Dec 4, 2026: "give it its own numbers but prefill it
-- to match durobond to start"; src/lib/engine/duro-bond-tpo.ts). A Duro-Tech TPO section welded
-- to induction plates bills the Duro-Bond section labor: layout hours per 2,500 sq ft plus minutes
-- per plate by deck. This row holds those two numbers for Duro-Bond TPO, copied from Duro-Bond's
-- mechanical row today, and edited from then on under Estimate Pricing › Labor › Roof deck
-- ("Duro-Tech TPO — Duro-Bond TPO"). Only `duro_bond_base_labor` is read from it: the thickness
-- labor, the membrane and everything else stay Duro-Tech TPO's. Run once; a second run changes
-- nothing.
insert into public.rdl_combos (roof_system, attachment, formula, data, sort)
select
  'Duro-Tech TPO',
  'durobond',
  'Duro-Bond TPO Labor = Sheet Layout + Plate Time (min/plate) x Thickness',
  jsonb_build_object(
    'notes', 'Duro-Tech TPO welded to induction plates. Prefilled from Duro-Bond on Dec 4, 2026.',
    'duro_bond_base_labor', db.data -> 'duro_bond_base_labor'
  ),
  12
from public.rdl_combos db
where db.roof_system = 'Duro-Bond' and db.attachment = 'mechanical'
  and db.data ? 'duro_bond_base_labor'
on conflict (roof_system, attachment) do nothing;
