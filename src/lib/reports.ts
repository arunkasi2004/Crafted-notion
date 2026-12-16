export interface LeadReportRow {
  lead_id: string;
  lead_name: string;
  source: string;
  stage: string;
  project_size: string;
  owner_name: string;
  rough_budget: number;
  enquiry_at: string;
  enquiry_to_contact_seconds: number | null;
  enquiry_to_visit_seconds: number | null;
  enquiry_to_proposal_seconds: number | null;
  lead_to_won_days: number | null;
}

export interface ConversionGroupStat {
  group: string;
  totalLeads: number;
  wonLeads: number;
  lostLeads: number;
  conversionPercent: number;
  pipelineValue: number;
}

export interface ResponseTimeBySizeStat {
  projectSize: string;
  leadCount: number;
  avgContactSeconds: number | null;
  avgVisitSeconds: number | null;
  avgProposalSeconds: number | null;
}

export interface MonthlyRevenueStat {
  month: string;
  revenue: number;
}

export function filterByDateRange<T>(
  items: T[],
  getDate: (item: T) => string | null | undefined,
  fromDate: string,
  toDate: string
): T[] {
  const fromTs = fromDate ? new Date(`${fromDate}T00:00:00Z`).getTime() : null;
  const toTs = toDate ? new Date(`${toDate}T23:59:59Z`).getTime() : null;

  return items.filter((item) => {
    const raw = getDate(item);
    if (!raw) return false;
    const normalized = raw.length === 10 ? `${raw}T12:00:00Z` : raw;
    const ts = new Date(normalized).getTime();
    if (Number.isNaN(ts)) return false;
    if (fromTs !== null && ts < fromTs) return false;
    if (toTs !== null && ts > toTs) return false;
    return true;
  });
}

export function formatDurationHoursMinutes(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  const totalMinutes = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  return `${hours}h ${mins}m`;
}

export function computeConversionStats(
  rows: LeadReportRow[],
  key: 'source' | 'owner_name'
): ConversionGroupStat[] {
  const buckets = new Map<string, ConversionGroupStat>();

  for (const row of rows) {
    const label = (row[key] || 'Unknown').trim() || 'Unknown';
    const current = buckets.get(label) ?? {
      group: label,
      totalLeads: 0,
      wonLeads: 0,
      lostLeads: 0,
      conversionPercent: 0,
      pipelineValue: 0,
    };
    current.totalLeads += 1;
    if (row.stage === 'Won') current.wonLeads += 1;
    if (row.stage === 'Lost') current.lostLeads += 1;
    if (row.stage !== 'Lost') {
      current.pipelineValue += Number(row.rough_budget) || 0;
    }
    buckets.set(label, current);
  }

  return Array.from(buckets.values())
    .map((stat) => ({
      ...stat,
      conversionPercent:
        stat.totalLeads > 0 ? Math.round((stat.wonLeads / stat.totalLeads) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.totalLeads - a.totalLeads);
}

function avgOrNull(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
}

export function computeResponseTimesBySize(rows: LeadReportRow[]): {
  bySize: ResponseTimeBySizeStat[];
  avgDaysLeadToSigned: number | null;
} {
  const order = ['Small', 'Medium', 'Large', 'Unset'];
  const groups = new Map<string, LeadReportRow[]>();

  for (const row of rows) {
    const size = row.project_size || 'Unset';
    const arr = groups.get(size) ?? [];
    arr.push(row);
    groups.set(size, arr);
  }

  const bySize: ResponseTimeBySizeStat[] = Array.from(groups.entries())
    .sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([projectSize, list]) => ({
      projectSize,
      leadCount: list.length,
      avgContactSeconds: avgOrNull(list.map((r) => r.enquiry_to_contact_seconds)),
      avgVisitSeconds: avgOrNull(list.map((r) => r.enquiry_to_visit_seconds)),
      avgProposalSeconds: avgOrNull(list.map((r) => r.enquiry_to_proposal_seconds)),
    }));

  const wonDays = rows
    .map((r) => r.lead_to_won_days)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const avgDaysLeadToSigned =
    wonDays.length > 0
      ? Math.round((wonDays.reduce((a, b) => a + b, 0) / wonDays.length) * 10) / 10
      : null;

  return { bySize, avgDaysLeadToSigned };
}

export function computeMonthlyRevenue(
  payments: Array<{ paid_at: string; amount: number }>
): MonthlyRevenueStat[] {
  const byMonth = new Map<string, number>();
  for (const p of payments) {
    if (!p.paid_at) continue;
    const monthKey = p.paid_at.slice(0, 7);
    byMonth.set(monthKey, (byMonth.get(monthKey) ?? 0) + (Number(p.amount) || 0));
  }
  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, revenue]) => ({
      month,
      revenue: Math.round(revenue * 100) / 100,
    }));
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}
