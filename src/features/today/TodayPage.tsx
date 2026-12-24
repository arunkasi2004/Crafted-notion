import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  MessageCircle,
  PanelRightOpen,
  Phone,
  Plus,
  Receipt,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { CountUpNumber } from '@/components/ui/motion';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { useAllProjectFinancials, useOutstandingInvoices } from '@/features/finance/hooks';
import { useLogActivity, useUpdateLead } from '@/features/leads/hooks';
import type { LeadRow } from '@/features/leads/schemas';
import { useProjectTasks, usePunchItems, useUpdateTaskStatus } from '@/features/schedule/hooks';
import type { TaskRow } from '@/features/schedule/schemas';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { isSupabaseConfigured } from '@/lib/env';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import {
  prefetchLeadDetail,
  prefetchProjectDetail,
  warmLikelyNextRoutes,
} from '@/lib/prefetch';
import { computeSnoozeFollowUp, type SnoozePreset } from '@/lib/studioHelpers';
import { supabase } from '@/lib/supabase';
import { buildWhatsAppUrl, renderWhatsAppMessage } from '@/lib/whatsapp';
import { ContractorTodayView } from './ContractorTodayView';

const loadScheduleCalendar = () =>
  import('@/features/schedule/ScheduleCalendar').then((m) => ({
    default: m.ScheduleCalendar,
  }));
const ScheduleCalendar = lazy(loadScheduleCalendar);
const NewLeadModal = lazy(() =>
  import('@/features/leads/NewLeadModal').then((m) => ({
    default: m.NewLeadModal,
  }))
);
const LeadQuickDrawer = lazy(() =>
  import('@/features/leads/LeadQuickDrawer').then((m) => ({
    default: m.LeadQuickDrawer,
  }))
);
const TodayGrowthStrip = lazy(() =>
  import('@/features/growth/TodayGrowthStrip').then((m) => ({
    default: m.TodayGrowthStrip,
  }))
);
const TodayApprovalsInbox = lazy(() =>
  import('@/features/hr/TodayApprovalsInbox').then((m) => ({
    default: m.TodayApprovalsInbox,
  }))
);
const TaskFormModal = lazy(() =>
  import('@/features/tasks/TaskFormModal').then((m) => ({
    default: m.TaskFormModal,
  }))
);
const CompleteTaskModal = lazy(() =>
  import('@/features/tasks/CompleteTaskModal').then((m) => ({
    default: m.CompleteTaskModal,
  }))
);

