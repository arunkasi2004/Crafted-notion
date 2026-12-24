import { memo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  defaultDropAnimationSideEffects,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  CheckCircle2,
  Clock,
  Edit3,
  GripVertical,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatSecondsHms,
  TASK_STATUSES,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
  type TimeEntryRow,
} from '@/features/schedule/schemas';
import { formatDateTimeToSecond } from '@/lib/format';
import { cn } from '@/lib/utils';

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  Urgent: 'border-primary/50 bg-primary/15 text-primary',
  High: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  Medium: 'border-border bg-secondary text-foreground',
  Low: 'border-border bg-card text-muted-foreground',
};

const COLUMN_META: Record<
  TaskStatus,
  { dotClass: string; badgeVariant: 'outline' | 'warning' | 'success'; label: string }
> = {
  'To do': { dotClass: 'bg-muted-foreground', badgeVariant: 'outline', label: 'To do' },
  Doing: { dotClass: 'bg-amber-500', badgeVariant: 'warning', label: 'Doing' },
  Done: { dotClass: 'bg-emerald-500', badgeVariant: 'success', label: 'Done' },
};

interface TaskKanbanBoardProps {
  tasks: TaskRow[];
  entries: TimeEntryRow[];
  currentUserId?: string;
  highlightedTaskId?: string | null;
  projectMap: Map<string, string>;
  teamMap: Map<string, string>;
  contMap: Map<string, string>;
  tz: string;
  tickMs: number;
  canManageTask: (task: TaskRow) => boolean;
  onStatusChange: (task: TaskRow, status: TaskStatus) => void;
  onOpenCompleteModal: (task: TaskRow) => void;
  onToggleChecklistItem: (task: TaskRow, itemId: string) => void;
  onStartTimer: (task: TaskRow) => void;
  onStopTimer: (entryId: string, projectId: string | null) => void;
  onEdit: (task: TaskRow) => void;
  onArchive: (task: TaskRow) => void;
  onQuickAddInColumn: (status: TaskStatus) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (!parts[0]) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function KanbanCardBody({
  task,
  projectName,
  assigneeName,
  tz,
  taskEntries,
  activeTimerEntry,
  tickMs,
  canManage,
  highlighted,
  onStatusChange,
  onOpenCompleteModal,
  onToggleChecklistItem,
  onStartTimer,
  onStopTimer,
  onEdit,
  onArchive,
  dragHandleProps,
  isOverlay = false,
}: {
  task: TaskRow;
  projectName: string | null;
  assigneeName: string;
  tz: string;
  taskEntries: TimeEntryRow[];
  activeTimerEntry?: TimeEntryRow;
  tickMs: number;
  canManage: boolean;
  highlighted?: boolean;
  onStatusChange: (status: TaskStatus) => void;
  onOpenCompleteModal: () => void;
  onToggleChecklistItem: (itemId: string) => void;
  onStartTimer: () => void;
  onStopTimer: (entryId: string) => void;
  onEdit: () => void;
  onArchive: () => void;
  dragHandleProps?: Record<string, unknown>;
  isOverlay?: boolean;
}) {
  const [checklistExpanded, setChecklistExpanded] = useState(false);

  const loggedSec = taskEntries.reduce((s, e) => s + Number(e.duration_seconds ?? 0), 0);
  const runningSec = activeTimerEntry
    ? Math.max(0, Math.floor((tickMs - new Date(activeTimerEntry.started_at).getTime()) / 1000))
    : 0;
  const totalSec = loggedSec + runningSec;
  const isOverdue = Boolean(
    task.status !== 'Done' && task.due_at && new Date(task.due_at).getTime() < tickMs
  );

  const checklist = task.checklist ?? [];
  const doneSteps = checklist.filter((c) => c.done).length;

  return (
    <div
      className={cn(
        'rounded-xl border bg-card p-3.5 shadow-sm transition-shadow space-y-3',
        highlighted ? 'border-primary ring-2 ring-primary/40' : isOverdue ? 'border-primary/50' : 'border-border',
        isOverlay && 'shadow-xl ring-2 ring-primary rotate-[0.5deg] cursor-grabbing'
      )}
    >
      {/* Header: Title + Priority + Drag handle */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn('text-[11px] px-2 py-0.5', PRIORITY_STYLE[task.priority ?? 'Medium'])}
            >
              {task.priority ?? 'Medium'}
            </Badge>
            <Badge variant="outline" className="text-[11px] px-2 py-0.5">
              {task.kind}
            </Badge>
            {isOverdue && (
              <Badge className="text-[11px] px-2 py-0.5">Overdue</Badge>
            )}
          </div>
          <p
            className={cn(
              'font-semibold text-[15px] leading-snug text-foreground break-words',
              task.status === 'Done' && 'line-through text-muted-foreground'
            )}
          >
            {task.title}
          </p>
        </div>

        <button
          type="button"
          aria-label={`Drag ${task.title}`}
          {...dragHandleProps}
          className="inline-flex h-8 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </div>

      {/* Project & Assignee */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="min-w-0 truncate">
          {task.project_id ? (
            <Link
              to={`/projects/${task.project_id}`}
              className="font-medium text-foreground hover:text-primary hover:underline"
            >
              {projectName ?? 'Project'}
            </Link>
          ) : (
            <span className="font-medium text-foreground">General Studio Task</span>
          )}
        </div>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
            {getInitials(assigneeName)}
          </span>
          <span className="truncate max-w-[110px]">{assigneeName}</span>
        </span>
      </div>

      {task.due_at && (
        <p className={cn('text-xs', isOverdue ? 'text-primary font-medium' : 'text-muted-foreground')}>
          Due {formatDateTimeToSecond(task.due_at, tz)}
        </p>
      )}

      {/* Checklist Progress */}
      {checklist.length > 0 && (
        <div className="rounded-lg border border-border/80 bg-secondary/25 px-2.5 py-2 space-y-1.5">
          <button
            type="button"
            onClick={() => setChecklistExpanded((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-foreground"
          >
            <span>
              Checklist ({doneSteps}/{checklist.length})
            </span>
            <span className="text-muted-foreground">{checklistExpanded ? 'Hide' : 'Show'}</span>
          </button>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full bg-primary transition-all duration-200"
              style={{ width: `${Math.round((doneSteps / checklist.length) * 100)}%` }}
            />
          </div>
          {checklistExpanded && (
            <div className="space-y-1 pt-1">
              {checklist.map((item) => (
                <label key={item.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-primary"
                    checked={item.done}
                    onChange={() => onToggleChecklistItem(item.id)}
                  />
                  <span className={item.done ? 'line-through text-muted-foreground' : 'text-foreground'}>
                    {item.label}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Completion notes */}
      {task.status === 'Done' && task.completion_notes && (
        <p className="rounded-md bg-secondary/40 px-2.5 py-1.5 text-xs text-muted-foreground line-clamp-2">
          {task.completion_notes}
        </p>
      )}

      {/* Always-Visible Timer Strip */}
      <div
        className={cn(
          'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5',
          activeTimerEntry
            ? 'border-primary/50 bg-primary/10'
            : 'border-border/80 bg-secondary/20'
        )}
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold tabular-nums">
          {activeTimerEntry ? (
            <span className="h-2 w-2 rounded-full bg-primary animate-pulse" aria-hidden="true" />
          ) : (
            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          <span className={activeTimerEntry ? 'text-primary' : 'text-foreground'}>
            {formatSecondsHms(totalSec)}
          </span>
        </div>

        {activeTimerEntry ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="h-7 min-h-[28px] px-2.5 text-xs"
            onClick={() => onStopTimer(activeTimerEntry.id)}
          >
            <Square className="h-3 w-3" />
            <span>Stop</span>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 min-h-[28px] px-2.5 text-xs"
            onClick={onStartTimer}
          >
            <Play className="h-3 w-3" />
            <span>Start timer</span>
          </Button>
        )}
      </div>

      {/* Footer Quick Actions */}
      <div className="flex items-center justify-between gap-1.5 border-t border-border/70 pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {task.status === 'To do' && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 min-h-[32px] px-2.5 text-xs"
              onClick={() => onStatusChange('Doing')}
            >
              Start
            </Button>
          )}
          {task.status !== 'Done' ? (
            <Button
              type="button"
              size="sm"
              className="h-8 min-h-[32px] px-2.5 text-xs"
              onClick={onOpenCompleteModal}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Complete</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 min-h-[32px] px-2.5 text-xs"
              onClick={() => onStatusChange('To do')}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reopen</span>
            </Button>
          )}
        </div>

        {canManage && (
          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 min-h-[32px] min-w-[32px]"
              aria-label={`Edit ${task.title}`}
              onClick={onEdit}
            >
              <Edit3 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 min-h-[32px] min-w-[32px] text-muted-foreground hover:text-primary"
              aria-label={`Archive ${task.title}`}
              onClick={onArchive}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

const DraggableTaskCard = memo(function DraggableTaskCard({
  task,
  projectName,
  assigneeName,
  tz,
  taskEntries,
  activeTimerEntry,
  tickMs,
  canManage,
  highlighted,
  onStatusChange,
  onOpenCompleteModal,
  onToggleChecklistItem,
  onStartTimer,
  onStopTimer,
  onEdit,
  onArchive,
}: {
  task: TaskRow;
  projectName: string | null;
  assigneeName: string;
  tz: string;
  taskEntries: TimeEntryRow[];
  activeTimerEntry?: TimeEntryRow;
  tickMs: number;
  canManage: boolean;
  highlighted?: boolean;
  onStatusChange: (status: TaskStatus) => void;
  onOpenCompleteModal: () => void;
  onToggleChecklistItem: (itemId: string) => void;
  onStartTimer: () => void;
  onStopTimer: (entryId: string) => void;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.35 : 1,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <KanbanCardBody
        task={task}
        projectName={projectName}
        assigneeName={assigneeName}
        tz={tz}
        taskEntries={taskEntries}
        activeTimerEntry={activeTimerEntry}
        tickMs={tickMs}
        canManage={canManage}
        highlighted={highlighted}
        onStatusChange={onStatusChange}
        onOpenCompleteModal={onOpenCompleteModal}
        onToggleChecklistItem={onToggleChecklistItem}
        onStartTimer={onStartTimer}
        onStopTimer={onStopTimer}
        onEdit={onEdit}
        onArchive={onArchive}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
    </div>
  );
});

function KanbanColumn({
  status,
  count,
  onQuickAdd,
  children,
}: {
  status: TaskStatus;
  count: number;
  onQuickAdd: () => void;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const meta = COLUMN_META[status];

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex flex-col rounded-xl border border-border bg-secondary/20 p-3 min-h-[260px] transition-colors',
        isOver && 'border-primary/60 bg-primary/5 ring-2 ring-primary/25'
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className={cn('h-2.5 w-2.5 rounded-full', meta.dotClass)} aria-hidden="true" />
          <h2 className="font-semibold text-sm text-foreground">{meta.label}</h2>
          <Badge variant={meta.badgeVariant}>{count}</Badge>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Add task to ${meta.label}`}
          className="h-8 w-8 min-h-[32px] min-w-[32px] text-muted-foreground hover:text-foreground"
          onClick={onQuickAdd}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 space-y-2.5">{children}</div>
    </div>
  );
}

export function TaskKanbanBoard({
  tasks,
  entries,
  currentUserId,
  highlightedTaskId,
  projectMap,
  teamMap,
  contMap,
  tz,
  tickMs,
  canManageTask,
  onStatusChange,
  onOpenCompleteModal,
  onToggleChecklistItem,
  onStartTimer,
  onStopTimer,
  onEdit,
  onArchive,
  onQuickAddInColumn,
}: TaskKanbanBoardProps) {
  const [activeDragTask, setActiveDragTask] = useState<TaskRow | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const handleDragStart = (event: DragStartEvent) => {
    const t = tasks.find((item) => item.id === String(event.active.id)) ?? null;
    setActiveDragTask(t);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragTask(null);
    const { active, over } = event;
    if (!over) return;
    const taskId = String(active.id);
    const targetStatus = String(over.id) as TaskStatus;
    if (!TASK_STATUSES.includes(targetStatus)) return;
    const task = tasks.find((item) => item.id === taskId);
    if (!task || task.status === targetStatus) return;

    if (targetStatus === 'Done') {
      onOpenCompleteModal(task);
    } else {
      onStatusChange(task, targetStatus);
    }
  };

  const getTaskMeta = (task: TaskRow) => {
    const taskEntries = entries.filter((e) => e.task_id === task.id);
    const activeTimer = taskEntries.find((e) => e.user_id === currentUserId && !e.stopped_at);
    const assigneeName =
      contMap.get(task.contractor_id ?? '') ??
      teamMap.get(task.assignee_profile_id ?? '') ??
      'Unassigned';
    const projectName = task.project_id ? projectMap.get(task.project_id) ?? 'Project' : null;
    return { taskEntries, activeTimer, assigneeName, projectName };
  };

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="grid gap-4 md:grid-cols-3">
        {TASK_STATUSES.map((colStatus) => {
          const colTasks = tasks.filter((t) => t.status === colStatus);
          return (
            <KanbanColumn
              key={colStatus}
              status={colStatus}
              count={colTasks.length}
              onQuickAdd={() => onQuickAddInColumn(colStatus)}
            >
              {colTasks.length === 0 ? (
                <div className="flex min-h-[140px] items-center justify-center rounded-lg border border-dashed border-border/80 px-4 py-6 text-center text-xs text-muted-foreground">
                  Drop a task here or click + to add
                </div>
              ) : (
                colTasks.map((t) => {
                  const { taskEntries, activeTimer, assigneeName, projectName } = getTaskMeta(t);
                  return (
                    <DraggableTaskCard
                      key={t.id}
                      task={t}
                      projectName={projectName}
                      assigneeName={assigneeName}
                      tz={tz}
                      taskEntries={taskEntries}
                      activeTimerEntry={activeTimer}
                      tickMs={tickMs}
                      canManage={canManageTask(t)}
                      highlighted={highlightedTaskId === t.id}
                      onStatusChange={(nextStatus) => onStatusChange(t, nextStatus)}
                      onOpenCompleteModal={() => onOpenCompleteModal(t)}
                      onToggleChecklistItem={(itemId) => onToggleChecklistItem(t, itemId)}
                      onStartTimer={() => onStartTimer(t)}
                      onStopTimer={(entryId) => onStopTimer(entryId, t.project_id)}
                      onEdit={() => onEdit(t)}
                      onArchive={() => onArchive(t)}
                    />
                  );
                })
              )}
            </KanbanColumn>
          );
        })}
      </div>

      <DragOverlay
        dropAnimation={{
          sideEffects: defaultDropAnimationSideEffects({
            styles: { active: { opacity: '0.45' } },
          }),
        }}
      >
        {activeDragTask
          ? (() => {
              const { taskEntries, activeTimer, assigneeName, projectName } =
                getTaskMeta(activeDragTask);
              return (
                <KanbanCardBody
                  task={activeDragTask}
                  projectName={projectName}
                  assigneeName={assigneeName}
                  tz={tz}
                  taskEntries={taskEntries}
                  activeTimerEntry={activeTimer}
                  tickMs={tickMs}
                  canManage={false}
                  isOverlay
                  onStatusChange={() => {}}
                  onOpenCompleteModal={() => {}}
                  onToggleChecklistItem={() => {}}
                  onStartTimer={() => {}}
                  onStopTimer={() => {}}
                  onEdit={() => {}}
                  onArchive={() => {}}
                />
              );
            })()
          : null}
      </DragOverlay>
    </DndContext>
  );
}
