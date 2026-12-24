import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Clock, Copy, Download, Edit3, ExternalLink, FileText, Plus, Trash2, Upload, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmArchiveModal } from '@/components/ui/confirm-archive-modal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { SlidingTabs } from '@/components/ui/motion';
import { SaveIndicator } from '@/components/ui/save-indicator';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StorageImage } from '@/components/ui/storage-image';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useProjectFinancials } from '@/features/finance/hooks';
import { formatDuration } from '@/features/leads/schemas';
import { useProjectOrderSummaries } from '@/features/orders/hooks';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { compressImageForUpload } from '@/lib/imageCompression';
import { formatArea, parseFeetInches } from '@/lib/measurements';
import { prefetchProposal } from '@/lib/prefetch';
import { supabase } from '@/lib/supabase';
import { useDebouncedSave } from '@/lib/useDebouncedSave';
import {
  useArchiveProject,
  useProjectDetail,
  useProjectStageHistory,
  useUpdateProject,
} from './hooks';
import {
  ProjectBudgetBar,
  ProjectStageStepper,
  ProjectTargetBadge,
} from './ProjectStageStepper';
import { PROJECT_STAGES, type ProjectRow, type ProjectStage } from './schemas';

const loadBoardsTab = () =>
  import('@/features/boards/ProjectBoardsTab').then((m) => ({ default: m.ProjectBoardsTab }));
const loadChangesTab = () =>
  import('@/features/finance/ProjectChangesTab').then((m) => ({ default: m.ProjectChangesTab }));
const loadInvoicesTab = () =>
  import('@/features/finance/ProjectInvoicesTab').then((m) => ({ default: m.ProjectInvoicesTab }));
const loadScheduleTab = () =>
  import('@/features/schedule/ProjectScheduleTab').then((m) => ({ default: m.ProjectScheduleTab }));
const loadEstimatorModal = () =>
  import('@/features/orders/MaterialEstimatorModal').then((m) => ({
    default: m.MaterialEstimatorModal,
  }));
const loadDrawingsTab = () =>
  import('@/features/estimating/ProjectDrawingsTab').then((m) => ({
    default: m.ProjectDrawingsTab,
  }));
const loadEstimatesTab = () =>
  import('@/features/estimating/ProjectEstimatesTab').then((m) => ({
    default: m.ProjectEstimatesTab,
  }));
const loadBoqTab = () =>
  import('@/features/estimating/ProjectBoqTab').then((m) => ({
    default: m.ProjectBoqTab,
  }));
const loadSiteOpsTab = () =>
  import('@/features/site/ProjectSiteOpsTab').then((m) => ({
    default: m.ProjectSiteOpsTab,
  }));
const loadDesignerWorkspace = () =>
  import('./DesignerRoomWorkspace').then((m) => ({
    default: m.DesignerRoomWorkspace,
  }));

const ProjectBoardsTab = lazy(loadBoardsTab);
const ProjectChangesTab = lazy(loadChangesTab);
const ProjectInvoicesTab = lazy(loadInvoicesTab);
const ProjectScheduleTab = lazy(loadScheduleTab);
const MaterialEstimatorModal = lazy(loadEstimatorModal);
const ProjectDrawingsTab = lazy(loadDrawingsTab);
const ProjectEstimatesTab = lazy(loadEstimatesTab);
const ProjectBoqTab = lazy(loadBoqTab);
const ProjectSiteOpsTab = lazy(loadSiteOpsTab);
const DesignerRoomWorkspace = lazy(loadDesignerWorkspace);

const TABS = [
  'Overview',
  'Rooms',
  'Drawings',
  'Estimates',
  'BOQ',
  'Proposals',
  'Boards',
  'Orders',
  'Schedule',
  'Site Ops',
  'Changes',
  'Invoices',
  'Files',
] as const;

