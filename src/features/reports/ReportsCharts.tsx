import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download, Filter, Layers, PieChart as PieIcon, TrendingUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { ProjectFinancialsRow } from '@/features/finance/schemas';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency } from '@/lib/format';
import type { ConversionGroupStat, LeadReportRow, MonthlyRevenueStat } from '@/lib/reports';
import {
  computeCustomReportData,
  computeMonthlyLeadTrend,
  computePipelineFunnel,
  computeSizeMix,
  type CustomChartType,
  type CustomReportDataset,
  type CustomReportGroupBy,
  type CustomReportMetric,
  type PaymentReportRow,
} from './analytics';

const CHART_PALETTE = [
  '#D9232A',
  '#1E293B',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#6366F1',
  '#EC4899',
];

function compactAxisValue(val: number): string {
  if (Math.abs(val) >= 10_000_000) return `${(val / 10_000_000).toFixed(1)}Cr`;
  if (Math.abs(val) >= 100_000) return `${(val / 100_000).toFixed(1)}L`;
  if (Math.abs(val) >= 1_000) return `${(val / 1_000).toFixed(0)}K`;
  return String(val);
}

const DATASET_GROUPS: Record<
  CustomReportDataset,
  Array<{ value: CustomReportGroupBy; label: string }>
> = {
  leads: [
    { value: 'stage', label: 'Pipeline Stage' },
    { value: 'source', label: 'Lead Source' },
    { value: 'owner_name', label: 'Assigned Designer' },
    { value: 'project_size', label: 'Project Size' },
    { value: 'month', label: 'Enquiry Month' },
  ],
  projects: [
    { value: 'project_stage', label: 'Project Stage' },
    { value: 'source', label: 'Project Name' },
  ],
  payments: [
    { value: 'month', label: 'Payment Month' },
    { value: 'method', label: 'Payment Method' },
  ],
};

