import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Star, Target, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { useTeamProfiles } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useSalesGrowthData } from './hooks';
import {
  computeAverageSurveyScore,
  computeClientLifetimeStats,
  computeTargetAttainmentPct,
  computeWeightedPipeline,
} from './schemas';

export function GrowthReportsSection({ currency }: { currency: string }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const queryClient = useQueryClient();
  const { data: team = [] } = useTeamProfiles();
  const { targetsQuery, forecastQuery, profitabilityQuery, surveysQuery } = useSalesGrowthData();

  const targets = useMemo(() => targetsQuery.data ?? [], [targetsQuery.data]);
  const forecastRows = useMemo(() => forecastQuery.data ?? [], [forecastQuery.data]);
  const profRows = useMemo(() => profitabilityQuery.data ?? [], [profitabilityQuery.data]);
  const surveys = useMemo(() => surveysQuery.data ?? [], [surveysQuery.data]);

  const ltvQuery = useQuery({
    queryKey: ['growth_client_ltv', isAdmin],
    queryFn: async () => {
      const [{ data: clients }, { data: projects }, { data: invoices }, { data: leads }] =
        await Promise.all([
          supabase.from('clients').select('id, name').is('archived_at', null),
          supabase.from('projects').select('id, client_id').is('archived_at', null),
          supabase.from('invoices').select('project_id, total_amount').neq('status', 'Draft').is('archived_at', null),
          supabase.from('leads').select('client_id, source, stage').is('archived_at', null),
        ]);
      return computeClientLifetimeStats({
        clients: (clients ?? []) as Array<{ id: string; name: string }>,
        projects: (projects ?? []) as Array<{ id: string; client_id: string | null }>,
        invoices: (invoices ?? []) as Array<{ project_id: string; total_amount: number }>,
        leads: (leads ?? []) as Array<{ client_id: string | null; source: string; stage: string }>,
      });
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });
  const ltvRows = useMemo(() => ltvQuery.data ?? [], [ltvQuery.data]);

  const pipelineSummary = useMemo(() => computeWeightedPipeline(forecastRows), [forecastRows]);
  const csat = useMemo(() => computeAverageSurveyScore(surveys), [surveys]);
  const wonPipeline = useMemo(
    () =>
      forecastRows
        .filter((r) => r.stage === 'Won')
        .reduce((a, r) => a + (Number(r.pipeline_value) || 0), 0),
    [forecastRows]
  );
  const totalTarget = useMemo(
    () => targets.reduce((a, t) => a + (Number(t.target_amount) || 0), 0),
    [targets]
  );
  const attainmentPct = computeTargetAttainmentPct(wonPipeline, totalTarget);

  const [targetUserId, setTargetUserId] = useState(profile?.id ?? '');
  const [targetAmount, setTargetAmount] = useState('');

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(targetAmount);
    const uid = targetUserId || profile?.id;
    if (!uid || !Number.isFinite(amt) || amt <= 0) {
      toast.error('Select a designer and positive target amount');
      return;
    }
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 10);
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
      .toISOString()
      .slice(0, 10);

    const { error } = await supabase.from('sales_targets').upsert(
      {
        user_id: uid,
        period_type: 'Monthly',
        period_start: start,
        period_end: end,
        target_amount: amt,
        created_by: user?.id ?? null,
      },
      { onConflict: 'user_id,period_start' }
    );
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setTargetAmount('');
    void queryClient.invalidateQueries({ queryKey: ['sales_targets'] });
    toast.success('Monthly sales target saved');
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-[#D9232A]" /> Weighted Pipeline Forecast
            </CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {formatCurrency(pipelineSummary.weightedPipeline, currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            Unweighted open ({pipelineSummary.openCount}): {formatCurrency(pipelineSummary.rawPipeline, currency)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Target className="h-4 w-4 text-[#D9232A]" /> Sales Target Attainment
            </CardDescription>
            <CardTitle className="text-xl tabular-nums">{attainmentPct}%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            Won {formatCurrency(wonPipeline, currency)} of {formatCurrency(totalTarget, currency)} target
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Star className="h-4 w-4 text-[#D9232A]" /> Handover CSAT Score
            </CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {csat.avg !== null ? `${csat.avg} / 5` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {csat.count} submitted survey(s)
          </CardContent>
        </Card>
      </div>

      {isAdmin && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Set Monthly Sales Target</CardTitle>
              <CardDescription>Designers see only their own assigned target.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveTarget(e)} className="flex flex-wrap gap-2">
              <Select
                className="w-56"
                value={targetUserId || profile?.id || ''}
                onChange={(e) => setTargetUserId(e.target.value)}
              >
                {team
                  .filter((m) => m.role !== 'site_engineer')
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.role})
                    </option>
                  ))}
              </Select>
              <Input
                type="number"
                step="0.01"
                className="w-48"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                placeholder="Monthly target amount"
              />
              <Button type="submit" size="sm">
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Save Target
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {isAdmin && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Account-Driven Project Profitability ({profRows.length})</CardTitle>
              <CardDescription>
                Uses live Accounts ledger revenue &amp; direct costs where posted, falling back to operational budget/spent.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  'project-profitability',
                  ['Project', 'Stage', 'Source', 'Budget', 'Ledger Rev', 'Ledger Cost', 'Gross Profit', 'Margin %'],
                  profRows.map((p) => [
                    p.project_name,
                    p.project_stage,
                    p.cost_source,
                    p.budget_total,
                    p.ledger_revenue,
                    p.ledger_cost,
                    p.gross_profit,
                    p.margin_pct,
                  ])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" /> CSV
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {profRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No active projects found.</p>
            ) : (
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Project</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3 text-right">Budget</th>
                    <th className="py-2 pr-3 text-right">Gross Profit</th>
                    <th className="py-2 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {profRows.map((p) => (
                    <tr key={p.project_id}>
                      <td className="py-2 pr-3 font-medium">{p.project_name}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={p.cost_source === 'Accounts Ledger' ? 'success' : 'outline'}>
                          {p.cost_source}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3 text-right">{formatCurrency(p.budget_total, currency)}</td>
                      <td className="py-2 pr-3 text-right font-semibold">{formatCurrency(p.gross_profit, currency)}</td>
                      <td className="py-2 text-right">{p.margin_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {isAdmin && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Client Lifetime Value &amp; Referrals ({ltvRows.length})</CardTitle>
              <CardDescription>Total billed value per client with referral origin attribution.</CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  'client-lifetime-value',
                  ['Client', 'Referral', 'Projects', 'Lifetime Value'],
                  ltvRows.map((c) => [
                    c.client_name,
                    c.is_referral ? 'Yes' : 'No',
                    c.project_count,
                    c.lifetime_value,
                  ])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" /> CSV
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {ltvRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No client project billing recorded yet.</p>
            ) : (
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Client</th>
                    <th className="py-2 pr-3">Origin</th>
                    <th className="py-2 pr-3 text-right">Projects</th>
                    <th className="py-2 text-right">Lifetime Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ltvRows.map((c) => (
                    <tr key={c.client_id}>
                      <td className="py-2 pr-3 font-medium">{c.client_name}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={c.is_referral ? 'success' : 'outline'}>
                          {c.is_referral ? 'Referral' : 'Direct / Other'}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3 text-right">{c.project_count}</td>
                      <td className="py-2 text-right font-semibold">{formatCurrency(c.lifetime_value, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
