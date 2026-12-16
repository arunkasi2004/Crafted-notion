import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, Users, UserSquare2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const navigate = useNavigate();
  const [term, setTerm] = useState('');

  useEffect(() => {
    if (!open) setTerm('');
  }, [open]);

  const trimmed = term.trim();

  const { data } = useQuery({
    queryKey: ['global-search', trimmed],
    queryFn: async () => {
      const pattern = `%${trimmed}%`;
      const [leadsRes, clientsRes, projectsRes, proposalsRes, productsRes] = await Promise.all([
        supabase
          .from('leads')
          .select('id, name, stage, project_type')
          .is('archived_at', null)
          .or(`name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern},city.ilike.${pattern}`)
          .limit(5),
        supabase
          .from('clients')
          .select('id, name, phone, email')
          .is('archived_at', null)
          .or(`name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`)
          .limit(5),
        supabase
          .from('projects')
          .select('id, name, stage')
          .is('archived_at', null)
          .or(`name.ilike.${pattern},site_address.ilike.${pattern}`)
          .limit(5),
        supabase
          .from('proposals')
          .select('id, project_id, title, status')
          .is('archived_at', null)
          .ilike('title', pattern)
          .limit(5),
        supabase
          .from('products')
          .select('id, name, sku')
          .is('archived_at', null)
          .or(`name.ilike.${pattern},sku.ilike.${pattern}`)
          .limit(5),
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
      };
    },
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
              {[
                ['Today', '/today'],
                ['Leads Board', '/leads'],
                ['Clients', '/clients'],
                ['Settings', '/settings'],
              ].map(([label, path]) => (
                <button
                  key={path}
                  type="button"
                  onClick={() => go(path)}
                  className="min-h-[44px] rounded-md border border-border px-3 text-left font-medium text-foreground hover:bg-secondary"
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
                      onClick={() => go('/clients')}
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
          </div>
        )}
      </div>
    </Modal>
  );
}
