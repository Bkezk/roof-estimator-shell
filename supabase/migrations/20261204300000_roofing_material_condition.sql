-- The first inspection checklist row is "Roofing material condition" (owner, Dec 4, 2026: "on
-- inspections membrane condition needs to be updated to roofing material condition"). Saved
-- inspections reference a row by its id and keep the label they were saved with; the next save of
-- an inspection takes the new label (src/lib/inspection.ts mergeChecklist). Idempotent: matches the
-- old label only. Run on the live database on Dec 4. Mirrored in DEFAULT_CHECKLIST.
update public.inspection_checklist_items
   set label = 'Roofing material condition'
 where label = 'Membrane condition';
