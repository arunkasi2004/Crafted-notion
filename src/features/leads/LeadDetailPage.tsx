import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  Clock,
  Mail,
  MessageCircle,
  Phone,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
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

function toLocalDateTimeValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const isOwner = profile?.role === 'owner';

  const { data: settings } = useSettings();
  const { data: team = [] } = useTeamProfiles();
  const { leadQuery, historyQuery, activitiesQuery } = useLeadDetail(id);
  const updateLead = useUpdateLead();
  const { moveStage } = useMoveLeadStage();
  const logActivity = useLogActivity();
  const archiveLead = useArchiveLead();

  const [noteBody, setNoteBody] = useState('');
  const [lostModalOpen, setLostModalOpen] = useState(false);

  const lead = leadQuery.data;
  const history = historyQuery.data ?? [];
  const activities = activitiesQuery.data ?? [];

  if (leadQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (!lead) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-4">
          <p className="text-base text-muted-foreground">Lead not found or you do not have access.</p>
          <Link to="/leads">
            <Button>Back to Leads</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const companyName = settings?.company_name ?? DEFAULT_SETTINGS.company_name;
  const teamMap = new Map(team.map((m) => [m.id, m.full_name]));
  const designers = team.filter((m) => m.active && (m.role === 'designer' || m.role === 'owner'));

  const handleStageSelect = async (nextStage: LeadStage) => {
    if (nextStage === lead.stage) return;
    if (nextStage === 'Lost') {
      setLostModalOpen(true);
      return;
    }
    await moveStage(lead.id, nextStage);
    toast.success(`Stage moved to ${nextStage}`);
  };

  const handleQuickAction = async (kind: 'call' | 'email' | 'whatsapp') => {
    await logActivity.mutateAsync({
      entity_type: 'lead',
      entity_id: lead.id,
      kind,
      body: `Initiated ${kind} with ${lead.name}`,
    });
  };

  const waTemplate =
    settings?.whatsapp_templates?.first_response ??
    DEFAULT_SETTINGS.whatsapp_templates.first_response;
  const waText = renderWhatsAppMessage(waTemplate, {
    name: lead.name,
    company_name: companyName,
    project_type: lead.project_type,
  });
  const waUrl = buildWhatsAppUrl(lead.phone, waText);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    await logActivity.mutateAsync({
      entity_type: 'lead',
      entity_id: lead.id,
      kind: 'note',
      body: noteBody.trim(),
    });
    setNoteBody('');
    toast.success('Note added');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/leads"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Leads</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{lead.name}</h1>
            <span
              className={cn(
                'rounded-full border px-3 py-0.5 text-xs font-semibold',
                STAGE_BADGE_STYLES[lead.stage]
              )}
            >
              {lead.stage}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Created {formatDateTimeToSecond(lead.created_at, tz)} · Updated{' '}
            {formatDateTimeToSecond(lead.updated_at, tz)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lead.phone && (
            <a
              href={`tel:${lead.phone}`}
              onClick={() => void handleQuickAction('call')}
            >
              <Button type="button" variant="outline">
                <Phone className="h-4 w-4" />
                <span>Call</span>
              </Button>
            </a>
          )}
          {lead.email && (
            <a
              href={`mailto:${lead.email}`}
              onClick={() => void handleQuickAction('email')}
            >
              <Button type="button" variant="outline">
                <Mail className="h-4 w-4" />
                <span>Email</span>
              </Button>
            </a>
          )}
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => void handleQuickAction('whatsapp')}
            >
              <Button type="button" variant="outline">
                <MessageCircle className="h-4 w-4" />
                <span>WhatsApp</span>
              </Button>
            </a>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={async () => {
              await archiveLead.mutateAsync(lead.id);
              navigate('/leads');
            }}
          >
            <Archive className="h-4 w-4" />
            <span>Archive</span>
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 cols: Lead Details & Timeline */}
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Enquiry Details</CardTitle>
              <CardDescription>Changes save automatically when you update a field.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="ld-stage">Pipeline stage</Label>
                  <Select
                    id="ld-stage"
                    value={lead.stage}
                    onChange={(e) => void handleStageSelect(e.target.value as LeadStage)}
                  >
                    {LEAD_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {stage}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Label htmlFor="ld-followup">Next follow-up *</Label>
                  <Input
                    id="ld-followup"
                    type="datetime-local"
                    defaultValue={toLocalDateTimeValue(lead.next_follow_up)}
                    onBlur={(e) => {
                      if (!e.target.value) return;
                      void updateLead.mutate({
                        id: lead.id,
                        patch: { next_follow_up: new Date(e.target.value).toISOString() },
                      });
                    }}
                  />
                </div>

                <div>
                  <Label htmlFor="ld-budget">
                    Rough budget ({currency})
                  </Label>
                  <Input
                    id="ld-budget"
                    type="number"
                    defaultValue={lead.rough_budget ?? ''}
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      void updateLead.mutate({
                        id: lead.id,
                        patch: { rough_budget: val === '' ? null : Number(val) },
                      });
                    }}
                  />
                  {lead.rough_budget !== null && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatCurrency(lead.rough_budget, currency)}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="ld-city">City</Label>
                  <Input
                    id="ld-city"
                    defaultValue={lead.city ?? ''}
                    onBlur={(e) =>
                      void updateLead.mutate({
                        id: lead.id,
                        patch: { city: e.target.value.trim() || null },
                      })
                    }
                  />
                </div>
              </div>

              {isOwner && (
                <div className="grid gap-4 sm:grid-cols-2 pt-2 border-t border-border">
                  <div>
                    <Label htmlFor="ld-owner">Assigned designer</Label>
                    <Select
                      id="ld-owner"
                      value={lead.owner_id ?? ''}
                      onChange={(e) =>
                        void updateLead.mutate({
                          id: lead.id,
                          patch: { owner_id: e.target.value || null },
                        })
                      }
                    >
                      {designers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} ({m.role})
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <Label>Share with another designer</Label>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {designers
                        .filter((d) => d.id !== lead.owner_id)
                        .map((d) => {
                          const shared = lead.shared_with?.includes(d.id) ?? false;
                          return (
                            <Button
                              key={d.id}
                              type="button"
                              size="sm"
                              variant={shared ? 'default' : 'outline'}
                              onClick={() => {
                                const next = shared
                                  ? lead.shared_with.filter((x) => x !== d.id)
                                  : [...(lead.shared_with ?? []), d.id];
                                void updateLead.mutate({
                                  id: lead.id,
                                  patch: { shared_with: next },
                                });
                              }}
                            >
                              {d.full_name}
                            </Button>
                          );
                        })}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <Label htmlFor="ld-notes">Notes</Label>
                <Textarea
                  id="ld-notes"
                  defaultValue={lead.notes ?? ''}
                  onBlur={(e) =>
                    void updateLead.mutate({
                      id: lead.id,
                      patch: { notes: e.target.value.trim() || null },
                    })
                  }
                />
              </div>
            </CardContent>
          </Card>

          {/* Activity Log */}
          <Card>
            <CardHeader>
              <CardTitle>Activity Timeline</CardTitle>
              <CardDescription>
                Calls, emails, WhatsApp messages, notes, and stage changes, newest first.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleAddNote} className="flex gap-2">
                <Input
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Log a call summary or designer note..."
                />
                <Button type="submit" disabled={!noteBody.trim() || logActivity.isPending}>
                  <Send className="h-4 w-4" />
                  <span>Add note</span>
                </Button>
              </form>

              <div className="space-y-3">
                {activities.map((act) => (
                  <div key={act.id} className="rounded-lg border border-border p-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline">{act.kind.replace('_', ' ')}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTimeToSecond(act.occurred_at, tz)}
                      </span>
                    </div>
                    <p className="text-base text-foreground">{act.body}</p>
                    <p className="text-xs text-muted-foreground">
                      By {teamMap.get(act.actor_id ?? '') ?? 'System'}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right col: Stage History Timeline (to the second) */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-primary" />
                <span>Stage Timeline</span>
              </CardTitle>
              <CardDescription>
                Exact entry, exit, and duration in each stage ({tz}).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3" data-testid="stage-timeline">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="rounded-lg border border-border bg-secondary/35 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{h.to_stage}</span>
                    <Badge variant={h.left_at ? 'neutral' : 'default'}>
                      {formatDuration(h.duration_seconds)}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Entered: {formatDateTimeToSecond(h.entered_at, tz)}
                  </p>
                  {h.left_at && (
                    <p className="text-xs text-muted-foreground">
                      Left: {formatDateTimeToSecond(h.left_at, tz)}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    By {teamMap.get(h.changed_by ?? '') ?? 'System'}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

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
    </div>
  );
}
