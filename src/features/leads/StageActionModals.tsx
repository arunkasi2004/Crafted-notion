import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Briefcase, Ruler, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import type { ProjectSize } from '@/lib/measurements';
import type { LeadStage } from './schemas';

export function ConfirmDeleteLeadModal({
  open,
  leadName,
  hasProject,
  deleting,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  leadName: string;
  hasProject?: boolean;
  deleting?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Delete lead?"
      description={`Remove "${leadName}" from your active pipeline.`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-primary/25 bg-accent/60 p-3.5 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="space-y-1">
            <p className="font-medium">
              This removes the lead from active boards, Today follow-ups, and reports.
            </p>
            <p className="text-muted-foreground">
              {hasProject
                ? 'Its linked project and client record stay untouched. You can also undo within 10 seconds.'
                : 'You will get a 10-second Undo option right after deleting.'}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={deleting}>
            Keep lead
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => void onConfirm()}
          >
            <Trash2 className="h-4 w-4" />
            <span>{deleting ? 'Deleting…' : 'Delete lead'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ReopenLeadReasonModal({
  open,
  leadName,
  fromStage,
  toStage,
  existingFollowUp,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  leadName: string;
  fromStage: LeadStage;
  toStage: LeadStage;
  existingFollowUp?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string, nextFollowUpIso: string) => Promise<void> | void;
}) {
  const [reason, setReason] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason('');
    const base =
      existingFollowUp && new Date(existingFollowUp).getTime() > Date.now()
        ? new Date(existingFollowUp)
        : new Date(Date.now() + 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    setFollowUp(
      `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:${pad(base.getMinutes())}`
    );
  }, [open, existingFollowUp]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || !followUp) return;
    setSubmitting(true);
    try {
      await onConfirm(reason.trim(), new Date(followUp).toISOString());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={`Reopen ${leadName}?`}
      description={`Moving from "${fromStage}" back to "${toStage}" requires a quick reason and follow-up date so the studio timeline stays clear.`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="reopen-reason">Why is this lead moving back to {toStage}? *</Label>
          <Textarea
            id="reopen-reason"
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              fromStage === 'Won'
                ? 'e.g. Marked Won by mistake, client paused phase 1 scope...'
                : 'e.g. Client came back with revised timeline and budget...'
            }
          />
        </div>

        <div>
          <Label htmlFor="reopen-followup">Next follow-up date *</Label>
          <Input
            id="reopen-followup"
            type="datetime-local"
            value={followUp}
            onChange={(e) => setFollowUp(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={!reason.trim() || !followUp || submitting}>
            <RotateCcw className="h-4 w-4" />
            <span>{submitting ? 'Moving…' : `Move to ${toStage}`}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ConvertedWonBlockedModal({
  open,
  leadName,
  message,
  projectId,
  onClose,
}: {
  open: boolean;
  leadName: string;
  message: string;
  projectId: string | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Lead is already converted"
      description={`Why "${leadName}" stays Won`}
    >
      <div className="space-y-4">
        <p className="text-base text-muted-foreground">{message}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Got it
          </Button>
          {projectId && (
            <Link to={`/projects/${projectId}`} onClick={onClose}>
              <Button type="button">
                <Briefcase className="h-4 w-4" />
                <span>Open linked project</span>
              </Button>
            </Link>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function PickProjectSizeModal({
  open,
  leadName,
  message,
  suggestedSize,
  onCancel,
  onPickSize,
}: {
  open: boolean;
  leadName: string;
  message: string;
  suggestedSize?: ProjectSize;
  onCancel: () => void;
  onPickSize: (size: ProjectSize) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);

  const pick = async (size: ProjectSize) => {
    setBusy(true);
    try {
      await onPickSize(size);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Set project size first"
      description={`Required before moving "${leadName}" to Proposal sent`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-border bg-secondary/40 p-3.5 text-sm">
          <Ruler className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <p>{message}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['Small', 'Medium', 'Large'] as const).map((sz) => (
            <Button
              key={sz}
              type="button"
              disabled={busy}
              variant={suggestedSize === sz ? 'default' : 'outline'}
              onClick={() => void pick(sz)}
            >
              {sz}
              {suggestedSize === sz ? ' ★' : ''}
            </Button>
          ))}
        </div>
        <div className="flex justify-end">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ConfirmWonConvertModal({
  open,
  leadName,
  onCancel,
  onCreateProjectAndWin,
  onMarkWonOnly,
}: {
  open: boolean;
  leadName: string;
  onCancel: () => void;
  onCreateProjectAndWin: () => Promise<void> | void;
  onMarkWonOnly: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState<'convert' | 'won' | null>(null);

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Mark Won & create project?"
      description={`"${leadName}" is ready for active studio execution.`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-border bg-secondary/40 p-3.5 text-sm">
          <Briefcase className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <p>
            Creating the project automatically registers the Client, transfers any site visits, measured rooms, and draft/sent proposals, and opens the project under Projects.
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy !== null} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('won');
              try {
                await onMarkWonOnly();
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === 'won' ? 'Saving…' : 'Mark Won only'}
          </Button>
          <Button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('convert');
              try {
                await onCreateProjectAndWin();
              } finally {
                setBusy(null);
              }
            }}
          >
            <Briefcase className="h-4 w-4" />
            <span>{busy === 'convert' ? 'Creating project…' : 'Create Project & Mark Won'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
