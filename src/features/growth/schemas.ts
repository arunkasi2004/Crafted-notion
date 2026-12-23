export interface SalesTargetRow {
  id: string;
  user_id: string;
  period_type: 'Monthly' | 'Quarterly';
  period_start: string;
  period_end: string;
  target_amount: number;
  notes: string | null;
}

export interface SalesForecastRow {
  lead_id: string;
  lead_name: string;
  stage: string;
  owner_id: string | null;
  owner_name: string | null;
  pipeline_value: number;
  probability_pct: number;
  weighted_value: number;
  next_follow_up: string | null;
  expected_close_date?: string | null;
  referrer_name?: string | null;
}

export interface ProjectProfitabilityRow {
  project_id: string;
  project_name: string;
  project_stage: string;
  budget_total: number;
  operational_spent: number;
  ledger_revenue: number;
  ledger_cost: number;
  cost_source: 'Accounts Ledger' | 'Operations Estimate';
  gross_profit: number;
  margin_pct: number;
}

export interface ClientTouchpointRow {
  id: string;
  client_id: string;
  project_id: string | null;
  kind: 'Call' | 'Email' | 'WhatsApp' | 'Meeting' | 'Site Walk' | 'Note';
  summary: string;
  touched_at: string;
}

export interface CollectionPromiseRow {
  id: string;
  client_id: string;
  invoice_id: string | null;
  promised_date: string;
  promised_amount: number;
  status: 'Open' | 'Kept' | 'Broken';
  notes: string | null;
}

export interface PortalLinkRow {
  id: string;
  project_id: string;
  client_id: string;
  link_kind: 'status' | 'survey';
  secret_token: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface HandoverSurveyRow {
  id: string;
  project_id: string;
  client_id: string;
  rating: number;
  comment: string | null;
  submitted_at: string;
}

/** Generate a >= 32-char URL-safe random token for public links. */
export function generateSecureToken(prefix = 'cn_'): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}${hex}`;
}

/** Sum raw vs weighted open pipeline forecast values. */
export function computeWeightedPipeline(rows: SalesForecastRow[]) {
  const openRows = rows.filter((r) => r.stage !== 'Won' && r.stage !== 'Lost');
  const rawPipeline = Number(
    openRows.reduce((s, r) => s + (Number(r.pipeline_value) || 0), 0).toFixed(2)
  );
  const weightedPipeline = Number(
    openRows.reduce((s, r) => s + (Number(r.weighted_value) || 0), 0).toFixed(2)
  );
  return { openCount: openRows.length, rawPipeline, weightedPipeline };
}

/** Compute sales target attainment percentage cleanly. */
export function computeTargetAttainmentPct(achieved: number, target: number): number {
  if (!Number.isFinite(target) || target <= 0) return 0;
  return Number(((achieved / target) * 100).toFixed(1));
}

/** Compute average 1-5 CSAT score across handover surveys. */
export function computeAverageSurveyScore(surveys: Array<{ rating: number }>): {
  avg: number | null;
  count: number;
} {
  if (surveys.length === 0) return { avg: null, count: 0 };
  const sum = surveys.reduce((a, s) => a + (Number(s.rating) || 0), 0);
  return { avg: Number((sum / surveys.length).toFixed(2)), count: surveys.length };
}

/** Summarize Client Lifetime Value (LTV) & Referral Attribution across clients. */
export function computeClientLifetimeStats(params: {
  clients: Array<{ id: string; name: string }>;
  projects: Array<{ id: string; client_id: string | null }>;
  invoices: Array<{ project_id: string; total_amount: number }>;
  leads: Array<{ client_id: string | null; source: string; stage: string }>;
}) {
  const projByClient = new Map<string, string[]>();
  for (const p of params.projects) {
    if (!p.client_id) continue;
    const list = projByClient.get(p.client_id) ?? [];
    list.push(p.id);
    projByClient.set(p.client_id, list);
  }
  const billedByProject = new Map<string, number>();
  for (const inv of params.invoices) {
    billedByProject.set(
      inv.project_id,
      (billedByProject.get(inv.project_id) ?? 0) + (Number(inv.total_amount) || 0)
    );
  }
  return params.clients
    .map((c) => {
      const pIds = projByClient.get(c.id) ?? [];
      const lifetimeValue = Number(
        pIds.reduce((s, pid) => s + (billedByProject.get(pid) ?? 0), 0).toFixed(2)
      );
      const isReferral = params.leads.some(
        (l) => l.client_id === c.id && l.source === 'Referral'
      );
      return {
        client_id: c.id,
        client_name: c.name,
        project_count: pIds.length,
        lifetime_value: lifetimeValue,
        is_referral: isReferral,
      };
    })
    .filter((r) => r.project_count > 0 || r.lifetime_value > 0)
    .sort((a, b) => b.lifetime_value - a.lifetime_value);
}
