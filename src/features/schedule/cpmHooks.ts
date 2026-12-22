import { useCallback, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type {
  ActivityLinkRow,
  BaselineActivityRow,
  DelayLogRow,
  ScheduleActivityRow,
  ScheduleBaselineRow,
  WbsNodeRow,
} from './cpm';

export function useProjectScheduleData(projectId: string | undefined) {
  const wbsQuery = useQuery({
    queryKey: ['wbs_nodes', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('wbs_nodes')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as WbsNodeRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const activitiesQuery = useQuery({
    queryKey: ['schedule_activities', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('schedule_activities')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ScheduleActivityRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const linksQuery = useQuery({
    queryKey: ['activity_links', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activity_links')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as ActivityLinkRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const baselinesQuery = useQuery({
    queryKey: ['schedule_baselines', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('schedule_baselines')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('baseline_number', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ScheduleBaselineRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const baselineActivitiesQuery = useQuery({
    queryKey: ['baseline_activities', projectId, baselinesQuery.data?.[0]?.id],
    queryFn: async () => {
      const bId = baselinesQuery.data?.[0]?.id;
      if (!bId) return [];
      const { data, error } = await supabase
        .from('baseline_activities')
        .select('*')
        .eq('baseline_id', bId)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as BaselineActivityRow[];
    },
    enabled: Boolean(baselinesQuery.data?.[0]?.id && isSupabaseConfigured),
  });

  const delayLogQuery = useQuery({
    queryKey: ['delay_log', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('delay_log')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('logged_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as DelayLogRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  return {
    wbsQuery,
    activitiesQuery,
    linksQuery,
    baselinesQuery,
    baselineActivitiesQuery,
    delayLogQuery,
  };
}

/** 500 ms debounced trigger calling PL/pgSQL recalc_schedule() per PRD Section 24. */
export function useRecalcSchedule(projectId: string | undefined) {
  const queryClient = useQueryClient();
  const timerRef = useRef<number | null>(null);

  const recalcImmediate = useCallback(async () => {
    if (!projectId) return;
    const { error } = await supabase.rpc('recalc_schedule', { p_project_id: projectId });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['schedule_activities', projectId] });
  }, [projectId, queryClient]);

  const scheduleRecalc = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void recalcImmediate();
    }, 500);
  }, [recalcImmediate]);

  return { recalcImmediate, scheduleRecalc };
}

export function useSaveBaseline(projectId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (label: string) => {
      const { error } = await supabase.rpc('save_baseline', {
        p_project_id: projectId!,
        p_label: label,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['schedule_baselines', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['baseline_activities', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['schedule_activities', projectId] });
      toast.success('Schedule baseline saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useUpdateActivityProgress(projectId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; percent_complete: number }) => {
      const { error } = await supabase
        .from('schedule_activities')
        .update({ percent_complete: params.percent_complete })
        .eq('id', params.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['schedule_activities', projectId] });
      toast.success('Progress saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useCreateDelayLog(projectId: string | undefined) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      activity_id: string;
      delay_days: number;
      cause_category: string;
      reason: string;
    }) => {
      const { error } = await supabase.from('delay_log').insert({
        project_id: projectId!,
        ...params,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['delay_log', projectId] });
      toast.success('Delay logged');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}
