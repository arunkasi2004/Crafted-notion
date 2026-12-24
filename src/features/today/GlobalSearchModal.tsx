import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search, Users, UserSquare2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { canAccessPath } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { useDebouncedValue } from '@/lib/useDebouncedValue';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const role = profile?.role;
  const canSeeMoney = role === 'owner' || role === 'manager';
  const [term, setTerm] = useState('');
  const debouncedTerm = useDebouncedValue(term, 150);

  useEffect(() => {
    if (!open) setTerm('');
  }, [open]);

  const trimmed = debouncedTerm.trim();

  const { data } = useQuery({
    queryKey: ['global-search', role, trimmed],
    queryFn: async () => {
      const pattern = `%${trimmed}%`;
      const leadsPromise =
        role === 'site_engineer'
          ? Promise.resolve({ data: [] })
          : supabase
              .from(canSeeMoney ? 'leads' : 'designer_leads')
              .select('id, name, stage, project_type')
              .is('archived_at', null)
              .or(`name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern},city.ilike.${pattern}`)
              .limit(5);

      const clientsPromise =
        role === 'site_engineer'
          ? Promise.resolve({ data: [] })
          : supabase
              .from('clients')
              .select('id, name, phone, email')
              .is('archived_at', null)
              .or(`name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`)
              .limit(5);

      const projectTable =
        role === 'owner' || role === 'manager'
          ? 'projects'
          : role === 'designer'
            ? 'designer_projects'
            : 'contractor_assigned_projects';
      const projectOr =
        role === 'site_engineer'
          ? `name.ilike.${pattern},site_address.ilike.${pattern}`
          : `name.ilike.${pattern},site_address.ilike.${pattern}`;
      const projectsQuery = supabase
        .from(projectTable)
        .select('id, name, stage')
        .or(projectOr)
        .limit(5);
      const projectsPromise =
        role === 'site_engineer' ? projectsQuery : projectsQuery.is('archived_at', null);

      const proposalsPromise = canSeeMoney
        ? supabase
            .from('proposals')
            .select('id, project_id, title, status')
            .is('archived_at', null)
            .ilike('title', pattern)
            .limit(5)
        : Promise.resolve({ data: [] });

      const productsPromise =
        role === 'site_engineer'
          ? Promise.resolve({ data: [] })
          : supabase
              .from('products')
              .select('id, name, sku')
              .is('archived_at', null)
              .or(`name.ilike.${pattern},sku.ilike.${pattern}`)
              .limit(5);

      const tasksPromise = supabase
        .from('tasks')
        .select('id, title, status, priority')
        .is('archived_at', null)
        .ilike('title', pattern)
        .limit(5);

      const [leadsRes, clientsRes, projectsRes, proposalsRes, productsRes, tasksRes] = await Promise.all([
        leadsPromise,
        clientsPromise,
        projectsPromise,
        proposalsPromise,
        productsPromise,
        tasksPromise,
      ]);

      return {
        leads: (leadsRes.data ?? []) as Array<{
          id: string;
          name: string;
          stage: string;
          project_type: string;
        }>,
        clients: (clientsRes.data ?? []) as Array<{
          id: string;
          name: string;
          phone: string | null;
          email: string | null;
        }>,
        projects: (projectsRes.data ?? []) as Array<{
          id: string;
          name: string;
          stage: string;
        }>,
        proposals: (proposalsRes.data ?? []) as Array<{
          id: string;
          project_id: string;
          title: string;
          status: string;
        }>,
        products: (productsRes.data ?? []) as Array<{
          id: string;
          name: string;
          sku: string;
        }>,
        tasks: (tasksRes.data ?? []) as Array<{
          id: string;
          title: string;
          status: string;
          priority: string;
        }>,
      };
    },
    placeholderData: keepPreviousData,
    enabled: Boolean(open && trimmed.length >= 1 && isSupabaseConfigured),
  });

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Search Crafted Notion"
      description="Press / or Ctrl+K anytime to jump to leads, clients, and screens."
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
          <Input
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search leads or clients by name, phone, email..."
            className="pl-10"
          />
        </div>

        {!trimmed ? (
          <div className="space-y-1 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Quick navigation</p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {(
                [
                  ['Today', '/today'],
                  ['Leads Board', '/leads'],
                  ['Projects', '/projects'],
                  ['Employee Tasks', '/tasks'],
                  ['Clients', '/clients'],
                  ['Orders', '/orders'],
                  ['Accounts', '/accounts'],
                  ['HR & People', '/hr'],
                  ['Reports', '/reports'],
                  ['Settings', '/settings'],
                ] as const
              )
                .filter(([, path]) => canAccessPath(profile?.role, path))
                .map(([label, path]) => (
                  <button
                    key={path}
                    type="button"
                    onClick={() => go(path)}
                    className="min-h-[44px] rounded-xl border border-border px-3 text-left font-medium text-foreground hover:bg-secondary"
                  >
                    {label}
                  </button>
                ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Leads
              </p>
              {data?.leads.length ? (
                <div className="space-y-1">
                  {data.leads.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => go(`/leads/${l.id}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <Users className="h-4 w-4 text-primary" />
                        <span>{l.name}</span>
                      </span>
                      <Badge variant="outline">{l.stage}</Badge>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No matching leads.</p>
              )}
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Clients
              </p>
              {data?.clients.length ? (
                <div className="space-y-1">
                  {data.clients.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => go(`/clients/${c.id}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <UserSquare2 className="h-4 w-4 text-primary" />
                        <span>{c.name}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {c.phone || c.email || ''}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No matching clients.</p>
              )}
            </div>

            {data?.projects && data.projects.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Projects
                </p>
                <div className="space-y-1">
                  {data.projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => go(`/projects/${p.id}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left hover:bg-secondary"
                    >
                      <span className="font-medium">{p.name}</span>
                      <Badge variant="outline">{p.stage}</Badge>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {data?.proposals && data.proposals.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Proposals
                </p>
                <div className="space-y-1">
                  {data.proposals.map((prop) => (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => go(`/projects/${prop.project_id}/proposals/${prop.id}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left hover:bg-secondary"
                    >
                      <span className="font-medium">{prop.title}</span>
                      <Badge variant="outline">{prop.status}</Badge>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {data?.products && data.products.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Products
                </p>
                <div className="space-y-1">
                  {data.products.map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => go('/orders')}
                      className="flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left hover:bg-secondary"
                    >
                      <span className="font-medium">{prod.name}</span>
                      <Badge variant="outline">{prod.sku}</Badge>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {data?.tasks && data.tasks.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Tasks
                </p>
                <div className="space-y-1">
                  {data.tasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => go(`/tasks?task=${task.id}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left hover:bg-secondary"
                    >
                      <span className="font-medium">{task.title}</span>
                      <Badge variant="outline">{task.status}</Badge>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
