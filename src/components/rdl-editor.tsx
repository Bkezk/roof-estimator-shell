import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { SaveChangesBar } from "@/components/save-bar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UnderlaymentEditor, TearoffEditor } from "@/components/rdl-underlayment-tearoff";

import { getRdlCombos, saveRdlCombo, type RdlData } from "@/lib/admin-rdl.functions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DURO_BOND_TPO_ATTACHMENT_KEY, DURO_BOND_TPO_LABEL } from "@/lib/engine/duro-bond-tpo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const num = (v: string) => (v === "" || v === "-" ? 0 : Number(v)) || 0;
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

// Legacy Bid-Advantage column order for the base-labor matrix (jsonb sorts keys,
// so the stored object loses it). Unknown decks sort after these.
const DECK_ORDER = [
  "Wood",
  "Steel",
  "Retrofit",
  "Concrete",
  "Gypsum",
  "LWC/Steel",
  "LWC/Concrete",
  "LWC/Other",
  "Tectum",
  "Purlin",
];
const orderedDeckKeys = (obj: Record<string, number>) =>
  Object.keys(obj).sort((a, b) => {
    const ia = DECK_ORDER.indexOf(a);
    const ib = DECK_ORDER.indexOf(b);
    return (ia === -1 ? DECK_ORDER.length : ia) - (ib === -1 ? DECK_ORDER.length : ib);
  });

