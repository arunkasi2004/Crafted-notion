import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckSquare,
  Download,
  Kanban,
  List,
  Plus,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { useRbac } from '@/features/rbac/rbacContextDef';
import {
  useContractors,
  useProjectTasks,
  useTimeEntries,
  useToggleTaskTimer,
  useUpdateTaskChecklist,
  useUpdateTaskStatus,
} from '@/features/schedule/hooks';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
} from '@/features/schedule/schemas';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatDateTimeToSecond } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { CompleteTaskModal } from './CompleteTaskModal';
import { TaskCard } from './TaskCard';
import { TaskFormModal } from './TaskFormModal';

type ScopeTab = 'my' | 'assigned_by_me' | 'all';
type StatusFilter = 'open' | 'all' | 'overdue' | TaskStatus;

export function TasksPage() {
  const { user, profile } = useAuth();
  const { can } = useRbac();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const highlightedTaskId = searchParams.get('task');

  const isStudioManager =
    profile?.role === 'owner' ||
    profile?.role === 'manager' ||
    can('schedule', 'edit');

  const [scope, setScope] = useState<ScopeTab>('my');
  const [viewMode, setViewMode] = useState<'list' | 'board'>('list');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [projectFilter, setProjectFilter] = useState<'all' | 'general' | string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | string>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRow | null>(null);
  const [completingTask, setCompletingTask] = useState<TaskRow | null>(null);
  const [tick, setTick] = useState(Date.now());

  const { data: settings } = useSettings();
  const { data: tasks = [], isLoading } = useProjectTasks();
  const { data: entries = [] } = useTimeEntries();
  const { data: projects = [] } = useProjects('');
  const { data: team = [] } = useTeamProfiles();
  const { data: contractors = [] } = useContractors();
  const updateTaskStatus = useUpdateTaskStatus();
  const updateChecklist = useUpdateTaskChecklist();
  const toggleTimer = useToggleTaskTimer();

  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m.full_name])), [team]);
  const contMap = useMemo(() => new Map(contractors.map((c) => [c.id, c.name])), [contractors]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const runningEntry = entries.find((e) => e.user_id === user?.id && !e.stopped_at);
  useEffect(() => {
    if (!runningEntry) return;
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningEntry]);

  useEffect(() => {
    if (highlightedTaskId && tasks.some((t) => t.id === highlightedTaskId)) {
      setStatusFilter('all');
      const target = tasks.find((t) => t.id === highlightedTaskId);
      if (target && target.assignee_profile_id !== user?.id && isStudioManager) {
        setScope('all');
      }
    }
  }, [highlightedTaskId, tasks, user?.id, isStudioManager]);

  const scopedTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (scope === 'my') {
        return t.assignee_profile_id === user?.id;
      }
      if (scope === 'assigned_by_me') {
        return t.assigned_by === user?.id || t.created_by === user?.id;
      }
      return true;
    });
  }, [tasks, scope, user?.id]);

  const summary = useMemo(() => {
    const now = tick;
    return {
      todo: scopedTasks.filter((t) => t.status === 'To do').length,
      doing: scopedTasks.filter((t) => t.status === 'Doing').length,
      overdue: scopedTasks.filter(
        (t) => t.status !== 'Done' && t.due_at && new Date(t.due_at).getTime() < now
      ).length,
      done: scopedTasks.filter((t) => t.status === 'Done').length,
    };
  }, [scopedTasks, tick]);

  const filteredTasks = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return scopedTasks.filter((t) => {
      if (statusFilter === 'open' && t.status === 'Done') return false;
      if (
        statusFilter === 'overdue' &&
        !(t.status !== 'Done' && t.due_at && new Date(t.due_at).getTime() < tick)
      ) {
        return false;
      }
      if (
        statusFilter !== 'open' &&
        statusFilter !== 'all' &&
        statusFilter !== 'overdue' &&
        t.status !== statusFilter
      ) {
        return false;
      }
      if (priorityFilter !== 'all' && (t.priority ?? 'Medium') !== priorityFilter) return false;
      if (projectFilter === 'general' && t.project_id !== null) return false;
      if (
        projectFilter !== 'all' &&
        projectFilter !== 'general' &&
        t.project_id !== projectFilter
      ) {
        return false;
      }
      if (assigneeFilter !== 'all' && t.assignee_profile_id !== assigneeFilter) return false;

      if (!q) return true;
      const projName = t.project_id ? projectMap.get(t.project_id) ?? '' : 'General Studio Task';
      const assignee =
        contMap.get(t.contractor_id ?? '') ?? teamMap.get(t.assignee_profile_id ?? '') ?? '';
      return (
        t.title.toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q) ||
        projName.toLowerCase().includes(q) ||
        assignee.toLowerCase().includes(q)
      );
    });
  }, [
    scopedTasks,
    statusFilter,
    priorityFilter,
    projectFilter,
    assigneeFilter,
    debouncedSearch,
    tick,
    projectMap,
    contMap,
    teamMap,
  ]);

  const refreshTasks = () => {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['time_entries'] });
    void queryClient.invalidateQueries({ queryKey: ['calendar_visits'] });
  };

  const canManageTask = (task: TaskRow) =>
    Boolean(
      isStudioManager ||
        task.created_by === user?.id ||
        task.assigned_by === user?.id
    );

  const archiveTask = async (task: TaskRow) => {
    const { error } = await supabase
      .from('tasks')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', task.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    refreshTasks();
    toast(`Archived "${task.title}"`, {
      duration: 10_000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await supabase.from('tasks').update({ archived_at: null }).eq('id', task.id);
          refreshTasks();
        },
      },
    });
  };

  const toggleChecklistItem = (task: TaskRow, itemId: string) => {
    const next = (task.checklist ?? []).map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item
    );
    updateChecklist.mutate({ id: task.id, checklist: next });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Employee Tasks</h1>
          <p className="text-base text-muted-foreground">
            Assign tasks to team members, track checklists and time, and complete deliverables.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              downloadCsvFile(
                `crafted-notion-tasks-${new Date().toISOString().slice(0, 10)}`,
                [
                  'Title',
                  'Priority',
                  'Status',
                  'Kind',
                  'Project',
                  'Assignee',
                  'Assigned By',
                  'Due At',
                  'Completed At',
                  'Completion Notes',
                ],
                filteredTasks.map((t) => [
                  t.title,
                  t.priority ?? 'Medium',
                  t.status,
                  t.kind,
                  t.project_id ? projectMap.get(t.project_id) ?? 'Project' : 'General Studio Task',
                  contMap.get(t.contractor_id ?? '') ??
                    teamMap.get(t.assignee_profile_id ?? '') ??
                    'Unassigned',
                  teamMap.get(t.assigned_by ?? t.created_by ?? '') ?? '',
                  t.due_at ? formatDateTimeToSecond(t.due_at, tz) : '',
                  t.completed_at ? formatDateTimeToSecond(t.completed_at, tz) : '',
                  t.completion_notes ?? '',
                ])
              )
            }
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setEditingTask(null);
              setTaskModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            <span>Assign task</span>
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>To do</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.todo}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>In progress</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.doing}</CardTitle>
          </CardHeader>
        </Card>
        <Card className={summary.overdue > 0 ? 'border-primary/60' : undefined}>
          <CardHeader className="pb-2">
            <CardDescription>Overdue</CardDescription>
            <CardTitle
              className={`text-2xl tabular-nums ${summary.overdue > 0 ? 'text-primary' : ''}`}
            >
              {summary.overdue}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Completed</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.done}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Scope & View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-full border border-border bg-card p-1 gap-1">
          <Button
            type="button"
            size="sm"
            variant={scope === 'my' ? 'default' : 'ghost'}
            onClick={() => setScope('my')}
          >
            My Tasks
          </Button>
          <Button
            type="button"
            size="sm"
            variant={scope === 'assigned_by_me' ? 'default' : 'ghost'}
            onClick={() => setScope('assigned_by_me')}
          >
            Assigned by Me
          </Button>
          {isStudioManager && (
            <Button
              type="button"
              size="sm"
              variant={scope === 'all' ? 'default' : 'ghost'}
              onClick={() => setScope('all')}
            >
              All Studio Tasks
            </Button>
          )}
        </div>

        <div className="inline-flex rounded-full border border-border bg-card p-1 gap-1">
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'list' ? 'default' : 'ghost'}
            onClick={() => setViewMode('list')}
          >
            <List className="h-4 w-4" />
            <span>List</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'board' ? 'default' : 'ghost'}
            onClick={() => setViewMode('board')}
          >
            <Kanban className="h-4 w-4" />
            <span>Board</span>
          </Button>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-3">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, projects, people..."
              className="pl-10"
            />
          </div>

          <Select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | TaskPriority)}
          >
            <option value="all">All priorities</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          >
            <option value="all">All projects &amp; general</option>
            <option value="general">General studio tasks only</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>

          {scope !== 'my' && (
            <Select
              aria-label="Filter by assignee"
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
            >
              <option value="all">All assignees</option>
              {team
                .filter((m) => m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
            </Select>
          )}
        </div>

        <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {(
            [
              { id: 'open', label: 'Open' },
              { id: 'To do', label: 'To do' },
              { id: 'Doing', label: 'Doing' },
              { id: 'overdue', label: 'Overdue' },
              { id: 'Done', label: 'Done' },
              { id: 'all', label: 'All' },
            ] as const
          ).map((chip) => (
            <Button
              key={chip.id}
              type="button"
              size="sm"
              className="shrink-0"
              variant={statusFilter === chip.id ? 'default' : 'outline'}
              onClick={() => setStatusFilter(chip.id)}
            >
              {chip.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
            <CheckSquare className="h-10 w-10 text-muted-foreground" />
            <p className="text-base text-muted-foreground">
              No tasks match your current filters.
            </p>
            <Button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setTaskModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Assign task</span>
            </Button>
          </CardContent>
        </Card>
      ) : viewMode === 'list' ? (
        <div className="space-y-3">
          {filteredTasks.map((t) => {
            const taskEntries = entries.filter((e) => e.task_id === t.id);
            const activeForTask = taskEntries.find((e) => e.user_id === user?.id && !e.stopped_at);
            const assigneeName =
              contMap.get(t.contractor_id ?? '') ??
              teamMap.get(t.assignee_profile_id ?? '') ??
              'Unassigned';
            const assignerName = teamMap.get(t.assigned_by ?? t.created_by ?? '') ?? null;

            return (
              <div
                key={t.id}
                className={
                  highlightedTaskId === t.id ? 'rounded-xl ring-2 ring-primary' : undefined
                }
              >
                <TaskCard
                  task={t}
                  projectName={t.project_id ? projectMap.get(t.project_id) ?? 'Project' : null}
                  assigneeName={assigneeName}
                  assignerName={assignerName}
                  tz={tz}
                  taskEntries={taskEntries}
                  activeTimerEntry={activeForTask}
                  tickMs={tick}
                  canManage={canManageTask(t)}
                  onStatusChange={(status) =>
                    updateTaskStatus.mutate({ id: t.id, status })
                  }
                  onOpenCompleteModal={() => setCompletingTask(t)}
                  onToggleChecklistItem={(itemId) => toggleChecklistItem(t, itemId)}
                  onStartTimer={() =>
                    void toggleTimer
                      .mutateAsync({
                        taskId: t.id,
                        projectId: t.project_id,
                        runningEntryId: runningEntry?.id,
                        action: 'start',
                      })
                      .then(() => toast.success('Timer started'))
                  }
                  onStopTimer={(entryId) =>
                    void toggleTimer
                      .mutateAsync({
                        taskId: '',
                        projectId: t.project_id,
                        runningEntryId: entryId,
                        action: 'stop',
                      })
                      .then(() => toast.success('Timer stopped'))
                  }
                  onEdit={() => {
                    setEditingTask(t);
                    setTaskModalOpen(true);
                  }}
                  onArchive={() => void archiveTask(t)}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {TASK_STATUSES.map((colStatus) => {
            const colTasks = filteredTasks.filter((t) => t.status === colStatus);
            return (
              <Card key={colStatus} className="bg-secondary/20">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>{colStatus}</span>
                    <Badge variant="outline">{colTasks.length}</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {colTasks.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">No tasks</p>
                  ) : (
                    colTasks.map((t) => {
                      const assigneeName =
                        contMap.get(t.contractor_id ?? '') ??
                        teamMap.get(t.assignee_profile_id ?? '') ??
                        'Unassigned';
                      const doneSteps = (t.checklist ?? []).filter((c) => c.done).length;
                      const totalSteps = (t.checklist ?? []).length;

                      return (
                        <div
                          key={t.id}
                          className="rounded-lg border border-border bg-card p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-sm text-foreground">{t.title}</p>
                            <Badge variant="outline">{t.priority ?? 'Medium'}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {t.project_id ? (
                              <Link
                                to={`/projects/${t.project_id}`}
                                className="font-medium text-foreground hover:text-primary hover:underline"
                              >
                                {projectMap.get(t.project_id) ?? 'Project'}
                              </Link>
                            ) : (
                              'General Studio Task'
                            )}
                            {' · '}
                            {assigneeName}
                          </p>
                          {totalSteps > 0 && (
                            <p className="text-xs text-muted-foreground">
                              Checklist: {doneSteps}/{totalSteps} done
                            </p>
                          )}
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {colStatus === 'To do' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  updateTaskStatus.mutate({ id: t.id, status: 'Doing' })
                                }
                              >
                                Start
                              </Button>
                            )}
                            {colStatus !== 'Done' ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => setCompletingTask(t)}
                              >
                                Complete
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  updateTaskStatus.mutate({ id: t.id, status: 'To do' })
                                }
                              >
                                Reopen
                              </Button>
                            )}
                            {canManageTask(t) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditingTask(t);
                                  setTaskModalOpen(true);
                                }}
                              >
                                Edit
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <TaskFormModal
        open={taskModalOpen}
        onClose={() => {
          setEditingTask(null);
          setTaskModalOpen(false);
        }}
        editingTask={editingTask}
        onSaved={(assigneeId) => {
          if (scope === 'my' && assigneeId && assigneeId !== user?.id) {
            setScope('assigned_by_me');
          }
          if (statusFilter === 'Done') {
            setStatusFilter('open');
          }
        }}
      />

      <CompleteTaskModal
        task={completingTask}
        onClose={() => setCompletingTask(null)}
      />
    </div>
  );
}
