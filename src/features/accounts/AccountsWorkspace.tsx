import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  BookOpen,
  CheckCircle2,
  Download,
  Landmark,
  RefreshCw,
  RotateCcw,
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
import { useProjects } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile, parseCsv } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { VendorBillsPanel } from './VendorBillsPanel';
import { VoucherEntryGrid } from './VoucherEntryGrid';
import {
  useAccountsCoreData,
  useImportOpeningBalances,
  usePostFromEvent,
  useReverseVoucher,
} from './hooks';
import {
  buildTallyVoucherCsv,
  computeTrialBalanceTotals,
} from './schemas';
import {
  buildTallyEnvelopeXml,
  downloadXmlFile,
  parseOpeningBalanceRows,
  type OpeningBalanceUpdate,
} from './tally';

const StatementsAndClosePanel = lazy(() =>
  import('./StatementsAndClosePanel').then((m) => ({ default: m.StatementsAndClosePanel }))
);

const ACCOUNTS_TABS = [
  { id: 'vouchers', label: 'Day Book & Vouchers' },
  { id: 'bills', label: 'Vendor Bills (3-Way)' },
  { id: 'tb', label: 'Trial Balance & Ledgers' },
  { id: 'statements', label: 'Statements' },
  { id: 'close', label: 'Period-End & Close' },
  { id: 'bank', label: 'Bank Recon' },
  { id: 'petty', label: 'Petty Cash' },
] as const;

type AccountsTab = (typeof ACCOUNTS_TABS)[number]['id'];

