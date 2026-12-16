import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Camera, CheckSquare, Play, Square, Truck, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import {
  useContractorProjects,
  useProjectTasks,
  usePunchItems,
  useTimeEntries,
} from '@/features/schedule/hooks';
import { TASK_STATUSES, type TaskStatus } from '@/features/schedule/schemas';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { formatDateTimeToSecond } from '@/lib/format';
import { compressImageForUpload } from '@/lib/imageCompression';
import { supabase } from '@/lib/supabase';

export function ContractorTodayView() {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [damageDrafts, setDamageDrafts] = useState<Record<string, string>>({});

  const { data: assignedProjects = [] } = useContractorProjects();
  const { data: tasks = [] } = useProjectTasks();
  const { data: punchItems = [] } = usePunchItems();
  const { data: entries = [] } = useTimeEntries();

  const { data: deliveries = [] } = useQuery({
    queryKey: ['site_engineer_deliveries', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('deliveries')
        .select('id, expected_date, actual_date, damage_notes')
        .is('archived_at', null)
        .order('expected_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        expected_date: string | null;
        actual_date: string | null;
        damage_notes: string | null;
      }>;
    },
    enabled: Boolean(user?.id),
  });

  const { data: visits = [] } = useQuery({
    queryKey: ['contractor_visits', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('site_visits')
        .select('id, project_id, address, scheduled_at, status')
        .is('archived_at', null)
        .order('scheduled_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        project_id: string | null;
        address: string | null;
        scheduled_at: string;
        status: string;
      }>;
    },
    enabled: Boolean(user?.id),
  });

  const projectMap = useMemo(
    () => new Map(assignedProjects.map((p) => [p.id, p])),
    [assignedProjects]
  );

  const runningEntry = entries.find((e) => e.user_id === user?.id && !e.stopped_at);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['punch_items'] });
    void queryClient.invalidateQueries({ queryKey: ['time_entries'] });
    void queryClient.invalidateQueries({ queryKey: ['contractor_visits'] });
    void queryClient.invalidateQueries({ queryKey: ['site_engineer_deliveries'] });
  };

  const handleDeliveryPhoto = async (deliveryId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageForUpload(file);
      const path = `delivery/${deliveryId}/${Date.now()}.webp`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp' });
      if (upErr) throw upErr;

      await supabase.from('attachments').insert({
        entity_type: 'delivery',
        entity_id: deliveryId,
        storage_path: path,
        kind: 'photo',
        caption: file.name,
        file_size_bytes: compressed.sizeBytes,
        created_by: user?.id ?? null,
      });
      toast.success('Delivery photo uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const toggleTimer = async (taskId: string, projectId: string) => {
    if (!user?.id) return;
    setBusyId(taskId);
    try {
      if (runningEntry && runningEntry.task_id === taskId) {
        await supabase
          .from('time_entries')
          .update({ stopped_at: new Date().toISOString() })
          .eq('id', runningEntry.id);
        toast.success('Timer stopped');
      } else {
        if (runningEntry) {
          await supabase
            .from('time_entries')
            .update({ stopped_at: new Date().toISOString() })
            .eq('id', runningEntry.id);
        }
        await supabase.from('time_entries').insert({
          task_id: taskId,
          project_id: projectId,
          user_id: user.id,
          started_at: new Date().toISOString(),
          created_by: user.id,
        });
        toast.success('Timer started');
      }
      refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handlePunchPhoto = async (punchId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageForUpload(file);
      const path = `punch_item/${punchId}/${Date.now()}.webp`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp' });
      if (upErr) throw upErr;

      await supabase.from('punch_items').update({ photo_path: path }).eq('id', punchId);
      refresh();
      toast.success('Photo uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Site Engineer Workspace</h1>
        <p className="text-base text-muted-foreground">
          Signed in as {profile?.full_name ?? 'Site Engineer'} — assigned projects, visits, deliveries, tasks, and punch items (no pricing/budgets).
        </p>
      </div>

      {/* Assigned Deliveries to Receive */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-primary" />
            <span>Deliveries on Assigned Sites</span>
          </CardTitle>
          <CardDescription>
            Mark deliveries received, log damage notes, and attach site photos.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {deliveries.length === 0 ? (
            <p className="text-base text-muted-foreground">No deliveries scheduled on assigned projects.</p>
          ) : (
            deliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
              >
                <div className="space-y-1 flex-1 min-w-[220px]">
                  <p className="text-sm text-muted-foreground">
                    Expected: {d.expected_date ?? 'TBD'} ·{' '}
                    {d.actual_date ? `Received: ${d.actual_date}` : 'Pending arrival'}
                  </p>
                  <Input
                    aria-label={`Damage notes for delivery ${d.id}`}
                    placeholder="Damage or shortage notes..."
                    value={damageDrafts[d.id] ?? d.damage_notes ?? ''}
                    onChange={(e) =>
                      setDamageDrafts((prev) => ({ ...prev, [d.id]: e.target.value }))
                    }
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-border px-4 text-sm font-medium hover:bg-secondary">
                    <Camera className="h-4 w-4" />
                    <span>Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={(e) => void handleDeliveryPhoto(d.id, e.target.files?.[0])}
                    />
                  </label>
                  <Button
                    type="button"
                    variant={d.actual_date ? 'outline' : 'default'}
                    onClick={async () => {
                      await supabase
                        .from('deliveries')
                        .update({
                          actual_date: d.actual_date ?? new Date().toISOString().slice(0, 10),
                          received_by: user?.id ?? null,
                          damage_notes: damageDrafts[d.id] ?? d.damage_notes ?? null,
                        })
                        .eq('id', d.id);
                      refresh();
                      toast.success('Delivery updated');
                    }}
                  >
                    {d.actual_date ? 'Save notes' : 'Mark received'}
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Assigned Tasks */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckSquare className="h-5 w-5 text-primary" />
            <span>Assigned Tasks</span>
          </CardTitle>
          <CardDescription>Update status or run a timer while on site.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {tasks.length === 0 ? (
            <p className="text-base text-muted-foreground">No tasks assigned to you right now.</p>
          ) : (
            tasks.map((t) => {
              const proj = projectMap.get(t.project_id);
              const isRunning = runningEntry?.task_id === t.id;
              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
                >
                  <div>
                    <p className="font-semibold text-foreground">{t.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {proj?.name ?? 'Project'}
                      {proj?.site_address ? ` · ${proj.site_address}` : ''}
                      {t.due_at ? ` · Due: ${formatDateTimeToSecond(t.due_at, tz)}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label={`Status for ${t.title}`}
                      className="w-32"
                      value={t.status}
                      onChange={async (e) => {
                        await supabase
                          .from('tasks')
                          .update({ status: e.target.value as TaskStatus })
                          .eq('id', t.id);
                        refresh();
                      }}
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      variant={isRunning ? 'default' : 'outline'}
                      disabled={busyId === t.id}
                      onClick={() => void toggleTimer(t.id, t.project_id)}
                    >
                      {isRunning ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      <span>{isRunning ? 'Stop' : 'Start'}</span>
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Assigned Site Visits */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-primary" />
            <span>Assigned Site Visits</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {visits.length === 0 ? (
            <p className="text-base text-muted-foreground">No site visits assigned to you.</p>
          ) : (
            visits.map((v) => (
              <Link
                key={v.id}
                to={`/visits/${v.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-4 hover:bg-secondary/40"
              >
                <div>
                  <p className="font-semibold">{v.address || 'Site Visit'}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTimeToSecond(v.scheduled_at, tz)}
                  </p>
                </div>
                <Badge>{v.status}</Badge>
              </Link>
            ))
          )}
        </CardContent>
      </Card>

      {/* Assigned Punch Items */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-primary" />
            <span>Assigned Punch Items</span>
          </CardTitle>
          <CardDescription>Mark items Fixed and attach a completion photo.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {punchItems.length === 0 ? (
            <p className="text-base text-muted-foreground">No punch items assigned to you.</p>
          ) : (
            punchItems.map((p) => {
              const proj = projectMap.get(p.project_id);
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{p.title}</span>
                      <Badge>{p.status}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {proj?.name ?? 'Project'}
                      {p.description ? ` · ${p.description}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-md border border-input px-3 text-sm font-medium hover:bg-secondary">
                      <Camera className="h-4 w-4" />
                      <span>Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="sr-only"
                        onChange={(e) => void handlePunchPhoto(p.id, e.target.files?.[0])}
                      />
                    </label>
                    {p.status === 'Open' && (
                      <Button
                        type="button"
                        onClick={async () => {
                          await supabase
                            .from('punch_items')
                            .update({ status: 'Fixed' })
                            .eq('id', p.id);
                          refresh();
                          toast.success('Marked Fixed');
                        }}
                      >
                        Mark Fixed
                      </Button>
                    )}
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
