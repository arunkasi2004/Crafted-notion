import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, CheckSquare, Clock, Edit3, Play, Plus, Square, Trash2, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StorageImage } from '@/components/ui/storage-image';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import type { RoomRow } from '@/features/visits/schemas';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { compressImageForUpload } from '@/lib/imageCompression';
import { supabase } from '@/lib/supabase';
import {
  useContractors,
  useProjectTasks,
  usePunchItems,
  useTimeEntries,
  useToggleTaskTimer,
  useUpdatePunchStatus,
  useUpdateTaskStatus,
} from './hooks';
import {
  formatSecondsHms,
  PUNCH_STATUSES,
  punchFormSchema,
  TASK_KINDS,
  TASK_STATUSES,
  taskFormSchema,
  type PunchFormInput,
  type PunchStatus,
  type TaskFormInput,
  type TaskStatus,
} from './schemas';

const ScheduleCalendar = lazy(() =>
  import('./ScheduleCalendar').then((m) => ({ default: m.ScheduleCalendar }))
);
const ScheduleGanttView = lazy(() =>
  import('./ScheduleGanttView').then((m) => ({ default: m.ScheduleGanttView }))
);
const ScheduleAnalyticsPanel = lazy(() =>
  import('./ScheduleAnalyticsPanel').then((m) => ({ default: m.ScheduleAnalyticsPanel }))
);

