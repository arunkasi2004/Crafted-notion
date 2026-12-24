import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import {
  formatSecondsHms,
  TASK_STATUSES,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
  type TimeEntryRow,
} from '@/features/schedule/schemas';
import { formatDateTimeToSecond } from '@/lib/format';

interface TaskCardProps {
  task: TaskRow;
  projectName?: string | null;
  assigneeName: string;
  assignerName?: string | null;
  tz: string;
  taskEntries: TimeEntryRow[];
  activeTimerEntry?: TimeEntryRow;
  tickMs: number;
  canManage: boolean;
  onStatusChange: (status: TaskStatus) => void;
  onOpenCompleteModal: () => void;
  onToggleChecklistItem: (itemId: string) => void;
  onStartTimer: () => void;
  onStopTimer: (entryId: string) => void;
  onEdit: () => void;
  onArchive: () => void;
}

const PRIORITY_CLASS: Record<TaskPriority, string> = {
  Urgent: 'border-primary/50 bg-primary/10 text-primary',
  High: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  Medium: 'border-border bg-secondary text-foreground',
  Low: 'border-border bg-card text-muted-foreground',
};

export function TaskCard({
  task,
  projectName,
  assigneeName,
  assignerName,
  tz,
  taskEntries,
  activeTimerEntry,
  tickMs,
  canManage,
  onStatusChange,
  onOpenCompleteModal,
  onToggleChecklistItem,
  onStartTimer,
  onStopTimer,
  onEdit,
  onArchive,
}: TaskCardProps) {
  const loggedSec = taskEntries.reduce((s, e) => s + Number(e.duration_seconds ?? 0), 0);
  const runningSec = activeTimerEntry
    ? Math.max(0, Math.floor((tickMs - new Date(activeTimerEntry.started_at).getTime()) / 1000))
    : 0;

  const isOverdue = Boolean(
    task.status !== 'Done' && task.due_at && new Date(task.due_at).getTime() < tickMs
  );
  const checklist = task.checklist ?? [];
  const doneSteps = checklist.filter((c) => c.done).length;

  return (
    <div
      className={`rounded-xl border p-4 space-y-3 bg-card ${
        isOverdue ? 'border-primary/50' : 'border-border'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-semibold text-base ${
                task.status === 'Done' ? 'line-through text-muted-foreground' : 'text-foreground'
              }`}
            >
              {task.title}
            </span>
            <Badge
              variant="outline"
              className={PRIORITY_CLASS[task.priority ?? 'Medium']}
            >
              {task.priority ?? 'Medium'}
            </Badge>
            <Badge variant={task.status === 'Done' ? 'neutral' : 'outline'}>
              {task.status}
            </Badge>
            {isOverdue && <Badge>Overdue</Badge>}
            <Badge variant="outline">{task.kind}</Badge>
            <Badge
              variant={activeTimerEntry ? 'default' : 'neutral'}
              className={activeTimerEntry ? 'animate-pulse' : undefined}
            >
              <Clock className="mr-1 h-3.5 w-3.5" />
              <span className="tabular-nums">{formatSecondsHms(loggedSec + runningSec)}</span>
            </Badge>
          </div>

          <p className="text-sm text-muted-foreground">
            {task.project_id ? (
              <>
                Project:{' '}
                <Link
                  to={`/projects/${task.project_id}`}
                  className="font-medium text-foreground hover:text-primary hover:underline"
                >
                  {projectName ?? 'Open project'}
                </Link>
              </>
            ) : (
              <span className="font-medium text-foreground">General Studio Task</span>
            )}
            {' · '}Assignee: <strong>{assigneeName}</strong>
            {assignerName ? ` · Assigned by ${assignerName}` : ''}
            {task.due_at ? ` · Due: ${formatDateTimeToSecond(task.due_at, tz)}` : ''}
          </p>

          {task.description && (
            <p className="text-sm text-foreground/85 whitespace-pre-line">{task.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {task.status === 'To do' && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onStatusChange('Doing')}
            >
              Start
            </Button>
          )}

          {task.status !== 'Done' ? (
            <Button type="button" size="sm" onClick={onOpenCompleteModal}>
              <CheckCircle2 className="h-4 w-4" />
              <span>Complete</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onStatusChange('To do')}
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reopen</span>
            </Button>
          )}

          <Select
            aria-label={`Status for ${task.title}`}
            className="w-28"
            value={task.status}
            onChange={(e) => onStatusChange(e.target.value as TaskStatus)}
          >
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>

          {activeTimerEntry ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => onStopTimer(activeTimerEntry.id)}
            >
              <Square className="h-4 w-4" />
              <span>Stop timer</span>
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={onStartTimer}>
              <Play className="h-4 w-4" />
              <span>Start timer</span>
            </Button>
          )}

          {canManage && (
            <>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Edit ${task.title}`}
                onClick={onEdit}
              >
                <Edit3 className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Archive ${task.title}`}
                className="text-muted-foreground hover:text-primary"
                onClick={onArchive}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>

      {checklist.length > 0 && (
        <div className="rounded-lg border border-border bg-secondary/20 p-3 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Checklist ({doneSteps}/{checklist.length})
          </p>
          <div className="grid gap-1 sm:grid-cols-2">
            {checklist.map((item) => (
              <label
                key={item.id}
                className="flex min-h-[36px] items-center gap-2 text-sm cursor-pointer"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={item.done}
                  onChange={() => onToggleChecklistItem(item.id)}
                />
                <span className={item.done ? 'line-through text-muted-foreground' : 'text-foreground'}>
                  {item.label}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {task.status === 'Done' && (task.completion_notes || task.completed_at) && (
        <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2 text-sm">
          <span className="font-medium text-foreground">Completed</span>
          {task.completed_at ? ` at ${formatDateTimeToSecond(task.completed_at, tz)}` : ''}
          {task.completion_notes ? ` — ${task.completion_notes}` : ''}
        </div>
      )}
    </div>
  );
}
