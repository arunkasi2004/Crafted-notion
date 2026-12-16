import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContext';
import type { ContractorRow } from '@/features/settings/TradesSection';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type { PunchItemRow, TaskRow, TimeEntryRow } from './schemas';

export function useContractors() {
  return useQuery({
    queryKey: ['contractors'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contractors')
        .select('*')
        .is('archived_at', null)
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ContractorRow[];
    },
    enabled: isSupabaseConfigured,
  });
}

export function useProjectTasks(projectId?: string) {
  return useQuery({
    queryKey: ['tasks', projectId ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('tasks')
        .select('*')
        .is('archived_at', null)
        .order('due_at', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });
      if (projectId) q = q.eq('project_id', projectId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as TaskRow[];
    },
    enabled: isSupabaseConfigured,
  });
}

export function useTimeEntries(projectId?: string) {
  const { profile } = useAuth();
  const canReadRates = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['time_entries', profile?.role, projectId ?? 'all'],
    queryFn: async () => {
      const table = canReadRates ? 'time_entries' : 'time_entries_safe';
      let q = supabase
        .from(table)
        .select('*')
        .is('archived_at', null)
        .order('started_at', { ascending: false });
      if (projectId) q = q.eq('project_id', projectId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as TimeEntryRow[];
    },
    enabled: Boolean(profile && isSupabaseConfigured),
  });
}

export function usePunchItems(projectId?: string) {
  return useQuery({
    queryKey: ['punch_items', projectId ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('punch_items')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (projectId) q = q.eq('project_id', projectId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as PunchItemRow[];
    },
    enabled: isSupabaseConfigured,
  });
}

export function useContractorProjects() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['contractor_assigned_projects', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contractor_assigned_projects')
        .select('id, name, site_address');
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string; site_address: string | null }>;
    },
    enabled: Boolean(user?.id && isSupabaseConfigured),
  });
}
