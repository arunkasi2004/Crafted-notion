import { useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, Database, Download, History } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { VirtualList } from '@/components/ui/virtual-list';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from './hooks';
import { downloadCsvFile } from '@/lib/csv';
import { isSupabaseConfigured } from '@/lib/env';
import { formatDateTimeToSecond } from '@/lib/format';
import { formatMegabytes } from '@/lib/reports';
import { supabase } from '@/lib/supabase';

const NOTIFICATION_EVENTS = [
  { key: 'lead_assigned', label: 'New lead assigned' },
  { key: 'follow_up_due', label: 'Follow-up due or overdue' },
  { key: 'proposal_decision', label: 'Proposal accepted or declined' },
  { key: 'change_order_decision', label: 'Change order approved or rejected' },
  { key: 'board_approval', label: 'Board approval or change request' },
  { key: 'delivery_alert', label: 'Delivery due in 2 days or arrived' },
  { key: 'invoice_overdue', label: 'Invoice overdue' },
  { key: 'budget_over_90', label: 'Project budget over 90%' },
  { key: 'snag_assigned', label: 'Snag assigned or overdue' },
  { key: 'task_assigned', label: 'Task assigned to me' },
  { key: 'task_completed', label: 'Assigned task completed' },
  { key: 'rfi_due', label: 'RFI due or answered' },
  { key: 'activity_slipping', label: 'Schedule activity slipping' },
  { key: 'vendor_bill_due', label: 'Vendor bill due or awaiting approval' },
  { key: 'collection_promise_due', label: 'Collection promise due' },
  { key: 'period_close_reminder', label: 'Accounting period close reminder' },
  { key: 'order_by_due', label: 'Purchase order lead-time order-by due' },
  { key: 'rfq_bid_received', label: 'Vendor RFQ quote submitted' },
  { key: 'handover_survey', label: 'Client handover CSAT survey submitted' },
] as const;

interface StudioMeters {
  db_bytes: number;
  db_limit_bytes: number;
  db_percent: number;
  storage_bytes: number;
  storage_limit_bytes: number;
  storage_percent: number;
  warning_80_percent: boolean;
}

