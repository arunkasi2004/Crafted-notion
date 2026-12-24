import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { useAllProjectFinancials } from '@/features/finance/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { isSupabaseConfigured } from '@/lib/env';
import { formatCurrency } from '@/lib/format';
import {
  computeConversionStats,
  computeMonthlyRevenue,
  computeResponseTimesBySize,
  filterByDateRange,
  formatDurationHoursMinutes,
  type LeadReportRow,
} from '@/lib/reports';
import { supabase } from '@/lib/supabase';
import { computePipelineFunnel } from './analytics';

const ReportsCharts = lazy(() =>
  import('./ReportsCharts').then((m) => ({ default: m.ReportsCharts }))
);
const AccountsWorkspace = lazy(() =>
  import('@/features/accounts/AccountsWorkspace').then((m) => ({
    default: m.AccountsWorkspace,
  }))
);
const GrowthReportsSection = lazy(() =>
  import('@/features/growth/GrowthReportsSection').then((m) => ({
    default: m.GrowthReportsSection,
  }))
);

export function ReportsPage() {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const canSeeAccounts = canSeeMoney || profile?.role === 'accountant';
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const [section, setSection] = useState<'studio' | 'growth' | 'accounts'>('studio');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const { data: leadRows = [], isLoading: leadsLoading } = useQuery({
    queryKey: ['reports', 'lead_response_times', profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_response_times')
        .select('*')
        .order('enquiry_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as LeadReportRow[];
    },
    enabled: Boolean(profile && profile.role !== 'site_engineer' && isSupabaseConfigured),
  });

  const { data: payments = [], isLoading: paymentsLoading } = useQuery({
    queryKey: ['reports', 'payments', profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('payments')
        .select('id, paid_at, amount, method')
        .is('archived_at', null)
        .order('paid_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; paid_at: string; amount: number; method: string }>;
    },
    enabled: Boolean(canSeeMoney && isSupabaseConfigured),
  });

  const { data: financials = [], isLoading: financialsLoading } = useAllProjectFinancials();

  const filteredLeads = useMemo(
    () => filterByDateRange(leadRows, (l) => l.enquiry_at, fromDate, toDate),
    [leadRows, fromDate, toDate]
  );

  const filteredPayments = useMemo(
    () => filterByDateRange(payments, (p) => p.paid_at, fromDate, toDate),
    [payments, fromDate, toDate]
  );

  const conversionBySource = useMemo(
    () => computeConversionStats(filteredLeads, 'source'),
    [filteredLeads]
  );

  const conversionByDesigner = useMemo(
    () => computeConversionStats(filteredLeads, 'owner_name'),
    [filteredLeads]
  );

  const { bySize: responseBySize, avgDaysLeadToSigned } = useMemo(
    () => computeResponseTimesBySize(filteredLeads),
    [filteredLeads]
  );

  const monthlyRevenue = useMemo(
    () => computeMonthlyRevenue(filteredPayments),
    [filteredPayments]
  );

  const funnel = useMemo(() => computePipelineFunnel(filteredLeads), [filteredLeads]);

  const overBudgetProjects = useMemo(
    () => financials.filter((pf) => pf.over_90_percent || Number(pf.spent_total) > Number(pf.budget_total)),
    [financials]
  );

  const kpis = useMemo(() => {
    const total = filteredLeads.length;
    const won = filteredLeads.filter((l) => l.stage === 'Won').length;
    const winRate = total > 0 ? Math.round((won / total) * 1000) / 10 : 0;
    const budgets = financials.map((f) => Number(f.budget_total)).filter((b) => b > 0);
    const avgProjectValue =
      budgets.length > 0 ? budgets.reduce((a, b) => a + b, 0) / budgets.length : 0;
    const totalRevenue = filteredPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

    return { total, won, winRate, avgProjectValue, totalRevenue };
  }, [filteredLeads, financials, filteredPayments]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const { downloadExecutiveReportPdf } = await import('./ReportsExecutivePdf');
      await downloadExecutiveReportPdf({
        companyName: settings?.company_name ?? DEFAULT_SETTINGS.company_name,
        currency,
        dateRangeLabel:
          fromDate || toDate ? `${fromDate || 'Start'} to ${toDate || 'Today'}` : 'All time',
        canSeeMoney,
        kpis: {
          totalLeads: kpis.total,
          wonLeads: kpis.won,
          winRate: kpis.winRate,
          avgDaysToSign: avgDaysLeadToSigned,
          totalRevenue: kpis.totalRevenue,
          avgProjectValue: kpis.avgProjectValue,
        },
        funnel,
        bySource: conversionBySource,
        byDesigner: conversionByDesigner,
        monthlyRevenue,
        financials,
      });
      toast.success('Executive Analytics PDF exported');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExportingPdf(false);
    }
  };

  const applyPresetDays = (days: number | null) => {
    if (days === null) {
      setFromDate('');
      setToDate('');
      return;
    }
    const end = new Date();
    const start = new Date(Date.now() - days * 86400_000);
    setFromDate(start.toISOString().slice(0, 10));
    setToDate(end.toISOString().slice(0, 10));
  };

  const loading = leadsLoading || paymentsLoading || financialsLoading;

  if (profile?.role === 'site_engineer') {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-base text-muted-foreground">
            Reports are not available for Site Engineer accounts.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Reports</h1>
            <p className="text-base text-muted-foreground">
              Conversion performance, studio response times, monthly revenue, and budget health.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSection('studio')}
              className={`min-h-[40px] rounded-full px-4 text-sm font-medium transition-colors ${
                section === 'studio'
                  ? 'bg-[#D9232A] text-white'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              Analytics Studio
            </button>
            <button
              type="button"
              onClick={() => setSection('growth')}
              className={`min-h-[40px] rounded-full px-4 text-sm font-medium transition-colors ${
                section === 'growth'
                  ? 'bg-[#D9232A] text-white'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              Growth &amp; Targets
            </button>
            {canSeeAccounts && (
              <button
                type="button"
                onClick={() => setSection('accounts')}
                className={`min-h-[40px] rounded-full px-4 text-sm font-medium transition-colors ${
                  section === 'accounts'
                    ? 'bg-[#D9232A] text-white'
                    : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                Accounts &amp; Ledgers
              </button>
            )}
          </div>
        </div>

        {section === 'studio' && (
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-end">
          <div>
            <Label htmlFor="rep-from" className="text-xs">
              From
            </Label>
            <Input
              id="rep-from"
              type="date"
              className="w-full sm:w-36"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="rep-to" className="text-xs">
              To
            </Label>
            <Input
              id="rep-to"
              type="date"
              className="w-full sm:w-36"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
            <Button type="button" variant="outline" size="sm" onClick={() => applyPresetDays(30)}>
              30d
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => applyPresetDays(90)}>
              90d
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => applyPresetDays(null)}>
              All time
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={exportingPdf || loading}
              onClick={() => void handleExportPdf()}
            >
              <FileText className="mr-1.5 h-4 w-4" />
              <span>{exportingPdf ? 'Exporting…' : 'Executive PDF'}</span>
            </Button>
          </div>
        </div>
        )}
      </div>

      {canSeeAccounts && section === 'accounts' ? (
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
          <AccountsWorkspace />
        </Suspense>
      ) : section === 'growth' ? (
        <Suspense fallback={<Skeleton className="h-44 w-full rounded-xl" />}>
          <GrowthReportsSection currency={currency} />
        </Suspense>
      ) : (
      <>
      {/* Executive KPI Strip */}
      <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${canSeeMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-2'}`}>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription className="text-sm">Lead win rate</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums">
              {kpis.winRate}%{' '}
              <span className="text-xs sm:text-sm font-normal text-muted-foreground">
                ({kpis.won}/{kpis.total})
              </span>
            </CardTitle>
          </CardHeader>
        </Card>
        {canSeeMoney && (
          <Card>
            <CardHeader className="pb-3">
              <CardDescription className="text-sm">Avg project value</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums truncate">
                {formatCurrency(kpis.avgProjectValue, currency)}
              </CardTitle>
            </CardHeader>
          </Card>
        )}
        <Card>
          <CardHeader className="pb-3">
            <CardDescription className="text-sm">Avg lead to signed</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums">
              {avgDaysLeadToSigned !== null ? `${avgDaysLeadToSigned}d` : '—'}
            </CardTitle>
          </CardHeader>
        </Card>
        {canSeeMoney && (
          <Card>
            <CardHeader className="pb-3">
              <CardDescription className="text-sm">Collected revenue</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums truncate">
                {formatCurrency(kpis.totalRevenue, currency)}
              </CardTitle>
            </CardHeader>
          </Card>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Rich Twenty-Style Visualizations & Custom Report Builder */}
          <Suspense
            fallback={
              <div className="grid gap-6 lg:grid-cols-2">
                <Skeleton className="h-80 w-full rounded-lg" />
                <Skeleton className="h-80 w-full rounded-lg" />
              </div>
            }
          >
            <ReportsCharts
              currency={currency}
              canSeeMoney={canSeeMoney}
              filteredLeads={filteredLeads}
              filteredPayments={filteredPayments}
              monthlyRevenue={monthlyRevenue}
              conversionBySource={conversionBySource}
              financials={financials}
            />
          </Suspense>

          {/* Lead Conversion by Source & Designer */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <div>
                  <CardTitle>Conversion by source</CardTitle>
                  <CardDescription>Which enquiry channels convert to Won projects.</CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadCsvFile(
                      'conversion-by-source',
                      canSeeMoney
                        ? ['Source', 'Total Leads', 'Won', 'Lost', 'Conversion %', 'Pipeline Value']
                        : ['Source', 'Total Leads', 'Won', 'Lost', 'Conversion %'],
                      conversionBySource.map((r) =>
                        canSeeMoney
                          ? [r.group, r.totalLeads, r.wonLeads, r.lostLeads, r.conversionPercent, r.pipelineValue]
                          : [r.group, r.totalLeads, r.wonLeads, r.lostLeads, r.conversionPercent]
                      )
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  <span>CSV</span>
                </Button>
              </CardHeader>
              <CardContent>
                {conversionBySource.length === 0 ? (
                  <p className="text-base text-muted-foreground">No leads to analyze yet.</p>
                ) : (
                  <>
                    <div className="space-y-2 md:hidden">
                      {conversionBySource.map((row) => (
                        <div
                          key={row.group}
                          className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-sm tabular-nums"
                        >
                          <div>
                            <p className="font-semibold text-foreground">{row.group}</p>
                            <p className="text-xs text-muted-foreground">
                              {row.wonLeads} won of {row.totalLeads} leads
                            </p>
                          </div>
                          <Badge variant="outline">{row.conversionPercent}%</Badge>
                        </div>
                      ))}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm tabular-nums">
                        <thead>
                          <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                            <th className="py-2 pr-3">Source</th>
                            <th className="py-2 px-3">Leads</th>
                            <th className="py-2 px-3">Won</th>
                            <th className="py-2 pl-3 text-right">Win %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {conversionBySource.map((row) => (
                            <tr key={row.group}>
                              <td className="py-2.5 pr-3 font-medium">{row.group}</td>
                              <td className="py-2.5 px-3">{row.totalLeads}</td>
                              <td className="py-2.5 px-3">{row.wonLeads}</td>
                              <td className="py-2.5 pl-3 text-right font-semibold">
                                {row.conversionPercent}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <div>
                  <CardTitle>Conversion by designer</CardTitle>
                  <CardDescription>Assigned designer pipeline &amp; win rate.</CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadCsvFile(
                      'conversion-by-designer',
                      canSeeMoney
                        ? ['Designer', 'Total Leads', 'Won', 'Lost', 'Conversion %', 'Pipeline Value']
                        : ['Designer', 'Total Leads', 'Won', 'Lost', 'Conversion %'],
                      conversionByDesigner.map((r) =>
                        canSeeMoney
                          ? [r.group, r.totalLeads, r.wonLeads, r.lostLeads, r.conversionPercent, r.pipelineValue]
                          : [r.group, r.totalLeads, r.wonLeads, r.lostLeads, r.conversionPercent]
                      )
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  <span>CSV</span>
                </Button>
              </CardHeader>
              <CardContent>
                {conversionByDesigner.length === 0 ? (
                  <p className="text-base text-muted-foreground">No designer assignments yet.</p>
                ) : (
                  <>
                    <div className="space-y-2 md:hidden">
                      {conversionByDesigner.map((row) => (
                        <div
                          key={row.group}
                          className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-sm tabular-nums"
                        >
                          <div>
                            <p className="font-semibold text-foreground">{row.group}</p>
                            <p className="text-xs text-muted-foreground">
                              {row.wonLeads} won of {row.totalLeads} leads
                            </p>
                          </div>
                          <Badge variant="outline">{row.conversionPercent}%</Badge>
                        </div>
                      ))}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm tabular-nums">
                        <thead>
                          <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                            <th className="py-2 pr-3">Designer</th>
                            <th className="py-2 px-3">Leads</th>
                            <th className="py-2 px-3">Won</th>
                            <th className="py-2 pl-3 text-right">Win %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {conversionByDesigner.map((row) => (
                            <tr key={row.group}>
                              <td className="py-2.5 pr-3 font-medium">{row.group}</td>
                              <td className="py-2.5 px-3">{row.totalLeads}</td>
                              <td className="py-2.5 px-3">{row.wonLeads}</td>
                              <td className="py-2.5 pl-3 text-right font-semibold">
                                {row.conversionPercent}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Response Times Split by Project Size */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>Enquiry response times by project size</CardTitle>
                <CardDescription>
                  Average elapsed time from enquiry to first contact, site visit, and proposal sent.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadCsvFile(
                    'response-times-by-size',
                    ['Project Size', 'Leads', 'To First Contact', 'To Site Visit', 'To Proposal Sent'],
                    responseBySize.map((s) => [
                      s.projectSize,
                      s.leadCount,
                      formatDurationHoursMinutes(s.avgContactSeconds),
                      formatDurationHoursMinutes(s.avgVisitSeconds),
                      formatDurationHoursMinutes(s.avgProposalSeconds),
                    ])
                  )
                }
              >
                <Download className="h-4 w-4" />
                <span>CSV</span>
              </Button>
            </CardHeader>
            <CardContent>
              {responseBySize.length === 0 ? (
                <p className="text-base text-muted-foreground">No response history yet.</p>
              ) : (
                <>
                  <div className="space-y-2.5 md:hidden">
                    {responseBySize.map((row) => (
                      <div
                        key={row.projectSize}
                        className="rounded-xl border border-border p-3.5 text-sm tabular-nums space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-foreground">{row.projectSize}</span>
                          <Badge variant="outline">{row.leadCount} leads</Badge>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">
                          <div>
                            <p>Contact</p>
                            <p className="font-semibold text-foreground">
                              {formatDurationHoursMinutes(row.avgContactSeconds)}
                            </p>
                          </div>
                          <div>
                            <p>Visit</p>
                            <p className="font-semibold text-foreground">
                              {formatDurationHoursMinutes(row.avgVisitSeconds)}
                            </p>
                          </div>
                          <div>
                            <p>Proposal</p>
                            <p className="font-semibold text-foreground">
                              {formatDurationHoursMinutes(row.avgProposalSeconds)}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm tabular-nums">
                      <thead>
                        <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                          <th className="py-2 pr-3">Project size</th>
                          <th className="py-2 px-3">Leads</th>
                          <th className="py-2 px-3">First contact</th>
                          <th className="py-2 px-3">Site visit</th>
                          <th className="py-2 pl-3 text-right">Proposal sent</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {responseBySize.map((row) => (
                          <tr key={row.projectSize}>
                            <td className="py-2.5 pr-3 font-medium">{row.projectSize}</td>
                            <td className="py-2.5 px-3">{row.leadCount}</td>
                            <td className="py-2.5 px-3">
                              {formatDurationHoursMinutes(row.avgContactSeconds)}
                            </td>
                            <td className="py-2.5 px-3">
                              {formatDurationHoursMinutes(row.avgVisitSeconds)}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-semibold">
                              {formatDurationHoursMinutes(row.avgProposalSeconds)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Projects Over Budget (>= 90%) — Owner & Manager ONLY */}
          {canSeeMoney && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-primary" />
                    <span>Projects at or over 90% budget</span>
                  </CardTitle>
                  <CardDescription>
                    Paid POs plus logged labour relative to approved project budget.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadCsvFile(
                      'projects-over-budget',
                      ['Project', 'Stage', 'Budget', 'Spent', 'Remaining', 'Percent Used'],
                      overBudgetProjects.map((p) => [
                        p.project_name,
                        p.project_stage,
                        p.budget_total,
                        p.spent_total,
                        p.remaining_amount,
                        p.percent_used,
                      ])
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  <span>CSV</span>
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {overBudgetProjects.length === 0 ? (
                  <p className="text-base text-muted-foreground">
                    All active projects are currently under 90% budget utilization.
                  </p>
                ) : (
                  overBudgetProjects.map((pf) => (
                    <Link
                      key={pf.project_id}
                      to={`/projects/${pf.project_id}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3.5 hover:bg-secondary/40 transition-colors"
                    >
                      <div>
                        <p className="font-semibold text-foreground">{pf.project_name}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Budget {formatCurrency(pf.budget_total, currency)} · Spent{' '}
                          {formatCurrency(pf.spent_total, currency)} · Remaining{' '}
                          {formatCurrency(pf.remaining_amount, currency)}
                        </p>
                      </div>
                      <Badge>{pf.percent_used}%</Badge>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      </>
      )}
    </div>
  );
}