type ProjectTab = (typeof TABS)[number];

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<ProjectTab>('Overview');
  const [creatingProposal, setCreatingProposal] = useState(false);
  const [estimatorOpen, setEstimatorOpen] = useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);

  const [newRoom, setNewRoom] = useState({ name: '', length: '', width: '', height: '10 ft' });
  const [editingRoom, setEditingRoom] = useState<{
    id: string;
    name: string;
    length: string;
    width: string;
    height: string;
  } | null>(null);

  const { data: settings } = useSettings();
  const { data: team = [] } = useTeamProfiles();
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m.full_name])), [team]);
  const {
    projectQuery,
    clientQuery,
    roomsQuery,
    proposalsQuery,
    attachmentsQuery,
  } = useProjectDetail(id);
  const { data: stageHistory = [] } = useProjectStageHistory(id);
  const { data: financials } = useProjectFinancials(id);
  const { data: projectOrders = [] } = useProjectOrderSummaries(id);
  const updateProject = useUpdateProject();
  const archiveProject = useArchiveProject();
  const autosaveProject = useDebouncedSave<Partial<ProjectRow>>(
    async (patch) => {
      if (!id) return;
      await updateProject.mutateAsync({ id, patch });
    },
    400
  );

  const project = projectQuery.data;
  const client = clientQuery.data;
  const rooms = roomsQuery.data ?? [];
  const proposals = proposalsQuery.data ?? [];
  const attachments = useMemo(() => attachmentsQuery.data ?? [], [attachmentsQuery.data]);

  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const unit = settings?.measurement_unit ?? 'sqft';

  const handleCreateProposal = async () => {
    if (!project) return;
    setCreatingProposal(true);
    try {
      const nextVersion =
        proposals.length > 0 ? Math.max(...proposals.map((p) => p.version)) + 1 : 1;

      const { data: tpl } = await supabase
        .from('proposal_templates')
        .select('*')
        .eq('project_size', project.size ?? 'Medium')
        .eq('is_default', true)
        .limit(1)
        .maybeSingle();

      const { data: created, error } = await supabase
        .from('proposals')
        .insert({
          project_id: project.id,
          lead_id: project.lead_id,
          version: nextVersion,
          title: `${project.name} — Proposal`,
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

      void queryClient.invalidateQueries({ queryKey: ['proposals', 'project', project.id] });
      navigate(`/projects/${project.id}/proposals/${created.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create proposal');
    } finally {
      setCreatingProposal(false);
    }
  };

  const handleDuplicateProposal = async (proposalId: string) => {
    try {
      const { data: newId, error } = await supabase.rpc('create_proposal_version', {
        p_proposal_id: proposalId,
      });
      if (error) throw error;
      toast.success('New draft version created');
      void queryClient.invalidateQueries({ queryKey: ['proposals', 'project', project?.id] });
      navigate(`/projects/${project?.id}/proposals/${newId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not duplicate proposal');
    }
  };

  const handleAddRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    const len = parseFeetInches(newRoom.length);
    const wid = parseFeetInches(newRoom.width);
    const ht = parseFeetInches(newRoom.height) ?? 0;
    if (!newRoom.name.trim() || len === null || wid === null) {
      toast.error('Enter room name, length, and width');
      return;
    }

    const { error } = await supabase.from('rooms').insert({
      project_id: project.id,
      lead_id: project.lead_id,
      name: newRoom.name.trim(),
      length_ft: len,
      width_ft: wid,
      height_ft: ht,
      measured_by: user?.id ?? null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setNewRoom({ name: '', length: '', width: '', height: '10 ft' });
    void queryClient.invalidateQueries({ queryKey: ['rooms', 'project', project.id] });
    toast.success('Room added');
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file || !project) return;
    try {
      const compressed = await compressImageForUpload(file);
      const path = `project/${project.id}/${Date.now()}-${file.name.replace(/\.[^.]+$/, '')}.webp`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp' });
      if (upErr) throw upErr;

      await supabase.from('attachments').insert({
        entity_type: 'project',
        entity_id: project.id,
        storage_path: path,
        kind: 'photo',
        caption: file.name,
        file_size_bytes: compressed.sizeBytes,
        created_by: user?.id ?? null,
      });

      void queryClient.invalidateQueries({ queryKey: ['attachments', 'project', project.id] });
      toast.success('File uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  if (projectQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  if (!project) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-4">
          <p className="text-base text-muted-foreground">Project not found.</p>
          <Link to="/projects">
            <Button>Back to Projects</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const role = profile?.role;
  const canSeeMoney = role === 'owner' || role === 'manager' || role === 'accountant';
  const isSiteEngineer = role === 'site_engineer';
  const designerWorkspaceEnabled = true;

  const visibleTabs = TABS.filter((t) => {
    if (canSeeMoney) return true;
    if (isSiteEngineer) {
      return t !== 'Estimates' && t !== 'Proposals' && t !== 'Orders' && t !== 'Invoices';
    }
    return t !== 'Proposals' && t !== 'Invoices';
  });

  const totalArea = rooms.reduce((sum, r) => sum + Number(r.floor_sq_ft), 0);
  const budgetTotal = financials ? Number(financials.budget_total) : Number(project.budget);
  const spent = financials ? Number(financials.spent_total) : 0;
  const remaining = financials ? Number(financials.remaining_amount) : budgetTotal - spent;
  const percentUsed = financials ? Number(financials.percent_used) : 0;
  const over90 = financials ? financials.over_90_percent : false;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Projects</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{project.name}</h1>
            <Badge>{project.stage}</Badge>
            {project.size && <Badge variant="outline">{project.size}</Badge>}
            <ProjectTargetBadge targetDate={project.target_date} />
          </div>
          <p className="text-sm text-muted-foreground">
            {client?.name ?? 'Client'} · {project.site_address ?? client?.site_address ?? 'Address pending'} · Updated{' '}
            {formatDateTimeToSecond(project.updated_at, tz)}
          </p>
        </div>

        {!isSiteEngineer && (
          <div className="flex flex-wrap gap-2">
            {canSeeMoney && (
              <Button type="button" disabled={creatingProposal} onClick={() => void handleCreateProposal()}>
                <Plus className="h-4 w-4" />
                <span>{creatingProposal ? 'Creating...' : 'New proposal'}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground hover:text-primary"
              onClick={() => setDeleteProjectOpen(true)}
            >
              <Archive className="h-4 w-4" />
              <span>Archive</span>
            </Button>
          </div>
        )}
      </div>

      {/* 6-Stage Progress Stepper */}
      <ProjectStageStepper
        currentStage={project.stage}
        editable={!isSiteEngineer}
        onSelectStage={(nextStage) =>
          void updateProject.mutate({ id: project.id, patch: { stage: nextStage } })
        }
      />

      {/* Summary Strip: Financials shown strictly to Owner & Manager */}
      {canSeeMoney && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-3">
                <CardDescription className="text-sm">Budget</CardDescription>
                <CardTitle className="text-xl sm:text-2xl tabular-nums">
                  {formatCurrency(budgetTotal, currency)}
                </CardTitle>
                {financials && Number(financials.approved_change_orders_total) !== 0 && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Includes {Number(financials.approved_change_orders_total) >= 0 ? '+' : ''}
                    {formatCurrency(financials.approved_change_orders_total, currency)} approved COs
                  </p>
                )}
              </CardHeader>
            </Card>
            <Card className={over90 ? 'border-primary/60' : undefined}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardDescription className="text-sm">Spent ({percentUsed}%)</CardDescription>
                  {over90 && <Badge>90%+ Budget</Badge>}
                </div>
                <CardTitle className="text-xl sm:text-2xl tabular-nums">
                  {formatCurrency(spent, currency)}
                </CardTitle>
                {financials && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    POs {formatCurrency(financials.paid_po_total, currency)} + Labour{' '}
                    {formatCurrency(financials.labour_cost_total, currency)}
                  </p>
                )}
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-3">
                <CardDescription className="text-sm">Remaining</CardDescription>
                <CardTitle
                  className={`text-xl sm:text-2xl tabular-nums ${remaining < 0 ? 'text-primary' : ''}`}
                >
                  {formatCurrency(remaining, currency)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-3">
                <CardDescription className="text-sm">Next task</CardDescription>
                <CardTitle className="text-base font-medium">
                  {proposals.some((p) => p.status === 'Accepted')
                    ? 'Proceed with Procurement'
                    : proposals.some((p) => p.status === 'Sent')
                      ? 'Awaiting client proposal signature'
                      : 'Build and send proposal'}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>
          <ProjectBudgetBar percentUsed={percentUsed} over90={over90} />
        </div>
      )}

      {designerWorkspaceEnabled && (
        <Suspense fallback={<Skeleton className="h-36 w-full rounded-xl" />}>
          <DesignerRoomWorkspace
            projectId={project.id}
            rooms={rooms}
            unit={unit}
            canEditBoards={!isSiteEngineer}
            onOpenTab={(nextTab) => setActiveTab(nextTab)}
          />
        </Suspense>
      )}

      {/* Underlined Role-Scoped Tabs with GPU Sliding Indicator */}
      <SlidingTabs
        tabs={visibleTabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Project sections"
        onPrefetch={(tab) => {
          if (tab === 'Boards') void loadBoardsTab();
          else if (tab === 'Changes') void loadChangesTab();
          else if (tab === 'Invoices') void loadInvoicesTab();
          else if (tab === 'Schedule') void loadScheduleTab();
        }}
      />

      {/* Tab Content */}
      {activeTab === 'Overview' && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>Project Details</CardTitle>
                <CardDescription>Changes save automatically without blocking typing.</CardDescription>
              </div>
              <SaveIndicator status={autosaveProject.status} />
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="p-stage">Stage</Label>
                  <Select
                    id="p-stage"
                    value={project.stage}
                    onChange={(e) =>
                      void updateProject.mutate({
                        id: project.id,
                        patch: { stage: e.target.value as ProjectStage },
                      })
                    }
                  >
                    {PROJECT_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="p-size">Project size</Label>
                  <Select
                    id="p-size"
                    value={project.size ?? 'Medium'}
                    onChange={(e) =>
                      void updateProject.mutate({
                        id: project.id,
                        patch: { size: e.target.value as 'Small' | 'Medium' | 'Large' },
                      })
                    }
                  >
                    <option value="Small">Small</option>
                    <option value="Medium">Medium</option>
                    <option value="Large">Large</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="p-start">Start date</Label>
                  <Input
                    id="p-start"
                    type="date"
                    defaultValue={project.start_date ?? ''}
                    onBlur={(e) =>
                      void updateProject.mutate({
                        id: project.id,
                        patch: { start_date: e.target.value || null },
                      })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="p-target">Target handover</Label>
                  <Input
                    id="p-target"
                    type="date"
                    defaultValue={project.target_date ?? ''}
                    onBlur={(e) =>
                      void updateProject.mutate({
                        id: project.id,
                        patch: { target_date: e.target.value || null },
                      })
                    }
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="p-notes">Notes</Label>
                <Textarea
                  id="p-notes"
                  key={`pnotes-${project.id}`}
                  defaultValue={project.notes ?? ''}
                  onChange={(e) =>
                    autosaveProject.scheduleSave({ notes: e.target.value.trim() || null })
                  }
                  onBlur={() => void autosaveProject.flushNow()}
                />
              </div>
            </CardContent>
          </Card>

          {canSeeMoney && team.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-primary" />
                  <span>Project Team &amp; Members</span>
                </CardTitle>
                <CardDescription>
                  Assign project owner and members (Designers / Site Engineers see assigned projects only).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="max-w-xs">
                  <Label htmlFor="p-owner">Project lead</Label>
                  <Select
                    id="p-owner"
                    value={project.owner_id ?? ''}
                    onChange={(e) =>
                      void updateProject.mutate({
                        id: project.id,
                        patch: { owner_id: e.target.value || null },
                      })
                    }
                  >
                    <option value="">Unassigned</option>
                    {team
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} ({m.role})
                        </option>
                      ))}
                  </Select>
                </div>

                <div>
                  <Label>Assigned members</Label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {team
                      .filter((m) => m.active && m.id !== project.owner_id)
                      .map((m) => {
                        const isMember = project.member_ids?.includes(m.id) ?? false;
                        return (
                          <Button
                            key={m.id}
                            type="button"
                            size="sm"
                            variant={isMember ? 'default' : 'outline'}
                            onClick={() => {
                              const current = project.member_ids ?? [];
                              const next = isMember
                                ? current.filter((x) => x !== m.id)
                                : [...current, m.id];
                              void updateProject.mutate({
                                id: project.id,
                                patch: { member_ids: next },
                              });
                            }}
                          >
                            {m.full_name} ({m.role})
                          </Button>
                        );
                      })}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {stageHistory.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="h-5 w-5 text-primary" />
                  <span>Stage Timeline</span>
                </CardTitle>
                <CardDescription>
                  Every stage change recorded to the second in {tz}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {stageHistory.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/30 p-3 text-sm"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-foreground">
                        {h.from_stage ? `${h.from_stage} → ${h.to_stage}` : h.to_stage}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Entered {formatDateTimeToSecond(h.entered_at, tz)}
                        {h.left_at ? ` · Left ${formatDateTimeToSecond(h.left_at, tz)}` : ''}
                        {' · By '}
                        {teamMap.get(h.changed_by ?? '') ?? 'System'}
                      </p>
                    </div>
                    <Badge variant={h.left_at ? 'neutral' : 'default'}>
                      {formatDuration(h.duration_seconds)}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {activeTab === 'Rooms' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
              <div>
                <CardTitle>Rooms ({formatArea(totalArea, unit)} total)</CardTitle>
                <CardDescription>Add rooms with feet-and-inches dimensions (e.g. 14 ft 6 in).</CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  downloadCsvFile(
                    `project-rooms-${project.id}`,
                    ['Room', 'Length (ft)', 'Width (ft)', 'Height (ft)', 'Floor Sq Ft', 'Wall Sq Ft', 'Updated At'],
                    rooms.map((r) => [
                      r.name,
                      r.length_ft,
                      r.width_ft,
                      r.height_ft,
                      r.floor_sq_ft,
                      r.wall_sq_ft,
                      formatDateTimeToSecond(r.measured_at, tz),
                    ])
                  )
                }
              >
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleAddRoom} className="grid gap-3 sm:grid-cols-5 items-end">
                <div>
                  <Label htmlFor="pr-rm-name">Room</Label>
                  <Input
                    id="pr-rm-name"
                    value={newRoom.name}
                    onChange={(e) => setNewRoom((r) => ({ ...r, name: e.target.value }))}
                    placeholder="Kitchen"
                  />
                </div>
                <div>
                  <Label htmlFor="pr-rm-l">Length</Label>
                  <Input
                    id="pr-rm-l"
                    value={newRoom.length}
                    onChange={(e) => setNewRoom((r) => ({ ...r, length: e.target.value }))}
                    placeholder="12 ft 6 in"
                  />
                </div>
                <div>
                  <Label htmlFor="pr-rm-w">Width</Label>
                  <Input
                    id="pr-rm-w"
                    value={newRoom.width}
                    onChange={(e) => setNewRoom((r) => ({ ...r, width: e.target.value }))}
                    placeholder="10 ft"
                  />
                </div>
                <div>
                  <Label htmlFor="pr-rm-h">Height</Label>
                  <Input
                    id="pr-rm-h"
                    value={newRoom.height}
                    onChange={(e) => setNewRoom((r) => ({ ...r, height: e.target.value }))}
                    placeholder="10 ft"
                  />
                </div>
                <Button type="submit">Add room</Button>
              </form>

              <div className="space-y-2">
                {rooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3.5"
                  >
                    <div>
                      <p className="font-semibold">{r.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {r.length_ft} ft × {r.width_ft} ft (H {r.height_ft} ft)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral">Floor: {formatArea(r.floor_sq_ft, unit)}</Badge>
                      <Badge variant="outline">Wall: {formatArea(r.wall_sq_ft, unit)}</Badge>
                      {!isSiteEngineer && (
                        <>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${r.name}`}
                            onClick={() =>
                              setEditingRoom({
                                id: r.id,
                                name: r.name,
                                length: String(r.length_ft),
                                width: String(r.width_ft),
                                height: String(r.height_ft),
                              })
                            }
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Archive ${r.name}`}
                            className="text-muted-foreground hover:text-primary"
                            onClick={async () => {
                              const { error } = await supabase
                                .from('rooms')
                                .update({ archived_at: new Date().toISOString() })
                                .eq('id', r.id);
                              if (error) {
                                toast.error(error.message);
                                return;
                              }
                              void queryClient.invalidateQueries({ queryKey: ['rooms', 'project', project.id] });
                              toast(`Archived "${r.name}"`, {
                                duration: 10_000,
                                action: {
                                  label: 'Undo',
                                  onClick: async () => {
                                    await supabase.from('rooms').update({ archived_at: null }).eq('id', r.id);
                                    void queryClient.invalidateQueries({ queryKey: ['rooms', 'project', project.id] });
                                  },
                                },
                              });
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'Proposals' && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Proposals & Versions</CardTitle>
              <CardDescription>
                Sending freezes a version; editing creates a new draft version automatically.
              </CardDescription>
            </div>
            <Button type="button" disabled={creatingProposal} onClick={() => void handleCreateProposal()}>
              <Plus className="h-4 w-4" />
              <span>New proposal</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {proposals.length === 0 ? (
              <p className="text-base text-muted-foreground">No proposals yet.</p>
            ) : (
              proposals.map((prop) => (
                <div
                  key={prop.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {prop.title} (v{prop.version})
                      </span>
                      <Badge>{prop.status}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      Total: {formatCurrency(prop.total_amount, currency)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/projects/${project.id}/proposals/${prop.id}`}
                      onMouseEnter={() => prefetchProposal(queryClient, prop.id)}
                      onFocus={() => prefetchProposal(queryClient, prop.id)}
                      onTouchStart={() => prefetchProposal(queryClient, prop.id)}
                    >
                      <Button type="button" variant="outline">
                        <FileText className="h-4 w-4" />
                        <span>Open</span>
                      </Button>
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleDuplicateProposal(prop.id)}
                    >
                      <Copy className="h-4 w-4" />
                      <span>New version</span>
                    </Button>
                    <a href={`/p/${prop.secret_token}`} target="_blank" rel="noreferrer">
                      <Button type="button" variant="ghost">
                        <ExternalLink className="h-4 w-4" />
                        <span>Client link</span>
                      </Button>
                    </a>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'Invoices' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectInvoicesTab
            projectId={project.id}
            projectName={project.name}
            client={client}
            proposals={proposals}
          />
        </Suspense>
      )}

      {activeTab === 'Files' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Project Files</CardTitle>
              <CardDescription>Images compress automatically to &le;1600px WebP.</CardDescription>
            </div>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-4 py-2 text-base font-medium hover:bg-secondary">
              <Upload className="h-4 w-4" />
              <span>Upload image</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => void handleFileUpload(e.target.files?.[0])}
              />
            </label>
          </CardHeader>
          <CardContent>
            {attachments.length === 0 ? (
              <p className="text-base text-muted-foreground">No files uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {attachments.map((att) => (
                  <div key={att.id} className="overflow-hidden rounded-lg border border-border">
                    <StorageImage
                      path={att.storage_path}
                      alt={att.caption ?? 'Project file'}
                      width={400}
                      height={260}
                      className="h-32 w-full"
                    />
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                      <p className="truncate text-xs text-muted-foreground">
                        {att.caption ?? att.kind}
                      </p>
                      {!isSiteEngineer && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Archive ${att.caption ?? att.kind}`}
                          className="h-7 w-7 min-h-[28px] min-w-[28px] shrink-0 text-muted-foreground hover:text-primary"
                          onClick={async () => {
                            const { error } = await supabase
                              .from('attachments')
                              .update({ archived_at: new Date().toISOString() })
                              .eq('id', att.id);
                            if (error) {
                              toast.error(error.message);
                              return;
                            }
                            void queryClient.invalidateQueries({ queryKey: ['attachments', 'project', project.id] });
                            toast('File archived', {
                              duration: 10_000,
                              action: {
                                label: 'Undo',
                                onClick: async () => {
                                  await supabase.from('attachments').update({ archived_at: null }).eq('id', att.id);
                                  void queryClient.invalidateQueries({ queryKey: ['attachments', 'project', project.id] });
                                },
                              },
                            });
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'Boards' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectBoardsTab projectId={project.id} rooms={rooms} />
        </Suspense>
      )}

      {activeTab === 'Orders' && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Project Purchase Orders</CardTitle>
              <CardDescription>
                Orders linked to this project. Use Material Estimator to add calculated quantities to a Proposal or PO.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  downloadCsvFile(
                    `project-orders-${project.id}`,
                    ['PO #', 'Vendor', 'Items', 'Expected Delivery', 'Status', 'Created At'],
                    projectOrders.map((po) => [
                      po.po_number,
                      po.vendor_name ?? '',
                      po.item_count,
                      po.expected_delivery_date ?? '',
                      po.status,
                      formatDateTimeToSecond(po.created_at, tz),
                    ])
                  )
                }
              >
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </Button>
              <Button type="button" variant="outline" onClick={() => setEstimatorOpen(true)}>
                Estimate materials
              </Button>
              {canSeeMoney && (
                <Link to="/orders">
                  <Button type="button">Manage in Orders</Button>
                </Link>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {projectOrders.length === 0 ? (
              <p className="text-base text-muted-foreground">
                No purchase orders for this project yet.
              </p>
            ) : (
              projectOrders.map((po) => (
                <div
                  key={po.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
                >
                  <div>
                    <p className="font-semibold">
                      {po.po_number} · {po.vendor_name ?? 'Vendor'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {po.item_count} line(s) · Expected delivery:{' '}
                      {po.expected_delivery_date ?? 'TBD'}
                    </p>
                  </div>
                  <Badge>{po.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'Drawings' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectDrawingsTab projectId={project.id} />
        </Suspense>
      )}

      {activeTab === 'Estimates' && !isSiteEngineer && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectEstimatesTab
            projectId={project.id}
            onConvertedToBoq={() => setActiveTab('BOQ')}
          />
        </Suspense>
      )}

      {activeTab === 'BOQ' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectBoqTab projectId={project.id} />
        </Suspense>
      )}

      {activeTab === 'Schedule' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectScheduleTab projectId={project.id} projectName={project.name} rooms={rooms} />
        </Suspense>
      )}

      {activeTab === 'Site Ops' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectSiteOpsTab projectId={project.id} projectName={project.name} />
        </Suspense>
      )}

      {activeTab === 'Changes' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <ProjectChangesTab
            projectId={project.id}
            projectName={project.name}
            clientName={client?.name}
            clientPhone={client?.phone}
          />
        </Suspense>
      )}

      {estimatorOpen && (
        <Suspense fallback={null}>
          <MaterialEstimatorModal
            open={estimatorOpen}
            onClose={() => setEstimatorOpen(false)}
            defaultProjectId={project.id}
          />
        </Suspense>
      )}

      <Modal
        open={Boolean(editingRoom)}
        onClose={() => setEditingRoom(null)}
        title="Edit room dimensions"
      >
        {editingRoom && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const len = parseFeetInches(editingRoom.length);
              const wid = parseFeetInches(editingRoom.width);
              const ht = parseFeetInches(editingRoom.height) ?? 0;
              if (!editingRoom.name.trim() || len === null || wid === null) {
                toast.error('Enter valid room name, length, and width');
                return;
              }
              const { error } = await supabase
                .from('rooms')
                .update({
                  name: editingRoom.name.trim(),
                  length_ft: len,
                  width_ft: wid,
                  height_ft: ht,
                })
                .eq('id', editingRoom.id);
              if (error) {
                toast.error(error.message);
                return;
              }
              setEditingRoom(null);
              void queryClient.invalidateQueries({ queryKey: ['rooms', 'project', project.id] });
              toast.success('Room updated');
            }}
          >
            <div>
              <Label htmlFor="edit-rm-name">Room name *</Label>
              <Input
                id="edit-rm-name"
                value={editingRoom.name}
                onChange={(e) =>
                  setEditingRoom((r) => (r ? { ...r, name: e.target.value } : null))
                }
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="edit-rm-l">Length *</Label>
                <Input
                  id="edit-rm-l"
                  value={editingRoom.length}
                  onChange={(e) =>
                    setEditingRoom((r) => (r ? { ...r, length: e.target.value } : null))
                  }
                />
              </div>
              <div>
                <Label htmlFor="edit-rm-w">Width *</Label>
                <Input
                  id="edit-rm-w"
                  value={editingRoom.width}
                  onChange={(e) =>
                    setEditingRoom((r) => (r ? { ...r, width: e.target.value } : null))
                  }
                />
              </div>
              <div>
                <Label htmlFor="edit-rm-h">Height</Label>
                <Input
                  id="edit-rm-h"
                  value={editingRoom.height}
                  onChange={(e) =>
                    setEditingRoom((r) => (r ? { ...r, height: e.target.value } : null))
                  }
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditingRoom(null)}>
                Cancel
              </Button>
              <Button type="submit">Save room</Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmArchiveModal
        open={deleteProjectOpen}
        title="Archive project?"
        entityName={project.name}
        warning="This removes the project from active dashboards while preserving proposals, invoices, and audit logs."
        confirmLabel="Archive project"
        busy={archiveProject.isPending}
        onCancel={() => setDeleteProjectOpen(false)}
        onConfirm={async () => {
          await archiveProject.mutateAsync(project.id);
          setDeleteProjectOpen(false);
          navigate('/projects');
        }}
      />
    </div>
  );
}
