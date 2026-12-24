import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import { useUpdateTaskStatus } from '@/features/schedule/hooks';
import type { TaskRow } from '@/features/schedule/schemas';
import { toast } from 'sonner';

interface CompleteTaskModalProps {
  task: TaskRow | null;
  onClose: () => void;
}

export function CompleteTaskModal({ task, onClose }: CompleteTaskModalProps) {
  const updateTaskStatus = useUpdateTaskStatus();
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (task) {
      setNotes(task.completion_notes ?? '');
    }
  }, [task]);

  if (!task) return null;

  const remainingChecklist = (task.checklist ?? []).filter((c) => !c.done).length;

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateTaskStatus.mutateAsync({
      id: task.id,
      status: 'Done',
      completion_notes: notes,
    });
    toast.success(`Completed "${task.title}"`);
    onClose();
  };

  return (
    <Modal open={Boolean(task)} onClose={onClose} title="Complete task">
      <form onSubmit={handleComplete} className="space-y-4">
        <div className="rounded-lg border border-border bg-secondary/30 p-3.5 space-y-1">
          <p className="font-semibold text-foreground">{task.title}</p>
          {remainingChecklist > 0 && (
            <p className="text-xs text-primary">
              {remainingChecklist} checklist step{remainingChecklist === 1 ? '' : 's'} still unchecked.
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="complete-notes">Completion notes (optional)</Label>
          <Textarea
            id="complete-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What was completed, handover link, or remarks for the team..."
            rows={4}
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={updateTaskStatus.isPending}>
            <CheckCircle2 className="h-4 w-4" />
            <span>{updateTaskStatus.isPending ? 'Completing...' : 'Mark Done'}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
