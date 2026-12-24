import type { ProjectFinancialsRow } from '@/features/finance/schemas';
import type { ConversionGroupStat, LeadReportRow, MonthlyRevenueStat } from '@/lib/reports';

export const PIPELINE_FUNNEL_STAGES = [
  'New enquiry',
  'Contacted',
  'Site visit booked',
  'Site visit done',
  'Proposal sent',
  'Won',
] as const;

export interface FunnelStepPoint {
  stage: string;
  count: number;
  cumulativeReached: number;
  value: number;
  conversionPct: number;
}

export interface MonthlyLeadTrendPoint {
  month: string;
  enquiries: number;
  won: number;
  lost: number;
  pipelineValue: number;
  winRatePct: number;
}

export interface SizeMixPoint {
  size: string;
  count: number;
  value: number;
}

export interface PaymentReportRow {
  id: string;
  paid_at: string;
  amount: number;
  method: string;
}

export type CustomReportDataset = 'leads' | 'projects' | 'payments';
export type CustomReportGroupBy =
  | 'stage'
  | 'source'
  | 'owner_name'
  | 'project_size'
  | 'month'
  | 'project_stage'
  | 'method';
export type CustomReportMetric = 'count' | 'sum' | 'avg';
export type CustomChartType = 'bar' | 'area' | 'donut';

export interface CustomReportPoint {
  label: string;
  count: number;
  totalValue: number;
  averageValue: number;
  displayMetric: number;
}

export function computePipelineFunnel(rows: LeadReportRow[]): FunnelStepPoint[] {
  const countsByStage = new Map<string, { count: number; value: number }>();
  for (const st of PIPELINE_FUNNEL_STAGES) {
    countsByStage.set(st, { count: 0, value: 0 });
  }

  let totalNonLost = 0;
  for (const r of rows) {
    if (r.stage === 'Lost') continue;
    totalNonLost += 1;
    const cur = countsByStage.get(r.stage) ?? { count: 0, value: 0 };
    cur.count += 1;
    cur.value += Number(r.rough_budget) || 0;
    countsByStage.set(r.stage, cur);
  }

  // Cumulative progression through ordered stages
  const result: FunnelStepPoint[] = [];
  for (let i = 0; i < PIPELINE_FUNNEL_STAGES.length; i++) {
    const stage = PIPELINE_FUNNEL_STAGES[i];
    const current = countsByStage.get(stage) ?? { count: 0, value: 0 };
    let cumulative = 0;
    for (let j = i; j < PIPELINE_FUNNEL_STAGES.length; j++) {
      cumulative += countsByStage.get(PIPELINE_FUNNEL_STAGES[j])?.count ?? 0;
    }
    const conversionPct =
      totalNonLost > 0 ? Math.round((cumulative / totalNonLost) * 1000) / 10 : 0;
    result.push({
      stage,
      count: current.count,
      cumulativeReached: cumulative,
      value: Math.round(current.value * 100) / 100,
      conversionPct,
    });
  }
  return result;
}

export function computeMonthlyLeadTrend(rows: LeadReportRow[]): MonthlyLeadTrendPoint[] {
  const buckets = new Map<string, MonthlyLeadTrendPoint>();
  for (const r of rows) {
    const month = (r.enquiry_at ?? '').slice(0, 7);
    if (!month) continue;
    const cur = buckets.get(month) ?? {
      month,
      enquiries: 0,
      won: 0,
      lost: 0,
      pipelineValue: 0,
      winRatePct: 0,
    };
    cur.enquiries += 1;
    if (r.stage === 'Won') cur.won += 1;
    if (r.stage === 'Lost') cur.lost += 1;
    if (r.stage !== 'Lost') cur.pipelineValue += Number(r.rough_budget) || 0;
    buckets.set(month, cur);
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((pt) => ({
      ...pt,
      pipelineValue: Math.round(pt.pipelineValue * 100) / 100,
      winRatePct: pt.enquiries > 0 ? Math.round((pt.won / pt.enquiries) * 1000) / 10 : 0,
    }));
}

export function computeSizeMix(rows: LeadReportRow[]): SizeMixPoint[] {
  const buckets = new Map<string, SizeMixPoint>();
  for (const r of rows) {
    const size = r.project_size || 'Unset';
    const cur = buckets.get(size) ?? { size, count: 0, value: 0 };
    cur.count += 1;
    if (r.stage !== 'Lost') cur.value += Number(r.rough_budget) || 0;
    buckets.set(size, cur);
  }
  return Array.from(buckets.values()).sort((a, b) => b.count - a.count);
}

export function computeCustomReportData(params: {
  dataset: CustomReportDataset;
  groupBy: CustomReportGroupBy;
  metric: CustomReportMetric;
  leads: LeadReportRow[];
  projects: ProjectFinancialsRow[];
  payments: PaymentReportRow[];
}): CustomReportPoint[] {
  const buckets = new Map<string, { count: number; totalValue: number }>();

  const add = (rawLabel: string | null | undefined, val: number) => {
    const label = (rawLabel ?? '').trim() || 'Unspecified';
    const cur = buckets.get(label) ?? { count: 0, totalValue: 0 };
    cur.count += 1;
    cur.totalValue += Number.isFinite(val) ? val : 0;
    buckets.set(label, cur);
  };

  if (params.dataset === 'leads') {
    for (const r of params.leads) {
      let label = r.stage;
      if (params.groupBy === 'source') label = r.source;
      else if (params.groupBy === 'owner_name') label = r.owner_name;
      else if (params.groupBy === 'project_size') label = r.project_size || 'Unset';
      else if (params.groupBy === 'month') label = (r.enquiry_at ?? '').slice(0, 7);
      add(label, Number(r.rough_budget) || 0);
    }
  } else if (params.dataset === 'projects') {
    for (const p of params.projects) {
      const label = params.groupBy === 'project_stage' ? p.project_stage : p.project_name;
      add(label, Number(p.budget_total) || 0);
    }
  } else if (params.dataset === 'payments') {
    for (const pay of params.payments) {
      const label =
        params.groupBy === 'method' ? pay.method : (pay.paid_at ?? '').slice(0, 7);
      add(label, Number(pay.amount) || 0);
    }
  }

  const rows: CustomReportPoint[] = Array.from(buckets.entries()).map(([label, b]) => {
    const avg = b.count > 0 ? Math.round((b.totalValue / b.count) * 100) / 100 : 0;
    const total = Math.round(b.totalValue * 100) / 100;
    const displayMetric =
      params.metric === 'count' ? b.count : params.metric === 'sum' ? total : avg;
    return {
      label,
      count: b.count,
      totalValue: total,
      averageValue: avg,
      displayMetric,
    };
  });

  if (params.groupBy === 'month') {
    return rows.sort((a, b) => a.label.localeCompare(b.label));
  }
  return rows.sort((a, b) => b.displayMetric - a.displayMetric);
}

export interface ExecutiveReportExportInput {
  companyName: string;
  currency: string;
  dateRangeLabel: string;
  canSeeMoney: boolean;
  kpis: {
    totalLeads: number;
    wonLeads: number;
    winRate: number;
    avgDaysToSign: number | null;
    totalRevenue: number;
    avgProjectValue: number;
  };
  funnel: FunnelStepPoint[];
  bySource: ConversionGroupStat[];
  byDesigner: ConversionGroupStat[];
  monthlyRevenue: MonthlyRevenueStat[];
  financials: ProjectFinancialsRow[];
}
