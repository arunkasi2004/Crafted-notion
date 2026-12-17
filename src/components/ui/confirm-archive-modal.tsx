import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from './button';
import { Modal } from './modal';

export function ConfirmArchiveModal({
  open,
  title,
  entityName,
  warning,
  confirmLabel = 'Delete',
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  entityName: string;
  warning: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={`Remove "${entityName}" from active studio views.`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-accent/60 p-3.5 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium">{warning}</p>
            <p className="text-muted-foreground">
              You will get a 10-second Undo option immediately after confirming.
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Removing…' : confirmLabel}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
