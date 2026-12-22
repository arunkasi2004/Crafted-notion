import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, Upload } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { useTeamProfiles } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import {
  buildResourceLoadSeries,
  buildSCurveSeries,
  exportMsProjectXml,
  filterLookAheadActivities,
  parseMsProjectXml,
} from './cpm';
import { useProjectScheduleData, useRecalcSchedule } from './cpmHooks';
import { useContractors } from './hooks';

export function ScheduleAnalyticsPanel({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const { user, profile } = useAuth();
  const isSiteEngineer = profile?.role === 'site_engineer';
  const queryClient = useQueryClient();

  const { activitiesQuery, linksQuery, delayLogQuery } = useProjectScheduleData(projectId);
  const activities = useMemo(() => activitiesQuery.data ?? [], [activitiesQuery.data]);
  const links = useMemo(() => linksQuery.data ?? [], [linksQuery.data]);
  const delays = useMemo(() => delayLogQuery.data ?? [], [delayLogQuery.data]);
  const { data: team = [] } = useTeamProfiles();
  const { data: contractors = [] } = useContractors();
  const { recalcImmediate } = useRecalcSchedule(projectId);

  const [lookAheadWeeks, setLookAheadWeeks] = useState<2 | 6>(2);
  const [tradeFilter, setTradeFilter] = useState('ALL');

  const assigneeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of team) map.set(m.id, m.full_name);
    for (const c of contractors) map.set(`contractor:${c.id}`, c.name);
    return map;
  }, [contractors, team]);

  const trades = useMemo(
    () => Array.from(new Set(activities.map((a) => a.trade))).sort(),
    [activities]
  );

  const lookAheadItems = useMemo(
    () =>
      filterLookAheadActivities(activities, lookAheadWeeks).filter(
        (a) => tradeFilter === 'ALL' || a.trade === tradeFilter
      ),
    [activities, lookAheadWeeks, tradeFilter]
  );

  const sCurve = useMemo(() => buildSCurveSeries(activities), [activities]);
  const resourceLoad = useMemo(
    () => buildResourceLoadSeries(activities, assigneeMap),
    [activities, assigneeMap]
  );

  const handleImportXml = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = parseMsProjectXml(await file.text());
      if (parsed.tasks.length === 0) {
        toast.error('No tasks found in MS Project XML');
        return;
      }
      const uidToId = new Map<string, string>();
      for (let i = 0; i < parsed.tasks.length; i += 1) {
        const t = parsed.tasks[i];
        const { data, error } = await supabase
          .from('schedule_activities')
          .insert({
            project_id: projectId,
            code: `MSP-${t.uid}`,
            name: t.name,
            duration_days: t.durationDays,
            percent_complete: t.percentComplete,
            sort_order: activities.length + i + 1,
            created_by: user?.id ?? null,
          })
          .select('id')
          .single();
        if (error) throw error;
        uidToId.set(t.uid, data.id);
      }
      for (const l of parsed.links) {
        const predId = uidToId.get(l.predUid);
        const succId = uidToId.get(l.succUid);
        if (predId && succId) {
          await supabase.from('activity_links').insert({
            project_id: projectId,
            predecessor_id: predId,
            successor_id: succId,
            link_type: l.linkType,
            lag_days: l.lagDays,
            created_by: user?.id ?? null,
          });
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['activity_links', projectId] });
      await recalcImmediate();
      toast.success(`Imported ${parsed.tasks.length} MS Project tasks`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleExportXml = () => {
    const xml = exportMsProjectXml(projectName, activities, links);
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-schedule.xml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-border bg-card p-1">
            <Button
              type="button"
              size="sm"
              variant={lookAheadWeeks === 2 ? 'default' : 'ghost'}
              onClick={() => setLookAheadWeeks(2)}
            >
              2-Week Look-Ahead
            </Button>
            <Button
              type="button"
              size="sm"
              variant={lookAheadWeeks === 6 ? 'default' : 'ghost'}
              onClick={() => setLookAheadWeeks(6)}
            >
              6-Week Look-Ahead
            </Button>
          </div>
          <Select
            value={tradeFilter}
            onChange={(e) => setTradeFilter(e.target.value)}
            className="w-40"
          >
            <option value="ALL">All Trades</option>
            {trades.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsvFile(
                `schedule-${projectId}.csv`,
                ['Code', 'Activity', 'Trade', 'Duration', 'Start', 'Finish', 'Float', 'Critical', '%'],
                activities.map((a) => [
                  a.code,
                  a.name,
                  a.trade,
                  a.duration_days,
                  a.early_start ?? '',
                  a.early_finish ?? '',
                  a.total_float,
                  a.is_critical ? 'Yes' : 'No',
                  a.percent_complete,
                ])
              )
            }
          >
            <Download className="h-4 w-4" /> CSV
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={handleExportXml}>
            <Download className="h-4 w-4" /> MS Project XML
          </Button>
          {!isSiteEngineer && (
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-medium hover:bg-secondary">
              <Upload className="h-4 w-4" /> Import XML
              <input type="file" accept=".xml,text/xml" className="hidden" onChange={handleImportXml} />
            </label>
          )}
        </div>
      </div>

      {/* Look-Ahead List */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {lookAheadWeeks}-Week Trade Look-Ahead ({lookAheadItems.length})
          </CardTitle>
          <CardDescription>Upcoming activities and material procurement order-by alerts.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {lookAheadItems.length === 0 ? (
            <p className="text-muted-foreground">No upcoming activities in this look-ahead window.</p>
          ) : (
            lookAheadItems.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                <div>
                  <p className="font-medium">
                    {a.code} · {a.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {a.trade} · {a.early_start} → {a.early_finish}
                    {a.order_by_date ? ` · Order by ${a.order_by_date}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.is_critical && <Badge variant="default">Critical</Badge>}
                  <Badge variant="outline">{Math.round(Number(a.percent_complete))}%</Badge>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* S-Curve + Resource Workload */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">S-Curve Progress (% Planned vs Actual)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {sCurve.length === 0 ? (
              <p className="pt-12 text-center text-sm text-muted-foreground">
                Add dated schedule activities to plot the S-curve.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sCurve}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis dataKey="week" fontSize={12} />
                  <YAxis domain={[0, 100]} fontSize={12} />
                  <Tooltip />
                  <Area type="monotone" dataKey="plannedPct" name="Planned %" stroke="#52525B" fill="#E4E4E7" />
                  <Area type="monotone" dataKey="actualPct" name="Actual %" stroke="#D9232A" fill="#FEE2E2" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Weekly Resource Load & Over-Allocations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm max-h-64 overflow-y-auto">
            {resourceLoad.length === 0 ? (
              <p className="text-muted-foreground">Assign team members or contractors to track weekly load.</p>
            ) : (
              resourceLoad.map((r, idx) => (
                <div key={idx} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                  <div>
                    <p className="font-medium">{r.assignee}</p>
                    <p className="text-xs text-muted-foreground">Week of {r.week}</p>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span>{r.hours} hrs</span>
                    {r.overloaded && (
                      <Badge variant="default">
                        <AlertTriangle className="h-3 w-3 mr-1" /> Over-allocated
                      </Badge>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Delay Log */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Delay Log ({delays.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {delays.length === 0 ? (
            <p className="text-muted-foreground">No schedule delays logged.</p>
          ) : (
            delays.map((d) => {
              const act = activities.find((a) => a.id === d.activity_id);
              return (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5">
                  <div>
                    <p className="font-medium">{act ? `${act.code} · ${act.name}` : 'Activity'}</p>
                    <p className="text-xs text-muted-foreground">{d.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="warning">{d.cause_category}</Badge>
                    <Badge variant="outline">+{d.delay_days}d</Badge>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
