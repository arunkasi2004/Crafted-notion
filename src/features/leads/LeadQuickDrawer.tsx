import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CalendarClock,
  Clock,
  Mail,
  MessageCircle,
  Phone,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { DEFAULT_SIZE_THRESHOLDS, suggestProjectSize, type ProjectSize } from '@/lib/measurements';
import { computeSnoozeFollowUp, type SnoozePreset } from '@/lib/studioHelpers';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { buildWhatsAppUrl, renderWhatsAppMessage } from '@/lib/whatsapp';
import {
  useArchiveLead,
  useLeadDetail,
  useLogActivity,
  useMoveLeadStage,
  useUpdateLead,
} from './hooks';
import { LostReasonModal } from './LostReasonModal';
import {
  formatDuration,
  LEAD_STAGES,
  STAGE_BADGE_STYLES,
  type LeadStage,
} from './schemas';
import {
  ConfirmDeleteLeadModal,
  ConfirmWonConvertModal,
  ConvertedWonBlockedModal,
  PickProjectSizeModal,
  ReopenLeadReasonModal,
} from './StageActionModals';
import { evaluateLeadStageTransition } from './stageTransitions';

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LeadQuickDrawer({
  leadId,
  onClose,
}: {
  leadId: string | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const { data: settings } = useSettings();
  const { data: team = [] } = useTeamProfiles();
  const { leadQuery, historyQuery, activitiesQuery } = useLeadDetail(leadId ?? undefined);
  const updateLead = useUpdateLead();
  const { moveStage } = useMoveLeadStage();
  const logActivity = useLogActivity();
  const archiveLead = useArchiveLead();

  const [noteBody, setNoteBody] = useState('');
  const [lostModalOpen, setLostModalOpen] = useState(false);
  const [reopenTargetStage, setReopenTargetStage] = useState<LeadStage | null>(null);
  const [sizePromptMessage, setSizePromptMessage] = useState<string | null>(null);
  const [wonBlockedMessage, setWonBlockedMessage] = useState<string | null>(null);
  const [wonConvertOpen, setWonConvertOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  useEffect(() => {
    if (!leadId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [leadId, onClose]);

  if (!leadId || typeof document === 'undefined') return null;

  const lead = leadQuery.data;
  const activities = activitiesQuery.data ?? [];
  const history = historyQuery.data ?? [];
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const companyName = settings?.company_name ?? DEFAULT_SETTINGS.company_name;
  const sizeThresholds = settings?.size_thresholds ?? DEFAULT_SIZE_THRESHOLDS;
  const teamMap = new Map(team.map((m) => [m.id, m.full_name]));

  const handleQuickAction = async (kind: 'call' | 'email' | 'whatsapp') => {
    if (!lead) return;
    await logActivity.mutateAsync({
      entity_type: 'lead',
      entity_id: lead.id,
      kind,
      body: `Initiated ${kind} with ${lead.name}`,
    });
  };

  const handleSnooze = async (preset: SnoozePreset) => {
    if (!lead) return;
    const nextFollowUp = computeSnoozeFollowUp(preset);
    await updateLead.mutateAsync({
      id: lead.id,
      patch: { next_follow_up: nextFollowUp },
    });
    const label = preset === '1d' ? '+1 day' : preset === '3d' ? '+3 days' : 'Next Monday 10:00';
    logActivity.mutate({
      entity_type: 'lead',
      entity_id: lead.id,
      kind: 'note',
      body: `Rescheduled follow-up (${label})`,
    });
    toast.success(`Follow-up moved (${label})`);
  };

  const handleStageSelect = async (nextStage: LeadStage) => {
    if (!lead) return;
    const check = evaluateLeadStageTransition(lead, nextStage);
    if (check.kind === 'converted_won') {
      setWonBlockedMessage(check.message);
      return;
    }
    if (check.kind === 'needs_reopen_reason') {
      setReopenTargetStage(check.toStage);
      return;
    }
    if (check.kind === 'needs_size') {
      setSizePromptMessage(check.message);
      return;
    }
    if (check.kind === 'needs_lost_reason') {
      setLostModalOpen(true);
      return;
    }
    if (check.kind === 'needs_won_convert') {
      setWonConvertOpen(true);
      return;
    }
    if (nextStage === lead.stage) return;
    await moveStage(lead.id, nextStage);
    toast.success(`Stage moved to ${nextStage}`);
  };

  const whatsappUrl = lead
    ? buildWhatsAppUrl(
        lead.phone,
        renderWhatsAppMessage(
          settings?.whatsapp_templates?.follow_up ?? DEFAULT_SETTINGS.whatsapp_templates.follow_up,
          {
            name: lead.name,
            company_name: companyName,
            project_type: lead.project_type,
          }
        )
      )
    : null;

  return createPortal(
    <div
      className="cn-backdrop-enter fixed inset-0 z-[95] flex items-end md:items-stretch md:justify-end bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick inspect lead"
      onClick={onClose}
    >
      <aside
        className="cn-sheet-enter md:cn-modal-enter flex h-[88dvh] w-full flex-col rounded-t-3xl border-t border-border bg-card text-foreground shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom))] md:h-full md:max-w-lg md:rounded-none md:border-l md:border-t-0 md:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 mb-0.5 h-1.5 w-10 shrink-0 rounded-full bg-border md:hidden"
        />
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            {lead ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-headline text-xl font-semibold truncate">{lead.name}</h2>
                  <span
                    className={cn(
                      'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                      STAGE_BADGE_STYLES[lead.stage]
                    )}
                  >
                    {lead.stage}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {lead.project_type}
                  {lead.city ? ` · ${lead.city}` : ''} · {lead.source}
                </p>
              </>
            ) : (
              <Skeleton className="h-7 w-48" />
            )}
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close drawer" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
          {leadQuery.isLoading || !lead ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
            <>
              {/* Quick Contact & Links */}
              <div className="flex flex-wrap items-center gap-2">
                {lead.phone && (
                  <a href={`tel:${lead.phone}`} onClick={() => void handleQuickAction('call')}>
                    <Button type="button" size="sm" variant="outline">
                      <Phone className="h-4 w-4" />
                      <span>Call</span>
                    </Button>
                  </a>
                )}
                {lead.email && (
                  <a href={`mailto:${lead.email}`} onClick={() => void handleQuickAction('email')}>
                    <Button type="button" size="sm" variant="outline">
                      <Mail className="h-4 w-4" />
                      <span>Email</span>
                    </Button>
                  </a>
                )}
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => void handleQuickAction('whatsapp')}
                  >
                    <Button type="button" size="sm" variant="outline">
                      <MessageCircle className="h-4 w-4 text-primary" />
                      <span>WhatsApp</span>
                    </Button>
                  </a>
                )}
                <Link to={`/leads/${lead.id}`} onClick={onClose}>
                  <Button type="button" size="sm">
                    <span>Full page</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </Button>
                </Link>
              </div>

              {/* Key Snapshot */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-secondary/40 p-3.5 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Owner</p>
                  <p className="font-semibold">{teamMap.get(lead.owner_id ?? '') ?? 'Unassigned'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Area / Size</p>
                  <p className="font-semibold">
                    {lead.total_sq_ft > 0 ? `${lead.total_sq_ft} sq ft` : 'Not measured'}
                    {lead.project_size ? ` · ${lead.project_size}` : ''}
                  </p>
                </div>
                {canSeeMoney && (
                  <div>
                    <p className="text-xs text-muted-foreground">Rough budget</p>
                    <p className="font-semibold tabular-nums">
                      {lead.rough_budget ? formatCurrency(lead.rough_budget, currency) : '—'}
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-muted-foreground">Phone / Email</p>
                  <p className="font-medium truncate">{lead.phone || lead.email || '—'}</p>
                </div>
              </div>

              {/* Stage & Project Size */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="qd-stage">Stage</Label>
                  <Select
                    id="qd-stage"
                    value={lead.stage}
                    onChange={(e) => void handleStageSelect(e.target.value as LeadStage)}
                  >
                    {LEAD_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="qd-size">Project size</Label>
                  <Select
                    id="qd-size"
                    value={lead.project_size ?? ''}
                    onChange={(e) => {
                      const val = (e.target.value || null) as ProjectSize | null;
                      void updateLead.mutateAsync({ id: lead.id, patch: { project_size: val } });
                    }}
                  >
                    <option value="">Not chosen</option>
                    <option value="Small">Small</option>
                    <option value="Medium">Medium</option>
                    <option value="Large">Large</option>
                  </Select>
                </div>
              </div>

              {/* Follow-Up + Quick Snooze */}
              <div className="rounded-xl border border-border p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                    <CalendarClock className="h-4 w-4 text-primary" />
                    Next follow-up
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {lead.next_follow_up ? formatDateTimeToSecond(lead.next_follow_up, tz) : 'Not set'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleSnooze('1d')}>
                    +1 day
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleSnooze('3d')}>
                    +3 days
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleSnooze('next_mon')}
                  >
                    Next Mon 10am
                  </Button>
                </div>
                <Input
                  type="datetime-local"
                  aria-label="Custom follow-up date"
                  value={toLocalDateTimeInput(lead.next_follow_up)}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    void updateLead.mutateAsync({
                      id: lead.id,
                      patch: { next_follow_up: new Date(e.target.value).toISOString() },
                    });
                  }}
                />
              </div>

              {/* Quick Note */}
              <form
                className="space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!noteBody.trim()) return;
                  await logActivity.mutateAsync({
                    entity_type: 'lead',
                    entity_id: lead.id,
                    kind: 'note',
                    body: noteBody.trim(),
                  });
                  setNoteBody('');
                  toast.success('Note logged');
                }}
              >
                <Label htmlFor="qd-note">Quick note</Label>
                <Textarea
                  id="qd-note"
                  rows={2}
                  placeholder="Call outcome, client brief, budget range..."
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                />
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-primary"
                    onClick={() => setDeleteConfirmOpen(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete lead</span>
                  </Button>
                  <Button type="submit" size="sm" disabled={!noteBody.trim() || logActivity.isPending}>
                    <Send className="h-4 w-4" />
                    <span>Save note</span>
                  </Button>
                </div>
              </form>

              {/* Recent Activity & Stage History */}
              <div className="space-y-2.5 border-t border-border pt-4">
                <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <Clock className="h-4 w-4 text-primary" />
                  Recent timeline
                </p>
                {activities.slice(0, 4).map((act) => (
                  <div key={act.id} className="rounded-lg border border-border p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline">{act.kind.replace('_', ' ')}</Badge>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTimeToSecond(act.occurred_at, tz)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-foreground">{act.body}</p>
                  </div>
                ))}
                {history.slice(0, 2).map((h) => (
                  <div key={h.id} className="rounded-lg border border-border bg-secondary/30 p-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground">Stage: {h.to_stage}</span>
                      <span className="text-muted-foreground">{formatDuration(h.duration_seconds)}</span>
                    </div>
                    <p className="mt-0.5 text-muted-foreground">
                      Entered {formatDateTimeToSecond(h.entered_at, tz)}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </aside>

      {lead && (
        <>
          <LostReasonModal
            open={lostModalOpen}
            leadName={lead.name}
            onCancel={() => setLostModalOpen(false)}
            onConfirm={async (reason) => {
              await moveStage(lead.id, 'Lost', reason);
              setLostModalOpen(false);
              toast.success('Lead marked as Lost');
            }}
          />
          {reopenTargetStage && (
            <ReopenLeadReasonModal
              open={Boolean(reopenTargetStage)}
              leadName={lead.name}
              fromStage={lead.stage}
              toStage={reopenTargetStage}
              existingFollowUp={lead.next_follow_up}
              onCancel={() => setReopenTargetStage(null)}
              onConfirm={async (reason, nextFollowUpIso) => {
                const target = reopenTargetStage;
                await moveStage(lead.id, target, undefined, {
                  next_follow_up: nextFollowUpIso,
                  lost_reason: null,
                });
                logActivity.mutate({
                  entity_type: 'lead',
                  entity_id: lead.id,
                  kind: 'stage_change',
                  body: `Reopened from ${lead.stage} to ${target}: ${reason}`,
                });
                setReopenTargetStage(null);
                toast.success(`Lead reopened to ${target}`);
              }}
            />
          )}
          {sizePromptMessage && (
            <PickProjectSizeModal
              open={Boolean(sizePromptMessage)}
              leadName={lead.name}
              message={sizePromptMessage}
              suggestedSize={suggestProjectSize(Number(lead.total_sq_ft ?? 0), sizeThresholds)}
              onCancel={() => setSizePromptMessage(null)}
              onPickSize={async (size) => {
                await updateLead.mutateAsync({ id: lead.id, patch: { project_size: size } });
                await moveStage(lead.id, 'Proposal sent');
                setSizePromptMessage(null);
                toast.success(`Size set to ${size} & moved to Proposal sent`);
              }}
            />
          )}
          {wonBlockedMessage && (
            <ConvertedWonBlockedModal
              open={Boolean(wonBlockedMessage)}
              leadName={lead.name}
              message={wonBlockedMessage}
              projectId={lead.project_id}
              onClose={() => setWonBlockedMessage(null)}
            />
          )}
          <ConfirmWonConvertModal
            open={wonConvertOpen}
            leadName={lead.name}
            onCancel={() => setWonConvertOpen(false)}
            onMarkWonOnly={async () => {
              await moveStage(lead.id, 'Won');
              setWonConvertOpen(false);
              toast.success('Marked Won');
            }}
            onCreateProjectAndWin={async () => {
              try {
                const { data: projectId, error } = await supabase.rpc('convert_lead', {
                  p_lead_id: lead.id,
                });
                if (error) throw error;
                setWonConvertOpen(false);
                void queryClient.invalidateQueries({ queryKey: ['leads'] });
                void queryClient.invalidateQueries({ queryKey: ['lead'] });
                void queryClient.invalidateQueries({ queryKey: ['projects'] });
                toast.success('Project created & lead marked Won');
                if (projectId) {
                  onClose();
                  navigate(`/projects/${projectId}`);
                }
              } catch (err) {
                toast.error(humanizeDbError(err));
              }
            }}
          />
          <ConfirmDeleteLeadModal
            open={deleteConfirmOpen}
            leadName={lead.name}
            hasProject={Boolean(lead.project_id)}
            deleting={archiveLead.isPending}
            onCancel={() => setDeleteConfirmOpen(false)}
            onConfirm={async () => {
              await archiveLead.mutateAsync(lead.id);
              setDeleteConfirmOpen(false);
              onClose();
            }}
          />
        </>
      )}
    </div>,
    document.body
  );
}