function MembraneEditor() {
  const qc = useQueryClient();
  const getFn = useServerFn(getRdlCombos);
  const saveFn = useServerFn(saveRdlCombo);
  const { data: combos, isLoading } = useQuery({
    queryKey: ["rdl-combos"],
    queryFn: () => getFn(),
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RdlData | null>(null);
  const [saving, setSaving] = useState(false);

  const selected = useMemo(
    () => combos?.find((c) => c.id === (selectedId ?? combos?.[0]?.id)),
    [combos, selectedId],
  );

  // Initialize the draft the first time a combo is shown or when selection changes.
  const activeId = selected?.id ?? null;
  const [draftForId, setDraftForId] = useState<string | null>(null);
  if (selected && activeId !== draftForId) {
    setDraft(clone(selected.data as RdlData));
    setDraftForId(activeId);
  }

  if (isLoading || !combos) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (!selected || !draft) {
    return <p className="text-sm text-muted-foreground">No combinations.</p>;
  }

  const update = (fn: (d: RdlData) => void) =>
    setDraft((prev) => {
      const next = clone(prev!);
      fn(next);
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      await saveFn({ data: { id: selected.id, data: draft as never } });
      toast.success("Roof deck labor saved");
      qc.invalidateQueries({ queryKey: ["rdl-combos"] });
    } catch (e) {
      toast.error((e as Error).message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const d = draft;

  // Base hours from the formula line ("... = 10 Hrs x ..."); display-only, used
  // for the computed hour cells in the matrix below.
  const hrsMatch = /=\s*([\d.]+)\s*Hrs/i.exec(selected.formula ?? "");
  const baseHrs = hrsMatch ? Number(hrsMatch[1]) : 10;
  // Legacy-style single matrix needs both axes; older/other combos fall back to
  // the separate cards further down.
  const deckKeys = d.deck_multipliers ? orderedDeckKeys(d.deck_multipliers) : [];
  const hasMatrix = !!(d.deck_multipliers && d.fastener_spacing_multipliers?.length);
  const tabLabel = d.base?.tab_or_width_label === "Width" ? "Width" : "Tab";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        {/* max-w-full on the box as well as on the picker: the picker's "no wider than the
            box" means nothing while the box is as wide as the picker wants (a 320 px phone). */}
        <div className="min-w-0 max-w-full space-y-2">
          <Label className="text-sm">Roof system &amp; attachment</Label>
          <Select value={selected.id} onValueChange={(v) => setSelectedId(v)}>
            <SelectTrigger className="w-[320px] max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {combos.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.roof_system} — {comboAttachmentLabel(c.attachment)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {selected.formula && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          {selected.formula}
        </p>
      )}

      {/* 1. Base labor — legacy-style matrix: deck multipliers across the top,
          fastener-spacing multipliers down the side, computed hours in the cells. */}
      {hasMatrix && (
        <Card>
          <CardHeader>
            <CardTitle>1. Base labor</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {d.base && d.base.tab_or_width_label && (
              <div className="flex flex-wrap items-end gap-6">
                <div className="space-y-2">
                  <Label>{d.base.tab_or_width_label}</Label>
                  <Input
                    type="number"
                    value={d.base.tab_value ?? 0}
                    onChange={(e) =>
                      update((x) => {
                        x.base = { ...x.base, tab_value: num(e.target.value) };
                      })
                    }
                    className="w-[110px]"
                  />
                </div>
                <div className="space-y-2">
                  <Label>{tabLabel} multiplier</Label>
                  <Input
                    type="number"
                    step="0.0001"
                    value={d.base.tab_multiplier ?? 0}
                    onChange={(e) =>
                      update((x) => {
                        x.base = { ...x.base, tab_multiplier: num(e.target.value) };
                      })
                    }
                    className="w-[130px]"
                  />
                </div>
              </div>
            )}
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">Fastener spacing (in)</TableHead>
                    <TableHead className="whitespace-nowrap">Multiplier</TableHead>
                    {deckKeys.map((k) => (
                      <TableHead key={k} className="whitespace-nowrap text-center">
                        {k}
                      </TableHead>
                    ))}
                  </TableRow>
                  <TableRow>
                    <TableHead className="whitespace-nowrap text-muted-foreground">
                      {baseHrs} hrs ×
                    </TableHead>
                    <TableHead className="text-muted-foreground">deck multiplier →</TableHead>
                    {deckKeys.map((k) => (
                      <TableHead key={k} className="text-center">
                        <Input
                          type="number"
                          step="0.001"
                          value={d.deck_multipliers![k] ?? 0}
                          onChange={(e) =>
                            update((x) => {
                              x.deck_multipliers![k] = num(e.target.value);
                            })
                          }
                          className="mx-auto w-20 text-center"
                        />
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.fastener_spacing_multipliers!.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{r.spacing_in}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.01"
                          value={r.multiplier}
                          onChange={(e) =>
                            update((x) => {
                              x.fastener_spacing_multipliers![i]!.multiplier = num(e.target.value);
                            })
                          }
                          className="w-20"
                        />
                      </TableCell>
                      {deckKeys.map((k) => (
                        <TableCell
                          key={k}
                          className="text-center tabular-nums text-muted-foreground"
                        >
                          {(
                            baseHrs *
                            (d.deck_multipliers![k] ?? 0) *
                            r.multiplier *
                            (d.base?.tab_multiplier || 1)
                          ).toFixed(2)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">
              Gray hours are calculated live: {baseHrs} hrs × deck multiplier × fastener-spacing
              multiplier
              {d.base?.tab_multiplier ? <> × {tabLabel.toLowerCase()} multiplier</> : null}. Edit
              any multiplier and the hours update; sheet-size and thickness multipliers below apply
              on top, per the formula.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Mechanical base hours per 2,500 sq ft — the legacy formula's fixed "10 Hrs"; a combo
          may carry its own figure (Duro-Tech TPO starts at the owner's 27 h, docs §22.34). */}
      {d.base && d.base.tab_or_width_label && !d.duro_bond_base_labor && (
        <Card>
          <CardHeader>
            <CardTitle>Base hours per 2,500 sq ft</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-6">
            <div className="space-y-2">
              <Label>Hours (blank = legacy 10)</Label>
              <Input
                type="number"
                step="0.01"
                value={d.base_hours_per_2500 ?? ""}
                placeholder="10"
                onChange={(e) =>
                  update((x) => {
                    const v = e.target.value.trim();
                    if (v === "") delete x.base_hours_per_2500;
                    else x.base_hours_per_2500 = num(v);
                  })
                }
                className="max-w-[140px]"
              />
            </div>
            <p className="max-w-md text-xs text-muted-foreground">
              Mechanical labor = base hours × deck × {tabLabel.toLowerCase()} × fastener spacing ×
              sheet size / complexity × thickness, per 2,500 sq ft of membrane. Every legacy system
              uses 10; Duro-Tech TPO is seeded at 27 from the bid-calculator guide (24–30 h) —
              calibrate to your crews.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Fallback for combos without both matrix axes (e.g. Duro-Bond) */}
      {!hasMatrix && d.base && d.base.tab_or_width_label && (
        <Card>
          <CardHeader>
            <CardTitle>Base labor</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-6">
            <div className="space-y-2">
              <Label>{d.base.tab_or_width_label}</Label>
              <Input
                type="number"
                value={d.base.tab_value ?? 0}
                onChange={(e) =>
                  update((x) => {
                    x.base = { ...x.base, tab_value: num(e.target.value) };
                  })
                }
                className="max-w-[140px]"
              />
            </div>
            <div className="space-y-2">
              <Label>{tabLabel} multiplier</Label>
              <Input
                type="number"
                step="0.0001"
                value={d.base.tab_multiplier ?? 0}
                onChange={(e) =>
                  update((x) => {
                    x.base = {
                      ...x.base,
                      tab_multiplier: num(e.target.value),
                    };
                  })
                }
                className="max-w-[160px]"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Duro-Bond base labor — legacy-style: editable sheet layout + min/fastener row,
          computed hours per fastener-density row below. */}
      {d.duro_bond_base_labor &&
        (() => {
          const db = d.duro_bond_base_labor;
          const dbDecks =
            db.deck_column_order ??
            orderedDeckKeys(db.single_fastener_time_min_per_fastener_by_deck);
          const densities = (db as { fastener_density_rows_computed_only?: number[] })
            .fastener_density_rows_computed_only ?? [20, 18, 16, 14, 12, 10, 8, 6];
          return (
            <Card>
              <CardHeader>
                <CardTitle>1. Base labor</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">Sheet layout (hr)</TableHead>
                        <TableHead className="whitespace-nowrap">Fasteners / 32 sq ft</TableHead>
                        {dbDecks.map((k) => (
                          <TableHead key={k} className="whitespace-nowrap text-center">
                            {k}
                          </TableHead>
                        ))}
                      </TableRow>
                      <TableRow>
                        <TableHead>
                          <Input
                            type="number"
                            step="0.01"
                            value={db.sheet_layout_hr}
                            onChange={(e) =>
                              update((x) => {
                                x.duro_bond_base_labor!.sheet_layout_hr = num(e.target.value);
                              })
                            }
                            className="w-20"
                          />
                        </TableHead>
                        <TableHead className="whitespace-nowrap text-muted-foreground">
                          min / fastener →
                        </TableHead>
                        {dbDecks.map((k) => (
                          <TableHead key={k} className="text-center">
                            <Input
                              type="number"
                              step="0.001"
                              value={db.single_fastener_time_min_per_fastener_by_deck[k] ?? 0}
                              onChange={(e) =>
                                update((x) => {
                                  x.duro_bond_base_labor!.single_fastener_time_min_per_fastener_by_deck[
                                    k
                                  ] = num(e.target.value);
                                })
                              }
                              className="mx-auto w-20 text-center"
                            />
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {densities.map((density) => (
                        <TableRow key={density}>
                          <TableCell />
                          <TableCell className="font-medium">{density}</TableCell>
                          {dbDecks.map((k) => (
                            <TableCell
                              key={k}
                              className="text-center tabular-nums text-muted-foreground"
                            >
                              {(
                                db.sheet_layout_hr +
                                ((2500 * density) / 32) *
                                  ((db.single_fastener_time_min_per_fastener_by_deck[k] ?? 0) / 60)
                              ).toFixed(2)}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <p className="text-xs text-muted-foreground">
                  Gray hours are calculated live per 2,500 sq ft: sheet layout + fasteners ×
                  min/fastener. Edit the sheet layout or a deck's minutes-per-fastener and the
                  preview updates; sheet-size and thickness multipliers apply on top, per the
                  formula.
                </p>
              </CardContent>
            </Card>
          );
        })()}

      {/* Deck multipliers (fallback when the matrix isn't shown) */}
      {!hasMatrix && d.deck_multipliers && (
        <Card>
          <CardHeader>
            <CardTitle>Deck-type multipliers</CardTitle>
          </CardHeader>
          <CardContent>
            <ObjectGrid
              obj={d.deck_multipliers}
              onChange={(k, v) =>
                update((x) => {
                  x.deck_multipliers![k] = v;
                })
              }
            />
          </CardContent>
        </Card>
      )}

      {/* Fastener spacing multipliers (fallback when the matrix isn't shown) */}
      {!hasMatrix && d.fastener_spacing_multipliers && (
        <Card>
          <CardHeader>
            <CardTitle>Fastener-spacing multipliers</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Spacing (in)</TableHead>
                  <TableHead>Multiplier</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.fastener_spacing_multipliers.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{r.spacing_in}</TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        step="0.01"
                        value={r.multiplier}
                        onChange={(e) =>
                          update((x) => {
                            x.fastener_spacing_multipliers![i]!.multiplier = num(e.target.value);
                          })
                        }
                        className="max-w-[120px]"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Side-by-side panels (legacy shows these next to each other with × between) */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {/* Adhesive base labor — panel 1 on adhesive combos */}
        {d.adhesive && (
          <Card>
            <CardHeader>
              <CardTitle>1. Base labor</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Substrate / adhesive</TableHead>
                    <TableHead>Labor / 1,000 sq ft</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.adhesive.base_hours_per_1000_sqft_by_substrate.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{r.substrate}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.0001"
                          value={r.labor_per_1000_sqft}
                          onChange={(e) =>
                            update((x) => {
                              x.adhesive!.base_hours_per_1000_sqft_by_substrate[
                                i
                              ]!.labor_per_1000_sqft = num(e.target.value);
                            })
                          }
                          className="max-w-[140px]"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
        {/* Complexity factors */}
        {d.complexity_factors && (
          <Card>
            <CardHeader>
              <CardTitle>2. Complexity factors</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Complexity</TableHead>
                    <TableHead>Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.complexity_factors.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{r.label}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.01"
                          value={r.value}
                          onChange={(e) =>
                            update((x) => {
                              x.complexity_factors![i]!.value = num(e.target.value);
                            })
                          }
                          className="max-w-[120px]"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Sheet size multipliers */}
        {d.sheet_size_multipliers && (
          <Card>
            <CardHeader>
              <CardTitle>2. {d.sheet_size_label ?? "Sheet-size labor multipliers"}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sheet size</TableHead>
                    <TableHead>Roof section</TableHead>
                    <TableHead>Underlayment</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.sheet_size_multipliers.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{r.label}</TableCell>
                      <TableCell>
                        <NullableNumber
                          value={r.roof_section}
                          onChange={(v) =>
                            update((x) => {
                              x.sheet_size_multipliers![i]!.roof_section = v;
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <NullableNumber
                          value={r.underlayment}
                          onChange={(v) =>
                            update((x) => {
                              x.sheet_size_multipliers![i]!.underlayment = v;
                            })
                          }
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Thickness multipliers */}
        {d.thickness_multipliers && (
          <Card>
            <CardHeader>
              <CardTitle>3. Membrane thickness multipliers</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Thickness</TableHead>
                    <TableHead>Multiplier</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.thickness_multipliers.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">
                        {typeof r.mil === "number" ? `${r.mil}mil` : r.mil}
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.01"
                          value={r.multiplier}
                          onChange={(e) =>
                            update((x) => {
                              x.thickness_multipliers![i]!.multiplier = num(e.target.value);
                            })
                          }
                          className="max-w-[120px]"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
      <SaveChangesBar saving={saving} onSave={save} />
    </div>
  );
}

function NullableNumber({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <Input
      type="number"
      step="0.01"
      value={value ?? ""}
      placeholder="—"
      onChange={(e) => onChange(e.target.value === "" ? null : num(e.target.value))}
      className="max-w-[120px]"
    />
  );
}

function ObjectGrid({
  title,
  obj,
  onChange,
}: {
  title?: string;
  obj: Record<string, number>;
  onChange: (key: string, value: number) => void;
}) {
  return (
    <div className="space-y-2">
      {title && <h3 className="text-sm font-medium">{title}</h3>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Deck type</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Object.entries(obj).map(([k, v]) => (
            <TableRow key={k}>
              <TableCell className="font-medium">{k}</TableCell>
              <TableCell>
                <Input
                  type="number"
                  step="0.0001"
                  value={v}
                  onChange={(e) => onChange(k, num(e.target.value))}
                  className="max-w-[140px]"
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * A labor combo's attachment in the picker: Duro-Tech TPO's "durobond" row is Duro-Bond TPO's own
 * numbers (owner, Dec 4, 2026: "give it its own numbers but prefill it to match durobond").
 */
const comboAttachmentLabel = (a: string): string =>
  a === "mechanical"
    ? "Mechanical"
    : a === DURO_BOND_TPO_ATTACHMENT_KEY
      ? DURO_BOND_TPO_LABEL
      : "Adhesive";

export function RoofDeckTab() {
  return (
    <Tabs defaultValue="membrane" className="space-y-4">
      {/* The three names are wider than a phone: the row wraps and grows with its lines, so
          the page never slides sideways (owner, Nov 17: "fix the sideways slide"). */}
      <TabsList className="h-auto flex-wrap justify-start">
        <TabsTrigger value="membrane">Membrane Labor</TabsTrigger>
        <TabsTrigger value="underlayment">Underlayment Times</TabsTrigger>
        <TabsTrigger value="tearoff">Tearoff Times</TabsTrigger>
      </TabsList>
      <TabsContent value="membrane">
        <MembraneEditor />
      </TabsContent>
      <TabsContent value="underlayment">
        <UnderlaymentEditor />
      </TabsContent>
      <TabsContent value="tearoff">
        <TearoffEditor />
      </TabsContent>
    </Tabs>
  );
}
