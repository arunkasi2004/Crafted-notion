import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  Flag,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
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
import { useTeamProfiles } from '@/features/settings/hooks';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import {
  useCreateDelayLog,
  useProjectScheduleData,
  useRecalcSchedule,
  useSaveBaseline,
  useUpdateActivityProgress,
} from './cpmHooks';
import type { ConstraintType, LinkType, ScheduleActivityRow } from './cpm';
import { useContractors } from './hooks';

type ZoomMode = 'day' | 'week' | 'month';
const DAY_PX: Record<ZoomMode, number> = { day: 34, week: 16, month: 6 };
const ROW_H = 44;

export function ScheduleGanttView({ projectId }: { projectId: string }) {
  const { user, profile } = useAuth();
  const isSiteEngineer = profile?.role === 'site_engineer';
  const queryClient = useQueryClient();

  const {
    wbsQuery,
    activitiesQuery,
    linksQuery,
    baselinesQuery,
    baselineActivitiesQuery,
  } = useProjectScheduleData(projectId);

  const wbsNodes = useMemo(() => wbsQuery.data ?? [], [wbsQuery.data]);
  const activities = useMemo(() => activitiesQuery.data ?? [], [activitiesQuery.data]);
  const links = useMemo(() => linksQuery.data ?? [], [linksQuery.data]);
  const baselines = useMemo(() => baselinesQuery.data ?? [], [baselinesQuery.data]);
  const baselineRows = useMemo(
    () => baselineActivitiesQuery.data ?? [],
    [baselineActivitiesQuery.data]
  );

  const { data: team = [] } = useTeamProfiles();
  const { data: contractors = [] } = useContractors();
  const { recalcImmediate, scheduleRecalc } = useRecalcSchedule(projectId);
  const saveBaseline = useSaveBaseline(projectId);
  const updateProgress = useUpdateActivityProgress(projectId);
  const createDelay = useCreateDelayLog(projectId);

  const [zoom, setZoom] = useState<ZoomMode>('week');
  const [collapsedWbs, setCollapsedWbs] = useState<Record<string, boolean>>({});
  const [wbsOpen, setWbsOpen] = useState(false);
  const [wbsCode, setWbsCode] = useState('01');
  const [wbsName, setWbsName] = useState('');

  const [actOpen, setActOpen] = useState(false);
  const [actCode, setActCode] = useState('');
  const [actName, setActName] = useState('');
  const [actWbsId, setActWbsId] = useState('');
  const [actTrade, setActTrade] = useState('Carpentry');
  const [actDur, setActDur] = useState('5');
  const [actLead, setActLead] = useState('0');
  const [actConstraint, setActConstraint] = useState<ConstraintType>('ASAP');
  const [actConstraintDate, setActConstraintDate] = useState('');
  const [actAssignee, setActAssignee] = useState('');

  const [linkOpen, setLinkOpen] = useState(false);
  const [predId, setPredId] = useState('');
  const [succId, setSuccId] = useState('');
  const [linkType, setLinkType] = useState<LinkType>('FS');
  const [lagDays, setLagDays] = useState('0');

  const [editingAct, setEditingAct] = useState<ScheduleActivityRow | null>(null);
  const [delayReason, setDelayReason] = useState('');
  const [delayDays, setDelayDays] = useState('1');
  const [delayCause, setDelayCause] = useState('Material');

  const baselineByActId = useMemo(
    () => new Map(baselineRows.map((b) => [b.activity_id, b])),
    [baselineRows]
  );

  // Build collapsed-aware display rows
  const displayRows = useMemo(() => {
    const out: Array<
      | { kind: 'wbs'; id: string; code: string; name: string }
      | { kind: 'act'; activity: ScheduleActivityRow; indented: boolean }
    > = [];
    const grouped = new Map<string, ScheduleActivityRow[]>();
    const ungrouped: ScheduleActivityRow[] = [];

    for (const a of activities) {
      if (a.wbs_id) {
        const list = grouped.get(a.wbs_id) ?? [];
        list.push(a);
        grouped.set(a.wbs_id, list);
      } else {
        ungrouped.push(a);
      }
    }

    for (const w of wbsNodes) {
      out.push({ kind: 'wbs', id: w.id, code: w.code, name: w.name });
      if (!collapsedWbs[w.id]) {
        for (const a of grouped.get(w.id) ?? []) {
          out.push({ kind: 'act', activity: a, indented: true });
        }
      }
    }

    for (const a of ungrouped) {
      out.push({ kind: 'act', activity: a, indented: false });
    }
    return out;
  }, [activities, collapsedWbs, wbsNodes]);

  // Compute timeline window
  const timeline = useMemo(() => {
    const dated = activities.filter((a) => a.early_start && a.early_finish);
    const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const minMs = dated.length
      ? Math.min(...dated.map((a) => new Date(a.early_start!).getTime()), todayMs)
      : todayMs;
    const maxMs = dated.length
      ? Math.max(...dated.map((a) => new Date(a.early_finish!).getTime()), todayMs + 30 * 86_400_000)
      : todayMs + 45 * 86_400_000;
    const startMs = minMs - 2 * 86_400_000;
    const totalDays = Math.max(21, Math.ceil((maxMs - startMs) / 86_400_000) + 5);
    const dayPx = DAY_PX[zoom];
    const width = totalDays * dayPx;
    const todayX = ((todayMs - startMs) / 86_400_000) * dayPx;

    const ticks: Array<{ label: string; x: number }> = [];
    const stepDays = zoom === 'day' ? 1 : zoom === 'week' ? 7 : 30;
    for (let d = 0; d <= totalDays; d += stepDays) {
      const dt = new Date(startMs + d * 86_400_000);
      ticks.push({
        label: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        x: d * dayPx,
      });
    }

    return { startMs, totalDays, dayPx, width, todayX, ticks };
  }, [activities, zoom]);

  const rowCoords = useMemo(() => {
    const map = new Map<string, { x1: number; x2: number; y: number }>();
    displayRows.forEach((row, idx) => {
      if (row.kind !== 'act') return;
      const a = row.activity;
      if (!a.early_start || !a.early_finish) return;
      const sOff = (new Date(a.early_start).getTime() - timeline.startMs) / 86_400_000;
      const eOff = (new Date(a.early_finish).getTime() - timeline.startMs) / 86_400_000 + 1;
      map.set(a.id, {
        x1: sOff * timeline.dayPx,
        x2: Math.max(sOff * timeline.dayPx + 8, eOff * timeline.dayPx),
        y: idx * ROW_H + ROW_H / 2,
      });
    });
    return map;
  }, [displayRows, timeline]);

  const handleCreateWbs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { error } = await supabase.from('wbs_nodes').insert({
        project_id: projectId,
        code: wbsCode.trim(),
        name: wbsName.trim(),
        sort_order: wbsNodes.length + 1,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setWbsOpen(false);
      setWbsName('');
      void queryClient.invalidateQueries({ queryKey: ['wbs_nodes', projectId] });
      toast.success('WBS group created');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { error } = await supabase.from('schedule_activities').insert({
        project_id: projectId,
        wbs_id: actWbsId || null,
        code: actCode.trim() || `A-${activities.length + 1}`,
        name: actName.trim(),
        trade: actTrade.trim() || 'General',
        duration_days: Math.max(0, Number(actDur) || 1),
        lead_time_days: Math.max(0, Number(actLead) || 0),
        constraint_type: actConstraint,
        constraint_date: actConstraint !== 'ASAP' && actConstraintDate ? actConstraintDate : null,
        assignee_profile_id: actAssignee || null,
        sort_order: activities.length + 1,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setActOpen(false);
      setActName('');
      setActCode('');
      await recalcImmediate();
      toast.success('Activity scheduled');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!predId || !succId) return;
    try {
      const { error } = await supabase.from('activity_links').insert({
        project_id: projectId,
        predecessor_id: predId,
        successor_id: succId,
        link_type: linkType,
        lag_days: Number(lagDays) || 0,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setLinkOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['activity_links', projectId] });
      scheduleRecalc();
      toast.success('Dependency added');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  if (activitiesQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-full border border-border bg-card p-1">
          {(['day', 'week', 'month'] as const).map((z) => (
            <Button
              key={z}
              type="button"
              size="sm"
              variant={zoom === z ? 'default' : 'ghost'}
              onClick={() => setZoom(z)}
            >
              {z.charAt(0).toUpperCase() + z.slice(1)}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isSiteEngineer && (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setWbsOpen(true)}>
                <Layers className="h-4 w-4" /> WBS
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setLinkOpen(true)}>
                <GitBranch className="h-4 w-4" /> Link
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={baselines.length >= 3 || saveBaseline.isPending}
                onClick={() => saveBaseline.mutate(`Baseline ${baselines.length + 1}`)}
              >
                <Flag className="h-4 w-4" /> Baseline ({baselines.length}/3)
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void recalcImmediate()}>
                <RefreshCw className="h-4 w-4" /> Recalc CPM
              </Button>
              <Button type="button" size="sm" onClick={() => setActOpen(true)}>
                <Plus className="h-4 w-4" /> Activity
              </Button>
            </>
          )}
        </div>
      </div>

      {activities.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No CPM activities yet. Add WBS phases and schedule activities to compute the critical path.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop Gantt */}
          <Card className="hidden md:block overflow-hidden">
            <div className="flex border-b border-border bg-secondary/40 text-xs font-semibold text-muted-foreground">
              <div className="w-72 shrink-0 border-r border-border px-3 py-2.5">WBS / Activity</div>
              <div className="relative flex-1 overflow-hidden h-9">
                {timeline.ticks.map((t, i) => (
                  <span
                    key={i}
                    className="absolute top-2 border-l border-border/60 pl-1.5 whitespace-nowrap"
                    style={{ left: t.x }}
                  >
                    {t.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex overflow-x-auto">
              {/* Left Tree */}
              <div className="w-72 shrink-0 border-r border-border divide-y divide-border/50">
                {displayRows.map((row) =>
                  row.kind === 'wbs' ? (
                    <button
                      key={`w-${row.id}`}
                      type="button"
                      onClick={() =>
                        setCollapsedWbs((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                      }
                      style={{ height: ROW_H }}
                      className="flex w-full items-center gap-1.5 bg-secondary/30 px-3 text-left text-xs font-semibold"
                    >
                      {collapsedWbs[row.id] ? (
                        <ChevronRight className="h-4 w-4 shrink-0" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0" />
                      )}
                      <span className="font-mono text-muted-foreground">{row.code}</span>
                      <span className="truncate">{row.name}</span>
                    </button>
                  ) : (
                    <button
                      key={`a-${row.activity.id}`}
                      type="button"
                      onClick={() => setEditingAct(row.activity)}
                      style={{ height: ROW_H }}
                      className="flex w-full items-center justify-between gap-2 px-3 text-left text-xs hover:bg-secondary/30"
                    >
                      <span className={row.indented ? 'pl-4 truncate font-medium' : 'truncate font-medium'}>
                        {row.activity.code} · {row.activity.name}
                      </span>
                      <span className="shrink-0 flex items-center gap-1">
                        {row.activity.is_critical && <Badge variant="default">Critical</Badge>}
                        <span className="tabular-nums text-muted-foreground">
                          {row.activity.duration_days}d
                        </span>
                      </span>
                    </button>
                  )
                )}
              </div>

              {/* Right Timeline Grid & SVG Dependency Overlay */}
              <div className="relative flex-1 overflow-x-auto">
                <div
                  className="relative"
                  style={{ width: timeline.width, height: displayRows.length * ROW_H }}
                >
                  {/* Today Marker */}
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-primary"
                    style={{ left: timeline.todayX }}
                  />

                  {/* SVG Connectors */}
                  <svg
                    className="pointer-events-none absolute inset-0"
                    width={timeline.width}
                    height={displayRows.length * ROW_H}
                  >
                    {links.map((l) => {
                      const p = rowCoords.get(l.predecessor_id);
                      const s = rowCoords.get(l.successor_id);
                      if (!p || !s) return null;
                      const startX = l.link_type === 'SS' || l.link_type === 'SF' ? p.x1 : p.x2;
                      const endX = l.link_type === 'FF' || l.link_type === 'SF' ? s.x2 : s.x1;
                      const midX = (startX + endX) / 2;
                      return (
                        <path
                          key={l.id}
                          d={`M ${startX} ${p.y} C ${midX} ${p.y}, ${midX} ${s.y}, ${endX} ${s.y}`}
                          fill="none"
                          stroke="#71717A"
                          strokeWidth={1.5}
                          strokeOpacity={0.65}
                        />
                      );
                    })}
                  </svg>

                  {/* Activity Bars + Baseline Ghost Bars */}
                  {displayRows.map((row, idx) => {
                    if (row.kind !== 'act') {
                      return (
                        <div
                          key={`bg-${row.id}`}
                          style={{ top: idx * ROW_H, height: ROW_H }}
                          className="absolute left-0 right-0 border-b border-border/40 bg-secondary/15"
                        />
                      );
                    }
                    const a = row.activity;
                    const coords = rowCoords.get(a.id);
                    const base = baselineByActId.get(a.id);
                    let baseX1 = 0;
                    let baseW = 0;
                    if (base?.planned_start && base?.planned_finish) {
                      baseX1 =
                        ((new Date(base.planned_start).getTime() - timeline.startMs) / 86_400_000) *
                        timeline.dayPx;
                      const baseX2 =
                        ((new Date(base.planned_finish).getTime() - timeline.startMs) / 86_400_000 +
                          1) *
                        timeline.dayPx;
                      baseW = Math.max(8, baseX2 - baseX1);
                    }

                    return (
                      <div
                        key={`bar-${a.id}`}
                        style={{ top: idx * ROW_H, height: ROW_H }}
                        className="absolute left-0 right-0 border-b border-border/40"
                      >
                        {baseW > 0 && (
                          <div
                            title={`Baseline: ${base?.planned_start} → ${base?.planned_finish}`}
                            style={{ left: baseX1, width: baseW, top: ROW_H - 11, height: 5 }}
                            className="absolute rounded-full bg-muted-foreground/35"
                          />
                        )}
                        {coords && (
                          <button
                            type="button"
                            onClick={() => setEditingAct(a)}
                            style={{
                              left: coords.x1,
                              width: coords.x2 - coords.x1,
                              top: 9,
                              height: 20,
                            }}
                            className={`absolute overflow-hidden rounded-md text-[10px] font-medium text-white shadow-sm ${
                              a.is_critical ? 'bg-[#D9232A]' : 'bg-zinc-700 dark:bg-zinc-600'
                            }`}
                          >
                            <div
                              className="h-full bg-white/25"
                              style={{ width: `${Math.min(100, Number(a.percent_complete))}%` }}
                            />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </Card>

          {/* Mobile Swipe / Stacked Activity Cards */}
          <div className="space-y-3 md:hidden">
            {activities.map((a) => (
              <Card key={a.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {a.code} · {a.trade}
                      </p>
                      <CardTitle className="text-base">{a.name}</CardTitle>
                    </div>
                    {a.is_critical ? (
                      <Badge variant="default">Critical</Badge>
                    ) : (
                      <Badge variant="outline">Float {a.total_float}d</Badge>
                    )}
                  </div>
                  <CardDescription>
                    {a.early_start ?? 'Unscheduled'} → {a.early_finish ?? ''} ({a.duration_days}d)
                    {a.order_by_date ? ` · Order by ${a.order_by_date}` : ''}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium tabular-nums">
                    {Math.round(Number(a.percent_complete))}% done
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        updateProgress.mutate({
                          id: a.id,
                          percent_complete: Math.min(100, Number(a.percent_complete) + 25),
                        })
                      }
                    >
                      +25%
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditingAct(a)}>
                      Edit
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Create WBS Modal */}
      <Modal open={wbsOpen} onClose={() => setWbsOpen(false)} title="Add WBS Phase">
        <form onSubmit={handleCreateWbs} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Code</Label>
              <Input value={wbsCode} onChange={(e) => setWbsCode(e.target.value)} required />
            </div>
            <div className="sm:col-span-2">
              <Label>Phase Name *</Label>
              <Input value={wbsName} onChange={(e) => setWbsName(e.target.value)} placeholder="Civil & Plumbing" required />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setWbsOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save WBS</Button>
          </div>
        </form>
      </Modal>

      {/* Create Activity Modal */}
      <Modal open={actOpen} onClose={() => setActOpen(false)} title="Add Schedule Activity">
        <form onSubmit={handleCreateActivity} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Code</Label>
              <Input value={actCode} onChange={(e) => setActCode(e.target.value)} placeholder="A-101" />
            </div>
            <div className="sm:col-span-2">
              <Label>Activity Name *</Label>
              <Input value={actName} onChange={(e) => setActName(e.target.value)} required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>WBS Phase</Label>
              <Select value={actWbsId} onChange={(e) => setActWbsId(e.target.value)}>
                <option value="">None</option>
                {wbsNodes.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Trade</Label>
              <Input value={actTrade} onChange={(e) => setActTrade(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Duration (working d)</Label>
              <Input type="number" min="0" value={actDur} onChange={(e) => setActDur(e.target.value)} />
            </div>
            <div>
              <Label>Material Lead (days)</Label>
              <Input type="number" min="0" value={actLead} onChange={(e) => setActLead(e.target.value)} />
            </div>
            <div>
              <Label>Constraint</Label>
              <Select
                value={actConstraint}
                onChange={(e) => setActConstraint(e.target.value as ConstraintType)}
              >
                <option value="ASAP">ASAP</option>
                <option value="SNET">Start No Earlier Than</option>
                <option value="FNLT">Finish No Later Than</option>
              </Select>
            </div>
          </div>
          {actConstraint !== 'ASAP' && (
            <div>
              <Label>Constraint Date</Label>
              <Input
                type="date"
                value={actConstraintDate}
                onChange={(e) => setActConstraintDate(e.target.value)}
                required
              />
            </div>
          )}
          <div>
            <Label>Assignee</Label>
            <Select value={actAssignee} onChange={(e) => setActAssignee(e.target.value)}>
              <option value="">Unassigned</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.role})
                </option>
              ))}
              {contractors.map((c) => (
                <option key={c.id} value={c.profile_id ?? ''}>
                  {c.name} ({c.trade})
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setActOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Activity</Button>
          </div>
        </form>
      </Modal>

      {/* Link Dependency Modal */}
      <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title="Link Dependency (FS / SS / FF / SF)">
        <form onSubmit={handleCreateLink} className="space-y-3">
          <div>
            <Label>Predecessor</Label>
            <Select value={predId} onChange={(e) => setPredId(e.target.value)} required>
              <option value="">Select predecessor…</option>
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Successor</Label>
            <Select value={succId} onChange={(e) => setSuccId(e.target.value)} required>
              <option value="">Select successor…</option>
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Link Type</Label>
              <Select value={linkType} onChange={(e) => setLinkType(e.target.value as LinkType)}>
                <option value="FS">Finish-to-Start (FS)</option>
                <option value="SS">Start-to-Start (SS)</option>
                <option value="FF">Finish-to-Finish (FF)</option>
                <option value="SF">Start-to-Finish (SF)</option>
              </Select>
            </div>
            <div>
              <Label>Lag (working days)</Label>
              <Input type="number" value={lagDays} onChange={(e) => setLagDays(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setLinkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Link</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Activity / Log Delay Modal */}
      <Modal
        open={Boolean(editingAct)}
        onClose={() => setEditingAct(null)}
        title={editingAct ? `${editingAct.code} — ${editingAct.name}` : ''}
      >
        {editingAct && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1 tabular-nums">
              <p>
                Early: {editingAct.early_start ?? '—'} → {editingAct.early_finish ?? '—'} · Total Float:{' '}
                <strong>{editingAct.total_float}d</strong>
              </p>
              {editingAct.order_by_date && (
                <p className="text-primary font-medium">
                  Order Material By: {editingAct.order_by_date} (Lead {editingAct.lead_time_days}d)
                </p>
              )}
            </div>

            <div>
              <Label>Progress ({Math.round(Number(editingAct.percent_complete))}%)</Label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Number(editingAct.percent_complete)}
                  onChange={(e) => {
                    const pct = Number(e.target.value);
                    setEditingAct((prev) => (prev ? { ...prev, percent_complete: pct } : null));
                  }}
                  className="flex-1"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    await updateProgress.mutateAsync({
                      id: editingAct.id,
                      percent_complete: Number(editingAct.percent_complete),
                    });
                    setEditingAct(null);
                  }}
                >
                  Save %
                </Button>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await createDelay.mutateAsync({
                  activity_id: editingAct.id,
                  delay_days: Number(delayDays) || 1,
                  cause_category: delayCause,
                  reason: delayReason,
                });
                setDelayReason('');
                setEditingAct(null);
              }}
              className="space-y-2 border-t border-border pt-3"
            >
              <p className="text-sm font-semibold">Log Delay Event</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  type="number"
                  min="1"
                  value={delayDays}
                  onChange={(e) => setDelayDays(e.target.value)}
                  placeholder="Delay days"
                />
                <Select value={delayCause} onChange={(e) => setDelayCause(e.target.value)}>
                  <option value="Material">Material</option>
                  <option value="Client Decision">Client Decision</option>
                  <option value="Labour">Labour</option>
                  <option value="Site Access">Site Access</option>
                  <option value="Design Change">Design Change</option>
                  <option value="Weather">Weather</option>
                </Select>
              </div>
              <Input
                value={delayReason}
                onChange={(e) => setDelayReason(e.target.value)}
                placeholder="Reason for delay…"
                required
              />
              <Button type="submit" size="sm" variant="outline">
                Record Delay
              </Button>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
