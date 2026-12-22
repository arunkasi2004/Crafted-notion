import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Upload,
} from 'lucide-react';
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
import { downloadCsvFile, parseCsv } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useBoqDetail, useProjectBoqs } from './hooks';
import { calculateRunningBillPreview, compareHierarchicalCodes } from './math';

export function ProjectBoqTab({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const isSiteEngineer = profile?.role === 'site_engineer';
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const { boqsQuery, engineerItemsQuery } = useProjectBoqs(projectId);
  const boqs = useMemo(() => boqsQuery.data ?? [], [boqsQuery.data]);
  const engineerItems = useMemo(
    () => engineerItemsQuery.data ?? [],
    [engineerItemsQuery.data]
  );

  const [selectedBoqId, setSelectedBoqId] = useState('');
  const activeBoq = useMemo(
    () => boqs.find((b) => b.id === selectedBoqId) ?? boqs[0] ?? null,
    [boqs, selectedBoqId]
  );

  useEffect(() => {
    if (!selectedBoqId && boqs[0]?.id) {
      setSelectedBoqId(boqs[0].id);
    }
  }, [boqs, selectedBoqId]);

  const { itemsQuery, progressQuery, billsQuery } = useBoqDetail(activeBoq?.id, projectId);
  const items = useMemo(
    () => [...(itemsQuery.data ?? [])].sort((a, b) => compareHierarchicalCodes(a.item_code, b.item_code)),
    [itemsQuery.data]
  );
  const progressRows = useMemo(() => progressQuery.data ?? [], [progressQuery.data]);
  const runningBills = useMemo(() => billsQuery.data ?? [], [billsQuery.data]);

  const [addOpen, setAddOpen] = useState(false);
  const [sectionCode, setSectionCode] = useState('01');
  const [itemCode, setItemCode] = useState('01.001');
  const [desc, setDesc] = useState('');
  const [unit, setUnit] = useState('sq ft');
  const [qty, setQty] = useState('1');
  const [rate, setRate] = useState('0');
  const [isVariation, setIsVariation] = useState(false);

  const [progressItem, setProgressItem] = useState<{ id: string; description: string; unit: string } | null>(null);
  const [proposedQty, setProposedQty] = useState('');
  const [periodLabel, setPeriodLabel] = useState('RA-01');

  const [billModalOpen, setBillModalOpen] = useState(false);
  const [billPeriod, setBillPeriod] = useState('RA-01 Current Month');
  const [retentionPct, setRetentionPct] = useState('5');
  const [advanceRecovery, setAdvanceRecovery] = useState('0');

  const invalidateBoq = () => {
    void queryClient.invalidateQueries({ queryKey: ['boqs', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['site_engineer_boq_items', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['boq_progress', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['running_bills', projectId] });
    if (activeBoq) {
      void queryClient.invalidateQueries({ queryKey: ['boq_items', activeBoq.id] });
    }
  };

  const boqTotal = useMemo(() => items.reduce((s, i) => s + Number(i.amount ?? 0), 0), [items]);
  const needsReviewCount = useMemo(() => items.filter((i) => i.needs_review).length, [items]);

  const certifiedGross = useMemo(() => {
    const rateByItem = new Map(items.map((i) => [i.id, Number(i.unit_rate)]));
    return progressRows
      .filter((p) => p.status === 'Certified' || p.status === 'Billed')
      .reduce((sum, p) => sum + Number(p.certified_qty) * (rateByItem.get(p.boq_item_id) ?? 0), 0);
  }, [items, progressRows]);

  const previousBilled = useMemo(
    () => runningBills.reduce((sum, b) => sum + Number(b.this_bill_amount), 0),
    [runningBills]
  );

  const billPreview = calculateRunningBillPreview({
    grossCertified: certifiedGross,
    previousBilled,
    retentionPct: Number(retentionPct) || 0,
    advanceRecovery: Number(advanceRecovery) || 0,
  });

  const handleCreateBoq = async () => {
    try {
      const nextVer = (boqs[0]?.version ?? 0) + 1;
      const { data, error } = await supabase
        .from('boqs')
        .insert({
          project_id: projectId,
          version: nextVer,
          title: `Project BOQ v${nextVer}`,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      setSelectedBoqId(data.id);
      invalidateBoq();
      toast.success(`Created BOQ v${nextVer}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleAddBoqItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoq) return;
    try {
      const { error } = await supabase.from('boq_items').insert({
        boq_id: activeBoq.id,
        project_id: projectId,
        section_code: sectionCode.trim() || '01',
        item_code: itemCode.trim() || `01.${String(items.length + 1).padStart(3, '0')}`,
        description: desc.trim(),
        unit: unit.trim() || 'unit',
        quantity: Number(qty) || 0,
        unit_rate: Number(rate) || 0,
        is_variation: activeBoq.status !== 'Draft' ? true : isVariation,
        sort_order: items.length + 1,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setAddOpen(false);
      setDesc('');
      invalidateBoq();
      toast.success('BOQ line saved');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeBoq) return;
    try {
      const { headers, rows } = parseCsv(await file.text());
      const lowerHeaders = headers.map((h) => h.trim().toLowerCase());
      const col = (name: string) => lowerHeaders.indexOf(name);
      const descIdx = col('description');
      if (descIdx === -1) {
        toast.error('CSV must contain a description column');
        return;
      }
      const secIdx = col('section_code') >= 0 ? col('section_code') : col('section');
      const codeIdx = col('item_code') >= 0 ? col('item_code') : col('code');
      const unitIdx = col('unit');
      const qtyIdx = col('quantity') >= 0 ? col('quantity') : col('qty');
      const rateIdx = col('unit_rate') >= 0 ? col('unit_rate') : col('rate');

      const payload = rows
        .filter((r) => r[descIdx]?.trim())
        .map((r, idx) => ({
          boq_id: activeBoq.id,
          project_id: projectId,
          section_code: secIdx >= 0 && r[secIdx]?.trim() ? r[secIdx].trim() : '01',
          item_code:
            codeIdx >= 0 && r[codeIdx]?.trim()
              ? r[codeIdx].trim()
              : `01.${String(items.length + idx + 1).padStart(3, '0')}`,
          description: r[descIdx].trim(),
          source: 'csv',
          unit: unitIdx >= 0 && r[unitIdx]?.trim() ? r[unitIdx].trim() : 'unit',
          quantity: qtyIdx >= 0 ? Number(r[qtyIdx]) || 0 : 0,
          unit_rate: rateIdx >= 0 ? Number(r[rateIdx]) || 0 : 0,
          sort_order: items.length + idx + 1,
          created_by: user?.id ?? null,
        }));
      if (payload.length === 0) {
        toast.error('No valid description rows found in CSV');
        return;
      }
      const { error } = await supabase.from('boq_items').insert(payload);
      if (error) throw error;
      invalidateBoq();
      toast.success(`Imported ${payload.length} BOQ items`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleRefreshFromTakeoff = async () => {
    if (!activeBoq) return;
    try {
      const { data, error } = await supabase.rpc('refresh_boq_from_takeoff', { p_boq_id: activeBoq.id });
      if (error) throw error;
      invalidateBoq();
      toast.success(`Updated ${Number(data ?? 0)} BOQ quantity row(s) from Takeoff`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleExportToProposal = async () => {
    if (!activeBoq) return;
    try {
      const { data, error } = await supabase.rpc('boq_to_proposal', { p_boq_id: activeBoq.id });
      if (error) throw error;
      toast.success('Proposal draft created from BOQ');
      navigate(`/projects/${projectId}/proposals/${String(data)}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleSubmitProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressItem) return;
    try {
      const { error } = await supabase.from('boq_progress').insert({
        boq_item_id: progressItem.id,
        project_id: projectId,
        period_label: periodLabel.trim() || 'Current Period',
        proposed_qty: Number(proposedQty) || 0,
        certified_qty: 0,
        status: 'Submitted',
        submitted_by: user?.id ?? null,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setProgressItem(null);
      setProposedQty('');
      invalidateBoq();
      toast.success('Progress quantity submitted for Manager certification');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleCertifyProgress = async (rowId: string, qtyVal: number) => {
    try {
      const { error } = await supabase
        .from('boq_progress')
        .update({ certified_qty: qtyVal, status: 'Certified', certified_by: user?.id ?? null })
        .eq('id', rowId);
      if (error) throw error;
      invalidateBoq();
      toast.success('Quantity certified');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleGenerateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoq) return;
    try {
      const { data, error } = await supabase.rpc('generate_running_bill', {
        p_project_id: projectId,
        p_boq_id: activeBoq.id,
        p_period_label: billPeriod.trim() || 'Running Bill',
        p_retention_pct: Number(retentionPct) || 0,
        p_advance_recovery: Number(advanceRecovery) || 0,
      });
      if (error) throw error;
      setBillModalOpen(false);
      invalidateBoq();
      void queryClient.invalidateQueries({ queryKey: ['invoices', projectId] });
      const res = data as { bill_number: string; invoice_number: string };
      toast.success(`Generated ${res.bill_number} and Invoice ${res.invoice_number}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  // Site Engineer view: ZERO rates, ZERO amounts, quantities & progress logging only
  if (isSiteEngineer) {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Site BOQ Quantities</CardTitle>
            <CardDescription>
              Log executed site quantities against BOQ items. Rates and totals are hidden for field roles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {engineerItemsQuery.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : engineerItems.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No BOQ quantities assigned yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">Description</th>
                      <th className="py-2 pr-3 text-right">BOQ Qty</th>
                      <th className="py-2 pr-3 text-right">Certified</th>
                      <th className="py-2 text-right">Log Progress</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 tabular-nums">
                    {engineerItems.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs">{item.item_code}</td>
                        <td className="py-2.5 pr-3">{item.description}</td>
                        <td className="py-2.5 pr-3 text-right font-medium">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {item.certified_qty_total} {item.unit}
                        </td>
                        <td className="py-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setProgressItem({
                                id: item.id,
                                description: item.description,
                                unit: item.unit,
                              })
                            }
                          >
                            Log qty
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Modal open={Boolean(progressItem)} onClose={() => setProgressItem(null)} title="Submit Site Progress">
          <form onSubmit={handleSubmitProgress} className="space-y-4">
            <p className="text-sm font-medium">{progressItem?.description}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Period Label</Label>
                <Input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} />
              </div>
              <div>
                <Label>Executed Qty ({progressItem?.unit})</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={proposedQty}
                  onChange={(e) => setProposedQty(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setProgressItem(null)}>
                Cancel
              </Button>
              <Button type="submit">Submit for Certification</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {boqs.length > 0 && (
            <Select value={activeBoq?.id ?? ''} onChange={(e) => setSelectedBoqId(e.target.value)}>
              {boqs.map((b) => (
                <option key={b.id} value={b.id}>
                  BOQ v{b.version} — {b.title} ({b.status})
                </option>
              ))}
            </Select>
          )}
          {needsReviewCount > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={handleRefreshFromTakeoff}>
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>Sync {needsReviewCount} Changed Takeoff Qty</span>
            </Button>
          )}
        </div>

        <Button type="button" size="sm" onClick={handleCreateBoq}>
          <Plus className="h-4 w-4" /> New BOQ
        </Button>
      </div>

      {!activeBoq ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No BOQ created yet. Convert an Estimate or create a blank BOQ to track quantities and Running Bills.
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle>
                      BOQ v{activeBoq.version} · {activeBoq.title}
                    </CardTitle>
                    <Badge variant={activeBoq.status === 'Issued' ? 'success' : 'outline'}>
                      {activeBoq.status}
                    </Badge>
                  </div>
                  <CardDescription className="tabular-nums">
                    {items.length} line items · Total {formatCurrency(boqTotal, currency)}
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadCsvFile(
                        `boq-v${activeBoq.version}.csv`,
                        ['Section Code', 'Item Code', 'Description', 'Kind', 'Unit', 'Quantity', 'Unit Rate', 'Amount'],
                        items.map((i) => [
                          i.section_code,
                          i.item_code,
                          i.description,
                          i.kind,
                          i.unit,
                          i.quantity,
                          i.unit_rate,
                          i.amount,
                        ])
                      )
                    }
                  >
                    <Download className="h-4 w-4" /> Export CSV
                  </Button>
                  {activeBoq.status === 'Draft' && (
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-medium hover:bg-secondary">
                      <Upload className="h-4 w-4" /> Import CSV
                      <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleImportCsv} />
                    </label>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={handleRefreshFromTakeoff}>
                    <RefreshCw className="h-4 w-4" /> Refresh Takeoff
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setAddOpen(true)}>
                    <Plus className="h-4 w-4" /> {activeBoq.status === 'Issued' ? 'Add Variation' : 'Add Line'}
                  </Button>
                  {activeBoq.status === 'Draft' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await supabase.from('boqs').update({ status: 'Issued' }).eq('id', activeBoq.id);
                        invalidateBoq();
                        toast.success('BOQ issued');
                      }}
                    >
                      <Lock className="h-4 w-4" /> Issue BOQ
                    </Button>
                  )}
                  <Button type="button" size="sm" onClick={handleExportToProposal}>
                    <FilePlus2 className="h-4 w-4" /> To Proposal
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent>
              {items.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No items in this BOQ yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Code</th>
                        <th className="py-2 pr-3">Description</th>
                        <th className="py-2 pr-3">Flags</th>
                        <th className="py-2 pr-3 text-right">Qty</th>
                        <th className="py-2 pr-3">Unit</th>
                        <th className="py-2 pr-3 text-right">Rate</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        <th className="py-2 text-right">Progress</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 tabular-nums">
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2 pr-3 font-mono text-xs font-semibold">{item.item_code}</td>
                          <td className="py-2 pr-3">{item.description}</td>
                          <td className="py-2 pr-3 space-x-1">
                            {item.is_variation && <Badge variant="warning">Variation</Badge>}
                            {item.needs_review && <Badge variant="default">Needs review</Badge>}
                          </td>
                          <td className="py-2 pr-3 text-right">{item.quantity}</td>
                          <td className="py-2 pr-3">{item.unit}</td>
                          <td className="py-2 pr-3 text-right">{formatCurrency(item.unit_rate, currency)}</td>
                          <td className="py-2 pr-3 text-right font-semibold">
                            {formatCurrency(item.amount, currency)}
                          </td>
                          <td className="py-2 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setProgressItem({ id: item.id, description: item.description, unit: item.unit })
                              }
                            >
                              + Progress
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Progress Certification & Running Bills (Owner/Manager) */}
          {isAdmin && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">Progress Certification ({progressRows.length})</CardTitle>
                    <Button type="button" size="sm" onClick={() => setBillModalOpen(true)}>
                      <Receipt className="h-4 w-4" /> Generate Running Bill
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {progressRows.length === 0 ? (
                    <p className="text-muted-foreground">No site progress entries logged yet.</p>
                  ) : (
                    progressRows.slice(0, 12).map((row) => {
                      const item = items.find((i) => i.id === row.boq_item_id);
                      return (
                        <div key={row.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{item?.description ?? 'BOQ Item'}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {row.period_label} · Proposed: {row.proposed_qty} · Certified: {row.certified_qty}
                            </p>
                          </div>
                          {row.status === 'Submitted' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void handleCertifyProgress(row.id, row.proposed_qty)}
                            >
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Certify
                            </Button>
                          ) : (
                            <Badge variant={row.status === 'Billed' ? 'success' : 'outline'}>{row.status}</Badge>
                          )}
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Running Bills ({runningBills.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {runningBills.length === 0 ? (
                    <p className="text-muted-foreground">No running bills issued yet.</p>
                  ) : (
                    runningBills.map((bill) => (
                      <div key={bill.id} className="flex items-center justify-between rounded-lg border border-border p-2.5 tabular-nums">
                        <div>
                          <p className="font-semibold">
                            {bill.bill_number} · {bill.period_label}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            This Bill: {formatCurrency(bill.this_bill_amount, currency)} · Retention:{' '}
                            {formatCurrency(bill.retention_amount, currency)}
                          </p>
                        </div>
                        <span className="font-bold">{formatCurrency(bill.net_payable, currency)}</span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}

      {/* Add BOQ Item Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add BOQ Line">
        <form onSubmit={handleAddBoqItem} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Section Code</Label>
              <Input value={sectionCode} onChange={(e) => setSectionCode(e.target.value)} />
            </div>
            <div>
              <Label>Item Code</Label>
              <Input value={itemCode} onChange={(e) => setItemCode(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Description *</Label>
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} required />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Unit</Label>
              <Input value={unit} onChange={(e) => setUnit(e.target.value)} />
            </div>
            <div>
              <Label>Quantity</Label>
              <Input type="number" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div>
              <Label>Unit Rate</Label>
              <Input type="number" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
          </div>
          {activeBoq?.status === 'Issued' && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              BOQ is Issued — this item will be tagged as a Variation line.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" onClick={() => setIsVariation(activeBoq?.status === 'Issued')}>
              Save BOQ Line
            </Button>
          </div>
        </form>
      </Modal>

      {/* Progress Modal */}
      <Modal open={Boolean(progressItem)} onClose={() => setProgressItem(null)} title="Log Executed Quantity">
        <form onSubmit={handleSubmitProgress} className="space-y-4">
          <p className="text-sm font-medium">{progressItem?.description}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Period Label</Label>
              <Input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} />
            </div>
            <div>
              <Label>Executed Qty ({progressItem?.unit})</Label>
              <Input
                type="number"
                step="0.01"
                value={proposedQty}
                onChange={(e) => setProposedQty(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setProgressItem(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Progress</Button>
          </div>
        </form>
      </Modal>

      {/* Generate Running Bill Modal */}
      <Modal
        open={billModalOpen}
        onClose={() => setBillModalOpen(false)}
        title="Generate Running Bill (RA Invoice)"
        description="Creates an official invoice with retention and advance recovery deductions."
      >
        <form onSubmit={handleGenerateBill} className="space-y-4">
          <div>
            <Label>Billing Period Label *</Label>
            <Input value={billPeriod} onChange={(e) => setBillPeriod(e.target.value)} required />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Retention %</Label>
              <Input
                type="number"
                step="0.5"
                value={retentionPct}
                onChange={(e) => setRetentionPct(e.target.value)}
              />
            </div>
            <div>
              <Label>Advance Recovery</Label>
              <Input
                type="number"
                step="0.01"
                value={advanceRecovery}
                onChange={(e) => setAdvanceRecovery(e.target.value)}
              />
            </div>
          </div>
          <div className="rounded-xl border border-border bg-secondary/40 p-3 text-sm space-y-1 tabular-nums">
            <div className="flex justify-between">
              <span>Unbilled Certified Work</span>
              <span>{formatCurrency(billPreview.thisBillAmount, currency)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Less Retention ({retentionPct}%)</span>
              <span>-{formatCurrency(billPreview.retentionAmount, currency)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Less Advance Recovery</span>
              <span>-{formatCurrency(billPreview.advanceRecovery, currency)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-1 font-semibold">
              <span>Net Payable (pre-tax)</span>
              <span>{formatCurrency(billPreview.netPayable, currency)}</span>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBillModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={billPreview.thisBillAmount <= 0}>
              Create Running Bill & Invoice
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
