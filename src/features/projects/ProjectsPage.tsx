import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useClients } from '@/features/clients/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { prefetchProjectDetail } from '@/lib/prefetch';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { navigateWithTransition } from '@/lib/viewTransition';
import { useQueryClient } from '@tanstack/react-query';
import { useCreateProject, useProjects } from './hooks';
import { ProjectMiniProgress, ProjectTargetBadge } from './ProjectStageStepper';
import { PROJECT_STAGES, projectFormSchema, type ProjectFormInput, type ProjectStage } from './schemas';

export function ProjectsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const isSiteEngineer = profile?.role === 'site_engineer';
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [stageFilter, setStageFilter] = useState<'all' | ProjectStage>('all');
  const [modalOpen, setModalOpen] = useState(false);

  const { data: settings } = useSettings();
  const { data: projects = [], isLoading } = useProjects(debouncedSearch);
  const { data: clients = [] } = useClients('');
  const createProject = useCreateProject();

  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const filtered = useMemo(() => {
    if (stageFilter === 'all') return projects;
    return projects.filter((p) => p.stage === stageFilter);
  }, [projects, stageFilter]);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProjectFormInput>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: {
      project_type: 'Full Home Interior',
      size: 'Medium',
      budget: 0,
    },
  });

  const onCreate = async (values: ProjectFormInput) => {
    const created = await createProject.mutateAsync(values);
    reset();
    setModalOpen(false);
    navigate(`/projects/${created.id}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Projects</h1>
          <p className="text-base text-muted-foreground">
            Active studio projects from design through procurement and handover.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const headers = [
                'Name',
                'Client',
                'Type',
                'Stage',
                'Size',
                'Site Address',
                ...(canSeeMoney ? ['Budget'] : []),
                'Updated At',
              ];
              const rows = filtered.map((p) => [
                p.name,
                clientMap.get(p.client_id ?? '') ?? '',
                p.project_type,
                p.stage,
                p.size ?? '',
                p.site_address ?? '',
                ...(canSeeMoney ? [p.budget] : []),
                formatDateTimeToSecond(p.updated_at, tz),
              ]);
              downloadCsvFile(`crafted-notion-projects-${new Date().toISOString().slice(0, 10)}`, headers, rows);
            }}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Export CSV</span>
          </Button>
          {!isSiteEngineer && (
            <Button type="button" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4 shrink-0" />
              <span>New project</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            className="pl-10"
          />
        </div>

        <div className="no-scrollbar flex w-full flex-nowrap gap-2 overflow-x-auto pb-1 sm:w-auto sm:flex-wrap sm:overflow-visible sm:pb-0">
          <Button
            type="button"
            size="sm"
            className="shrink-0"
            variant={stageFilter === 'all' ? 'default' : 'outline'}
            onClick={() => setStageFilter('all')}
          >
            All
          </Button>
          {PROJECT_STAGES.map((stage) => (
            <Button
              key={stage}
              type="button"
              size="sm"
              className="shrink-0"
              variant={stageFilter === stage ? 'default' : 'outline'}
              onClick={() => setStageFilter(stage)}
            >
              {stage}
            </Button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[132px] w-full rounded-lg" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
            <p className="text-base text-muted-foreground">
              No projects yet. Create a project or convert a lead.
            </p>
            <Button type="button" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New project</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((p, idx) => (
            <Link
              key={p.id}
              to={`/projects/${p.id}`}
              className="cn-stagger-item block"
              style={{ ['--stagger-index' as string]: idx }}
              onMouseEnter={() => prefetchProjectDetail(queryClient, p.id, profile?.role)}
              onFocus={() => prefetchProjectDetail(queryClient, p.id, profile?.role)}
              onTouchStart={() => prefetchProjectDetail(queryClient, p.id, profile?.role)}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                navigateWithTransition(navigate, `/projects/${p.id}`);
              }}
            >
              <Card className="cn-card-lift h-full hover:shadow-md">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-foreground">{p.name}</h2>
                      <p className="text-sm text-muted-foreground">
                        {clientMap.get(p.client_id ?? '') ?? 'Client'} · {p.project_type}
                      </p>
                    </div>
                    <Badge>{p.stage}</Badge>
                  </div>

                  <ProjectMiniProgress stage={p.stage} />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {p.size && <Badge variant="outline">{p.size}</Badge>}
                      <ProjectTargetBadge targetDate={p.target_date} />
                      {p.site_address && (
                        <span className="text-muted-foreground truncate max-w-[180px]">
                          {p.site_address}
                        </span>
                      )}
                    </div>
                    {canSeeMoney ? (
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(p.budget, currency)}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Updated {formatDateTimeToSecond(p.updated_at, tz)}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New project">
        <form onSubmit={handleSubmit(onCreate)} className="space-y-4">
          <div>
            <Label htmlFor="pr-name">Project name *</Label>
            <Input id="pr-name" placeholder="Sharma Villa — Full Home" {...register('name')} />
            {errors.name && <p className="mt-1 text-sm text-destructive">{errors.name.message}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pr-client">Client *</Label>
              <Select id="pr-client" {...register('client_id')}>
                <option value="">Select client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {errors.client_id && (
                <p className="mt-1 text-sm text-destructive">{errors.client_id.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="pr-size">Size *</Label>
              <Select id="pr-size" {...register('size')}>
                <option value="Small">Small</option>
                <option value="Medium">Medium</option>
                <option value="Large">Large</option>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pr-type">Project type *</Label>
              <Input id="pr-type" {...register('project_type')} />
            </div>
            {canSeeMoney && (
              <div>
                <Label htmlFor="pr-budget">Initial budget ({currency})</Label>
                <Input id="pr-budget" type="number" min="0" {...register('budget')} />
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="pr-addr">Site address</Label>
            <Input id="pr-addr" {...register('site_address')} />
          </div>

          <div>
            <Label htmlFor="pr-notes">Notes</Label>
            <Textarea id="pr-notes" {...register('notes')} />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating...' : 'Create project'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