export function ReportsCharts({
  currency,
  canSeeMoney,
  filteredLeads,
  filteredPayments,
  monthlyRevenue,
  conversionBySource,
  financials,
}: {
  currency: string;
  canSeeMoney: boolean;
  filteredLeads: LeadReportRow[];
  filteredPayments: PaymentReportRow[];
  monthlyRevenue: MonthlyRevenueStat[];
  conversionBySource: ConversionGroupStat[];
  financials: ProjectFinancialsRow[];
}) {
  const funnel = useMemo(() => computePipelineFunnel(filteredLeads), [filteredLeads]);
  const monthlyTrend = useMemo(() => computeMonthlyLeadTrend(filteredLeads), [filteredLeads]);
  const sizeMix = useMemo(() => computeSizeMix(filteredLeads), [filteredLeads]);

  const budgetVsSpentData = useMemo(
    () =>
      financials.slice(0, 8).map((f) => ({
        name: f.project_name.length > 16 ? `${f.project_name.slice(0, 15)}…` : f.project_name,
        fullName: f.project_name,
        Budget: Number(f.budget_total) || 0,
        Spent: Number(f.spent_total) || 0,
        percentUsed: f.percent_used,
      })),
    [financials]
  );

  // Twenty-style Interactive Custom Report Builder state
  const [dataset, setDataset] = useState<CustomReportDataset>('leads');
  const [groupBy, setGroupBy] = useState<CustomReportGroupBy>('source');
  const [metric, setMetric] = useState<CustomReportMetric>('count');
  const [chartType, setChartType] = useState<CustomChartType>('bar');

  const availableGroups = DATASET_GROUPS[dataset];
  const safeGroupBy = availableGroups.some((g) => g.value === groupBy)
    ? groupBy
    : availableGroups[0].value;
  const safeMetric: CustomReportMetric = canSeeMoney ? metric : 'count';

  const customData = useMemo(
    () =>
      computeCustomReportData({
        dataset,
        groupBy: safeGroupBy,
        metric: safeMetric,
        leads: filteredLeads,
        projects: financials,
        payments: filteredPayments,
      }),
    [dataset, safeGroupBy, safeMetric, filteredLeads, financials, filteredPayments]
  );

  const metricLabel =
    safeMetric === 'count' ? 'Records' : safeMetric === 'sum' ? 'Total Value' : 'Average Value';

  return (
    <div className="space-y-6">
      {/* Row 1: Revenue Area Chart (Owner/Manager) + Pipeline Conversion Funnel */}
      <div className={`grid gap-6 ${canSeeMoney ? 'lg:grid-cols-2' : ''}`}>
        {canSeeMoney && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-primary" />
                  <span>Revenue Collected Trend</span>
                </CardTitle>
                <CardDescription>Monthly client payment inflow in selected range.</CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadCsvFile(
                    'revenue-by-month',
                    ['Month', 'Collected Revenue'],
                    monthlyRevenue.map((r) => [r.month, r.revenue])
                  )
                }
              >
                <Download className="mr-1.5 h-4 w-4" />
                <span>CSV</span>
              </Button>
            </CardHeader>
            <CardContent>
              {monthlyRevenue.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  No recorded payments in this date range yet.
                </p>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={monthlyRevenue}>
                      <defs>
                        <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#D9232A" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#D9232A" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis dataKey="month" fontSize={12} stroke="currentColor" strokeOpacity={0.6} />
                      <YAxis
                        fontSize={12}
                        tickFormatter={compactAxisValue}
                        stroke="currentColor"
                        strokeOpacity={0.6}
                      />
                      <Tooltip
                        formatter={(v) => [formatCurrency(Number(v ?? 0), currency), 'Collected']}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="#D9232A"
                        strokeWidth={2.5}
                        fill="url(#revGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-primary" />
                <span>Pipeline Conversion Funnel</span>
              </CardTitle>
              <CardDescription>Stage progression &amp; dropoff across active enquiries.</CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  'pipeline-funnel',
                  canSeeMoney
                    ? ['Stage', 'In Stage', 'Reached Stage', 'Conversion %', 'Pipeline Value']
                    : ['Stage', 'In Stage', 'Reached Stage', 'Conversion %'],
                  funnel.map((s) =>
                    canSeeMoney
                      ? [s.stage, s.count, s.cumulativeReached, s.conversionPct, s.value]
                      : [s.stage, s.count, s.cumulativeReached, s.conversionPct]
                  )
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" />
              <span>CSV</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {filteredLeads.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No leads in the selected date range.
              </p>
            ) : (
              <>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={funnel} layout="vertical" margin={{ left: 20, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis type="number" fontSize={12} stroke="currentColor" strokeOpacity={0.6} />
                      <YAxis
                        type="category"
                        dataKey="stage"
                        width={110}
                        fontSize={11}
                        stroke="currentColor"
                        strokeOpacity={0.75}
                      />
                      <Tooltip
                        formatter={(v, name) => [
                          name === 'cumulativeReached' ? `${v} leads reached` : `${v} in stage`,
                          name === 'cumulativeReached' ? 'Funnel' : 'Current',
                        ]}
                      />
                      <Bar dataKey="cumulativeReached" fill="#D9232A" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap gap-2">
                  {funnel.map((step) => (
                    <Badge key={step.stage} variant="outline" className="text-xs">
                      {step.stage}: {step.conversionPct}% ({step.cumulativeReached})
                    </Badge>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Monthly Enquiries vs Wins Composed Chart + Source Mix Donut */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-primary" />
                <span>Monthly Enquiries vs Wins</span>
              </CardTitle>
              <CardDescription>Lead intake compared against Won projects and Win Rate %.</CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  'monthly-enquiries-vs-wins',
                  ['Month', 'Enquiries', 'Won', 'Lost', 'Win Rate %'],
                  monthlyTrend.map((m) => [m.month, m.enquiries, m.won, m.lost, m.winRatePct])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" />
              <span>CSV</span>
            </Button>
          </CardHeader>
          <CardContent>
            {monthlyTrend.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No enquiry trend data in this date range.
              </p>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} />
                    <XAxis dataKey="month" fontSize={12} stroke="currentColor" strokeOpacity={0.6} />
                    <YAxis yAxisId="left" fontSize={12} stroke="currentColor" strokeOpacity={0.6} />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      unit="%"
                      fontSize={12}
                      stroke="#D9232A"
                    />
                    <Tooltip />
                    <Bar yAxisId="left" dataKey="enquiries" name="Enquiries" fill="#64748B" radius={[4, 4, 0, 0]} />
                    <Bar yAxisId="left" dataKey="won" name="Won" fill="#D9232A" radius={[4, 4, 0, 0]} />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="winRatePct"
                      name="Win Rate %"
                      stroke="#10B981"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <PieIcon className="h-5 w-5 text-primary" />
                <span>Lead Source &amp; Size Mix</span>
              </CardTitle>
              <CardDescription>Share of enquiries by channel and studio project size.</CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  'lead-size-mix',
                  canSeeMoney ? ['Size', 'Leads', 'Pipeline Value'] : ['Size', 'Leads'],
                  sizeMix.map((s) => (canSeeMoney ? [s.size, s.count, s.value] : [s.size, s.count]))
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" />
              <span>CSV</span>
            </Button>
          </CardHeader>
          <CardContent>
            {conversionBySource.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No source distribution yet.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 items-center">
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={conversionBySource}
                        dataKey="totalLeads"
                        nameKey="group"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={84}
                        paddingAngle={2}
                      >
                        {conversionBySource.map((entry, idx) => (
                          <Cell
                            key={entry.group}
                            fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    By Channel
                  </p>
                  <div className="space-y-1.5">
                    {conversionBySource.slice(0, 6).map((src, idx) => (
                      <div key={src.group} className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-2 font-medium">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                          />
                          {src.group}
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {src.totalLeads} ({src.conversionPercent}% won)
                        </span>
                      </div>
                    ))}
                  </div>

                  {sizeMix.length > 0 && (
                    <div className="border-t border-border pt-2.5 space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        By Size
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {sizeMix.map((sz) => (
                          <Badge key={sz.size} variant="neutral" className="text-xs">
                            {sz.size}: {sz.count}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Budget vs Spent Comparison Chart (Owner/Manager) */}
      {canSeeMoney && budgetVsSpentData.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>Project Budget vs Spent Overview</CardTitle>
              <CardDescription>Approved budget compared with paid POs and logged labour.</CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  'project-budget-vs-spent',
                  ['Project', 'Stage', 'Budget', 'Spent', 'Remaining', 'Used %'],
                  financials.map((f) => [
                    f.project_name,
                    f.project_stage,
                    f.budget_total,
                    f.spent_total,
                    f.remaining_amount,
                    f.percent_used,
                  ])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" />
              <span>CSV</span>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={budgetVsSpentData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} />
                  <XAxis dataKey="name" fontSize={11} stroke="currentColor" strokeOpacity={0.7} />
                  <YAxis
                    fontSize={12}
                    tickFormatter={compactAxisValue}
                    stroke="currentColor"
                    strokeOpacity={0.6}
                  />
                  <Tooltip
                    formatter={(v, label) => [formatCurrency(Number(v ?? 0), currency), String(label)]}
                  />
                  <Bar dataKey="Budget" fill="#64748B" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Spent" fill="#D9232A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Row 4: Interactive Custom Report Builder (Twenty CRM-style Explorer) */}
      <Card className="border-primary/20">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Filter className="h-5 w-5 text-primary" />
              <span>Interactive Custom Report Builder</span>
            </CardTitle>
            <CardDescription>
              Slice studio records by dimension, pick your visualization, and export instantly.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={customData.length === 0}
            onClick={() =>
              downloadCsvFile(
                `custom-report-${dataset}-${safeGroupBy}`,
                canSeeMoney
                  ? ['Group', 'Record Count', 'Total Value', 'Average Value']
                  : ['Group', 'Record Count'],
                customData.map((r) =>
                  canSeeMoney
                    ? [r.label, r.count, r.totalValue, r.averageValue]
                    : [r.label, r.count]
                )
              )
            }
          >
            <Download className="mr-1.5 h-4 w-4" />
            <span>Export Report CSV</span>
          </Button>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 rounded-xl border border-border bg-secondary/30 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="cr-dataset" className="text-xs">Dataset</Label>
              <Select
                id="cr-dataset"
                value={dataset}
                onChange={(e) => {
                  const nextDs = e.target.value as CustomReportDataset;
                  setDataset(nextDs);
                  setGroupBy(DATASET_GROUPS[nextDs][0].value);
                }}
              >
                <option value="leads">Leads &amp; Pipeline</option>
                {canSeeMoney && <option value="projects">Projects &amp; Budgets</option>}
                {canSeeMoney && <option value="payments">Client Payments</option>}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cr-group" className="text-xs">Group by</Label>
              <Select
                id="cr-group"
                value={safeGroupBy}
                onChange={(e) => setGroupBy(e.target.value as CustomReportGroupBy)}
              >
                {availableGroups.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cr-metric" className="text-xs">Measure</Label>
              <Select
                id="cr-metric"
                value={safeMetric}
                onChange={(e) => setMetric(e.target.value as CustomReportMetric)}
              >
                <option value="count">Record Count</option>
                {canSeeMoney && <option value="sum">Total Amount ({currency})</option>}
                {canSeeMoney && <option value="avg">Average Amount ({currency})</option>}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cr-chart" className="text-xs">Visualization</Label>
              <Select
                id="cr-chart"
                value={chartType}
                onChange={(e) => setChartType(e.target.value as CustomChartType)}
              >
                <option value="bar">Bar Chart</option>
                <option value="area">Area Trend</option>
                <option value="donut">Donut Breakdown</option>
              </Select>
            </div>
          </div>

          {customData.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No records match this dataset &amp; date range.
            </p>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12 items-start">
              <div className="h-72 w-full lg:col-span-7">
                <ResponsiveContainer width="100%" height="100%">
                  {chartType === 'bar' ? (
                    <BarChart data={customData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis dataKey="label" fontSize={11} stroke="currentColor" strokeOpacity={0.7} />
                      <YAxis
                        fontSize={12}
                        tickFormatter={safeMetric === 'count' ? undefined : compactAxisValue}
                        stroke="currentColor"
                        strokeOpacity={0.6}
                      />
                      <Tooltip
                        formatter={(v) => [
                          safeMetric === 'count'
                            ? `${v} records`
                            : formatCurrency(Number(v ?? 0), currency),
                          metricLabel,
                        ]}
                      />
                      <Bar dataKey="displayMetric" fill="#D9232A" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  ) : chartType === 'area' ? (
                    <AreaChart data={customData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis dataKey="label" fontSize={11} stroke="currentColor" strokeOpacity={0.7} />
                      <YAxis
                        fontSize={12}
                        tickFormatter={safeMetric === 'count' ? undefined : compactAxisValue}
                        stroke="currentColor"
                        strokeOpacity={0.6}
                      />
                      <Tooltip
                        formatter={(v) => [
                          safeMetric === 'count'
                            ? `${v} records`
                            : formatCurrency(Number(v ?? 0), currency),
                          metricLabel,
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="displayMetric"
                        stroke="#D9232A"
                        fill="#D9232A"
                        fillOpacity={0.2}
                        strokeWidth={2.5}
                      />
                    </AreaChart>
                  ) : (
                    <PieChart>
                      <Pie
                        data={customData}
                        dataKey="displayMetric"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={95}
                        paddingAngle={2}
                      >
                        {customData.map((entry, idx) => (
                          <Cell key={entry.label} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v) => [
                          safeMetric === 'count'
                            ? `${v} records`
                            : formatCurrency(Number(v ?? 0), currency),
                          metricLabel,
                        ]}
                      />
                    </PieChart>
                  )}
                </ResponsiveContainer>
              </div>

              <div className="lg:col-span-5 max-h-72 overflow-y-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="sticky top-0 bg-secondary/90 border-b border-border text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Group</th>
                      <th className="px-3 py-2 text-right">Count</th>
                      {canSeeMoney && <th className="px-3 py-2 text-right">Total</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {customData.map((row) => (
                      <tr key={row.label}>
                        <td className="px-3 py-2 font-medium">{row.label}</td>
                        <td className="px-3 py-2 text-right">{row.count}</td>
                        {canSeeMoney && (
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatCurrency(row.totalValue, currency)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
