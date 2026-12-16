import { describe, expect, it } from 'vitest';
import {
  computeConversionStats,
  computeMonthlyRevenue,
  computeResponseTimesBySize,
  filterByDateRange,
  formatDurationHoursMinutes,
  type LeadReportRow,
} from '../reports';

const SAMPLE_LEADS: LeadReportRow[] = [
  {
    lead_id: '1',
    lead_name: 'Asha',
    source: 'Instagram',
    stage: 'Won',
    project_size: 'Medium',
    owner_name: 'Kavya',
    rough_budget: 1200000,
    enquiry_at: '2026-11-10T10:00:00Z',
    enquiry_to_contact_seconds: 3600,
    enquiry_to_visit_seconds: 86400,
    enquiry_to_proposal_seconds: 172800,
    lead_to_won_days: 6,
  },
  {
    lead_id: '2',
    lead_name: 'Rohan',
    source: 'Instagram',
    stage: 'Contacted',
    project_size: 'Medium',
    owner_name: 'Kavya',
    rough_budget: 800000,
    enquiry_at: '2026-11-20T10:00:00Z',
    enquiry_to_contact_seconds: 5400,
    enquiry_to_visit_seconds: null,
    enquiry_to_proposal_seconds: null,
    lead_to_won_days: null,
  },
  {
    lead_id: '3',
    lead_name: 'Meera',
    source: 'Referral',
    stage: 'Lost',
    project_size: 'Small',
    owner_name: 'Arjun',
    rough_budget: 400000,
    enquiry_at: '2026-10-05T10:00:00Z',
    enquiry_to_contact_seconds: 1800,
    enquiry_to_visit_seconds: null,
    enquiry_to_proposal_seconds: null,
    lead_to_won_days: null,
  },
];

describe('reports & metrics helpers', () => {
  it('formats durations into hours and minutes', () => {
    expect(formatDurationHoursMinutes(null)).toBe('—');
    expect(formatDurationHoursMinutes(900)).toBe('15m');
    expect(formatDurationHoursMinutes(5400)).toBe('1h 30m');
  });

  it('filters records by inclusive date range', () => {
    const filtered = filterByDateRange(
      SAMPLE_LEADS,
      (l) => l.enquiry_at,
      '2026-11-01',
      '2026-11-30'
    );
    expect(filtered.map((r) => r.lead_id)).toEqual(['1', '2']);
  });

  it('computes conversion rate by source, response times by size, and monthly revenue', () => {
    const bySource = computeConversionStats(SAMPLE_LEADS, 'source');
    const ig = bySource.find((g) => g.group === 'Instagram');
    expect(ig?.totalLeads).toBe(2);
    expect(ig?.wonLeads).toBe(1);
    expect(ig?.conversionPercent).toBe(50);
    expect(ig?.pipelineValue).toBe(2000000);

    const { bySize, avgDaysLeadToSigned } = computeResponseTimesBySize(SAMPLE_LEADS);
    const med = bySize.find((s) => s.projectSize === 'Medium');
    expect(med?.avgContactSeconds).toBe(4500);
    expect(avgDaysLeadToSigned).toBe(6);

    const monthly = computeMonthlyRevenue([
      { paid_at: '2026-11-04', amount: 50000 },
      { paid_at: '2026-11-18', amount: 25000 },
      { paid_at: '2026-12-02', amount: 100000 },
    ]);
    expect(monthly).toEqual([
      { month: '2026-11', revenue: 75000 },
      { month: '2026-12', revenue: 100000 },
    ]);
  });
});