export function StudioOpsSection() {
  const { user, profile } = useAuth();
  const isOwner = profile?.role === 'owner';
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const [exportingTable, setExportingTable] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const { data: prefs = [] } = useQuery({
    queryKey: ['notification_prefs', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notification_prefs')
        .select('*')
        .eq('user_id', user!.id)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        event_type: string;
        in_app: boolean;
        email: boolean;
      }>;
    },
    enabled: Boolean(user?.id && isSupabaseConfigured),
  });

  const upsertPref = useMutation({
    mutationFn: async ({
      eventType,
      channel,
      value,
    }: {
      eventType: string;
      channel: 'in_app' | 'email';
      value: boolean;
    }) => {
      const existing = prefs.find((p) => p.event_type === eventType);
      const nextInApp = channel === 'in_app' ? value : existing?.in_app ?? true;
      const nextEmail = channel === 'email' ? value : existing?.email ?? true;

      const { error } = await supabase.from('notification_prefs').upsert(
        {
          user_id: user!.id,
          event_type: eventType,
          in_app: nextInApp,
          email: nextEmail,
          created_by: user!.id,
        },
        { onConflict: 'user_id,event_type' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notification_prefs', user?.id] });
      toast.success('Notification preference saved');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const { data: meters } = useQuery({
    queryKey: ['studio_meters'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_studio_storage_and_db_metrics');
      if (error) throw error;
      return data as StudioMeters;
    },
    enabled: Boolean(isOwner && isSupabaseConfigured),
  });

  const {
    data: auditPages,
    hasNextPage: auditHasNextPage,
    isFetchingNextPage: auditFetchingNext,
    fetchNextPage: fetchNextAuditPage,
  } = useInfiniteQuery({
    queryKey: ['audit_log', 'paged'],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const pageSize = 50;
      const from = pageParam * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await supabase
        .from('audit_log')
        .select('id, table_name, action, field_name, old_value, new_value, created_at')
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        table_name: string;
        action: string;
        field_name: string | null;
        old_value: string | null;
        new_value: string | null;
        created_at: string;
      }>;
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === 50 ? allPages.length : undefined,
    enabled: Boolean(isOwner && isSupabaseConfigured),
  });
  const auditRows = useMemo(() => auditPages?.pages.flat() ?? [], [auditPages]);

  const exportTableCsv = async (table: string) => {
    setExportingTable(table);
    try {
      const { data, error } = await supabase.from(table).select('*').limit(1000);
      if (error) throw error;
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      if (rows.length === 0) {
        toast.info(`No rows to export in ${table}`);
        return;
      }
      const headers = Object.keys(rows[0]);
      downloadCsvFile(
        `crafted-notion-${table}-${new Date().toISOString().slice(0, 10)}`,
        headers,
        rows.map((r) =>
          headers.map((h) => {
            const v = r[h];
            return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
          })
        )
      );
      toast.success(`Exported ${rows.length} ${table} rows`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExportingTable(null);
    }
  };

  const exportStudioPdf = async () => {
    setExportingPdf(true);
    try {
      const [leadsCnt, clientsCnt, projectsCnt, propsCnt, invCnt, poCnt, recentProjRes] =
        await Promise.all([
          supabase.from('leads').select('*', { count: 'exact', head: true }).is('archived_at', null),
          supabase.from('clients').select('*', { count: 'exact', head: true }).is('archived_at', null),
          supabase.from('projects').select('*', { count: 'exact', head: true }).is('archived_at', null),
          supabase.from('proposals').select('*', { count: 'exact', head: true }).is('archived_at', null),
          supabase.from('invoices').select('*', { count: 'exact', head: true }).is('archived_at', null),
          supabase.from('purchase_orders').select('*', { count: 'exact', head: true }).is('archived_at', null),
          supabase
            .from('projects')
            .select('name, stage, budget')
            .is('archived_at', null)
            .order('updated_at', { ascending: false })
            .limit(25),
        ]);
      const { downloadStudioSummaryPdf } = await import('./StudioBackupPdf');
      await downloadStudioSummaryPdf({
        companyName: settings?.company_name ?? DEFAULT_SETTINGS.company_name,
        timezone: tz,
        currency: settings?.currency ?? DEFAULT_SETTINGS.currency,
        exportedAtIso: new Date().toISOString(),
        counts: {
          leads: leadsCnt.count ?? 0,
          clients: clientsCnt.count ?? 0,
          projects: projectsCnt.count ?? 0,
          proposals: propsCnt.count ?? 0,
          invoices: invCnt.count ?? 0,
          purchaseOrders: poCnt.count ?? 0,
        },
        recentProjects: (recentProjRes.data ?? []) as Array<{
          name: string;
          stage: string;
          budget: number;
        }>,
      });
      toast.success('Studio summary PDF downloaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Notification Preferences */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" />
            <span>Notification Preferences</span>
          </CardTitle>
          <CardDescription>
            Choose which alerts appear in-app and in your daily email digest.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-border rounded-lg border border-border">
            {NOTIFICATION_EVENTS.map((ev) => {
              const pref = prefs.find((p) => p.event_type === ev.key);
              const inApp = pref ? pref.in_app : true;
              const email = pref ? pref.email : true;
              return (
                <div
                  key={ev.key}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="text-base font-medium text-foreground">{ev.label}</span>
                  <div className="flex items-center gap-5">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={inApp}
                        onChange={(e) =>
                          void upsertPref.mutateAsync({
                            eventType: ev.key,
                            channel: 'in_app',
                            value: e.target.checked,
                          })
                        }
                      />
                      <span>In-app</span>
                    </label>
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={email}
                        onChange={(e) =>
                          void upsertPref.mutateAsync({
                            eventType: ev.key,
                            channel: 'email',
                            value: e.target.checked,
                          })
                        }
                      />
                      <span>Email digest</span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Owner-Only Free-Tier Database & Storage Meters + One-Click Export */}
      {isOwner && (
        <>
          <Card className={meters?.warning_80_percent ? 'border-primary/60' : undefined}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-5 w-5 text-primary" />
                <span>Free-Tier Meters &amp; Full Data Export</span>
              </CardTitle>
              <CardDescription>
                Postgres limit 500 MB and compressed WebP storage limit 1 GB. Warns at 80%.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {meters?.warning_80_percent && (
                <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-accent p-3 text-sm font-medium text-accent-foreground">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  <span>Usage has reached 80% of free-tier capacity. Consider exporting or upgrading.</span>
                </div>
              )}

              {meters && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2 rounded-lg border border-border p-4">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">Postgres Database</span>
                      <span className="tabular-nums font-semibold">
                        {formatMegabytes(meters.db_bytes)} / 500 MB ({meters.db_percent}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full bg-primary transition-all duration-300"
                        style={{ width: `${Math.min(100, meters.db_percent)}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-border p-4">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">File Storage (studio-files)</span>
                      <span className="tabular-nums font-semibold">
                        {formatMegabytes(meters.storage_bytes)} / 1024 MB ({meters.storage_percent}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full bg-primary transition-all duration-300"
                        style={{ width: `${Math.min(100, meters.storage_percent)}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-muted-foreground">
                    One-Click CSV &amp; PDF Backup Export
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    disabled={exportingPdf}
                    onClick={() => void exportStudioPdf()}
                  >
                    <Download className="h-4 w-4" />
                    <span>{exportingPdf ? 'Building PDF…' : 'Export Studio Summary PDF'}</span>
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      'leads',
                      'clients',
                      'projects',
                      'project_stage_history',
                      'site_visits',
                      'rooms',
                      'attendance',
                      'proposals',
                      'proposal_items',
                      'boards',
                      'selections',
                      'vendors',
                      'products',
                      'purchase_orders',
                      'po_lines',
                      'deliveries',
                      'contractors',
                      'tasks',
                      'time_entries',
                      'punch_items',
                      'change_orders',
                      'invoices',
                      'payments',
                      'boqs',
                      'boq_items',
                      'running_bills',
                      'tenders',
                      'vendor_bills',
                      'vouchers',
                      'employees',
                      'leave_requests',
                      'expense_claims',
                      'payroll_runs',
                      'reviews',
                      'candidates',
                      'enquiry_forms',
                      'audit_log',
                    ] as const
                  ).map((tbl) => (
                    <Button
                      key={tbl}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={exportingTable === tbl}
                      onClick={() => void exportTableCsv(tbl)}
                    >
                      <Download className="h-4 w-4" />
                      <span>Export {tbl}</span>
                    </Button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Owner-Only Immutable Audit Trail */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="h-5 w-5 text-primary" />
                <span>Audit Trail ({auditRows.length} loaded)</span>
              </CardTitle>
              <CardDescription>
                Trigger-recorded changes across studio records. Entries cannot be modified or deleted.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {auditRows.length === 0 ? (
                <p className="text-base text-muted-foreground">No audit entries recorded yet.</p>
              ) : (
                <VirtualList
                  items={auditRows}
                  estimateSize={66}
                  virtualizeThreshold={25}
                  maxHeightClassName="h-96"
                  getItemKey={(row) => row.id}
                  hasNextPage={auditHasNextPage}
                  isFetchingNextPage={auditFetchingNext}
                  onLoadMore={() => void fetchNextAuditPage()}
                  renderItem={(row) => (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-2.5 text-sm">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="neutral">{row.action}</Badge>
                          <span className="font-semibold">
                            {row.table_name}
                            {row.field_name ? `.${row.field_name}` : ''}
                          </span>
                        </div>
                        {(row.old_value || row.new_value) && (
                          <p className="text-xs text-muted-foreground">
                            {row.old_value ?? '∅'} &rarr; {row.new_value ?? '∅'}
                          </p>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTimeToSecond(row.created_at, tz)}
                      </span>
                    </div>
                  )}
                />
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
