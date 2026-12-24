import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import type { ContractorRow } from '@/features/settings/TradesSection';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type {
  PunchItemRow,
  PunchStatus,
  TaskChecklistItem,
  TaskRow,
  TaskStatus,
  TimeEntryRow,
} from './schemas';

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
      return ((data ?? []) as Array<Partial<TaskRow>>).map((row) => ({
        ...row,
        priority: row.priority ?? 'Medium',
        checklist: Array.isArray(row.checklist) ? row.checklist : [],
      })) as TaskRow[];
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

export function useUpdateTaskStatus() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (params: {
      id: string;
      status: TaskStatus;
      completion_notes?: string | null;
    }) => {
      const patch: Record<string, unknown> = { status: params.status };
      if (params.completion_notes !== undefined) {
        patch.completion_notes = params.completion_notes?.trim() || null;
      }
      if (params.status === 'Done') {
        patch.completed_at = new Date().toISOString();
        patch.completed_by = user?.id ?? null;
      } else {
        patch.completed_at = null;
        patch.completed_by = null;
      }
      const { error } = await supabase.from('tasks').update(patch).eq('id', params.id);
      if (error) throw error;
    },
    onMutate: async ({ id, status, completion_notes }) => {
      await queryClient.cancelQueries({ queryKey: ['tasks'] });
      const previous = queryClient.getQueriesData<TaskRow[]>({ queryKey: ['tasks'] });
      const nowIso = new Date().toISOString();
      queryClient.setQueriesData<TaskRow[]>({ queryKey: ['tasks'] }, (old) =>
        old?.map((t) =>
          t.id === id
            ? {
                ...t,
                status,
                completion_notes:
                  completion_notes !== undefined ? completion_notes : t.completion_notes,
                completed_at: status === 'Done' ? nowIso : null,
                completed_by: status === 'Done' ? (user?.id ?? null) : null,
              }
            : t
        )
      );
      return { previous };
    },
    onError: (err: Error, _vars, ctx) => {
      ctx?.previous?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(err.message || 'Could not update task status');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar_visits'] });
    },
  });
}

export function useUpdateTaskChecklist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; checklist: TaskChecklistItem[] }) => {
      const { error } = await supabase
        .from('tasks')
        .update({ checklist: params.checklist })
        .eq('id', params.id);
      if (error) throw error;
    },
    onMutate: async ({ id, checklist }) => {
      await queryClient.cancelQueries({ queryKey: ['tasks'] });
      const previous = queryClient.getQueriesData<TaskRow[]>({ queryKey: ['tasks'] });
      queryClient.setQueriesData<TaskRow[]>({ queryKey: ['tasks'] }, (old) =>
        old?.map((t) => (t.id === id ? { ...t, checklist } : t))
      );
      return { previous };
    },
    onError: (err: Error, _vars, ctx) => {
      ctx?.previous?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(err.message || 'Could not update checklist');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

export function useUpdatePunchStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; status: PunchStatus }) => {
      const { error } = await supabase
        .from('punch_items')
        .update({ status: params.status })
        .eq('id', params.id);
      if (error) throw error;
    },
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: ['punch_items'] });
      const previous = queryClient.getQueriesData<PunchItemRow[]>({ queryKey: ['punch_items'] });
      queryClient.setQueriesData<PunchItemRow[]>({ queryKey: ['punch_items'] }, (old) =>
        old?.map((p) => (p.id === id ? { ...p, status } : p))
      );
      return { previous };
    },
    onError: (err: Error, _vars, ctx) => {
      ctx?.previous?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(err.message || 'Could not update punch item');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['punch_items'] });
    },
  });
}

export function useToggleTaskTimer() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (params: {
      taskId: string;
      projectId: string | null;
      runningEntryId?: string;
      action: 'start' | 'stop';
    }) => {
      const nowIso = new Date().toISOString();
      if (params.action === 'stop' && params.runningEntryId) {
        const { error } = await supabase
          .from('time_entries')
          .update({ stopped_at: nowIso })
          .eq('id', params.runningEntryId);
        if (error) throw error;
        return;
      }
      if (params.runningEntryId) {
        await supabase
          .from('time_entries')
          .update({ stopped_at: nowIso })
          .eq('id', params.runningEntryId);
      }
      const { error } = await supabase.from('time_entries').insert({
        task_id: params.taskId,
        project_id: params.projectId || null,
        user_id: user!.id,
        started_at: nowIso,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onMutate: async (params) => {
      await queryClient.cancelQueries({ queryKey: ['time_entries'] });
      const previous = queryClient.getQueriesData<TimeEntryRow[]>({ queryKey: ['time_entries'] });
      const nowIso = new Date().toISOString();
      queryClient.setQueriesData<TimeEntryRow[]>({ queryKey: ['time_entries'] }, (old) => {
        const base = old ?? [];
        const closed = base.map((e) =>
          e.id === params.runningEntryId || (e.user_id === user?.id && !e.stopped_at)
            ? {
                ...e,
                stopped_at: nowIso,
                duration_seconds: Math.max(
                  0,
                  Math.floor((Date.now() - new Date(e.started_at).getTime()) / 1000)
                ),
              }
            : e
        );
        if (params.action === 'stop') return closed;
        const optimistic: TimeEntryRow = {
          id: `optimistic-timer-${Date.now()}`,
          task_id: params.taskId,
          project_id: params.projectId || null,
          user_id: user?.id ?? '',
          started_at: nowIso,
          stopped_at: null,
          duration_seconds: null,
          hourly_rate: 0,
          labour_cost: 0,
          notes: null,
        };
        return [optimistic, ...closed];
      });
      return { previous };
    },
    onError: (err: Error, _vars, ctx) => {
      ctx?.previous?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(err.message || 'Timer update failed');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['time_entries'] });
      void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
    },
  });
}