export function ProjectScheduleTab({
  projectId,
  projectName = 'Studio Project',
  rooms,
}: {
  projectId: string;
  projectName?: string;
  rooms: RoomRow[];
}) {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: team = [] } = useTeamProfiles();
  const { data: contractors = [] } = useContractors();
  const { data: tasks = [] } = useProjectTasks(projectId);
  const { data: entries = [] } = useTimeEntries(projectId);
  const { data: punchItems = [] } = usePunchItems(projectId);
  const updateTaskStatus = useUpdateTaskStatus();
  const updatePunchStatus = useUpdatePunchStatus();
  const toggleTaskTimer = useToggleTaskTimer();

  const [viewMode, setViewMode] = useState<'tasks' | 'gantt' | 'analytics'>('tasks');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [punchModalOpen, setPunchModalOpen] = useState(false);
  const [editingPunchId, setEditingPunchId] = useState<string | null>(null);
  const [tick, setTick] = useState(Date.now());

  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  // Live 1s timer tick when any time entry is running
  const runningEntry = entries.find((e) => e.user_id === user?.id && !e.stopped_at);
  useEffect(() => {
    if (!runningEntry) return;
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningEntry]);

  const taskForm = useForm<TaskFormInput>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: { kind: 'task' },
  });

  const punchForm = useForm<PunchFormInput>({
    resolver: zodResolver(punchFormSchema),
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['tasks', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['time_entries', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['punch_items', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['calendar_visits'] });
  };

  const openNewTaskModal = () => {
    setEditingTaskId(null);
    taskForm.reset({
      kind: 'task',
      title: '',
      room_id: '',
      assignee_profile_id: '',
      contractor_id: '',
      due_at: '',
      description: '',
    });
    setTaskModalOpen(true);
  };

  const openEditTaskModal = (t: (typeof tasks)[number]) => {
    setEditingTaskId(t.id);
    taskForm.reset({
      kind: t.kind,
      title: t.title,
      room_id: t.room_id ?? '',
      assignee_profile_id: t.assignee_profile_id ?? '',
      contractor_id: t.contractor_id ?? '',
      due_at: t.due_at ? new Date(t.due_at).toISOString().slice(0, 16) : '',
      description: t.description ?? '',
    });
    setTaskModalOpen(true);
  };

  const onSaveTask = async (values: TaskFormInput) => {
    const payload = {
      room_id: values.room_id || null,
      title: values.title.trim(),
      kind: values.kind,
      assignee_profile_id: values.assignee_profile_id || null,
      contractor_id: values.contractor_id || null,
      due_at: values.due_at ? new Date(values.due_at).toISOString() : null,
      scheduled_start: values.scheduled_start
        ? new Date(values.scheduled_start).toISOString()
        : values.due_at
          ? new Date(values.due_at).toISOString()
          : null,
      scheduled_end: values.scheduled_end ? new Date(values.scheduled_end).toISOString() : null,
      description: values.description?.trim() || null,
    };
    const { error } = editingTaskId
      ? await supabase.from('tasks').update(payload).eq('id', editingTaskId)
      : await supabase.from('tasks').insert({
          project_id: projectId,
          ...payload,
          created_by: user?.id ?? null,
        });
    if (error) {
      toast.error(error.message);
      return;
    }
    taskForm.reset({ kind: 'task' });
    setEditingTaskId(null);
    setTaskModalOpen(false);
    refreshAll();
    toast.success(editingTaskId ? 'Task updated' : 'Task scheduled');
  };

  const archiveTask = async (taskId: string, title: string) => {
    const { error } = await supabase
      .from('tasks')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', taskId);
    if (error) {
      toast.error(error.message);
      return;
    }
    refreshAll();
    toast(`Archived "${title}"`, {
      duration: 10_000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await supabase.from('tasks').update({ archived_at: null }).eq('id', taskId);
          refreshAll();
        },
      },
    });
  };

  const openNewPunchModal = () => {
    setEditingPunchId(null);
    punchForm.reset({
      title: '',
      room_id: '',
      assignee_profile_id: '',
      contractor_id: '',
      description: '',
    });
    setPunchModalOpen(true);
  };

  const openEditPunchModal = (p: (typeof punchItems)[number]) => {
    setEditingPunchId(p.id);
    punchForm.reset({
      title: p.title,
      room_id: p.room_id ?? '',
      assignee_profile_id: p.assignee_profile_id ?? '',
      contractor_id: p.contractor_id ?? '',
      description: p.description ?? '',
    });
    setPunchModalOpen(true);
  };

  const onSavePunch = async (values: PunchFormInput) => {
    const payload = {
      room_id: values.room_id || null,
      title: values.title.trim(),
      assignee_profile_id: values.assignee_profile_id || null,
      contractor_id: values.contractor_id || null,
      description: values.description?.trim() || null,
    };
    const { error } = editingPunchId
      ? await supabase.from('punch_items').update(payload).eq('id', editingPunchId)
      : await supabase.from('punch_items').insert({
          project_id: projectId,
          ...payload,
          created_by: user?.id ?? null,
        });
    if (error) {
      toast.error(error.message);
      return;
    }
    punchForm.reset();
    setEditingPunchId(null);
    setPunchModalOpen(false);
    refreshAll();
    toast.success(editingPunchId ? 'Punch item updated' : 'Punch item added');
  };

  const archivePunch = async (punchId: string, title: string) => {
    const { error } = await supabase
      .from('punch_items')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', punchId);
    if (error) {
      toast.error(error.message);
      return;
    }
    refreshAll();
    toast(`Archived "${title}"`, {
      duration: 10_000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await supabase.from('punch_items').update({ archived_at: null }).eq('id', punchId);
          refreshAll();
        },
      },
    });
  };

  const handleStartTimer = async (taskId: string) => {
    await toggleTaskTimer.mutateAsync({
      taskId,
      projectId,
      runningEntryId: runningEntry?.id,
      action: 'start',
    });
    toast.success('Timer started');
  };

  const handleStopTimer = async (entryId: string) => {
    await toggleTaskTimer.mutateAsync({
      taskId: '',
      projectId,
      runningEntryId: entryId,
      action: 'stop',
    });
    toast.success('Timer stopped & labour logged');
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
      refreshAll();
      toast.success('Punch photo uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Photo upload failed');
    }
  };

  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m.full_name])), [team]);
  const contMap = useMemo(() => new Map(contractors.map((c) => [c.id, c.name])), [contractors]);

  const totalLabourCost = useMemo(
    () => entries.reduce((sum, e) => sum + Number(e.labour_cost ?? 0), 0),
    [entries]
  );

  return (
    <div className="space-y-6">
      <div className="inline-flex flex-wrap rounded-full border border-border bg-card p-1 gap-1">
        <Button
          type="button"
          size="sm"
          variant={viewMode === 'tasks' ? 'default' : 'ghost'}
          onClick={() => setViewMode('tasks')}
        >
          Calendar, Tasks &amp; Punch
        </Button>
        <Button
          type="button"
          size="sm"
          variant={viewMode === 'gantt' ? 'default' : 'ghost'}
          onClick={() => setViewMode('gantt')}
        >
          Gantt &amp; Critical Path
        </Button>
        <Button
          type="button"
          size="sm"
          variant={viewMode === 'analytics' ? 'default' : 'ghost'}
          onClick={() => setViewMode('analytics')}
        >
          Look-Ahead &amp; S-Curve
        </Button>
      </div>

      {viewMode === 'gantt' ? (
        <Suspense fallback={<Skeleton className="h-72 w-full" />}>
          <ScheduleGanttView projectId={projectId} />
        </Suspense>
      ) : viewMode === 'analytics' ? (
        <Suspense fallback={<Skeleton className="h-72 w-full" />}>
          <ScheduleAnalyticsPanel projectId={projectId} projectName={projectName} />
        </Suspense>
      ) : (
        <>
          <Suspense fallback={<Skeleton className="h-72 w-full" />}>
            <ScheduleCalendar projectId={projectId} />
          </Suspense>

      {/* Tasks & Timers */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <CheckSquare className="h-5 w-5 text-primary" />
              <span>Tasks &amp; Time Tracking</span>
            </CardTitle>
            {canSeeMoney ? (
              <CardDescription>
                Logged labour total:{' '}
                <strong className="tabular-nums">{formatCurrency(totalLabourCost, currency)}</strong>
              </CardDescription>
            ) : (
              <CardDescription>Track tasks, assignees, and exact logged duration.</CardDescription>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  `project-tasks-${projectId}`,
                  ['Title', 'Kind', 'Status', 'Assignee', 'Due At (Studio TZ)', 'Updated At'],
                  tasks.map((t) => [
                    t.title,
                    t.kind,
                    t.status,
                    contMap.get(t.contractor_id ?? '') ?? teamMap.get(t.assignee_profile_id ?? '') ?? 'Unassigned',
                    t.due_at ? formatDateTimeToSecond(t.due_at, tz) : '',
                    formatDateTimeToSecond(t.created_at, tz),
                  ])
                )
              }
            >
              Export CSV
            </Button>
            <Button type="button" onClick={openNewTaskModal}>
              <Plus className="h-4 w-4" />
              <span>New task</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {tasks.length === 0 ? (
            <p className="text-base text-muted-foreground">No tasks scheduled yet.</p>
          ) : (
            tasks.map((t) => {
              const taskEntries = entries.filter((e) => e.task_id === t.id);
              const loggedSec = taskEntries.reduce((s, e) => s + Number(e.duration_seconds ?? 0), 0);
              const activeForTask = taskEntries.find((e) => e.user_id === user?.id && !e.stopped_at);
              const runningSec = activeForTask
                ? Math.max(0, Math.floor((tick - new Date(activeForTask.started_at).getTime()) / 1000))
                : 0;

              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">{t.title}</span>
                      <Badge variant="outline">{t.kind}</Badge>
                      <Badge variant="neutral">
                        <Clock className="mr-1 h-3.5 w-3.5" />
                        {formatSecondsHms(loggedSec + runningSec)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Assignee:{' '}
                      {contMap.get(t.contractor_id ?? '') ??
                        teamMap.get(t.assignee_profile_id ?? '') ??
                        'Unassigned'}
                      {t.due_at ? ` · Due: ${formatDateTimeToSecond(t.due_at, tz)}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label={`Status for ${t.title}`}
                      className="w-32"
                      value={t.status}
                      onChange={(e) =>
                        updateTaskStatus.mutate({
                          id: t.id,
                          status: e.target.value as TaskStatus,
                        })
                      }
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </Select>

                    {activeForTask ? (
                      <Button type="button" onClick={() => void handleStopTimer(activeForTask.id)}>
                        <Square className="h-4 w-4" />
                        <span>Stop</span>
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" onClick={() => void handleStartTimer(t.id)}>
                        <Play className="h-4 w-4" />
                        <span>Start timer</span>
                      </Button>
                    )}

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${t.title}`}
                      onClick={() => openEditTaskModal(t)}
                    >
                      <Edit3 className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Archive ${t.title}`}
                      className="text-muted-foreground hover:text-primary"
                      onClick={() => void archiveTask(t.id, t.title)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Punch List */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-primary" />
              <span>Site Punch List</span>
            </CardTitle>
            <CardDescription>
              Track snag items with photos from Open to Fixed to Verified.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                downloadCsvFile(
                  `project-punch-list-${projectId}`,
                  ['Title', 'Status', 'Assignee', 'Description', 'Created At'],
                  punchItems.map((p) => [
                    p.title,
                    p.status,
                    contMap.get(p.contractor_id ?? '') ?? teamMap.get(p.assignee_profile_id ?? '') ?? 'Unassigned',
                    p.description ?? '',
                    formatDateTimeToSecond(p.created_at, tz),
                  ])
                )
              }
            >
              Export CSV
            </Button>
            <Button type="button" onClick={openNewPunchModal}>
              <Plus className="h-4 w-4" />
              <span>Add punch item</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {punchItems.length === 0 ? (
            <p className="text-base text-muted-foreground">No punch items recorded.</p>
          ) : (
            punchItems.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
              >
                <div className="flex items-start gap-3">
                  {p.photo_path && (
                    <StorageImage
                      path={p.photo_path}
                      alt={p.title}
                      width={128}
                      height={128}
                      thumbWidth={200}
                      className="h-16 w-16 rounded-md border border-border shrink-0"
                    />
                  )}
                  <div>
                    <p className="font-semibold text-foreground">{p.title}</p>
                    <p className="text-sm text-muted-foreground">
                      Assigned:{' '}
                      {contMap.get(p.contractor_id ?? '') ??
                        teamMap.get(p.assignee_profile_id ?? '') ??
                        'Unassigned'}
                    </p>
                    {p.description && (
                      <p className="text-sm text-muted-foreground">{p.description}</p>
                    )}
                  </div>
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

                  <Select
                    aria-label={`Punch status for ${p.title}`}
                    className="w-36"
                    value={p.status}
                    onChange={(e) =>
                      updatePunchStatus.mutate({
                        id: p.id,
                        status: e.target.value as PunchStatus,
                      })
                    }
                  >
                    {PUNCH_STATUSES.map((s) => (
                      <option
                        key={s}
                        value={s}
                      >
                        {s}
                      </option>
                    ))}
                  </Select>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${p.title}`}
                    onClick={() => openEditPunchModal(p)}
                  >
                    <Edit3 className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Archive ${p.title}`}
                    className="text-muted-foreground hover:text-primary"
                    onClick={() => void archivePunch(p.id, p.title)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Task Modal */}
      <Modal
        open={taskModalOpen}
        onClose={() => {
          setEditingTaskId(null);
          setTaskModalOpen(false);
        }}
        title={editingTaskId ? 'Edit task' : 'Schedule task'}
      >
        <form onSubmit={taskForm.handleSubmit(onSaveTask)} className="space-y-4">
          <div>
            <Label htmlFor="tk-title">Title *</Label>
            <Input id="tk-title" placeholder="Install master wardrobe" {...taskForm.register('title')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="tk-kind">Kind</Label>
              <Select id="tk-kind" {...taskForm.register('kind')}>
                {TASK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="tk-room">Room (optional)</Label>
              <Select id="tk-room" {...taskForm.register('room_id')}>
                <option value="">Whole project</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="tk-staff">Studio assignee</Label>
              <Select id="tk-staff" {...taskForm.register('assignee_profile_id')}>
                <option value="">None</option>
                {team
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.role})
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="tk-cont">Contractor / Trade</Label>
              <Select id="tk-cont" {...taskForm.register('contractor_id')}>
                <option value="">None</option>
                {contractors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.trade})
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="tk-due">Due / scheduled date</Label>
            <Input id="tk-due" type="datetime-local" {...taskForm.register('due_at')} />
          </div>
          <div>
            <Label htmlFor="tk-desc">Description</Label>
            <Textarea id="tk-desc" {...taskForm.register('description')} />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditingTaskId(null);
                setTaskModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit">{editingTaskId ? 'Save changes' : 'Create task'}</Button>
          </div>
        </form>
      </Modal>

      {/* Punch Modal */}
      <Modal
        open={punchModalOpen}
        onClose={() => {
          setEditingPunchId(null);
          setPunchModalOpen(false);
        }}
        title={editingPunchId ? 'Edit punch item' : 'New punch item'}
      >
        <form onSubmit={punchForm.handleSubmit(onSavePunch)} className="space-y-4">
          <div>
            <Label htmlFor="pn-title">Issue *</Label>
            <Input id="pn-title" placeholder="Touch-up paint near skirting" {...punchForm.register('title')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pn-room">Room</Label>
              <Select id="pn-room" {...punchForm.register('room_id')}>
                <option value="">General</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="pn-cont">Contractor</Label>
              <Select id="pn-cont" {...punchForm.register('contractor_id')}>
                <option value="">None</option>
                {contractors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.trade})
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="pn-staff">Or studio assignee</Label>
            <Select id="pn-staff" {...punchForm.register('assignee_profile_id')}>
              <option value="">None</option>
              {team
                .filter((m) => m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="pn-desc">Notes</Label>
            <Textarea id="pn-desc" {...punchForm.register('description')} />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditingPunchId(null);
                setPunchModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit">{editingPunchId ? 'Save changes' : 'Add punch item'}</Button>
          </div>
        </form>
      </Modal>
        </>
      )}
    </div>
  );
}
