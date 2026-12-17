import { Check, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { daysUntilTarget } from '@/lib/studioHelpers';
import { cn } from '@/lib/utils';
import { PROJECT_STAGES, type ProjectStage } from './schemas';

export function ProjectStageStepper({
  currentStage,
  editable = false,
  onSelectStage,
}: {
  currentStage: ProjectStage;
  editable?: boolean;
  onSelectStage?: (stage: ProjectStage) => void;
}) {
  const currentIdx = Math.max(0, PROJECT_STAGES.indexOf(currentStage));

  return (
    <div className="rounded-2xl sm:rounded-xl border border-border bg-card p-3 sm:p-4">
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto snap-x snap-mandatory pb-1">
        {PROJECT_STAGES.map((stage, idx) => {
          const isCompleted = idx < currentIdx;
          const isActive = idx === currentIdx;
          const canClick = editable && Boolean(onSelectStage) && stage !== currentStage;

          return (
            <div key={stage} className="flex flex-1 min-w-[116px] snap-center items-center gap-2">
              <button
                type="button"
                disabled={!canClick}
                onClick={() => canClick && onSelectStage?.(stage)}
                className={cn(
                  'flex w-full min-h-[44px] items-center gap-2 rounded-full border px-3 py-1.5 text-left text-xs font-semibold transition-all duration-150',
                  isActive
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : isCompleted
                      ? 'border-foreground/25 bg-secondary text-foreground hover:border-foreground/40'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  !canClick && 'cursor-default'
                )}
              >
                <span
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                    isActive
                      ? 'bg-white/20 text-white'
                      : isCompleted
                        ? 'bg-foreground text-background'
                        : 'bg-secondary text-muted-foreground'
                  )}
                >
                  {isCompleted ? <Check className="h-3 w-3" aria-hidden="true" /> : idx + 1}
                </span>
                <span className="truncate">{stage}</span>
              </button>
              {idx < PROJECT_STAGES.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'hidden sm:block h-0.5 w-3 shrink-0 rounded-full',
                    isCompleted ? 'bg-foreground/40' : 'bg-border'
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ProjectMiniProgress({ stage }: { stage: ProjectStage }) {
  const currentIdx = Math.max(0, PROJECT_STAGES.indexOf(stage));
  const pct = Math.round(((currentIdx + 1) / PROJECT_STAGES.length) * 100);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>
          Stage {currentIdx + 1} of {PROJECT_STAGES.length}
        </span>
        <span className="tabular-nums font-medium">{pct}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full rounded-full bg-primary transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ProjectTargetBadge({ targetDate }: { targetDate: string | null | undefined }) {
  const days = daysUntilTarget(targetDate);
  if (days === null) return null;

  if (days < 0) {
    return (
      <Badge variant="warning">
        <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
        {Math.abs(days)}d past target
      </Badge>
    );
  }
  if (days <= 7) {
    return (
      <Badge variant="default">
        <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
        {days === 0 ? 'Due today' : `${days}d left`}
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
      {days}d left
    </Badge>
  );
}

export function ProjectBudgetBar({
  percentUsed,
  over90,
}: {
  percentUsed: number;
  over90: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, percentUsed));
  return (
    <div className="space-y-1.5">
      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            over90 ? 'bg-primary' : 'bg-foreground'
          )}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
