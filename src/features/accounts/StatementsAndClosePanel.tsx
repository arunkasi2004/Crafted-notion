import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  FileDown,
  Lock,
  LockOpen,
  Package,
  Plus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { downloadCsvFile } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { PeriodRow } from './schemas';
import {
  computeBalanceSheetInvariant,
  computeProfitLossSummary,
  usePhase13StatementsData,
} from './statements';

export function StatementsAndClosePanel({
  mode,
  periods,
  currency,
  companyName,
}: {
  mode: 'statements' | 'close';
  periods: PeriodRow[];
  currency: string;
  companyName: string;
}) {
  const { user, profile } = useAuth();
  const isOwner = profile?.role === 'owner';
  const queryClient = useQueryClient();

  const {
    finYearsQuery,
    fixedAssetsQuery,
    adjustmentsQuery,
    closingRunsQuery,
    profitLossQuery,
    balanceSheetQuery,
    cashFlowQuery,
    stockValuationQuery,
  } = usePhase13StatementsData();

  const plRows = useMemo(() => profitLossQuery.data ?? [], [profitLossQuery.data]);
  const bsRows = useMemo(() => balanceSheetQuery.data ?? [], [balanceSheetQuery.data]);
  const cfRows = useMemo(() => cashFlowQuery.data ?? [], [cashFlowQuery.data]);
  const assets = useMemo(() => fixedAssetsQuery.data ?? [], [fixedAssetsQuery.data]);
  const adjustments = useMemo(() => adjustmentsQuery.data ?? [], [adjustmentsQuery.data]);
  const closingRuns = useMemo(() => closingRunsQuery.data ?? [], [closingRunsQuery.data]);
  const stockValRows = useMemo(() => stockValuationQuery.data ?? [], [stockValuationQuery.data]);
  const finYears = useMemo(() => finYearsQuery.data ?? [], [finYearsQuery.data]);

  const plSummary = useMemo(() => computeProfitLossSummary(plRows), [plRows]);
  const bsSummary = useMemo(() => computeBalanceSheetInvariant(bsRows), [bsRows]);

  const activeFy = finYears.find((f) => f.is_active) ?? finYears[0] ?? null;
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const effectivePeriod =
    periods.find((p) => p.id === selectedPeriodId) ??
    periods.find((p) => p.status === 'Open') ??
    periods[0] ??
    null;

  // Checklist & reopen controls
  const [checkTb, setCheckTb] = useState(true);
  const [checkBank, setCheckBank] = useState(false);
  const [checkAdj, setCheckAdj] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [advInvoiceId, setAdvInvoiceId] = useState('');
  const [advAmount, setAdvAmount] = useState('');

  const openInvoicesQuery = useQuery({
    queryKey: ['accounts', 'invoices_for_advance_offset'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('invoices')
        .select('id, invoice_number, total_amount, status')
        .is('archived_at', null)
        .in('status', ['Sent', 'Overdue', 'Draft'])
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        invoice_number: string;
        total_amount: number;
        status: string;
      }>;
    },
    enabled: mode === 'close',
  });
  const openInvoices = openInvoicesQuery.data ?? [];

  // Fixed Asset form
  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<
    'IT & Hardware' | 'Studio Furniture' | 'Site Tools & Laser' | 'Vehicle' | 'Other'
  >('IT & Hardware');
  const [assetCost, setAssetCost] = useState('');
  const [assetSalvage, setAssetSalvage] = useState('0');
  const [assetLife, setAssetLife] = useState('5');
  const [assetMethod, setAssetMethod] = useState<'SLM' | 'WDV'>('SLM');
  const [assetWdvRate, setAssetWdvRate] = useState('20');

  const invalidateAllFinancials = () => {
    void queryClient.invalidateQueries({ queryKey: ['profit_loss'] });
    void queryClient.invalidateQueries({ queryKey: ['balance_sheet'] });
    void queryClient.invalidateQueries({ queryKey: ['cash_flow'] });
    void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
    void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    void queryClient.invalidateQueries({ queryKey: ['account_ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['periods'] });
    void queryClient.invalidateQueries({ queryKey: ['fin_years'] });
    void queryClient.invalidateQueries({ queryKey: ['fixed_assets'] });
    void queryClient.invalidateQueries({ queryKey: ['period_adjustments'] });
    void queryClient.invalidateQueries({ queryKey: ['closing_runs'] });
  };

  const handleExportStatementsPdf = async () => {
    try {
      const { downloadStatementsPdf } = await import('./StatementsPdfDocument');
      await downloadStatementsPdf({
        companyName,
        currency,
        generatedAt: new Date().toLocaleString(),
        profitLoss: plRows,
        balanceSheet: bsRows,
        cashFlow: cfRows,
      });
      toast.success('Financial Statements PDF downloaded');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleAddAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cost = Number(assetCost);
    if (!assetCode.trim() || !assetName.trim() || !Number.isFinite(cost) || cost <= 0) {
      toast.error('Asset code, name, and positive purchase cost are required');
      return;
    }
    const { error } = await supabase.from('fixed_assets').insert({
      asset_code: assetCode.trim().toUpperCase(),
      name: assetName.trim(),
      category: assetCategory,
      purchase_cost: cost,
      salvage_value: Number(assetSalvage) || 0,
      useful_life_years: Math.max(1, Number(assetLife) || 5),
      depreciation_method: assetMethod,
      wdv_rate_pct: Number(assetWdvRate) || 20,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setAssetCode('');
    setAssetName('');
    setAssetCost('');
    void queryClient.invalidateQueries({ queryKey: ['fixed_assets'] });
    toast.success('Fixed asset registered');
  };

  const handleRunDepreciation = async () => {
    if (!effectivePeriod) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('run_depreciation', {
        p_period_id: effectivePeriod.id,
      });
      if (error) throw error;
      invalidateAllFinancials();
      toast.success(data ? `Depreciation posted for ${effectivePeriod.label}` : 'No depreciable assets due');
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleProposeAccruals = async () => {
    if (!effectivePeriod) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('propose_accruals', {
        p_period_id: effectivePeriod.id,
      });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['period_adjustments'] });
      toast.success(`Proposed ${data ?? 0} accrual adjustment(s)`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleProposeWip = async () => {
    if (!effectivePeriod) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('propose_unbilled_revenue', {
        p_period_id: effectivePeriod.id,
      });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['period_adjustments'] });
      toast.success(`Proposed ${data ?? 0} unbilled WIP revenue entry(ies)`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePostAdjustment = async (adjId: string) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('post_period_adjustment', {
        p_adj_id: adjId,
        p_auto_reverse: true,
      });
      if (error) throw error;
      invalidateAllFinancials();
      toast.success('Adjustment posted (and auto-reversed into next open period)');
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClosePeriod = async () => {
    if (!effectivePeriod) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('close_period', {
        p_period_id: effectivePeriod.id,
        p_checklist: {
          trial_balance_checked: checkTb,
          bank_reconciled: checkBank,
          adjustments_reviewed: checkAdj,
        },
      });
      if (error) throw error;
      invalidateAllFinancials();
      toast.success(`Closed & locked ${effectivePeriod.label}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOffsetClientAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(advAmount);
    if (!advInvoiceId || !Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error('Select an invoice and enter a positive advance offset amount');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('offset_client_advance', {
        p_invoice_id: advInvoiceId,
        p_amount: Number(amountNum.toFixed(2)),
      });
      if (error) throw error;
      setAdvAmount('');
      invalidateAllFinancials();
      toast.success('Client advance offset posted (Dr Unearned 2030 / Cr AR 1110)');
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReopenPeriod = async () => {
    if (!effectivePeriod || !reopenReason.trim()) {
      toast.error('Enter a written audit reason to reopen a locked period');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('reopen_period', {
        p_period_id: effectivePeriod.id,
        p_reason: reopenReason.trim(),
      });
      if (error) throw error;
      setReopenReason('');
      invalidateAllFinancials();
      toast.success(`Reopened ${effectivePeriod.label}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCloseYear = async () => {
    if (!activeFy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('close_year', { p_fin_year_id: activeFy.id });
      if (error) throw error;
      invalidateAllFinancials();
      toast.success(`Financial year ${activeFy.label} closed and next FY opened`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  if (profitLossQuery.isLoading || balanceSheetQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />;
  }

  if (mode === 'statements') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant={bsSummary.isBalanced ? 'success' : 'warning'}>
              {bsSummary.isBalanced ? (
                <>
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Balance Sheet Parity OK (Assets = Liab + Equity)
                </>
              ) : (
                'Balance Sheet Variance Detected'
              )}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  'profit-and-loss',
                  ['Code', 'Account', 'Group', 'Amount'],
                  plRows.map((r) => [r.code, r.name, r.account_group, r.amount])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" /> P&amp;L CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  'balance-sheet',
                  ['Code', 'Account', 'Group', 'Balance'],
                  bsRows.map((r) => [r.code, r.name, r.account_group, r.amount])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" /> Balance Sheet CSV
            </Button>
            <Button type="button" size="sm" onClick={() => void handleExportStatementsPdf()}>
              <FileDown className="mr-1.5 h-4 w-4" /> Export Statements PDF
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Income</CardDescription>
              <CardTitle className="text-xl tabular-nums">{formatCurrency(plSummary.totalIncome, currency)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Expenses</CardDescription>
              <CardTitle className="text-xl tabular-nums">{formatCurrency(plSummary.totalExpense, currency)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Net Profit / (Loss)</CardDescription>
              <CardTitle className="text-xl tabular-nums">{formatCurrency(plSummary.netProfit, currency)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Assets</CardDescription>
              <CardTitle className="text-xl tabular-nums">{formatCurrency(bsSummary.totalAssets, currency)}</CardTitle>
            </CardHeader>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Profit &amp; Loss Statement</CardTitle>
              <CardDescription>Live Income minus Expenses from Posted Vouchers</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-2">Account</th>
                    <th className="py-2 pr-2">Group</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {plRows.map((r) => (
                    <tr key={r.account_id}>
                      <td className="py-2 pr-2">
                        <span className="font-mono text-xs text-muted-foreground mr-2">{r.code}</span>
                        {r.name}
                      </td>
                      <td className="py-2 pr-2 text-xs text-muted-foreground">{r.account_group}</td>
                      <td className="py-2 text-right">{formatCurrency(r.amount, currency)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border font-semibold">
                    <td colSpan={2} className="py-2.5 pr-2">
                      Net Profit / (Loss)
                    </td>
                    <td className="py-2.5 text-right">{formatCurrency(plSummary.netProfit, currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Balance Sheet</CardTitle>
              <CardDescription>Assets vs Liabilities + Equity (incl. Current Year Earnings)</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-2">Account</th>
                    <th className="py-2 pr-2">Group</th>
                    <th className="py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {bsRows.map((r) => (
                    <tr key={`${r.code}-${r.name}`}>
                      <td className="py-2 pr-2">
                        <span className="font-mono text-xs text-muted-foreground mr-2">{r.code}</span>
                        {r.name}
                      </td>
                      <td className="py-2 pr-2 text-xs text-muted-foreground">{r.account_group}</td>
                      <td className="py-2 text-right">{formatCurrency(r.amount, currency)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border font-semibold">
                    <td colSpan={2} className="py-2">
                      Total Assets / Total Liab &amp; Equity
                    </td>
                    <td className="py-2 text-right">
                      {formatCurrency(bsSummary.totalAssets, currency)} /{' '}
                      {formatCurrency(bsSummary.totalLiabAndEquity, currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Cash Flow Statement (Indirect Method)</CardTitle>
            <CardDescription>Operating working-capital adjustments, depreciation add-back, Capex &amp; Financing</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm tabular-nums">
            {cfRows.map((c, idx) => (
              <div key={idx} className="flex items-center justify-between border-b border-border py-1.5 last:border-0">
                <div>
                  <Badge variant="outline" className="mr-2">
                    {c.section}
                  </Badge>
                  <span>{c.label}</span>
                </div>
                <span className="font-medium">{formatCurrency(c.amount, currency)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ---------------- Period-End & Close Mode ----------------
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Period-End &amp; Month/Year Close Workbench</CardTitle>
            <CardDescription>
              Run depreciation, propose accruals &amp; WIP, value site stock, and lock closed periods.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              className="w-48"
              value={effectivePeriod?.id ?? ''}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.status})
                </option>
              ))}
            </Select>
            {effectivePeriod && (
              <Badge variant={effectivePeriod.status === 'Locked' ? 'warning' : 'success'}>
                {effectivePeriod.status === 'Locked' ? (
                  <>
                    <Lock className="mr-1 h-3 w-3" /> Locked
                  </>
                ) : (
                  'Open'
                )}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy || !effectivePeriod} onClick={() => void handleRunDepreciation()}>
            <Calculator className="mr-1.5 h-4 w-4" /> Run Monthly Depreciation
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy || !effectivePeriod} onClick={() => void handleProposeAccruals()}>
            Propose PO Accruals
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy || !effectivePeriod} onClick={() => void handleProposeWip()}>
            Propose Unbilled WIP
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Fixed Assets Register ({assets.length})</CardTitle>
            <CardDescription>Supports Straight-Line (SLM) &amp; Written-Down Value (WDV) depreciation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={(e) => void handleAddAsset(e)} className="space-y-2.5 rounded-lg border border-border p-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <Input value={assetCode} onChange={(e) => setAssetCode(e.target.value)} placeholder="Code (FA-01)" />
                <Input className="sm:col-span-2" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="Asset name" />
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <Select
                  value={assetCategory}
                  onChange={(e) =>
                    setAssetCategory(
                      e.target.value as
                        | 'IT & Hardware'
                        | 'Studio Furniture'
                        | 'Site Tools & Laser'
                        | 'Vehicle'
                        | 'Other'
                    )
                  }
                >
                  <option value="IT & Hardware">IT &amp; Hardware</option>
                  <option value="Studio Furniture">Studio Furniture</option>
                  <option value="Site Tools & Laser">Site Tools &amp; Laser</option>
                  <option value="Vehicle">Vehicle</option>
                  <option value="Other">Other</option>
                </Select>
                <Input type="number" step="0.01" value={assetCost} onChange={(e) => setAssetCost(e.target.value)} placeholder="Cost" />
                <Input type="number" step="0.01" value={assetSalvage} onChange={(e) => setAssetSalvage(e.target.value)} placeholder="Salvage" />
                <Select value={assetMethod} onChange={(e) => setAssetMethod(e.target.value as 'SLM' | 'WDV')}>
                  <option value="SLM">SLM</option>
                  <option value="WDV">WDV</option>
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {assetMethod === 'SLM' ? (
                  <Input className="w-32" type="number" value={assetLife} onChange={(e) => setAssetLife(e.target.value)} placeholder="Years" />
                ) : (
                  <Input className="w-32" type="number" step="0.5" value={assetWdvRate} onChange={(e) => setAssetWdvRate(e.target.value)} placeholder="WDV %" />
                )}
                <Button type="submit" size="sm" className="ml-auto">
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Asset
                </Button>
              </div>
            </form>

            <div className="space-y-2">
              {assets.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                  <div>
                    <p className="font-semibold">
                      <Building2 className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" />
                      {a.asset_code} — {a.name}
                    </p>
                    <p className="text-muted-foreground">
                      {a.category} · {a.depreciation_method} · Cost {formatCurrency(a.purchase_cost, currency)}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-semibold">
                      NBV {formatCurrency(Math.max(0, a.purchase_cost - a.accumulated_depreciation), currency)}
                    </p>
                    <p className="text-muted-foreground">
                      Accum Dep: {formatCurrency(a.accumulated_depreciation, currency)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Period-End Adjustments ({adjustments.length})</CardTitle>
            <CardDescription>Accruals and Unbilled WIP post with automatic reversal into the next open period.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {adjustments.length === 0 ? (
              <p className="text-sm text-muted-foreground">Click Propose PO Accruals or Propose Unbilled WIP above to scan for unbilled items.</p>
            ) : (
              adjustments.map((adj) => (
                <div key={adj.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{adj.kind}</Badge>
                      <span className="font-medium">{adj.description}</span>
                    </div>
                    <p className="mt-1 font-semibold tabular-nums">{formatCurrency(adj.amount, currency)}</p>
                  </div>
                  {adj.voucher_id ? (
                    <Badge variant="success">Posted</Badge>
                  ) : (
                    <Button type="button" size="sm" disabled={busy} onClick={() => void handlePostAdjustment(adj.id)}>
                      Post &amp; Auto-Reverse
                    </Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Weighted-Average Site Stock Valuation ({stockValRows.length})</CardTitle>
            <CardDescription>Flags inventory idle &gt;= 90 days as slow-moving.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {stockValRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No positive on-hand site inventory found.</p>
            ) : (
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-2">Item</th>
                    <th className="py-2 pr-2 text-right">Qty</th>
                    <th className="py-2 pr-2 text-right">Avg Cost</th>
                    <th className="py-2 pr-2 text-right">Value</th>
                    <th className="py-2 text-right">Age</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {stockValRows.map((s) => (
                    <tr key={`${s.project_id}-${s.item_name}`}>
                      <td className="py-2 pr-2 font-medium">
                        <Package className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" />
                        {s.item_name}
                      </td>
                      <td className="py-2 pr-2 text-right">
                        {s.on_hand_qty} {s.unit}
                      </td>
                      <td className="py-2 pr-2 text-right">{formatCurrency(s.weighted_unit_cost, currency)}</td>
                      <td className="py-2 pr-2 text-right font-semibold">{formatCurrency(s.stock_value, currency)}</td>
                      <td className="py-2 text-right">
                        {s.is_slow_moving ? (
                          <Badge variant="warning">
                            <AlertTriangle className="mr-1 h-3 w-3" /> 90d+ Slow
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">{s.last_movement_date}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Month-End &amp; Year-End Close</CardTitle>
            <CardDescription>
              Active FY: {activeFy?.label ?? '—'} · Reopen and Year Close require Owner role.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={checkTb} onChange={(e) => setCheckTb(e.target.checked)} />
                Trial Balance balanced (Dr = Cr)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={checkBank} onChange={(e) => setCheckBank(e.target.checked)} />
                Bank statements imported &amp; reconciled
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={checkAdj} onChange={(e) => setCheckAdj(e.target.checked)} />
                Accruals, WIP &amp; monthly depreciation reviewed
              </label>
            </div>

            {effectivePeriod?.status === 'Open' ? (
              <Button
                type="button"
                disabled={busy || !checkTb}
                onClick={() => void handleClosePeriod()}
                className="w-full"
              >
                <Lock className="mr-1.5 h-4 w-4" /> Close &amp; Lock {effectivePeriod.label}
              </Button>
            ) : (
              isOwner &&
              effectivePeriod && (
                <div className="space-y-2 rounded-lg border border-border p-3">
                  <Label htmlFor="reopen-reason">Owner Reopen Reason</Label>
                  <div className="flex gap-2">
                    <Input
                      id="reopen-reason"
                      value={reopenReason}
                      onChange={(e) => setReopenReason(e.target.value)}
                      placeholder="Audit adjustment required..."
                    />
                    <Button type="button" variant="outline" disabled={busy} onClick={() => void handleReopenPeriod()}>
                      <LockOpen className="mr-1.5 h-4 w-4" /> Reopen
                    </Button>
                  </div>
                </div>
              )
            )}

            {isOwner && activeFy && !activeFy.closed_at && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void handleCloseYear()} className="w-full">
                Close Financial Year ({activeFy.label}) &amp; Roll Retained Earnings
              </Button>
            )}

            {closingRuns.length > 0 && (
              <div className="space-y-1.5 pt-2">
                <p className="text-xs font-semibold text-muted-foreground">Closing Audit History</p>
                {closingRuns.slice(0, 5).map((cr) => (
                  <div key={cr.id} className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {cr.run_type} {cr.reason ? `— ${cr.reason}` : ''}
                    </span>
                    <span>{cr.created_at.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Offset Client Advance vs Invoice (2030 &rarr; 1110)</CardTitle>
          <CardDescription>
            Adjust prior unearned client retainer deposits against an issued project invoice.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleOffsetClientAdvance(e)} className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="adv-invoice">Target Invoice</Label>
              <Select
                id="adv-invoice"
                value={advInvoiceId}
                onChange={(e) => setAdvInvoiceId(e.target.value)}
              >
                <option value="">Select invoice...</option>
                {openInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_number} ({inv.status} · {formatCurrency(inv.total_amount, currency)})
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="adv-amount">Offset Amount</Label>
              <Input
                id="adv-amount"
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                placeholder="25000.00"
                value={advAmount}
                onChange={(e) => setAdvAmount(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={busy || !advInvoiceId} className="w-full">
                Post Advance Offset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
