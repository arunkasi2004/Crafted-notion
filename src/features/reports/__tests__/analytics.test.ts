import { describe, expect, it } from 'vitest';
import type { ProjectFinancialsRow } from '@/features/finance/schemas';
import type { LeadReportRow } from '@/lib/reports';
import {
  computeCustomReportData,
  computeMonthlyLeadTrend,
  computePipelineFunnel,
  computeSizeMix,
} from '../analytics';

const SAMPLE_LEADS: LeadReportRow[] = [
  {
    lead_id: 'l1',
    lead_name: 'Rohan Nair',
    source: 'Instagram',
    stage: 'Won',
    project_size: 'Large',
    owner_name: 'Ananya',
    rough_budget: 2500000,
    enquiry_at: '2026-11-10T09:00:00Z',
    enquiry_to_contact_seconds: 1800,
    enquiry_to_visit_seconds: 86400,
    enquiry_to_proposal_seconds: 172800,
    lead_to_won_days: 12,
  },
  {
    lead_id: 'l2',
    lead_name: 'Meera Iyer',
    source: 'Instagram',
    stage: 'Proposal sent',
    project_size: 'Medium',
    owner_name: 'Ananya',
    rough_budget: 1200000,
    enquiry_at: '2026-12-02T10:00:00Z',
    enquiry_to_contact_seconds: 3600,
    enquiry_to_visit_seconds: 43200,
    enquiry_to_proposal_seconds: 90000,
    lead_to_won_days: null,
  },
  {
    lead_id: 'l3',
    lead_name: 'Vikram Dev',
    source: 'Referral',
    stage: 'New enquiry',
    project_size: 'Small',
    owner_name: 'Arun',
    rough_budget: 450000,
    enquiry_at: '2026-12-05T11:00:00Z',
    enquiry_to_contact_seconds: null,
    enquiry_to_visit_seconds: null,
    enquiry_to_proposal_seconds: null,
    lead_to_won_days: null,
  },
  {
    lead_id: 'l4',
    lead_name: 'Lost Lead',
    source: 'Website',
    stage: 'Lost',
    project_size: 'Small',
    owner_name: 'Arun',
    rough_budget: 300000,
    enquiry_at: '2026-12-06T11:00:00Z',
    enquiry_to_contact_seconds: 1200,
    enquiry_to_visit_seconds: null,
    enquiry_to_proposal_seconds: null,
    lead_to_won_days: null,
  },
];

describe('Phase 18+ Advanced Reports Analytics Engine', () => {
  it('computes cumulative pipeline conversion funnel excluding Lost leads', () => {
    const funnel = computePipelineFunnel(SAMPLE_LEADS);
    expect(funnel[0]).toMatchObject({
      stage: 'New enquiry',
      count: 1,
      cumulativeReached: 3,
      conversionPct: 100,
    });
    const wonStep = funnel.find((s) => s.stage === 'Won');
    expect(wonStep).toMatchObject({
      stage: 'Won',
      count: 1,
      cumulativeReached: 1,
      conversionPct: 33.3,
    });
  });

  it('computes monthly enquiry trends and win rate percentage', () => {
    const trend = computeMonthlyLeadTrend(SAMPLE_LEADS);
    expect(trend).toHaveLength(2);
    expect(trend[0]).toMatchObject({
      month: '2026-11',
      enquiries: 1,
      won: 1,
      winRatePct: 100,
    });
    expect(trend[1]).toMatchObject({
      month: '2026-12',
      enquiries: 3,
      won: 0,
      lost: 1,
      winRatePct: 0,
    });
  });

  it('computes project size distribution', () => {
    const mix = computeSizeMix(SAMPLE_LEADS);
    expect(mix.find((m) => m.size === 'Small')?.count).toBe(2);
    expect(mix.find((m) => m.size === 'Large')?.value).toBe(2500000);
  });

  it('supports Custom Report Builder grouping by source, sum, and projects', () => {
    const bySourceSum = computeCustomReportData({
      dataset: 'leads',
      groupBy: 'source',
      metric: 'sum',
      leads: SAMPLE_LEADS,
      projects: [],
      payments: [],
    });
    expect(bySourceSum[0]).toMatchObject({
      label: 'Instagram',
      count: 2,
      totalValue: 3700000,
      averageValue: 1850000,
      displayMetric: 3700000,
    });

    const sampleProjects: ProjectFinancialsRow[] = [
      {
        project_id: 'p1',
        project_name: 'Villa A',
        project_stage: 'Procurement',
        owner_id: null,
        approved_proposal_total: 4000000,
        approved_change_orders_total: 0,
        pending_change_orders_total: 0,
        budget_total: 4000000,
        spent_total: 1200000,
        paid_po_total: 1000000,
        labour_cost_total: 200000,
        remaining_amount: 2800000,
        percent_used: 30,
        over_90_percent: false,
      },
    ];
    const byProj = computeCustomReportData({
      dataset: 'projects',
      groupBy: 'project_stage',
      metric: 'avg',
      leads: [],
      projects: sampleProjects,
      payments: [],
    });
    expect(byProj[0]).toMatchObject({
      label: 'Procurement',
      count: 1,
      displayMetric: 4000000,
    });
  });
});
