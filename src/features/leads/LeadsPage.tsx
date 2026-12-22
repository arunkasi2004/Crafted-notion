import { lazy, memo, Suspense, useCallback, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  defaultDropAnimationSideEffects,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useQueryClient } from '@tanstack/react-query';
import { Columns3, Download, List, PanelRightOpen, Plus, Search, Trash2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { VirtualList } from '@/components/ui/virtual-list';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { DEFAULT_SIZE_THRESHOLDS, suggestProjectSize } from '@/lib/measurements';
import { prefetchLeadDetail } from '@/lib/prefetch';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { cn } from '@/lib/utils';
import {
  useArchiveLead,
  useInfiniteLeads,
  useLogActivity,
  useMoveLeadStage,
  useUpdateLead,
} from './hooks';
import { LEAD_STAGES, STAGE_BADGE_STYLES, type LeadRow, type LeadStage } from './schemas';
import { evaluateLeadStageTransition } from './stageTransitions';

const CsvImportModal = lazy(() =>
  import('./CsvImportModal').then((m) => ({ default: m.CsvImportModal }))
);
const LostReasonModal = lazy(() =>
  import('./LostReasonModal').then((m) => ({ default: m.LostReasonModal }))
);
const NewLeadModal = lazy(() =>
  import('./NewLeadModal').then((m) => ({ default: m.NewLeadModal }))
);
const ConfirmDeleteLeadModal = lazy(() =>
  import('./StageActionModals').then((m) => ({ default: m.ConfirmDeleteLeadModal }))
);
const ConvertedWonBlockedModal = lazy(() =>
  import('./StageActionModals').then((m) => ({ default: m.ConvertedWonBlockedModal }))
);
const PickProjectSizeModal = lazy(() =>
  import('./StageActionModals').then((m) => ({ default: m.PickProjectSizeModal }))
);
const ConfirmWonConvertModal = lazy(() =>
  import('./StageActionModals').then((m) => ({ default: m.ConfirmWonConvertModal }))
);
const ReopenLeadReasonModal = lazy(() =>
  import('./StageActionModals').then((m) => ({ default: m.ReopenLeadReasonModal }))
);
const LeadQuickDrawer = lazy(() =>
  import('./LeadQuickDrawer').then((m) => ({ default: m.LeadQuickDrawer }))
);

function isOverdue(lead: LeadRow): boolean {
  if (!lead.next_follow_up || lead.stage === 'Won' || lead.stage === 'Lost') return false;
  return new Date(lead.next_follow_up).getTime() < Date.now();
}

function LeadCardBody({
  lead,
  ownerName,
  currency,
  tz,
  canSeeMoney,
  role,
  onStageChange,
  onDeleteLead,
  onQuickInspect,
  dragHandleProps,
  isOverlay = false,
}: {
  lead: LeadRow;
  ownerName: string;
  currency: string;
  tz: string;
  canSeeMoney: boolean;
  role?: import('@/lib/supabase').UserRole;
  onStageChange: (lead: LeadRow, nextStage: LeadStage) => void;
  onDeleteLead?: (lead: LeadRow) => void;
  onQuickInspect?: (lead: LeadRow) => void;
  dragHandleProps?: Record<string, unknown>;
  isOverlay?: boolean;
}) {
  const queryClient = useQueryClient();
  const overdue = isOverdue(lead);

  return (
    <div
      className={cn(
        'cn-card-lift rounded-lg border border-border bg-card p-3.5 shadow-sm space-y-2.5',
        isOverlay && 'shadow-xl ring-2 ring-primary rotate-[0.5deg] cursor-grabbing'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          to={`/leads/${lead.id}`}
          onFocus={() => prefetchLeadDetail(queryClient, lead.id, role)}
          className="text-base font-semibold text-foreground hover:text-primary hover:underline"
        >
          {lead.name}
        </Link>
        <div className="flex shrink-0 items-center gap-0.5">
          {onQuickInspect && (
            <button
              type="button"
              aria-label={`Quick inspect ${lead.name}`}
              title="Quick inspect"
              onClick={() => onQuickInspect(lead)}
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <PanelRightOpen className="h-4 w-4" />
            </button>
          )}
          {onDeleteLead && (
            <button
              type="button"
              aria-label={`Delete ${lead.name}`}
              title="Delete lead"
              onClick={() => onDeleteLead(lead)}
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-primary"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            aria-label={`Drag ${lead.name}`}
            {...dragHandleProps}
            className="min-h-[36px] cursor-grab touch-none rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary active:cursor-grabbing"
          >
            Drag
          </button>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {lead.project_type}
        {lead.city ? ` · ${lead.city}` : ''}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline">{lead.source}</Badge>
        {overdue && <Badge>Follow-up overdue</Badge>}
        {lead.total_sq_ft > 0 && <Badge variant="neutral">{lead.total_sq_ft} sq ft</Badge>}
        {lead.project_size && <Badge variant="outline">{lead.project_size}</Badge>}
        {lead.stage === 'Won' &&
          (lead.project_id ? (
            <Link to={`/projects/${lead.project_id}`}>
              <Badge variant="success">Open Project →</Badge>
            </Link>
          ) : (
            <Badge variant="warning">Needs project</Badge>
          ))}
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border/70">
        <span>{ownerName}</span>
        {canSeeMoney ? (
          lead.rough_budget ? (
            <span className="font-semibold text-foreground tabular-nums">
              {formatCurrency(lead.rough_budget, currency)}
            </span>
          ) : (
            <span>No budget</span>
          )
        ) : (
          <span className="tabular-nums">{formatDateTimeToSecond(lead.updated_at, tz)}</span>
        )}
      </div>

      <Select
        aria-label={`Move stage for ${lead.name}`}
        value={lead.stage}
        className="min-h-[38px] text-sm"
        onChange={(e) => onStageChange(lead, e.target.value as LeadStage)}
      >
        {LEAD_STAGES.map((stage) => (
          <option key={stage} value={stage}>
            {stage}
          </option>
        ))}
      </Select>
    </div>
  );
}

const LeadBoardCard = memo(function LeadBoardCard({
  lead,
  ownerName,
  currency,
  tz,
  canSeeMoney,
  role,
  onStageChange,
  onDeleteLead,
  onQuickInspect,
}: {
  lead: LeadRow;
  ownerName: string;
  currency: string;
  tz: string;
  canSeeMoney: boolean;
  role?: import('@/lib/supabase').UserRole;
  onStageChange: (lead: LeadRow, nextStage: LeadStage) => void;
  onDeleteLead: (lead: LeadRow) => void;
  onQuickInspect: (lead: LeadRow) => void;
}) {
  const queryClient = useQueryClient();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
    data: { lead },
  });

  const style =
    !isDragging && transform ? { transform: CSS.Translate.toString(transform) } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onMouseEnter={() => prefetchLeadDetail(queryClient, lead.id, role)}
      onTouchStart={() => prefetchLeadDetail(queryClient, lead.id, role)}
      className={cn('transition-opacity duration-150', isDragging && 'opacity-25')}
    >
      <LeadCardBody
        lead={lead}
        ownerName={ownerName}
        currency={currency}
        tz={tz}
        canSeeMoney={canSeeMoney}
        role={role}
        onStageChange={onStageChange}
        onDeleteLead={onDeleteLead}
        onQuickInspect={onQuickInspect}
        dragHandleProps={{ ...listeners, ...attributes }}
      />
    </div>
  );
});

const StageColumn = memo(function StageColumn({
  stage,
  leads,
  ownerMap,
  currency,
  tz,
  canSeeMoney,
  role,
  activeDragLeadId,
  onStageChange,
  onDeleteLead,
  onQuickInspect,
}: {
  stage: LeadStage;
  leads: LeadRow[];
  ownerMap: Map<string, string>;
  currency: string;
  tz: string;
  canSeeMoney: boolean;
  role?: import('@/lib/supabase').UserRole;
  activeDragLeadId: string | null;
  onStageChange: (lead: LeadRow, nextStage: LeadStage) => void;
  onDeleteLead: (lead: LeadRow) => void;
  onQuickInspect: (lead: LeadRow) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });

  return (
    <div
      ref={setNodeRef}
      data-stage-column={stage}
      className={cn(
        'flex w-[84vw] max-w-[320px] sm:w-[290px] shrink-0 snap-center flex-col rounded-2xl sm:rounded-xl border border-border bg-secondary/45 p-3 space-y-3 transition-colors duration-150',
        isOver && 'border-primary bg-accent/40'
      )}
    >
      <div className="flex items-center justify-between px-1">
        <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold', STAGE_BADGE_STYLES[stage])}>
          {stage}
        </span>
        <span className="text-sm font-semibold text-muted-foreground tabular-nums">{leads.length}</span>
      </div>

      <div className="space-y-2.5 min-h-[120px]">
        {isOver && activeDragLeadId && !leads.some((l) => l.id === activeDragLeadId) && (
          <div className="cn-drop-placeholder h-24 rounded-lg border-2 border-dashed border-primary/50 bg-primary/5" />
        )}
        {leads.map((lead) => (
          <LeadBoardCard
            key={lead.id}
            lead={lead}
            ownerName={ownerMap.get(lead.owner_id ?? '') ?? 'Unassigned'}
            currency={currency}
            tz={tz}
            canSeeMoney={canSeeMoney}
            role={role}
            onStageChange={onStageChange}
            onDeleteLead={onDeleteLead}
            onQuickInspect={onQuickInspect}
          />
        ))}
      </div>
    </div>
  );
});

export function LeadsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [filterChip, setFilterChip] = useState<'all' | 'open' | 'overdue' | 'mine'>('all');
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [newOpen, setNewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pendingLost, setPendingLost] = useState<{ lead: LeadRow } | null>(null);
  const [pendingReopen, setPendingReopen] = useState<{ lead: LeadRow; toStage: LeadStage } | null>(
    null
  );
  const [pendingSize, setPendingSize] = useState<{ lead: LeadRow; message: string } | null>(null);
  const [pendingWonConvert, setPendingWonConvert] = useState<LeadRow | null>(null);
  const [blockedWon, setBlockedWon] = useState<{
    lead: LeadRow;
    message: string;
    projectId: string;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LeadRow | null>(null);
  const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null);
  const [activeDragLead, setActiveDragLead] = useState<LeadRow | null>(null);

  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const sizeThresholds = settings?.size_thresholds ?? DEFAULT_SIZE_THRESHOLDS;
  const { data: team = [] } = useTeamProfiles();
  const {
    data: leadPages,
    isLoading,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteLeads(debouncedSearch);
  const leads = useMemo(() => leadPages?.pages.flat() ?? [], [leadPages]);
  const { moveStage } = useMoveLeadStage();
  const updateLead = useUpdateLead();
  const logActivity = useLogActivity();
  const archiveLead = useArchiveLead();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor)
  );

  const ownerMap = useMemo(() => new Map(team.map((p) => [p.id, p.full_name])), [team]);
  const currency = settings?.currency ?? 'INR';

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (filterChip === 'open') return l.stage !== 'Won' && l.stage !== 'Lost';
      if (filterChip === 'overdue') return isOverdue(l);
      if (filterChip === 'mine') return l.owner_id === user?.id;
      return true;
    });
  }, [leads, filterChip, user?.id]);

  const leadsByStage = useMemo(() => {
    const map = new Map<LeadStage, LeadRow[]>();
    for (const s of LEAD_STAGES) map.set(s, []);
    for (const l of filteredLeads) {
      map.get(l.stage)?.push(l);
    }
    return map;
  }, [filteredLeads]);

  const handleStageChange = useCallback(
    async (lead: LeadRow, nextStage: LeadStage) => {
      const check = evaluateLeadStageTransition(lead, nextStage);
      if (check.kind === 'converted_won') {
        setBlockedWon({ lead, message: check.message, projectId: check.projectId });
        return;
      }
      if (check.kind === 'needs_reopen_reason') {
        setPendingReopen({ lead, toStage: check.toStage });
        return;
      }
      if (check.kind === 'needs_size') {
        setPendingSize({ lead, message: check.message });
        return;
      }
      if (check.kind === 'needs_lost_reason') {
        setPendingLost({ lead });
        return;
      }
      if (check.kind === 'needs_won_convert') {
        setPendingWonConvert(lead);
        return;
      }
      if (lead.stage === nextStage) return;
      await moveStage(lead.id, nextStage);
    },
    [moveStage]
  );

  const handleRequestDelete = useCallback((lead: LeadRow) => {
    setPendingDelete(lead);
  }, []);

  const handleQuickInspect = useCallback((lead: LeadRow) => {
    setDrawerLeadId(lead.id);
  }, []);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const lead = event.active.data.current?.lead as LeadRow | undefined;
    if (lead) setActiveDragLead(lead);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragLead(null);
      const { active, over } = event;
      if (!over) return;
      const lead = active.data.current?.lead as LeadRow | undefined;
      const targetStage = over.id as LeadStage;
      if (!lead || !LEAD_STAGES.includes(targetStage)) return;
      void handleStageChange(lead, targetStage);
    },
    [handleStageChange]
  );

  const handleDragCancel = useCallback(() => {
    setActiveDragLead(null);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Leads</h1>
          <p className="text-base text-muted-foreground">
            Track studio enquiries, follow-ups, and live pipeline stages.
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const headers = [
                'Name',
                'Phone',
                'Email',
                'Source',
                'Project Type',
                'Stage',
                'Project Size',
                'Sq Ft',
                'City',
                'Owner',
                ...(canSeeMoney ? ['Rough Budget'] : []),
                'Next Follow-up',
                'Stage Entered At',
                'Created At',
                'Updated At',
              ];
              const rows = filteredLeads.map((l) => [
                l.name,
                l.phone ?? '',
                l.email ?? '',
                l.source,
                l.project_type,
                l.stage,
                l.project_size ?? '',
                l.total_sq_ft,
                l.city ?? '',
                ownerMap.get(l.owner_id ?? '') ?? 'Unassigned',
                ...(canSeeMoney ? [l.rough_budget ?? ''] : []),
                l.next_follow_up ? formatDateTimeToSecond(l.next_follow_up, tz) : '',
                formatDateTimeToSecond(l.stage_entered_at, tz),
                formatDateTimeToSecond(l.created_at, tz),
                formatDateTimeToSecond(l.updated_at, tz),
              ]);
              downloadCsvFile(`crafted-notion-leads-${new Date().toISOString().slice(0, 10)}`, headers, rows);
            }}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Export CSV</span>
          </Button>
          <Button type="button" variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4 shrink-0" />
            <span>Import CSV</span>
          </Button>
          <Button
            type="button"
            className="col-span-2 sm:col-span-1"
            onClick={() => setNewOpen(true)}
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>New lead</span>
          </Button>
        </div>
      </div>

      {/* Search, Filter Chips & View Switcher */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search leads by name, phone, email, or city..."
            className="pl-10"
          />
        </div>

        <div className="no-scrollbar flex w-full flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:w-auto sm:flex-wrap sm:overflow-visible sm:pb-0">
          {(
            [
              ['all', 'All'],
              ['open', 'Open'],
              ['overdue', 'Overdue'],
              ['mine', 'Assigned to me'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              className="shrink-0"
              variant={filterChip === key ? 'default' : 'outline'}
              onClick={() => setFilterChip(key)}
            >
              {label}
            </Button>
          ))}

          <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-card p-1">
            <Button
              type="button"
              variant={viewMode === 'board' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('board')}
            >
              <Columns3 className="h-4 w-4" />
              <span>Board</span>
            </Button>
            <Button
              type="button"
              variant={viewMode === 'list' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('list')}
            >
              <List className="h-4 w-4" />
              <span>List</span>
            </Button>
          </div>
        </div>
      </div>

      {isLoading ? (
        viewMode === 'board' ? (
          <div className="no-scrollbar flex gap-3 overflow-x-auto snap-x snap-mandatory pb-4 sm:gap-4 sm:snap-none">
            {LEAD_STAGES.slice(0, 4).map((stage) => (
              <div
                key={stage}
                className="flex w-[290px] shrink-0 flex-col rounded-xl border border-border bg-secondary/45 p-3 space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <Skeleton className="h-5 w-24 rounded-full" />
                  <Skeleton className="h-4 w-6" />
                </div>
                <Skeleton className="h-36 w-full rounded-lg" />
                <Skeleton className="h-36 w-full rounded-lg" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[88px] w-full rounded-lg" />
            ))}
          </div>
        )
      ) : filteredLeads.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
            <p className="text-base text-muted-foreground">
              No leads match your current view. Add a new enquiry or share your public form.
            </p>
            <Button type="button" onClick={() => setNewOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New lead</span>
            </Button>
          </CardContent>
        </Card>
      ) : viewMode === 'board' ? (
        <DndContext
          sensors={sensors}
          autoScroll
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="no-scrollbar flex gap-3 overflow-x-auto snap-x snap-mandatory pb-4 sm:gap-4 sm:snap-none">
            {LEAD_STAGES.map((stage) => (
              <StageColumn
                key={stage}
                stage={stage}
                leads={leadsByStage.get(stage) ?? []}
                ownerMap={ownerMap}
                currency={currency}
                tz={tz}
                canSeeMoney={canSeeMoney}
                role={profile?.role}
                activeDragLeadId={activeDragLead?.id ?? null}
                onStageChange={handleStageChange}
                onDeleteLead={handleRequestDelete}
                onQuickInspect={handleQuickInspect}
              />
            ))}
          </div>
          <DragOverlay
            dropAnimation={{
              duration: 180,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              sideEffects: defaultDropAnimationSideEffects({
                styles: { active: { opacity: '0.4' } },
              }),
            }}
          >
            {activeDragLead ? (
              <div className="w-[266px]">
                <LeadCardBody
                  lead={activeDragLead}
                  ownerName={ownerMap.get(activeDragLead.owner_id ?? '') ?? 'Unassigned'}
                  currency={currency}
                  tz={tz}
                  canSeeMoney={canSeeMoney}
                  role={profile?.role}
                  onStageChange={handleStageChange}
                  isOverlay
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <VirtualList
          items={filteredLeads}
          estimateSize={96}
          getItemKey={(lead) => lead.id}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          onLoadMore={() => void fetchNextPage()}
          renderItem={(lead) => (
            <Card
              onMouseEnter={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
              onTouchStart={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
            >
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="space-y-1">
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <Link
                      to={`/leads/${lead.id}`}
                      onFocus={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
                      className="text-lg font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {lead.name}
                    </Link>
                    <span
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                        STAGE_BADGE_STYLES[lead.stage]
                      )}
                    >
                      {lead.stage}
                    </span>
                    {isOverdue(lead) && <Badge>Overdue</Badge>}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {lead.project_type} · {lead.source} · Owner:{' '}
                    {ownerMap.get(lead.owner_id ?? '') ?? 'Unassigned'} · Updated{' '}
                    {formatDateTimeToSecond(lead.updated_at, tz)}
                  </p>
                </div>

                <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
                  {canSeeMoney && lead.rough_budget && (
                    <span className="font-semibold tabular-nums mr-1">
                      {formatCurrency(lead.rough_budget, currency)}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleQuickInspect(lead)}
                  >
                    <PanelRightOpen className="h-4 w-4" />
                    <span>Inspect</span>
                  </Button>
                  <Link to={`/leads/${lead.id}`}>
                    <Button type="button" variant="outline">
                      Open
                    </Button>
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Delete ${lead.name}`}
                    title="Delete lead"
                    onClick={() => handleRequestDelete(lead)}
                    className="text-muted-foreground hover:text-primary"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        />
      )}

      {newOpen && (
        <Suspense fallback={null}>
          <NewLeadModal open={newOpen} onClose={() => setNewOpen(false)} />
        </Suspense>
      )}
      {importOpen && (
        <Suspense fallback={null}>
          <CsvImportModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            existingLeads={leads}
          />
        </Suspense>
      )}
      {pendingLost && (
        <Suspense fallback={null}>
          <LostReasonModal
            open={Boolean(pendingLost)}
            leadName={pendingLost.lead.name}
            onCancel={() => setPendingLost(null)}
            onConfirm={async (reason) => {
              await moveStage(pendingLost.lead.id, 'Lost', reason);
              setPendingLost(null);
            }}
          />
        </Suspense>
      )}
      {pendingReopen && (
        <Suspense fallback={null}>
          <ReopenLeadReasonModal
            open={Boolean(pendingReopen)}
            leadName={pendingReopen.lead.name}
            fromStage={pendingReopen.lead.stage}
            toStage={pendingReopen.toStage}
            existingFollowUp={pendingReopen.lead.next_follow_up}
            onCancel={() => setPendingReopen(null)}
            onConfirm={async (reason, nextFollowUpIso) => {
              const target = pendingReopen;
              await moveStage(target.lead.id, target.toStage, undefined, {
                next_follow_up: nextFollowUpIso,
                lost_reason: null,
              });
              logActivity.mutate({
                entity_type: 'lead',
                entity_id: target.lead.id,
                kind: 'stage_change',
                body: `Reopened from ${target.lead.stage} to ${target.toStage}: ${reason}`,
              });
              setPendingReopen(null);
            }}
          />
        </Suspense>
      )}
      {pendingSize && (
        <Suspense fallback={null}>
          <PickProjectSizeModal
            open={Boolean(pendingSize)}
            leadName={pendingSize.lead.name}
            message={pendingSize.message}
            suggestedSize={suggestProjectSize(Number(pendingSize.lead.total_sq_ft ?? 0), sizeThresholds)}
            onCancel={() => setPendingSize(null)}
            onPickSize={async (size) => {
              const target = pendingSize.lead;
              await updateLead.mutateAsync({ id: target.id, patch: { project_size: size } });
              await moveStage(target.id, 'Proposal sent');
              setPendingSize(null);
            }}
          />
        </Suspense>
      )}
      {pendingWonConvert && (
        <Suspense fallback={null}>
          <ConfirmWonConvertModal
            open={Boolean(pendingWonConvert)}
            leadName={pendingWonConvert.name}
            onCancel={() => setPendingWonConvert(null)}
            onMarkWonOnly={async () => {
              const target = pendingWonConvert;
              await moveStage(target.id, 'Won');
              setPendingWonConvert(null);
            }}
            onCreateProjectAndWin={async () => {
              const target = pendingWonConvert;
              try {
                const { data: projectId, error } = await supabase.rpc('convert_lead', {
                  p_lead_id: target.id,
                });
                if (error) throw error;
                setPendingWonConvert(null);
                void queryClient.invalidateQueries({ queryKey: ['leads'] });
                void queryClient.invalidateQueries({ queryKey: ['projects'] });
                void queryClient.invalidateQueries({ queryKey: ['clients'] });
                toast.success('Project created & lead marked Won', {
                  action: projectId
                    ? {
                        label: 'Open Project',
                        onClick: () => navigate(`/projects/${projectId}`),
                      }
                    : undefined,
                });
              } catch (err) {
                toast.error(humanizeDbError(err));
              }
            }}
          />
        </Suspense>
      )}
      {blockedWon && (
        <Suspense fallback={null}>
          <ConvertedWonBlockedModal
            open={Boolean(blockedWon)}
            leadName={blockedWon.lead.name}
            message={blockedWon.message}
            projectId={blockedWon.projectId}
            onClose={() => setBlockedWon(null)}
          />
        </Suspense>
      )}
      {pendingDelete && (
        <Suspense fallback={null}>
          <ConfirmDeleteLeadModal
            open={Boolean(pendingDelete)}
            leadName={pendingDelete.name}
            hasProject={Boolean(pendingDelete.project_id)}
            deleting={archiveLead.isPending}
            onCancel={() => setPendingDelete(null)}
            onConfirm={async () => {
              const idToDelete = pendingDelete.id;
              await archiveLead.mutateAsync(idToDelete);
              setPendingDelete(null);
            }}
          />
        </Suspense>
      )}
      {drawerLeadId && (
        <Suspense fallback={null}>
          <LeadQuickDrawer leadId={drawerLeadId} onClose={() => setDrawerLeadId(null)} />
        </Suspense>
      )}
    </div>
  );
}