export function TodayPage() {
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const isStudioAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const canSeeMoney = isStudioAdmin;
  const [studioWide, setStudioWide] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null);
  const [inlineNoteLeadId, setInlineNoteLeadId] = useState<string | null>(null);
  const [inlineNoteText, setInlineNoteText] = useState('');
  const [assignTaskOpen, setAssignTaskOpen] = useState(false);
  const [completingTask, setCompletingTask] = useState<TaskRow | null>(null);

  useEffect(() => {
    if (profile?.role) {
      warmLikelyNextRoutes(profile.role);
    }
  }, [profile?.role]);

  const { data: settings } = useSettings();
  const { data: team = [] } = useTeamProfiles();
  const updateLead = useUpdateLead();
  const logActivity = useLogActivity();
  const { data: allTasks = [] } = useProjectTasks();
  const { data: allPunchItems = [] } = usePunchItems();
  const updateTaskStatus = useUpdateTaskStatus();
  const scopedOwnerId = !(isStudioAdmin && studioWide) && user?.id ? user.id : undefined;
  const { data: projectFinancials = [] } = useAllProjectFinancials(scopedOwnerId);
  const { data: outstandingInvoices = [] } = useOutstandingInvoices(scopedOwnerId);

  const overBudgetProjects = useMemo(
    () => projectFinancials.filter((pf) => pf.over_90_percent),
    [projectFinancials]
  );
  const overdueInvoices = useMemo(
    () => outstandingInvoices.filter((inv) => inv.status === 'Overdue'),
    [outstandingInvoices]
  );

  const { data: leads = [], isLoading } = useQuery({
    queryKey: ['today', 'leads', profile?.role, isStudioAdmin && studioWide ? 'studio' : user?.id],
    queryFn: async () => {
      const table = canSeeMoney ? 'leads' : 'designer_leads';
      let query = supabase
        .from(table)
        .select('*')
        .is('archived_at', null)
        .order('next_follow_up', { ascending: true });

      if (!(isStudioAdmin && studioWide) && user?.id) {
        query = query.eq('owner_id', user.id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as LeadRow[];
    },
    enabled: Boolean(user?.id && profile?.role && profile.role !== 'site_engineer' && isSupabaseConfigured),
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['today', 'projects', profile?.role, isStudioAdmin && studioWide ? 'studio' : user?.id],
    queryFn: async () => {
      const table = canSeeMoney ? 'projects' : 'designer_projects';
      let query = supabase
        .from(table)
        .select('id, stage')
        .is('archived_at', null)
        .neq('stage', 'Closed');
      if (!(isStudioAdmin && studioWide) && user?.id) {
        query = query.eq('owner_id', user.id);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
    enabled: Boolean(user?.id && profile?.role && profile.role !== 'site_engineer' && isSupabaseConfigured),
  });

  const { data: upcomingVisits = [] } = useQuery({
    queryKey: ['today', 'visits', isStudioAdmin && studioWide ? 'studio' : user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('site_visits')
        .select('id, address, scheduled_at, status')
        .eq('status', 'Booked')
        .is('archived_at', null)
        .order('scheduled_at', { ascending: true })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        address: string | null;
        scheduled_at: string;
        status: string;
      }>;
    },
    enabled: Boolean(user?.id && isSupabaseConfigured),
  });

  const { data: dueDeliveries = [] } = useQuery({
    queryKey: ['today', 'deliveries'],
    queryFn: async () => {
      const twoDaysAhead = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
      const { data, error } = await supabase
        .from('project_order_summaries')
        .select('id, project_id, po_number, vendor_name, status, expected_delivery_date')
        .not('status', 'in', '("Delivered","Closed")')
        .lte('expected_delivery_date', twoDaysAhead)
        .order('expected_delivery_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        project_id: string | null;
        po_number: string;
        vendor_name: string | null;
        status: string;
        expected_delivery_date: string | null;
      }>;
    },
    enabled: Boolean(user?.id && isSupabaseConfigured),
  });

  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m.full_name])), [team]);

  const metrics = useMemo(() => {
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    const newThisWeek = leads.filter((l) => new Date(l.created_at).getTime() >= weekAgo).length;
    const openLeads = leads.filter((l) => l.stage !== 'Won' && l.stage !== 'Lost');
    const openPipelineValue = openLeads.reduce((sum, l) => sum + Number(l.rough_budget ?? 0), 0);

    const dueFollowUps = openLeads.filter(
      (l) => l.next_follow_up && new Date(l.next_follow_up).getTime() <= endOfToday.getTime()
    );

    return {
      newThisWeek,
      openPipelineValue,
      dueFollowUps,
      now,
    };
  }, [leads]);

  const rescheduleLead = async (lead: LeadRow, preset: SnoozePreset) => {
    const nextIso = computeSnoozeFollowUp(preset);
    await updateLead.mutateAsync({
      id: lead.id,
      patch: { next_follow_up: nextIso },
    });
    const label = preset === '1d' ? '+1 day' : preset === '3d' ? '+3 days' : 'Next Monday 10am';
    logActivity.mutate({
      entity_type: 'lead',
      entity_id: lead.id,
      kind: 'note',
      body: `Rescheduled follow-up (${label})`,
    });
    toast.success(`Follow-up moved (${label})`);
  };

  if (profile?.role === 'site_engineer') {
    return <ContractorTodayView />;
  }

  const openPunchItems = allPunchItems.filter((p) => p.status === 'Open');
  const openTasks = allTasks.filter((t) => {
    if (t.status === 'Done') return false;
    if (isStudioAdmin && studioWide) return true;
    return (
      t.assignee_profile_id === user?.id ||
      (!t.assignee_profile_id && t.created_by === user?.id)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Today</h1>
          <p className="text-base text-muted-foreground">
            {isStudioAdmin && studioWide
              ? 'Studio-wide follow-ups and pipeline snapshot.'
              : 'Your follow-ups and studio work for today.'}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          {isStudioAdmin && (
            <div className="grid w-full grid-cols-2 items-center gap-1 rounded-full border border-border bg-card p-1 sm:inline-flex sm:w-auto">
              <Button
                type="button"
                size="sm"
                variant={!studioWide ? 'default' : 'ghost'}
                onClick={() => setStudioWide(false)}
              >
                My work
              </Button>
              <Button
                type="button"
                size="sm"
                variant={studioWide ? 'default' : 'ghost'}
                onClick={() => setStudioWide(true)}
              >
                Studio-wide
              </Button>
            </div>
          )}

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            <Button
              type="button"
              variant="outline"
              onMouseEnter={() => void loadScheduleCalendar()}
              onFocus={() => void loadScheduleCalendar()}
              onClick={() => setShowCalendar((v) => !v)}
            >
              <CalendarDays className="h-4 w-4 shrink-0" />
              <span className="truncate">{showCalendar ? 'Hide calendar' : 'Calendar'}</span>
            </Button>

            <Button type="button" onClick={() => setNewLeadOpen(true)}>
              <Plus className="h-4 w-4 shrink-0" />
              <span>New lead</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Summary Tiles (Financial metrics restricted to Owner & Manager) */}
      <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${canSeeMoney ? 'lg:grid-cols-5' : 'lg:grid-cols-3'}`}>
        <Card className="cn-card-lift">
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">New leads (7d)</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums">
              <CountUpNumber value={metrics.newThisWeek} />
            </CardTitle>
          </CardHeader>
        </Card>
        {canSeeMoney && (
          <Card className="cn-card-lift">
            <CardHeader className="pb-2">
              <CardDescription className="text-sm">Open pipeline</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums truncate">
                <CountUpNumber
                  value={metrics.openPipelineValue}
                  formatter={(n) => formatCurrency(n, currency)}
                />
              </CardTitle>
            </CardHeader>
          </Card>
        )}
        <Card className="cn-card-lift">
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Active projects</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl tabular-nums">
              <CountUpNumber value={projects.length} />
            </CardTitle>
          </CardHeader>
        </Card>
        {canSeeMoney ? (
          <>
            <Card className="cn-card-lift">
              <CardHeader className="pb-2">
                <CardDescription className="text-sm">Payments due</CardDescription>
                <CardTitle className="text-2xl sm:text-3xl tabular-nums">
                  <CountUpNumber value={outstandingInvoices.length} />
                </CardTitle>
              </CardHeader>
            </Card>
            <Card
              className={`cn-card-lift col-span-2 lg:col-span-1 ${overBudgetProjects.length > 0 ? 'border-primary/60' : ''}`}
            >
              <CardHeader className="pb-2">
                <CardDescription className="text-sm">Over 90% budget</CardDescription>
                <CardTitle
                  className={`text-2xl sm:text-3xl tabular-nums ${overBudgetProjects.length > 0 ? 'text-primary' : ''}`}
                >
                  <CountUpNumber value={overBudgetProjects.length} />
                </CardTitle>
              </CardHeader>
            </Card>
          </>
        ) : (
          <Card className="cn-card-lift col-span-2 lg:col-span-1">
            <CardHeader className="pb-2">
              <CardDescription className="text-sm">Open tasks</CardDescription>
              <CardTitle className="text-2xl sm:text-3xl tabular-nums">
                <CountUpNumber value={openTasks.length} />
              </CardTitle>
            </CardHeader>
          </Card>
        )}
      </div>

      {/* Follow-ups Due Today & Overdue */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" />
              <span>Follow-ups due &amp; overdue</span>
            </CardTitle>
            <CardDescription>
              Every open lead keeps a follow-up date so no enquiry goes cold.
            </CardDescription>
          </div>
          <Link to="/leads">
            <Button type="button" variant="outline">
              <span>View pipeline</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-[78px] w-full rounded-lg" />
              ))}
            </div>
          ) : metrics.dueFollowUps.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
              <p className="text-base text-muted-foreground">
                All caught up on follow-ups for today.
              </p>
              <Button type="button" variant="outline" onClick={() => setNewLeadOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>New lead</span>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {metrics.dueFollowUps.map((lead) => {
                const overdue =
                  lead.next_follow_up && new Date(lead.next_follow_up).getTime() < metrics.now;
                const waUrl = buildWhatsAppUrl(
                  lead.phone,
                  renderWhatsAppMessage(
                    settings?.whatsapp_templates?.follow_up ??
                      DEFAULT_SETTINGS.whatsapp_templates.follow_up,
                    {
                      name: lead.name,
                      company_name: settings?.company_name ?? DEFAULT_SETTINGS.company_name,
                      project_type: lead.project_type,
                    }
                  )
                );

                return (
                  <div
                    key={lead.id}
                    className="rounded-xl border border-border p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/leads/${lead.id}`}
                            onMouseEnter={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
                            onFocus={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
                            onTouchStart={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
                            className="text-lg font-semibold text-foreground hover:text-primary hover:underline"
                          >
                            {lead.name}
                          </Link>
                          <Badge variant="outline">{lead.stage}</Badge>
                          {overdue ? <Badge>Overdue</Badge> : <Badge variant="neutral">Due today</Badge>}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {lead.project_type} · Owner:{' '}
                          {teamMap.get(lead.owner_id ?? '') ?? 'Unassigned'} · Due:{' '}
                          {lead.next_follow_up ? formatDateTimeToSecond(lead.next_follow_up, tz) : '—'}
                        </p>
                      </div>

                      <div className="no-scrollbar flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:w-auto sm:flex-wrap sm:overflow-visible">
                        {lead.phone && (
                          <a
                            href={`tel:${lead.phone}`}
                            onClick={() =>
                              logActivity.mutate({
                                entity_type: 'lead',
                                entity_id: lead.id,
                                kind: 'call',
                                body: `Called ${lead.name} from Today`,
                              })
                            }
                          >
                            <Button type="button" size="sm" variant="outline" aria-label={`Call ${lead.name}`}>
                              <Phone className="h-4 w-4" />
                              <span>Call</span>
                            </Button>
                          </a>
                        )}
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() =>
                              logActivity.mutate({
                                entity_type: 'lead',
                                entity_id: lead.id,
                                kind: 'whatsapp',
                                body: `Messaged ${lead.name} on WhatsApp from Today`,
                              })
                            }
                          >
                            <Button type="button" size="sm" variant="outline" aria-label={`WhatsApp ${lead.name}`}>
                              <MessageCircle className="h-4 w-4 text-primary" />
                              <span>WhatsApp</span>
                            </Button>
                          </a>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void rescheduleLead(lead, '1d')}
                        >
                          +1d
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void rescheduleLead(lead, '3d')}
                        >
                          +3d
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void rescheduleLead(lead, 'next_mon')}
                        >
                          Next Mon
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={inlineNoteLeadId === lead.id ? 'secondary' : 'outline'}
                          onClick={() => {
                            setInlineNoteLeadId((cur) => (cur === lead.id ? null : lead.id));
                            setInlineNoteText('');
                          }}
                        >
                          Note
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onMouseEnter={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
                          onClick={() => setDrawerLeadId(lead.id)}
                        >
                          <PanelRightOpen className="h-4 w-4" />
                          <span>Inspect</span>
                        </Button>
                      </div>
                    </div>

                    {inlineNoteLeadId === lead.id && (
                      <form
                        className="flex flex-wrap items-center gap-2 border-t border-border pt-3"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!inlineNoteText.trim()) return;
                          await logActivity.mutateAsync({
                            entity_type: 'lead',
                            entity_id: lead.id,
                            kind: 'note',
                            body: inlineNoteText.trim(),
                          });
                          setInlineNoteText('');
                          setInlineNoteLeadId(null);
                          toast.success('Follow-up note logged');
                        }}
                      >
                        <Input
                          value={inlineNoteText}
                          onChange={(e) => setInlineNoteText(e.target.value)}
                          placeholder={`Quick note for ${lead.name}...`}
                          className="min-w-[220px] flex-1"
                        />
                        <Button type="submit" size="sm" disabled={!inlineNoteText.trim() || logActivity.isPending}>
                          <Send className="h-4 w-4" />
                          <span>Save</span>
                        </Button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {newLeadOpen && (
        <Suspense fallback={null}>
          <NewLeadModal open={newLeadOpen} onClose={() => setNewLeadOpen(false)} />
        </Suspense>
      )}

      {upcomingVisits.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Booked site visits</CardTitle>
            <CardDescription>Tap any visit to check in and record room measurements.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {upcomingVisits.map((v) => (
              <Link
                key={v.id}
                to={`/visits/${v.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3.5 hover:bg-secondary/40"
              >
                <div>
                  <p className="font-semibold">{v.address || 'Site Visit'}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTimeToSecond(v.scheduled_at, tz)}
                  </p>
                </div>
                <Badge>{v.status}</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {canSeeMoney && (overBudgetProjects.length > 0 || overdueInvoices.length > 0 || outstandingInvoices.length > 0) && (
        <div className="grid gap-6 md:grid-cols-2">
          {overBudgetProjects.length > 0 && (
            <Card className="border-primary/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-primary">
                  <AlertTriangle className="h-5 w-5" />
                  <span>Projects at 90%+ budget</span>
                </CardTitle>
                <CardDescription>
                  Paid POs plus logged labour have reached 90% or more of project budget.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {overBudgetProjects.map((pf) => (
                  <Link
                    key={pf.project_id}
                    to={`/projects/${pf.project_id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 hover:bg-secondary/40"
                  >
                    <div>
                      <p className="font-semibold text-foreground">{pf.project_name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Spent {formatCurrency(pf.spent_total, currency)} /{' '}
                        {formatCurrency(pf.budget_total, currency)}
                      </p>
                    </div>
                    <Badge>{pf.percent_used}% used</Badge>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          {outstandingInvoices.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-primary" />
                  <span>Invoices due &amp; overdue</span>
                </CardTitle>
                <CardDescription>
                  {overdueInvoices.length > 0
                    ? `${overdueInvoices.length} invoice(s) past due date.`
                    : 'Sent invoices awaiting client payment.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {outstandingInvoices.slice(0, 6).map((inv) => (
                  <Link
                    key={inv.id}
                    to={`/projects/${inv.project_id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 hover:bg-secondary/40"
                  >
                    <div>
                      <p className="font-semibold text-foreground">
                        {inv.invoice_number}
                        {inv.projects?.name ? ` · ${inv.projects.name}` : ''}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Due {inv.due_date} · Balance {formatCurrency(inv.balance_due, currency)}
                      </p>
                    </div>
                    <Badge variant={inv.status === 'Overdue' ? 'default' : 'outline'}>
                      {inv.status}
                    </Badge>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {dueDeliveries.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Deliveries due within 2 days</CardTitle>
            <CardDescription>Coordinate site receiving and inspection.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {dueDeliveries.map((d) => (
              <Link
                key={d.id}
                to={d.project_id ? `/projects/${d.project_id}` : '/orders'}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3.5 hover:bg-secondary/40"
              >
                <div>
                  <p className="font-semibold">
                    {d.po_number} · {d.vendor_name ?? 'Vendor'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Expected: {d.expected_delivery_date ?? 'Soon'}
                  </p>
                </div>
                <Badge>{d.status}</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {showCalendar && (
        <Card>
          <CardHeader>
            <CardTitle>Studio Schedule</CardTitle>
            <CardDescription>
              Visits, installs, meetings, and tasks across your studio.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-72 w-full" />}>
              <ScheduleCalendar />
            </Suspense>
          </CardContent>
        </Card>
      )}

      <div className={`grid gap-6 ${openPunchItems.length > 0 ? 'md:grid-cols-2' : ''}`}>
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CheckSquare className="h-5 w-5 text-primary" />
                <span>{isStudioAdmin && studioWide ? 'Open studio tasks' : 'My assigned tasks'}</span>
                <Badge variant="outline">{openTasks.length}</Badge>
              </CardTitle>
              <CardDescription>
                Start tasks, track work, and mark deliverables complete.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setAssignTaskOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>Assign task</span>
              </Button>
              <Link to="/tasks">
                <Button type="button" size="sm" variant="outline">
                  <span>All tasks</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {openTasks.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                No open tasks assigned right now. Assign a task or check the full task board.
              </p>
            ) : (
              openTasks.slice(0, 6).map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        to={t.project_id ? `/projects/${t.project_id}` : `/tasks?task=${t.id}`}
                        onMouseEnter={() => {
                          if (t.project_id) {
                            prefetchProjectDetail(queryClient, t.project_id, profile?.role);
                          }
                        }}
                        className="font-medium text-foreground hover:text-primary hover:underline truncate"
                      >
                        {t.title}
                      </Link>
                      <Badge variant="outline">{t.priority ?? 'Medium'}</Badge>
                      <Badge variant="neutral">{t.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Assignee: {teamMap.get(t.assignee_profile_id ?? '') ?? 'Unassigned'}
                      {t.due_at ? ` · Due ${formatDateTimeToSecond(t.due_at, tz)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {t.status === 'To do' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => updateTaskStatus.mutate({ id: t.id, status: 'Doing' })}
                      >
                        Start
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setCompletingTask(t)}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Complete</span>
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {openPunchItems.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Open punch items</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {openPunchItems.slice(0, 6).map((p) => (
                <Link
                  key={p.id}
                  to={`/projects/${p.project_id}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 hover:bg-secondary/40"
                >
                  <span className="font-medium">{p.title}</span>
                  <Badge>{p.status}</Badge>
                </Link>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {assignTaskOpen && (
        <Suspense fallback={null}>
          <TaskFormModal open={assignTaskOpen} onClose={() => setAssignTaskOpen(false)} />
        </Suspense>
      )}

      {completingTask && (
        <Suspense fallback={null}>
          <CompleteTaskModal task={completingTask} onClose={() => setCompletingTask(null)} />
        </Suspense>
      )}
      {profile && (
        <Suspense fallback={null}>
          <TodayApprovalsInbox currency={settings?.currency ?? DEFAULT_SETTINGS.currency} />
        </Suspense>
      )}

      {profile && (
        <Suspense fallback={null}>
          <TodayGrowthStrip currency={settings?.currency ?? DEFAULT_SETTINGS.currency} />
        </Suspense>
      )}

      {drawerLeadId && (
        <Suspense fallback={null}>
          <LeadQuickDrawer leadId={drawerLeadId} onClose={() => setDrawerLeadId(null)} />
        </Suspense>
      )}
    </div>
  );
}
