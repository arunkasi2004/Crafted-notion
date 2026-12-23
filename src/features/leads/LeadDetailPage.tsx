import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Briefcase,
  CalendarPlus,
  Clock,
  ExternalLink,
  FileText,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Ruler,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SaveIndicator } from '@/components/ui/save-indicator';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { BookVisitModal } from '@/features/visits/BookVisitModal';
import { useLeadVisits } from '@/features/visits/hooks';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import {
  DEFAULT_SIZE_THRESHOLDS,
  formatArea,
  suggestProjectSize,
  type ProjectSize,
} from '@/lib/measurements';
import { supabase } from '@/lib/supabase';
import { useDebouncedSave } from '@/lib/useDebouncedSave';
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
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const canReassignOwner = profile?.role === 'owner' || profile?.role === 'manager';

  const { data: settings } = useSettings();
  const { data: team = [] } = useTeamProfiles();
  const { leadQuery, historyQuery, activitiesQuery } = useLeadDetail(id);
  const { data: visits = [] } = useLeadVisits(id);
  const leadProposalsQuery = useQuery({
    queryKey: ['proposals', 'lead', id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('proposals')
        .select('id, project_id, version, status, title, secret_token, total_amount')
        .eq('lead_id', id!)
        .is('archived_at', null)
        .order('version', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        project_id: string | null;
        version: number;
        status: string;
        title: string;
        secret_token: string;
        total_amount: number;
      }>;
    },
    enabled: Boolean(id && canSeeMoney),
  });
  const leadProposals = leadProposalsQuery.data ?? [];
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
  const [creatingProposal, setCreatingProposal] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [converting, setConverting] = useState(false);

  const autosaveLead = useDebouncedSave<Partial<import('./schemas').LeadRow>>(
    async (patch) => {
      if (!id) return;
      await updateLead.mutateAsync({ id, patch });
    },
    400
  );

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
  const measurementUnit = settings?.measurement_unit ?? 'sqft';
  const sizeThresholds = settings?.size_thresholds ?? DEFAULT_SIZE_THRESHOLDS;
  const suggestedSize = suggestProjectSize(Number(lead.total_sq_ft ?? 0), sizeThresholds);
  const teamMap = new Map(team.map((m) => [m.id, m.full_name]));
  const designers = team.filter((m) => m.active && (m.role === 'designer' || m.role === 'owner'));

  const handleStageSelect = async (nextStage: LeadStage) => {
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

  const handleCreateLeadProposal = async () => {
    if (!lead.project_size) {
      setSizePromptMessage(
        'Choose a project size (Small, Medium, or Large) first so Crafted Notion loads the matching proposal template.'
      );
      return;
    }
    setCreatingProposal(true);
    try {
      const nextVersion =
        leadProposals.length > 0 ? Math.max(...leadProposals.map((p) => p.version)) + 1 : 1;

      const { data: tpl } = await supabase
        .from('proposal_templates')
        .select('*')
        .eq('project_size', lead.project_size)
        .eq('is_default', true)
        .limit(1)
        .maybeSingle();

      const { data: created, error } = await supabase
        .from('proposals')
        .insert({
          project_id: lead.project_id ?? null,
          lead_id: lead.id,
          version: nextVersion,
          title: `${lead.name} — ${lead.project_type} Proposal`,
          template_id: tpl?.id ?? null,
          terms: tpl?.default_terms ?? '50% booking deposit to begin.',
          payment_schedule: tpl?.default_payment_schedule ?? [],
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      const defaultItems = (tpl?.default_items ?? []) as Array<{
        kind: string;
        description: string;
        quantity: number;
        unit: string;
        unit_price: number;
        markup_percent: number;
        taxable: boolean;
      }>;
      if (defaultItems.length > 0) {
        await supabase.from('proposal_items').insert(
          defaultItems.map((it, idx) => ({
            proposal_id: created.id,
            kind: it.kind,
            description: it.description,
            quantity: it.quantity,
            unit: it.unit,
            unit_price: it.unit_price,
            markup_percent: it.markup_percent ?? 0,
            taxable: it.taxable ?? true,
            sort_order: idx,
            created_by: user?.id ?? null,
          }))
        );
      }

      void queryClient.invalidateQueries({ queryKey: ['proposals', 'lead', lead.id] });
      navigate(
        lead.project_id
          ? `/projects/${lead.project_id}/proposals/${created.id}`
          : `/proposals/${created.id}`
      );
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setCreatingProposal(false);
    }
  };

  const handleConvertToProject = async () => {
    if (lead.project_id) {
      navigate(`/projects/${lead.project_id}`);
      return;
    }
    setConverting(true);
    try {
      const { data: projectId, error } = await supabase.rpc('convert_lead', {
        p_lead_id: lead.id,
      });
      if (error) throw error;
      toast.success('Project created from lead');
      navigate(`/projects/${projectId}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setConverting(false);
    }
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
          <Button type="button" variant="outline" onClick={() => setVisitModalOpen(true)}>
            <CalendarPlus className="h-4 w-4" />
            <span>Book visit</span>
          </Button>
          <Button
            type="button"
            disabled={converting}
            onClick={() => void handleConvertToProject()}
          >
            <Briefcase className="h-4 w-4" />
            <span>{lead.project_id ? 'Open Project' : converting ? 'Creating...' : 'Create Project'}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:text-primary"
            onClick={() => setDeleteConfirmOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete</span>
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 cols: Lead Details & Timeline */}
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>Enquiry Details</CardTitle>
                <CardDescription>Changes save automatically without blocking typing.</CardDescription>
              </div>
              <SaveIndicator status={autosaveLead.status} />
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
                      <option
                        key={stage}
                        value={stage}
                        disabled={stage === 'Proposal sent' && !lead.project_size}
                      >
                        {stage}
                        {stage === 'Proposal sent' && !lead.project_size ? ' (set size first)' : ''}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Label htmlFor="ld-size">
                    Project size (Suggested: {suggestedSize})
                  </Label>
                  <Select
                    id="ld-size"
                    value={lead.project_size ?? ''}
                    onChange={(e) => {
                      const val = (e.target.value || null) as ProjectSize | null;
                      void updateLead.mutate({
                        id: lead.id,
                        patch: { project_size: val },
                      });
                    }}
                  >
                    <option value="">Not chosen yet</option>
                    <option value="Small">Small (&lt; {sizeThresholds.small_max_sqft} sq ft)</option>
                    <option value="Medium">
                      Medium ({sizeThresholds.small_max_sqft}–{sizeThresholds.medium_max_sqft} sq ft)
                    </option>
                    <option value="Large">Large (&gt; {sizeThresholds.medium_max_sqft} sq ft)</option>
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

                {canSeeMoney && (
                  <div>
                    <Label htmlFor="ld-budget">Rough budget ({currency})</Label>
                    <Input
                      id="ld-budget"
                      type="number"
                      inputMode="decimal"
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
                )}

                <div>
                  <Label htmlFor="ld-city">City</Label>
                  <Input
                    id="ld-city"
                    key={`city-${lead.id}-${lead.city ?? ''}`}
                    defaultValue={lead.city ?? ''}
                    onChange={(e) =>
                      autosaveLead.scheduleSave({ city: e.target.value.trim() || null })
                    }
                    onBlur={() => void autosaveLead.flushNow()}
                  />
                </div>
                <div>
                  <Label htmlFor="ld-expected-close">Expected close date</Label>
                  <Input
                    id="ld-expected-close"
                    type="date"
                    key={`exp-close-${lead.id}-${lead.expected_close_date ?? ''}`}
                    defaultValue={lead.expected_close_date ?? ''}
                    onChange={(e) =>
                      autosaveLead.scheduleSave({ expected_close_date: e.target.value || null })
                    }
                    onBlur={() => void autosaveLead.flushNow()}
                  />
                </div>
                <div>
                  <Label htmlFor="ld-referrer">Referrer / Partner</Label>
                  <Input
                    id="ld-referrer"
                    key={`referrer-${lead.id}-${lead.referrer_name ?? ''}`}
                    placeholder="e.g. Ar. Kavita Rao"
                    defaultValue={lead.referrer_name ?? ''}
                    onChange={(e) =>
                      autosaveLead.scheduleSave({ referrer_name: e.target.value.trim() || null })
                    }
                    onBlur={() => void autosaveLead.flushNow()}
                  />
                </div>
              </div>

              {canReassignOwner && (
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
                  key={`notes-${lead.id}`}
                  defaultValue={lead.notes ?? ''}
                  onChange={(e) =>
                    autosaveLead.scheduleSave({ notes: e.target.value.trim() || null })
                  }
                  onBlur={() => void autosaveLead.flushNow()}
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

        {/* Right col: Area & Site Visits + Stage History Timeline */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Ruler className="h-5 w-5 text-primary" />
                <span>Site Visits & Area</span>
              </CardTitle>
              <CardDescription>
                Measured area:{' '}
                <strong className="text-foreground">
                  {formatArea(Number(lead.total_sq_ft ?? 0), measurementUnit)}
                </strong>{' '}
                · Suggested: <Badge variant="outline">{suggestedSize}</Badge>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {visits.length === 0 ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">No site visits booked yet.</p>
                  <Button type="button" variant="outline" onClick={() => setVisitModalOpen(true)}>
                    <CalendarPlus className="h-4 w-4" />
                    <span>Book site visit</span>
                  </Button>
                </div>
              ) : (
                visits.map((v) => (
                  <Link
                    key={v.id}
                    to={`/visits/${v.id}`}
                    className="block rounded-lg border border-border p-3 transition-colors hover:bg-secondary/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{v.address || 'Site Visit'}</span>
                      <Badge>{v.status}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDateTimeToSecond(v.scheduled_at, tz)}
                    </p>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          {canSeeMoney && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-primary" />
                    <span>Proposals</span>
                  </CardTitle>
                  <CardDescription>
                    Sending advances this lead to Proposal sent; client signing creates the Project.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={creatingProposal}
                  onClick={() => void handleCreateLeadProposal()}
                >
                  <Plus className="h-4 w-4" />
                  <span>{creatingProposal ? 'Creating…' : 'New proposal'}</span>
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {leadProposals.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No proposals yet. Set Project size above, then click New proposal.
                  </p>
                ) : (
                  leadProposals.map((prop) => (
                    <div
                      key={prop.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-foreground">
                          {prop.title} · v{prop.version}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {prop.status} · {formatCurrency(prop.total_amount, currency)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={
                            prop.project_id
                              ? `/projects/${prop.project_id}/proposals/${prop.id}`
                              : `/proposals/${prop.id}`
                          }
                        >
                          <Button type="button" size="sm" variant="outline">
                            Open
                          </Button>
                        </Link>
                        <a href={`/p/${prop.secret_token}`} target="_blank" rel="noreferrer">
                          <Button type="button" size="sm" variant="ghost" aria-label="Preview client link">
                            <ExternalLink className="h-4 w-4" />
                          </Button>
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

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
          suggestedSize={suggestedSize}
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
          await handleConvertToProject();
          setWonConvertOpen(false);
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
          navigate('/leads');
        }}
      />

      <BookVisitModal
        open={visitModalOpen}
        onClose={() => setVisitModalOpen(false)}
        leadId={lead.id}
        leadStage={lead.stage}
        clientName={lead.name}
        clientEmail={lead.email}
        defaultAddress={lead.city ?? ''}
        ownerId={lead.owner_id}
      />
    </div>
  );
}
