import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useQueryClient } from '@tanstack/react-query';
import { Columns3, Download, List, Plus, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { prefetchLeadDetail } from '@/lib/prefetch';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { cn } from '@/lib/utils';
import { useLeads, useMoveLeadStage } from './hooks';
import { LEAD_STAGES, STAGE_BADGE_STYLES, type LeadRow, type LeadStage } from './schemas';

const CsvImportModal = lazy(() =>
  import('./CsvImportModal').then((m) => ({ default: m.CsvImportModal }))
);
const LostReasonModal = lazy(() =>
  import('./LostReasonModal').then((m) => ({ default: m.LostReasonModal }))
);
const NewLeadModal = lazy(() =>
  import('./NewLeadModal').then((m) => ({ default: m.NewLeadModal }))
);

function isOverdue(lead: LeadRow): boolean {
  if (!lead.next_follow_up || lead.stage === 'Won' || lead.stage === 'Lost') return false;
  return new Date(lead.next_follow_up).getTime() < Date.now();
}

function LeadBoardCard({
  lead,
  ownerName,
  currency,
  tz,
  canSeeMoney,
  role,
  onStageChange,
}: {
  lead: LeadRow;
  ownerName: string;
  currency: string;
  tz: string;
  canSeeMoney: boolean;
  role?: import('@/lib/supabase').UserRole;
  onStageChange: (lead: LeadRow, nextStage: LeadStage) => void;
}) {
  const queryClient = useQueryClient();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
    data: { lead },
  });

  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined;
  const overdue = isOverdue(lead);

  return (
    <div
      ref={setNodeRef}
      style={style}
      onMouseEnter={() => prefetchLeadDetail(queryClient, lead.id, role)}
      onTouchStart={() => prefetchLeadDetail(queryClient, lead.id, role)}
      className={cn(
        'rounded-lg border border-border bg-card p-3.5 shadow-sm transition-shadow space-y-2.5',
        isDragging && 'opacity-70 shadow-lg ring-2 ring-primary'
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
        <button
          type="button"
          aria-label={`Drag ${lead.name}`}
          {...listeners}
          {...attributes}
          className="cursor-grab rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary active:cursor-grabbing"
        >
          Drag
        </button>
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

function StageColumn({
  stage,
  leads,
  ownerMap,
  currency,
  tz,
  canSeeMoney,
  role,
  onStageChange,
}: {
  stage: LeadStage;
  leads: LeadRow[];
  ownerMap: Map<string, string>;
  currency: string;
  tz: string;
  canSeeMoney: boolean;
  role?: import('@/lib/supabase').UserRole;
  onStageChange: (lead: LeadRow, nextStage: LeadStage) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });

  return (
    <div
      ref={setNodeRef}
      data-stage-column={stage}
      className={cn(
        'flex w-[290px] shrink-0 flex-col rounded-xl border border-border bg-secondary/45 p-3 space-y-3',
        isOver && 'border-primary bg-accent/40'
      )}
    >
      <div className="flex items-center justify-between px-1">
        <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold', STAGE_BADGE_STYLES[stage])}>
          {stage}
        </span>
        <span className="text-sm font-semibold text-muted-foreground">{leads.length}</span>
      </div>

      <div className="space-y-2.5 min-h-[120px]">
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
          />
        ))}
      </div>
    </div>
  );
}

export function LeadsPage() {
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

  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const { data: team = [] } = useTeamProfiles();
  const { data: leads = [], isLoading } = useLeads(debouncedSearch);
  const { moveStage } = useMoveLeadStage();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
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

  const handleStageChange = async (lead: LeadRow, nextStage: LeadStage) => {
    if (lead.stage === nextStage) return;
    if (nextStage === 'Proposal sent' && !lead.project_size) {
      toast.error('Set project size (Small, Medium, or Large) on the lead before moving to Proposal sent.');
      return;
    }
    if (nextStage === 'Lost') {
      setPendingLost({ lead });
      return;
    }
    await moveStage(lead.id, nextStage);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const lead = active.data.current?.lead as LeadRow | undefined;
    const targetStage = over.id as LeadStage;
    if (!lead || !LEAD_STAGES.includes(targetStage)) return;
    void handleStageChange(lead, targetStage);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Leads</h1>
          <p className="text-base text-muted-foreground">
            Track studio enquiries, follow-ups, and live pipeline stages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
          <Button type="button" variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4" />
            <span>Import CSV</span>
          </Button>
          <Button type="button" onClick={() => setNewOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>New lead</span>
          </Button>
        </div>
      </div>

      {/* Search, Filter Chips & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search leads by name, phone, email, or city..."
            className="pl-10"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              variant={filterChip === key ? 'default' : 'outline'}
              onClick={() => setFilterChip(key)}
            >
              {label}
            </Button>
          ))}

          <div className="flex rounded-md border border-border bg-card p-0.5">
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
          <div className="flex gap-4 overflow-x-auto pb-4">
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
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <div className="flex gap-4 overflow-x-auto pb-4">
            {LEAD_STAGES.map((stage) => (
              <StageColumn
                key={stage}
                stage={stage}
                leads={filteredLeads.filter((l) => l.stage === stage)}
                ownerMap={ownerMap}
                currency={currency}
                tz={tz}
                canSeeMoney={canSeeMoney}
                role={profile?.role}
                onStageChange={handleStageChange}
              />
            ))}
          </div>
        </DndContext>
      ) : (
        <div className="space-y-3">
          {filteredLeads.map((lead) => (
            <Card
              key={lead.id}
              onMouseEnter={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
              onTouchStart={() => prefetchLeadDetail(queryClient, lead.id, profile?.role)}
            >
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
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

                <div className="flex items-center gap-3">
                  {canSeeMoney && lead.rough_budget && (
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(lead.rough_budget, currency)}
                    </span>
                  )}
                  <Link to={`/leads/${lead.id}`}>
                    <Button type="button" variant="outline">
                      Open
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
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
    </div>
  );
}
