import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Copy, GitCompare, Lock, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import {
  useAssemblies,
  useEstimateDetail,
  useProjectEstimates,
  useProjectTakeoffMeasurements,
  useRateItemCosts,
  useRateItems,
} from './hooks';

interface DiffRow {
  section_name: string;
  description: string;
  unit: string;
  diff_status: 'added' | 'removed' | 'changed' | 'unchanged';
  qty_a: number;
  qty_b: number;
  rate_a: number;
  rate_b: number;
  amount_a: number;
  amount_b: number;
  delta_amount: number;
}

export function ProjectEstimatesTab({
  projectId,
  onConvertedToBoq,
}: {
  projectId: string;
  onConvertedToBoq?: () => void;
}) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const { data: estimates = [], isLoading } = useProjectEstimates(projectId);
  const { data: rateItems = [] } = useRateItems();
  const { data: rateCosts = [] } = useRateItemCosts();
  const { data: assemblies = [] } = useAssemblies();
  const { data: takeoffRows = [] } = useProjectTakeoffMeasurements(projectId);

  const [selectedId, setSelectedId] = useState<string>('');
  const activeEstimate = useMemo(
    () => estimates.find((e) => e.id === selectedId) ?? estimates[0] ?? null,
    [estimates, selectedId]
  );

  useEffect(() => {
    if (!selectedId && estimates[0]?.id) {
      setSelectedId(estimates[0].id);
    }
  }, [estimates, selectedId]);

  const { linesQuery, summaryQuery, marginQuery } = useEstimateDetail(activeEstimate?.id);
  const lines = linesQuery.data ?? [];
  const summary = summaryQuery.data;
  const margin = marginQuery.data;

  const [newEstOpen, setNewEstOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('Concept Estimate');
  const [lineModalOpen, setLineModalOpen] = useState(false);
  const [lineSource, setLineSource] = useState<'rate' | 'assembly' | 'takeoff' | 'manual'>('rate');
  const [pickedRateId, setPickedRateId] = useState('');
  const [pickedAssemblyId, setPickedAssemblyId] = useState('');
  const [pickedTakeoffId, setPickedTakeoffId] = useState('');
  const [lineSection, setLineSection] = useState('Flooring');
  const [lineDesc, setLineDesc] = useState('');
  const [lineUnit, setLineUnit] = useState('sq ft');
  const [lineQty, setLineQty] = useState('1');
  const [lineRate, setLineRate] = useState('0');
  const [lineCost, setLineCost] = useState('0');

  const [diffOpen, setDiffOpen] = useState(false);
  const [diffA, setDiffA] = useState('');
  const [diffB, setDiffB] = useState('');
  const [diffRows, setDiffRows] = useState<DiffRow[]>([]);

  const costByRateId = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rateCosts) {
      if (!map.has(r.rate_item_id)) map.set(r.rate_item_id, Number(r.total_cost ?? 0));
    }
    return map;
  }, [rateCosts]);

  const invalidateEstimate = () => {
    void queryClient.invalidateQueries({ queryKey: ['estimates', projectId] });
    if (activeEstimate) {
      void queryClient.invalidateQueries({ queryKey: ['estimate_lines', activeEstimate.id] });
      void queryClient.invalidateQueries({ queryKey: ['estimate_summary', activeEstimate.id] });
      void queryClient.invalidateQueries({ queryKey: ['estimate_margin', activeEstimate.id] });
    }
  };

  const handleCreateEstimate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const nextVer = (estimates[0]?.version ?? 0) + 1;
      const { data, error } = await supabase
        .from('estimates')
        .insert({
          project_id: projectId,
          version: nextVer,
          title: newTitle.trim() || `Estimate v${nextVer}`,
          overhead_pct: 10,
          profit_pct: 10,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      setSelectedId(data.id);
      setNewEstOpen(false);
      invalidateEstimate();
      toast.success(`Created Estimate v${nextVer}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleAddLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEstimate) return;
    try {
      if (lineSource === 'assembly' && pickedAssemblyId) {
        const asm = assemblies.find((a) => a.id === pickedAssemblyId);
        const qty = Number(lineQty) || 1;
        for (const l of asm?.assembly_lines ?? []) {
          const ri = rateItems.find((r) => r.id === l.rate_item_id);
          const lineQtyTotal = Number((qty * l.quantity_per_unit * (1 + l.waste_pct / 100)).toFixed(3));
          const { data: inserted, error } = await supabase
            .from('estimate_lines')
            .insert({
              estimate_id: activeEstimate.id,
              section_name: lineSection.trim() || asm?.category || 'General',
              assembly_id: asm?.id ?? null,
              rate_item_id: l.rate_item_id,
              description: l.description,
              unit: l.unit,
              quantity: lineQtyTotal,
              client_rate: ri?.client_rate ?? 0,
              sort_order: lines.length + 1,
              created_by: user?.id ?? null,
            })
            .select('id')
            .single();
          if (error) throw error;
          if (isAdmin && l.rate_item_id && costByRateId.has(l.rate_item_id)) {
            await supabase.from('estimate_line_costs').insert({
              estimate_line_id: inserted.id,
              unit_cost: costByRateId.get(l.rate_item_id)!,
              created_by: user?.id ?? null,
            });
          }
        }
      } else {
        const { data: inserted, error } = await supabase
          .from('estimate_lines')
          .insert({
            estimate_id: activeEstimate.id,
            section_name: lineSection.trim() || 'General',
            rate_item_id: lineSource === 'rate' && pickedRateId ? pickedRateId : null,
            takeoff_id: lineSource === 'takeoff' && pickedTakeoffId ? pickedTakeoffId : null,
            description: lineDesc.trim(),
            unit: lineUnit.trim() || 'unit',
            quantity: Number(lineQty) || 0,
            client_rate: Number(lineRate) || 0,
            sort_order: lines.length + 1,
            created_by: user?.id ?? null,
          })
          .select('id')
          .single();
        if (error) throw error;

        if (isAdmin && Number(lineCost) > 0) {
          await supabase.from('estimate_line_costs').insert({
            estimate_line_id: inserted.id,
            unit_cost: Number(lineCost),
            created_by: user?.id ?? null,
          });
        }
      }

      setLineModalOpen(false);
      invalidateEstimate();
      toast.success('Estimate line added');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleIssueEstimate = async () => {
    if (!activeEstimate) return;
    try {
      const { error } = await supabase
        .from('estimates')
        .update({ status: 'Issued' })
        .eq('id', activeEstimate.id);
      if (error) throw error;
      invalidateEstimate();
      toast.success(`Estimate v${activeEstimate.version} issued and locked`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleDuplicateEstimate = async () => {
    if (!activeEstimate) return;
    try {
      const nextVer = Math.max(...estimates.map((e) => e.version)) + 1;
      const { data: copyEst, error } = await supabase
        .from('estimates')
        .insert({
          project_id: projectId,
          version: nextVer,
          title: activeEstimate.title,
          overhead_pct: activeEstimate.overhead_pct,
          profit_pct: activeEstimate.profit_pct,
          contingency_pct: activeEstimate.contingency_pct,
          escalation_pct: activeEstimate.escalation_pct,
          notes: activeEstimate.notes,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (lines.length > 0) {
        const { error: lineErr } = await supabase.from('estimate_lines').insert(
          lines.map((l, idx) => ({
            estimate_id: copyEst.id,
            section_name: l.section_name,
            room_id: l.room_id,
            rate_item_id: l.rate_item_id,
            assembly_id: l.assembly_id,
            product_id: l.product_id,
            takeoff_id: l.takeoff_id,
            description: l.description,
            unit: l.unit,
            quantity: l.quantity,
            client_rate: l.client_rate,
            taxable: l.taxable,
            sort_order: idx + 1,
            created_by: user?.id ?? null,
          }))
        );
        if (lineErr) throw lineErr;
      }
      setSelectedId(copyEst.id);
      invalidateEstimate();
      toast.success(`Duplicated as Draft v${nextVer}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleConvertToBoq = async () => {
    if (!activeEstimate) return;
    try {
      const { error } = await supabase.rpc('estimate_to_boq', { p_estimate_id: activeEstimate.id });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['boqs', projectId] });
      toast.success('BOQ created from estimate');
      onConvertedToBoq?.();
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleRunDiff = async () => {
    if (!diffA || !diffB) return;
    try {
      const { data, error } = await supabase.rpc('compare_estimates', {
        p_estimate_a: diffA,
        p_estimate_b: diffB,
      });
      if (error) throw error;
      setDiffRows((data ?? []) as DiffRow[]);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const updateMarkupPct = async (field: 'overhead_pct' | 'profit_pct' | 'contingency_pct' | 'escalation_pct', val: number) => {
    if (!activeEstimate || activeEstimate.status !== 'Draft') return;
    const { error } = await supabase
      .from('estimates')
      .update({ [field]: val })
      .eq('id', activeEstimate.id);
    if (error) toast.error(humanizeDbError(error));
    else invalidateEstimate();
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {estimates.length > 0 && (
            <Select value={activeEstimate?.id ?? ''} onChange={(e) => setSelectedId(e.target.value)}>
              {estimates.map((e) => (
                <option key={e.id} value={e.id}>
                  v{e.version} — {e.title} ({e.status})
                </option>
              ))}
            </Select>
          )}
          {estimates.length >= 2 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setDiffA(estimates[1]?.id ?? estimates[0].id);
                setDiffB(estimates[0].id);
                setDiffOpen(true);
              }}
            >
              <GitCompare className="h-4 w-4" /> Compare versions
            </Button>
          )}
        </div>

        <Button type="button" size="sm" onClick={() => setNewEstOpen(true)}>
          <Plus className="h-4 w-4" /> New Estimate
        </Button>
      </div>

      {!activeEstimate ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No estimates yet. Create an estimate to build quantities from Rate Library or Takeoff measurements.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Subtotal</CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {formatCurrency(summary?.subtotal ?? 0, currency)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Grand Total (incl. markups)</CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {formatCurrency(summary?.grand_total ?? 0, currency)}
                </CardTitle>
              </CardHeader>
            </Card>
            {isAdmin && (
              <>
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Studio Cost</CardDescription>
                    <CardTitle className="text-xl tabular-nums">
                      {formatCurrency(margin?.total_cost ?? 0, currency)}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Projected Margin</CardDescription>
                    <CardTitle className="text-xl tabular-nums">
                      {formatCurrency(margin?.margin_amount ?? 0, currency)} ({margin?.margin_pct ?? 0}%)
                    </CardTitle>
                  </CardHeader>
                </Card>
              </>
            )}
          </div>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CardTitle>
                    v{activeEstimate.version} · {activeEstimate.title}
                  </CardTitle>
                  <Badge variant={activeEstimate.status === 'Issued' ? 'success' : 'outline'}>
                    {activeEstimate.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeEstimate.status === 'Draft' && (
                    <>
                      <Button type="button" size="sm" variant="outline" onClick={() => setLineModalOpen(true)}>
                        <Plus className="h-4 w-4" /> Add Line
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={handleIssueEstimate}>
                        <Lock className="h-4 w-4" /> Issue Version
                      </Button>
                    </>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={handleDuplicateEstimate}>
                    <Copy className="h-4 w-4" /> Duplicate vNext
                  </Button>
                  <Button type="button" size="sm" onClick={handleConvertToBoq}>
                    <span>Convert to BOQ</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Overhead / Profit / Contingency / Escalation */}
              <div className="grid gap-3 rounded-xl border border-border bg-secondary/30 p-3 sm:grid-cols-4">
                {(
                  [
                    ['overhead_pct', 'Overhead %'],
                    ['profit_pct', 'Profit %'],
                    ['contingency_pct', 'Contingency %'],
                    ['escalation_pct', 'Escalation %'],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field}>
                    <Label className="text-xs">{label}</Label>
                    <Input
                      type="number"
                      step="0.5"
                      disabled={activeEstimate.status !== 'Draft'}
                      defaultValue={activeEstimate[field]}
                      onBlur={(e) => void updateMarkupPct(field, Number(e.target.value) || 0)}
                    />
                  </div>
                ))}
              </div>

              {lines.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No lines added yet. Add from Rate Library, Assemblies, or Drawing Takeoff.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Section</th>
                        <th className="py-2 pr-3">Description</th>
                        <th className="py-2 pr-3 text-right">Qty</th>
                        <th className="py-2 pr-3">Unit</th>
                        <th className="py-2 pr-3 text-right">Rate</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        {activeEstimate.status === 'Draft' && <th className="py-2 text-right">Remove</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 tabular-nums">
                      {lines.map((line) => (
                        <tr key={line.id}>
                          <td className="py-2 pr-3 font-medium">{line.section_name}</td>
                          <td className="py-2 pr-3">{line.description}</td>
                          <td className="py-2 pr-3 text-right">{line.quantity}</td>
                          <td className="py-2 pr-3">{line.unit}</td>
                          <td className="py-2 pr-3 text-right">{formatCurrency(line.client_rate, currency)}</td>
                          <td className="py-2 pr-3 text-right font-semibold">
                            {formatCurrency(line.line_amount, currency)}
                          </td>
                          {activeEstimate.status === 'Draft' && (
                            <td className="py-2 text-right">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={async () => {
                                  await supabase
                                    .from('estimate_lines')
                                    .update({ archived_at: new Date().toISOString() })
                                    .eq('id', line.id);
                                  invalidateEstimate();
                                }}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* New Estimate Modal */}
      <Modal open={newEstOpen} onClose={() => setNewEstOpen(false)} title="Create Estimate Version">
        <form onSubmit={handleCreateEstimate} className="space-y-4">
          <div>
            <Label htmlFor="est-title">Title *</Label>
            <Input id="est-title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewEstOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Estimate</Button>
          </div>
        </form>
      </Modal>

      {/* Add Estimate Line Modal */}
      <Modal open={lineModalOpen} onClose={() => setLineModalOpen(false)} title="Add Estimate Line">
        <form onSubmit={handleAddLine} className="space-y-4">
          <div>
            <Label>Source</Label>
            <Select
              value={lineSource}
              onChange={(e) => setLineSource(e.target.value as typeof lineSource)}
            >
              <option value="rate">Rate Library Item</option>
              <option value="assembly">Studio Assembly (Recipe)</option>
              <option value="takeoff">Drawing Takeoff Measurement</option>
              <option value="manual">Manual Custom Line</option>
            </Select>
          </div>

          {lineSource === 'rate' && (
            <div>
              <Label>Pick Rate Item</Label>
              <Select
                value={pickedRateId}
                onChange={(e) => {
                  const rid = e.target.value;
                  setPickedRateId(rid);
                  const r = rateItems.find((x) => x.id === rid);
                  if (r) {
                    setLineDesc(r.name);
                    setLineUnit(r.unit);
                    setLineRate(String(r.client_rate));
                    setLineCost(String(costByRateId.get(r.id) ?? 0));
                  }
                }}
              >
                <option value="">Select rate item…</option>
                {rateItems.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name} ({r.unit})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {lineSource === 'assembly' && (
            <div>
              <Label>Pick Assembly</Label>
              <Select
                value={pickedAssemblyId}
                onChange={(e) => {
                  const aid = e.target.value;
                  setPickedAssemblyId(aid);
                  const a = assemblies.find((x) => x.id === aid);
                  if (a) setLineSection(a.category);
                }}
              >
                <option value="">Select assembly…</option>
                {assemblies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name} ({a.unit})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {lineSource === 'takeoff' && (
            <div>
              <Label>Pick Takeoff Measurement</Label>
              <Select
                value={pickedTakeoffId}
                onChange={(e) => {
                  const tid = e.target.value;
                  setPickedTakeoffId(tid);
                  const t = takeoffRows.find((x) => x.id === tid);
                  if (t) {
                    setLineSection(t.trade);
                    setLineDesc(t.label);
                    setLineUnit(t.unit);
                    setLineQty(String(t.final_quantity));
                  }
                }}
              >
                <option value="">Select measurement…</option>
                {takeoffRows.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} — {t.final_quantity} {t.unit}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Section / Room</Label>
              <Input value={lineSection} onChange={(e) => setLineSection(e.target.value)} />
            </div>
            <div>
              <Label>Quantity</Label>
              <Input type="number" step="0.001" value={lineQty} onChange={(e) => setLineQty(e.target.value)} />
            </div>
          </div>

          {lineSource !== 'assembly' && (
            <>
              <div>
                <Label>Description *</Label>
                <Input value={lineDesc} onChange={(e) => setLineDesc(e.target.value)} required />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>Unit</Label>
                  <Input value={lineUnit} onChange={(e) => setLineUnit(e.target.value)} />
                </div>
                <div>
                  <Label>Client Rate</Label>
                  <Input type="number" step="0.01" value={lineRate} onChange={(e) => setLineRate(e.target.value)} />
                </div>
                {isAdmin && (
                  <div>
                    <Label>Studio Unit Cost</Label>
                    <Input type="number" step="0.01" value={lineCost} onChange={(e) => setLineCost(e.target.value)} />
                  </div>
                )}
              </div>
            </>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setLineModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add to Estimate</Button>
          </div>
        </form>
      </Modal>

      {/* Version Diff Modal */}
      <Modal open={diffOpen} onClose={() => setDiffOpen(false)} title="Compare Estimate Versions">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Baseline Version</Label>
              <Select value={diffA} onChange={(e) => setDiffA(e.target.value)}>
                {estimates.map((e) => (
                  <option key={e.id} value={e.id}>
                    v{e.version} — {e.title}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Comparison Version</Label>
              <Select value={diffB} onChange={(e) => setDiffB(e.target.value)}>
                {estimates.map((e) => (
                  <option key={e.id} value={e.id}>
                    v{e.version} — {e.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <Button type="button" size="sm" onClick={handleRunDiff}>
            Run Comparison
          </Button>
          {diffRows.length > 0 && (
            <div className="max-h-72 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-2">Status</th>
                    <th className="py-1.5 pr-2">Item</th>
                    <th className="py-1.5 pr-2 text-right">Amt A</th>
                    <th className="py-1.5 pr-2 text-right">Amt B</th>
                    <th className="py-1.5 text-right">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 tabular-nums">
                  {diffRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 pr-2">
                        <Badge
                          variant={
                            row.diff_status === 'added'
                              ? 'success'
                              : row.diff_status === 'removed'
                                ? 'default'
                                : row.diff_status === 'changed'
                                  ? 'warning'
                                  : 'outline'
                          }
                        >
                          {row.diff_status}
                        </Badge>
                      </td>
                      <td className="py-1.5 pr-2">{row.description}</td>
                      <td className="py-1.5 pr-2 text-right">{formatCurrency(row.amount_a, currency)}</td>
                      <td className="py-1.5 pr-2 text-right">{formatCurrency(row.amount_b, currency)}</td>
                      <td className="py-1.5 text-right font-semibold">{formatCurrency(row.delta_amount, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