export function AccountsWorkspace() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const { data: projects = [] } = useProjects('');

  const {
    accountsQuery,
    periodsQuery,
    partiesQuery,
    vouchersQuery,
    trialBalanceQuery,
    ledgerQuery,
    ageingQuery,
    gstQuery,
    vendorBillsQuery,
    bankAccountsQuery,
    bankLinesQuery,
    pettyCashQuery,
  } = useAccountsCoreData();

  const reverseVoucher = useReverseVoucher();
  const postFromEvent = usePostFromEvent();
  const importOpeningBalances = useImportOpeningBalances();
  const [searchParams, setSearchParams] = useSearchParams();
  const tallyMode = Boolean(settings?.v22_features?.tally_mode);

  const initialTab = (searchParams.get('tab') as AccountsTab | null) ?? 'vouchers';
  const [tab, setTab] = useState<AccountsTab>(
    ACCOUNTS_TABS.some((t) => t.id === initialTab) ? initialTab : 'vouchers'
  );
  useEffect(() => {
    const paramTab = searchParams.get('tab') as AccountsTab | null;
    if (paramTab && ACCOUNTS_TABS.some((t) => t.id === paramTab)) {
      setTab(paramTab);
    }
  }, [searchParams]);

  const [openingImportOpen, setOpeningImportOpen] = useState(false);
  const [openingPreview, setOpeningPreview] = useState<{
    updates: OpeningBalanceUpdate[];
    unmatchedCodes: string[];
    totalDebit: number;
    totalCredit: number;
    diff: number;
  } | null>(null);
  const [bookFilter, setBookFilter] = useState<'all' | 'cash' | 'bank'>('all');
  const [ledgerAccountFilter, setLedgerAccountFilter] = useState('');
  const [syncingEvents, setSyncingEvents] = useState(false);
  const [seedingCoa, setSeedingCoa] = useState(false);

  // Bank Recon state
  const [bankName, setBankName] = useState('');
  const [bankLast4, setBankLast4] = useState('');
  const [selectedBankId, setSelectedBankId] = useState('');

  // Petty Cash state
  const [pcType, setPcType] = useState<'Top-up' | 'Expense'>('Expense');
  const [pcDate, setPcDate] = useState(new Date().toISOString().slice(0, 10));
  const [pcProjectId, setPcProjectId] = useState('');
  const [pcDesc, setPcDesc] = useState('');
  const [pcAmount, setPcAmount] = useState('');

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const periods = useMemo(() => periodsQuery.data ?? [], [periodsQuery.data]);
  const parties = useMemo(() => partiesQuery.data ?? [], [partiesQuery.data]);
  const vouchers = useMemo(() => vouchersQuery.data ?? [], [vouchersQuery.data]);
  const tbRows = useMemo(() => trialBalanceQuery.data ?? [], [trialBalanceQuery.data]);
  const ledgerRows = useMemo(() => ledgerQuery.data ?? [], [ledgerQuery.data]);
  const ageingRows = useMemo(() => ageingQuery.data ?? [], [ageingQuery.data]);
  const bills = useMemo(() => vendorBillsQuery.data ?? [], [vendorBillsQuery.data]);
  const bankAccounts = useMemo(() => bankAccountsQuery.data ?? [], [bankAccountsQuery.data]);
  const bankLines = useMemo(() => bankLinesQuery.data ?? [], [bankLinesQuery.data]);
  const pettyRows = useMemo(() => pettyCashQuery.data ?? [], [pettyCashQuery.data]);

  const tbTotals = useMemo(() => computeTrialBalanceTotals(tbRows), [tbRows]);

  const filteredVouchers = useMemo(() => {
    if (bookFilter === 'all') return vouchers;
    const targetCode = bookFilter === 'cash' ? '1010' : '1030';
    return vouchers.filter((v) =>
      (v.voucher_lines ?? []).some((l) => l.accounts?.code === targetCode || (bookFilter === 'cash' && l.accounts?.code === '1020'))
    );
  }, [vouchers, bookFilter]);

  const filteredLedger = useMemo(() => {
    if (!ledgerAccountFilter) return ledgerRows;
    return ledgerRows.filter((r) => r.account_id === ledgerAccountFilter);
  }, [ledgerRows, ledgerAccountFilter]);

  const handleSyncInvoicesAndPayments = async () => {
    setSyncingEvents(true);
    try {
      const [{ data: invs }, { data: pays }] = await Promise.all([
        supabase.from('invoices').select('id').neq('status', 'Draft').is('archived_at', null),
        supabase.from('payments').select('id').is('archived_at', null),
      ]);
      let posted = 0;
      for (const inv of invs ?? []) {
        await postFromEvent.mutateAsync({ sourceType: 'invoice', sourceId: inv.id });
        posted += 1;
      }
      for (const p of pays ?? []) {
        await postFromEvent.mutateAsync({ sourceType: 'payment', sourceId: p.id });
        posted += 1;
      }
      toast.success(`Synced ${posted} invoice/payment events to ledger`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setSyncingEvents(false);
    }
  };

  const handleCreateBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const bankLedger = accounts.find((a) => a.code === '1030');
    if (!bankLedger || !bankName.trim()) {
      toast.error('Bank name is required');
      return;
    }
    const { data, error } = await supabase
      .from('bank_accounts')
      .insert({
        account_id: bankLedger.id,
        bank_name: bankName.trim(),
        account_last4: bankLast4.trim() || null,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setBankName('');
    setBankLast4('');
    setSelectedBankId(data.id);
    void queryClient.invalidateQueries({ queryKey: ['bank_accounts'] });
    toast.success('Bank account added');
  };

  const handleImportBankCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const bankId = selectedBankId || bankAccounts[0]?.id;
    if (!file || !bankId) {
      toast.error('Create/select a bank account before importing a CSV statement');
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      const rows = parsed.rows
        .filter((r) => r.length >= 2)
        .map((cols) => ({
          bank_account_id: bankId,
          txn_date: /^\d{4}-\d{2}-\d{2}$/.test(cols[0]?.trim() ?? '')
            ? cols[0].trim()
            : new Date().toISOString().slice(0, 10),
          description: cols[1]?.trim() || 'Bank statement line',
          reference: cols[2]?.trim() || null,
          debit: Math.max(0, Number(cols[3]) || 0),
          credit: Math.max(0, Number(cols[4]) || 0),
          created_by: user?.id ?? null,
        }));
      if (rows.length === 0) {
        toast.error('No valid rows found in CSV (expected: Date, Description, Reference, Debit, Credit)');
        return;
      }
      const { error } = await supabase.from('bank_statement_lines').insert(rows);
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['bank_statement_lines'] });
      toast.success(`Imported ${rows.length} bank statement lines`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      e.target.value = '';
    }
  };

  const handleMatchBankLine = async (lineId: string, voucherId: string) => {
    if (!voucherId) return;
    const { error } = await supabase
      .from('bank_statement_lines')
      .update({ matched_voucher_id: voucherId, reconciled_at: new Date().toISOString() })
      .eq('id', lineId);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['bank_statement_lines'] });
    toast.success('Bank line reconciled');
  };

  const handleCreatePettyCash = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(pcAmount);
    if (!pcDesc.trim() || !Number.isFinite(amount) || amount <= 0) {
      toast.error('Description and positive amount are required');
      return;
    }
    const { data, error } = await supabase
      .from('petty_cash_entries')
      .insert({
        project_id: pcProjectId || null,
        entry_date: pcDate,
        entry_type: pcType,
        description: pcDesc.trim(),
        amount,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    await postFromEvent.mutateAsync({ sourceType: 'petty_cash', sourceId: data.id });
    setPcDesc('');
    setPcAmount('');
    void queryClient.invalidateQueries({ queryKey: ['petty_cash_entries'] });
    toast.success('Petty cash entry recorded & posted');
  };

  const handleExportTallyCsv = () => {
    const csv = buildTallyVoucherCsv(vouchers);
    downloadCsvFile(
      `crafted-notion-vouchers-${new Date().toISOString().slice(0, 10)}`,
      csv.headers,
      csv.rows
    );
    toast.success('Tally/Zoho compatible voucher CSV exported');
  };

  const handleSeedCoa = async () => {
    setSeedingCoa(true);
    try {
      const { error } = await supabase.rpc('seed_chart_of_accounts');
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['periods'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      toast.success('Starter Chart of Accounts & active FY periods seeded');
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setSeedingCoa(false);
    }
  };

  if (accountsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {accounts.length === 0 && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Initialize Chart of Accounts</CardTitle>
              <CardDescription>
                Seed the starter Indian Interior &amp; Fit-Out Chart of Accounts and open monthly periods for this financial year.
              </CardDescription>
            </div>
            <Button type="button" disabled={seedingCoa} onClick={() => void handleSeedCoa()}>
              {seedingCoa ? 'Seeding…' : 'Seed Chart of Accounts'}
            </Button>
          </CardHeader>
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {ACCOUNTS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('tab', t.id);
                  return next;
                });
              }}
              className={`min-h-[44px] shrink-0 rounded-full px-4 text-sm font-medium transition-colors ${
                tab === t.id
                  ? 'bg-[#D9232A] text-white'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={syncingEvents}
            onClick={() => void handleSyncInvoicesAndPayments()}
          >
            <RefreshCw className={`mr-1.5 h-4 w-4 ${syncingEvents ? 'animate-spin' : ''}`} />
            Sync Invoices &amp; Payments
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportTallyCsv}>
            <Download className="mr-1.5 h-4 w-4" /> Tally/Zoho CSV
          </Button>
          {tallyMode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const xml = buildTallyEnvelopeXml(
                  vouchers,
                  settings?.company_name ?? DEFAULT_SETTINGS.company_name
                );
                downloadXmlFile(`crafted-notion-tally-${new Date().toISOString().slice(0, 10)}.xml`, xml);
                toast.success('Tally ENVELOPE XML exported');
              }}
            >
              <Download className="mr-1.5 h-4 w-4" /> Tally XML
            </Button>
          )}
        </div>
      </div>

      {tab === 'vouchers' && (
        <div className="space-y-4">
          <VoucherEntryGrid
            accounts={accounts}
            parties={parties}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            currency={currency}
            tallyMode={tallyMode}
          />

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Day Book / Cash Book / Bank Book ({filteredVouchers.length})</CardTitle>
                <CardDescription>Posted vouchers are immutable; use Reverse to adjust.</CardDescription>
              </div>
              <div className="flex gap-1.5">
                {(['all', 'cash', 'bank'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setBookFilter(f)}
                    className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${
                      bookFilter === f ? 'bg-[#D9232A] text-white' : 'border border-border text-muted-foreground'
                    }`}
                  >
                    {f === 'all' ? 'Day Book' : `${f} Book`}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {filteredVouchers.length === 0 ? (
                <p className="text-sm text-muted-foreground">No vouchers posted yet.</p>
              ) : (
                filteredVouchers.map((v) => {
                  const total = (v.voucher_lines ?? []).reduce((s, l) => s + Number(l.debit || 0), 0);
                  return (
                    <div key={v.id} className="rounded-lg border border-border p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <BookOpen className="h-4 w-4 text-muted-foreground" />
                          <span className="font-semibold text-sm">{v.voucher_number}</span>
                          <Badge variant="outline">{v.voucher_type}</Badge>
                          <Badge
                            variant={
                              v.status === 'Posted' ? 'success' : v.status === 'Reversed' ? 'warning' : 'neutral'
                            }
                          >
                            {v.status}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm tabular-nums">
                            {formatCurrency(total, currency)}
                          </span>
                          <span className="text-xs text-muted-foreground">{v.voucher_date}</span>
                          {v.status === 'Posted' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void reverseVoucher.mutateAsync({
                                  voucherId: v.id,
                                  reason: 'Reversed from Day Book',
                                })
                              }
                            >
                              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reverse
                            </Button>
                          )}
                        </div>
                      </div>
                      {v.narration && <p className="text-xs text-muted-foreground">{v.narration}</p>}
                      <div className="grid gap-1 text-xs tabular-nums">
                        {(v.voucher_lines ?? []).map((l) => (
                          <div key={l.id} className="flex items-center justify-between text-muted-foreground">
                            <span>
                              {l.accounts ? `${l.accounts.code} ${l.accounts.name}` : l.account_id}
                            </span>
                            <span>
                              {Number(l.debit) > 0
                                ? `Dr ${formatCurrency(l.debit, currency)}`
                                : `Cr ${formatCurrency(l.credit, currency)}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'bills' && <VendorBillsPanel bills={bills} currency={currency} />}

      {tab === 'tb' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Trial Balance Check</CardDescription>
                <CardTitle className="text-lg">
                  {tbTotals.isBalanced ? 'Balanced (Dr = Cr)' : 'Mismatch'}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground tabular-nums">
                Dr {formatCurrency(tbTotals.closingDebit, currency)} · Cr{' '}
                {formatCurrency(tbTotals.closingCredit, currency)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Output GST Payable</CardDescription>
                <CardTitle className="text-lg tabular-nums">
                  {formatCurrency(
                    (gstQuery.data?.output_cgst ?? 0) +
                      (gstQuery.data?.output_sgst ?? 0) +
                      (gstQuery.data?.output_igst ?? 0),
                    currency
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground tabular-nums">
                CGST {formatCurrency(gstQuery.data?.output_cgst ?? 0, currency)} · SGST{' '}
                {formatCurrency(gstQuery.data?.output_sgst ?? 0, currency)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Input GST Credit</CardDescription>
                <CardTitle className="text-lg tabular-nums">
                  {formatCurrency(gstQuery.data?.input_gst_credit ?? 0, currency)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Eligible vendor bill ITC</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Net GST Payable</CardDescription>
                <CardTitle className="text-lg tabular-nums">
                  {formatCurrency(
                    Math.max(
                      0,
                      (gstQuery.data?.output_cgst ?? 0) +
                        (gstQuery.data?.output_sgst ?? 0) +
                        (gstQuery.data?.output_igst ?? 0) -
                        (gstQuery.data?.input_gst_credit ?? 0)
                    ),
                    currency
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Output minus Input credit</CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Trial Balance</CardTitle>
                <CardDescription>Live SQL closing debit/credit balances across all accounts.</CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                {tallyMode && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setOpeningPreview(null);
                      setOpeningImportOpen(true);
                    }}
                  >
                    <Upload className="mr-1.5 h-4 w-4" /> Import Opening Balances
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsvFile(
                      'trial-balance',
                      ['Code', 'Account', 'Group', 'Total Dr', 'Total Cr', 'Closing Dr', 'Closing Cr'],
                      tbRows.map((r) => [
                        r.code,
                        r.name,
                        r.account_group,
                        r.total_debit,
                        r.total_credit,
                        r.closing_debit,
                        r.closing_credit,
                      ])
                    )
                  }
                >
                  <Download className="mr-1.5 h-4 w-4" /> CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Account</th>
                    <th className="py-2 pr-3">Group</th>
                    <th className="py-2 pr-3 text-right">Closing Dr</th>
                    <th className="py-2 text-right">Closing Cr</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {tbRows.map((r) => (
                    <tr key={r.account_id}>
                      <td className="py-2 pr-3 font-mono text-xs">{r.code}</td>
                      <td className="py-2 pr-3 font-medium">{r.name}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{r.account_group}</td>
                      <td className="py-2 pr-3 text-right">
                        {r.closing_debit > 0 ? formatCurrency(r.closing_debit, currency) : '—'}
                      </td>
                      <td className="py-2 text-right">
                        {r.closing_credit > 0 ? formatCurrency(r.closing_credit, currency) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border font-semibold tabular-nums">
                    <td colSpan={3} className="py-2.5 pr-3">
                      Grand Total
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatCurrency(tbTotals.closingDebit, currency)}
                    </td>
                    <td className="py-2.5 text-right">
                      {formatCurrency(tbTotals.closingCredit, currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Party Ageing (Receivables &amp; Payables)</CardTitle>
                <CardDescription>0–30, 31–60, 61–90, and 90+ days buckets.</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {ageingRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No open receivables or payables.</p>
                ) : (
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-2">Party</th>
                        <th className="py-2 pr-2">Type</th>
                        <th className="py-2 pr-2 text-right">0-30d</th>
                        <th className="py-2 pr-2 text-right">31-60d</th>
                        <th className="py-2 pr-2 text-right">61-90d</th>
                        <th className="py-2 pr-2 text-right">90+d</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ageingRows.map((row) => (
                        <tr key={`${row.party_id}-${row.ledger_side}`}>
                          <td className="py-2 pr-2 font-medium">{row.party_name}</td>
                          <td className="py-2 pr-2">{row.ledger_side}</td>
                          <td className="py-2 pr-2 text-right">{formatCurrency(row.bucket_0_30, currency)}</td>
                          <td className="py-2 pr-2 text-right">{formatCurrency(row.bucket_31_60, currency)}</td>
                          <td className="py-2 pr-2 text-right">{formatCurrency(row.bucket_61_90, currency)}</td>
                          <td className="py-2 pr-2 text-right">{formatCurrency(row.bucket_90_plus, currency)}</td>
                          <td className="py-2 text-right font-semibold">
                            {formatCurrency(row.total_outstanding, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>Account Ledger Drill-Down</CardTitle>
                <Select
                  className="w-56"
                  value={ledgerAccountFilter}
                  onChange={(e) => setLedgerAccountFilter(e.target.value)}
                >
                  <option value="">All accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </CardHeader>
              <CardContent className="max-h-72 overflow-y-auto space-y-2">
                {filteredLedger.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No posted ledger lines yet.</p>
                ) : (
                  filteredLedger.map((r) => (
                    <div key={r.line_id} className="flex items-center justify-between rounded border border-border p-2 text-xs">
                      <div>
                        <p className="font-medium">
                          {r.account_code} {r.account_name} · {r.voucher_number}
                        </p>
                        <p className="text-muted-foreground">
                          {r.voucher_date} {r.party_name ? `· ${r.party_name}` : ''}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {Number(r.debit) > 0
                          ? `Dr ${formatCurrency(r.debit, currency)}`
                          : `Cr ${formatCurrency(r.credit, currency)}`}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {tab === 'bank' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Bank Accounts &amp; Statement CSV Import</CardTitle>
              <CardDescription>CSV columns: Date (YYYY-MM-DD), Description, Reference, Debit, Credit.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleCreateBankAccount(e)} className="flex flex-wrap gap-2">
                <Input
                  className="flex-1 min-w-[160px]"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Bank name (e.g. HDFC Studio Current)"
                />
                <Input
                  className="w-28"
                  value={bankLast4}
                  onChange={(e) => setBankLast4(e.target.value)}
                  placeholder="Last 4"
                />
                <Button type="submit" size="sm">
                  <Landmark className="mr-1.5 h-3.5 w-3.5" /> Add Bank
                </Button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  className="flex-1 min-w-[180px]"
                  value={selectedBankId}
                  onChange={(e) => setSelectedBankId(e.target.value)}
                >
                  <option value="">Select bank account...</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} {b.account_last4 ? `•••• ${b.account_last4}` : ''}
                    </option>
                  ))}
                </Select>
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted">
                  <Upload className="h-4 w-4" /> Import Statement CSV
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void handleImportBankCsv(e)} />
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Reconcile Statement Lines ({bankLines.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 max-h-96 overflow-y-auto">
              {bankLines.length === 0 ? (
                <p className="text-sm text-muted-foreground">Import a bank CSV to start reconciling.</p>
              ) : (
                bankLines.map((line) => (
                  <div key={line.id} className="rounded-lg border border-border p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{line.description}</span>
                      <span className="tabular-nums font-semibold">
                        {line.credit > 0
                          ? `+${formatCurrency(line.credit, currency)}`
                          : `-${formatCurrency(line.debit, currency)}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{line.txn_date}</span>
                      {line.matched_voucher_id ? (
                        <Badge variant="success">
                          <CheckCircle2 className="mr-1 h-3 w-3" /> Matched
                        </Badge>
                      ) : (
                        <Select
                          className="h-8 w-48 text-xs"
                          value=""
                          onChange={(e) => void handleMatchBankLine(line.id, e.target.value)}
                        >
                          <option value="">Match voucher...</option>
                          {vouchers
                            .filter((v) => v.status === 'Posted')
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.voucher_number} ({v.voucher_date})
                              </option>
                            ))}
                        </Select>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'petty' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Petty Cash Book</CardTitle>
              <CardDescription>Each entry automatically posts a balanced voucher via post_from_event.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleCreatePettyCash(e)} className="space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Select value={pcType} onChange={(e) => setPcType(e.target.value as 'Top-up' | 'Expense')}>
                    <option value="Expense">Expense</option>
                    <option value="Top-up">Top-up (Imprest)</option>
                  </Select>
                  <Input type="date" value={pcDate} onChange={(e) => setPcDate(e.target.value)} />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={pcAmount}
                    onChange={(e) => setPcAmount(e.target.value)}
                    placeholder="Amount"
                  />
                </div>
                <Select value={pcProjectId} onChange={(e) => setPcProjectId(e.target.value)}>
                  <option value="">Studio General</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={pcDesc}
                  onChange={(e) => setPcDesc(e.target.value)}
                  placeholder="Site tea/snacks, courier, hardware consumables..."
                />
                <Button type="submit" size="sm">
                  <Banknote className="mr-1.5 h-4 w-4" /> Record &amp; Post
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Petty Cash Entries ({pettyRows.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {pettyRows.map((pc) => (
                <div key={pc.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
                  <div>
                    <p className="font-medium">{pc.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {pc.entry_date} · {pc.entry_type}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatCurrency(pc.amount, currency)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
      {(tab === 'statements' || tab === 'close') && (
        <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
          <StatementsAndClosePanel
            mode={tab}
            periods={periods}
            currency={currency}
            companyName={settings?.company_name ?? DEFAULT_SETTINGS.company_name}
          />
        </Suspense>
      )}

      <Modal
        open={openingImportOpen}
        onClose={() => setOpeningImportOpen(false)}
        title="Import Opening Balances (CSV / Excel Export)"
        description="Upload a CSV with columns: Code, Opening Balance, Side (Debit or Credit)."
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ob-csv">Select CSV file</Label>
            <Input
              id="ob-csv"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => {
                  const parsed = parseCsv(txt);
                  const allRows = parsed.headers.length > 0 ? [parsed.headers, ...parsed.rows] : parsed.rows;
                  setOpeningPreview(parseOpeningBalanceRows(allRows, accounts));
                });
              }}
            />
          </div>

          {openingPreview && (
            <div className="space-y-2 rounded-lg border border-border p-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2 font-medium">
                <span>Matched accounts: {openingPreview.updates.length}</span>
                <span>
                  Dr {formatCurrency(openingPreview.totalDebit, currency)} · Cr{' '}
                  {formatCurrency(openingPreview.totalCredit, currency)}
                </span>
              </div>
              {Math.abs(openingPreview.diff) > 0.01 && (
                <p className="font-medium text-amber-600 dark:text-amber-400">
                  Warning: Opening Dr and Cr differ by{' '}
                  {formatCurrency(Math.abs(openingPreview.diff), currency)}. Verify before closing.
                </p>
              )}
              {openingPreview.unmatchedCodes.length > 0 && (
                <p className="text-muted-foreground">
                  Unmatched codes skipped: {openingPreview.unmatchedCodes.join(', ')}
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpeningImportOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                !openingPreview || openingPreview.updates.length === 0 || importOpeningBalances.isPending
              }
              onClick={() => {
                if (!openingPreview) return;
                void importOpeningBalances
                  .mutateAsync(openingPreview.updates)
                  .then(() => {
                    setOpeningImportOpen(false);
                    setOpeningPreview(null);
                  });
              }}
            >
              {importOpeningBalances.isPending ? 'Importing…' : 'Apply Opening Balances'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
