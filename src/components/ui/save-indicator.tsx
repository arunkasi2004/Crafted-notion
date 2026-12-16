import { AlertCircle, Check, Loader2 } from 'lucide-react';
import type { SaveStatus } from '@/lib/useDebouncedSave';
import { cn } from '@/lib/utils';

export function SaveIndicator({
  status,
  className,
}: {
  status: SaveStatus;
  className?: string;
}) {
  if (status === 'idle') return null;

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium transition-opacity duration-150',
        status === 'saving' && 'text-muted-foreground',
        status === 'saved' && 'text-emerald-700',
        status === 'error' && 'text-destructive',
        className
      )}
    >
      {status === 'saving' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
      {status === 'saved' && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
      {status === 'error' && <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}
      <span>
        {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Save failed'}
      </span>
    </span>
  );
}
