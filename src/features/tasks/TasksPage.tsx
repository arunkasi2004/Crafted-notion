import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckSquare,
  Clock,
  Download,
  Kanban,
  List,
  Plus,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
  formatSecondsHms,
  TASK_PRIORITIES,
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
import { TaskKanbanBoard } from './TaskKanbanBoard';

type ScopeTab = 'my' | 'assigned_by_me' | 'all';
type StatusFilter = 'all' | 'open' | 'overdue' | TaskStatus;

const STATUS_ORDER: Record<TaskStatus, number> = {
  Doing: 0,
  'To do': 1,
  Done: 2,
};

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
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [projectFilter, setProjectFilter] = useState<'all' | 'general' | string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | string>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [defaultModalStatus, setDefaultModalStatus] = useState<TaskStatus>('To do');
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
      setOverdueOnly(false);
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
    const scopeTaskIds = new Set(scopedTasks.map((t) => t.id));
    const loggedSeconds = entries
      .filter((e) => scopeTaskIds.has(e.task_id))
      .reduce((sum, e) => {
        if (!e.stopped_at && e.user_id === user?.id) {
          return sum + Math.max(0, Math.floor((tick - new Date(e.started_at).getTime()) / 1000));
        }
        return sum + Number(e.duration_seconds ?? 0);
      }, 0);

    return {
      todo: scopedTasks.filter((t) => t.status === 'To do').length,
      doing: scopedTasks.filter((t) => t.status === 'Doing').length,
      overdue: scopedTasks.filter(
        (t) => t.status !== 'Done' && t.due_at && new Date(t.due_at).getTime() < now
      ).length,
      done: scopedTasks.filter((t) => t.status === 'Done').length,
      loggedSeconds,
    };
  }, [scopedTasks, entries, tick, user?.id]);

  const filteredTasks = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return scopedTasks
      .filter((t) => {
        const isTaskOverdue = Boolean(
          t.status !== 'Done' && t.due_at && new Date(t.due_at).getTime() < tick
        );
        if (overdueOnly && !isTaskOverdue) return false;

        if (viewMode === 'list') {
          if (statusFilter === 'open' && t.status === 'Done') return false;
          if (statusFilter === 'overdue' && !isTaskOverdue) return false;
          if (
            statusFilter !== 'open' &&
            statusFilter !== 'all' &&
            statusFilter !== 'overdue' &&
            t.status !== statusFilter
          ) {
            return false;
          }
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
      })
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  }, [
    scopedTasks,
    viewMode,
    overdueOnly,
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

  const openAssignModal = (status: TaskStatus = 'To do') => {
    setEditingTask(null);
    setDefaultModalStatus(status);
    setTaskModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Employee Tasks</h1>
          <p className="text-sm text-muted-foreground">
            Assign tasks, drag across Kanban stages, track live timers, and complete deliverables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm">
            <Clock
              className={`h-4 w-4 ${runningEntry ? 'text-primary animate-pulse' : 'text-muted-foreground'}`}
            />
            <span className="text-muted-foreground">Logged:</span>
            <strong className="tabular-nums text-foreground">
              {formatSecondsHms(summary.loggedSeconds)}
            </strong>
          </div>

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
          <Button type="button" onClick={() => openAssignModal('To do')}>
            <Plus className="h-4 w-4" />
            <span>Assign task</span>
          </Button>
        </div>
      </div>

      {/* Unified Compact Control Bar */}
      <div className="rounded-xl border border-border bg-card p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Scope Switcher */}
          <div className="inline-flex flex-wrap rounded-full border border-border bg-secondary/40 p-1 gap-1">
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

          {/* Slim Counts + Board/List Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden sm:flex items-center gap-1.5 text-xs">
              <Badge variant="outline">To do {summary.todo}</Badge>
              <Badge variant="warning">Doing {summary.doing}</Badge>
              {summary.overdue > 0 && <Badge>Overdue {summary.overdue}</Badge>}
              <Badge variant="success">Done {summary.done}</Badge>
            </div>

            <div className="inline-flex rounded-full border border-border bg-secondary/40 p-1 gap-1">
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'board' ? 'default' : 'ghost'}
                onClick={() => setViewMode('board')}
              >
                <Kanban className="h-4 w-4" />
                <span>Board</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                onClick={() => setViewMode('list')}
              >
                <List className="h-4 w-4" />
                <span>List</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Single Search & Filter Row */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, projects, people..."
              className="pl-9"
            />
          </div>

          <Select
            aria-label="Filter by priority"
            className="w-36"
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
            className="w-48"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          >
            <option value="all">All projects &amp; general</option>
            <option value="general">General studio tasks</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>

          {scope !== 'my' && (
            <Select
              aria-label="Filter by assignee"
              className="w-44"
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

          <Button
            type="button"
            size="sm"
            variant={overdueOnly ? 'default' : 'outline'}
            onClick={() => setOverdueOnly((v) => !v)}
          >
            Overdue ({summary.overdue})
          </Button>
        </div>

        {/* Status Chips only needed in List mode (Kanban already displays all 3 columns) */}
        {viewMode === 'list' && (
          <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pt-0.5 sm:flex-wrap sm:overflow-visible">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'open', label: 'Open' },
                { id: 'To do', label: 'To do' },
                { id: 'Doing', label: 'Doing' },
                { id: 'Done', label: 'Done' },
                { id: 'overdue', label: 'Overdue' },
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
        )}
      </div>

      {/* Main View: Kanban Board or Actionable List */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-64 w-full rounded-xl" />
          ))}
        </div>
      ) : viewMode === 'board' ? (
        <TaskKanbanBoard
          tasks={filteredTasks}
          entries={entries}
          currentUserId={user?.id}
          highlightedTaskId={highlightedTaskId}
          projectMap={projectMap}
          teamMap={teamMap}
          contMap={contMap}
          tz={tz}
          tickMs={tick}
          canManageTask={canManageTask}
          onStatusChange={(task, status) => updateTaskStatus.mutate({ id: task.id, status })}
          onOpenCompleteModal={(task) => setCompletingTask(task)}
          onToggleChecklistItem={toggleChecklistItem}
          onStartTimer={(task) =>
            void toggleTimer
              .mutateAsync({
                taskId: task.id,
                projectId: task.project_id,
                runningEntryId: runningEntry?.id,
                action: 'start',
              })
              .then(() => toast.success('Timer started'))
          }
          onStopTimer={(entryId, projectId) =>
            void toggleTimer
              .mutateAsync({
                taskId: '',
                projectId,
                runningEntryId: entryId,
                action: 'stop',
              })
              .then(() => toast.success('Timer stopped'))
          }
          onEdit={(task) => {
            setEditingTask(task);
            setTaskModalOpen(true);
          }}
          onArchive={(task) => void archiveTask(task)}
          onQuickAddInColumn={(colStatus) => openAssignModal(colStatus)}
        />
      ) : filteredTasks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
            <CheckSquare className="h-10 w-10 text-muted-foreground" />
            <p className="text-base text-muted-foreground">
              No tasks match your current filters.
            </p>
            <Button type="button" onClick={() => openAssignModal('To do')}>
              <Plus className="h-4 w-4" />
              <span>Assign task</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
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
      )}

      <TaskFormModal
        open={taskModalOpen}
        onClose={() => {
          setEditingTask(null);
          setTaskModalOpen(false);
        }}
        editingTask={editingTask}
        defaultStatus={defaultModalStatus}
        onSaved={(assigneeId) => {
          if (scope === 'my' && assigneeId && assigneeId !== user?.id) {
            setScope('assigned_by_me');
          }
          if (statusFilter === 'Done') {
            setStatusFilter('all');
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
