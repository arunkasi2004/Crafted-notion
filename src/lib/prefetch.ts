import type { QueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured } from './env';
import { QUERY_STALE } from './queryClient';
import { supabase, type UserRole } from './supabase';

const routePrefetchers: Record<string, Array<() => Promise<unknown>>> = {
  '/today': [() => import('@/features/today/TodayPage')],
  '/leads': [() => import('@/features/leads/LeadsPage')],
  '/projects': [() => import('@/features/projects/ProjectsPage')],
  '/tasks': [() => import('@/features/tasks/TasksPage')],
  '/clients': [() => import('@/features/clients/ClientsPage')],
  '/orders': [() => import('@/features/orders/OrdersPage')],
  '/reports': [
    () => import('@/features/reports/ReportsPage'),
    () => import('@/features/reports/ReportsCharts'),
  ],
  '/settings': [() => import('@/features/settings/SettingsPage')],
};

const warmedRoutes = new Set<string>();

/** Preloads JS chunks for a route on hover, focus, or touch-start. */
export function prefetchRoute(path: string): void {
  const loaders = routePrefetchers[path];
  if (!loaders || warmedRoutes.has(path)) return;
  warmedRoutes.add(path);
  for (const load of loaders) {
    void load().catch(() => {
      warmedRoutes.delete(path);
    });
  }
}

/** Gently warms the likely next route chunks once the current screen is idle. */
export function warmLikelyNextRoutes(role?: UserRole): void {
  const targets =
    role === 'site_engineer'
      ? ['/projects']
      : ['/leads', '/projects', '/clients'];

  const run = () => {
    for (const target of targets) {
      prefetchRoute(target);
    }
  };

  if (typeof window === 'undefined') return;
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(run);
  } else {
    globalThis.setTimeout(run, 350);
  }
}

export function prefetchLeadDetail(
  queryClient: QueryClient,
  leadId: string,
  role?: UserRole
): void {
  if (!isSupabaseConfigured || !leadId || !role) return;
  void import('@/features/leads/LeadDetailPage');
  const canSeeMoney = role === 'owner' || role === 'manager';
  const table = canSeeMoney ? 'leads' : 'designer_leads';

  void queryClient.prefetchQuery({
    queryKey: ['lead', role, leadId],
    staleTime: QUERY_STALE.OPERATIONAL,
    queryFn: async () => {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('id', leadId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function prefetchProjectDetail(
  queryClient: QueryClient,
  projectId: string,
  role?: UserRole
): void {
  if (!isSupabaseConfigured || !projectId || !role) return;
  void import('@/features/projects/ProjectDetailPage');

  void queryClient.prefetchQuery({
    queryKey: ['project', role, projectId],
    staleTime: QUERY_STALE.OPERATIONAL,
    queryFn: async () => {
      if (role === 'site_engineer') {
        const { data, error } = await supabase
          .from('contractor_assigned_projects')
          .select('*')
          .eq('id', projectId)
          .maybeSingle();
        if (error) throw error;
        return data;
      }
      const table = role === 'owner' || role === 'manager' ? 'projects' : 'designer_projects';
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('id', projectId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function prefetchProposal(queryClient: QueryClient, proposalId: string): void {
  if (!isSupabaseConfigured || !proposalId) return;
  void import('@/features/proposals/ProposalBuilderPage');
  void queryClient.prefetchQuery({
    queryKey: ['proposal', proposalId],
    staleTime: QUERY_STALE.LIVE,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('proposals')
        .select('*')
        .eq('id', proposalId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
