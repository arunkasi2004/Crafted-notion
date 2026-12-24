import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { offlineDb } from '@/lib/offlineDb';
import { supabase } from '@/lib/supabase';
import type {
  DailyReportRow,
  InspectionRow,
  MeetingMinutesRow,
  RfiRow,
  SafetyIncidentRow,
  SiteStockRow,
  SnagRow,
  SubmittalRow,
} from './schemas';

export function useProjectDailyReports(projectId: string | undefined) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const syncOfflineReports = useCallback(async () => {
    if (!navigator.onLine || !isSupabaseConfigured || !projectId) return;
    const queued = await offlineDb.queuedDailyReports.where('projectId').equals(projectId).toArray();
    if (queued.length === 0) return;

    for (const q of queued) {
      const { error } = await supabase.from('daily_reports').upsert(
        {
          project_id: q.projectId,
          report_date: q.reportDate,
          weather: q.weather,
          work_summary: q.workSummary,
          attendance_hours: q.attendanceHours,
          deliveries_summary: q.deliveriesSummary ?? null,
          photo_paths: q.photoPaths ?? [],
          status: q.status,
          created_by: user?.id ?? null,
        },
        { onConflict: 'project_id,report_date' }
      );
      if (!error && q.id !== undefined) {
        await offlineDb.queuedDailyReports.delete(q.id);
      }
    }
    void queryClient.invalidateQueries({ queryKey: ['daily_reports', projectId] });
    toast.success('Offline daily report(s) synced');
  }, [projectId, queryClient, user?.id]);

  useEffect(() => {
    void syncOfflineReports();
    const onOnline = () => void syncOfflineReports();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [syncOfflineReports]);

  const reportsQuery = useQuery({
    queryKey: ['daily_reports', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('daily_reports')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('report_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as DailyReportRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const queuedQuery = useQuery({
    queryKey: ['daily_reports', 'queued', projectId],
    queryFn: () => offlineDb.queuedDailyReports.where('projectId').equals(projectId!).toArray(),
    enabled: Boolean(projectId),
  });

  return { reportsQuery, queuedQuery };
}

export function useSaveDailyReport(projectId: string | undefined) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      reportDate: string;
      weather?: string;
      workSummary: string;
      attendanceHours: number;
      deliveriesSummary?: string;
      photoPaths?: string[];
      status: 'Draft' | 'Submitted';
    }) => {
      if (!navigator.onLine) {
        await offlineDb.queuedDailyReports.add({
          localId: crypto.randomUUID(),
          projectId: projectId!,
          reportDate: params.reportDate,
          weather: params.weather?.trim() || null,
          workSummary: params.workSummary.trim(),
          attendanceHours: params.attendanceHours,
          deliveriesSummary: params.deliveriesSummary?.trim() || null,
          photoPaths: params.photoPaths ?? [],
          status: params.status,
          createdAt: new Date().toISOString(),
        });
        return { offline: true };
      }

      const { error } = await supabase.from('daily_reports').insert({
        project_id: projectId!,
        report_date: params.reportDate,
        weather: params.weather?.trim() || null,
        work_summary: params.workSummary.trim(),
        attendance_hours: params.attendanceHours,
        deliveries_summary: params.deliveriesSummary?.trim() || null,
        photo_paths: params.photoPaths ?? [],
        status: params.status,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      return { offline: false };
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['daily_reports', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['daily_reports', 'queued', projectId] });
      toast.success(res.offline ? 'Saved offline — waiting to sync' : 'Daily report saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useProjectSiteData(projectId: string | undefined) {
  const snagsQuery = useQuery({
    queryKey: ['snags', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('snags')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SnagRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const rfisQuery = useQuery({
    queryKey: ['rfis', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rfis')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RfiRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const submittalsQuery = useQuery({
    queryKey: ['submittals', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('submittals')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SubmittalRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const inspectionsQuery = useQuery({
    queryKey: ['inspections', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('inspections')
        .select('*, inspection_results(*)')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('inspected_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as InspectionRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const minutesQuery = useQuery({
    queryKey: ['meeting_minutes', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('meeting_minutes')
        .select('*, action_items(*)')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('meeting_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as MeetingMinutesRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const stockQuery = useQuery({
    queryKey: ['project_site_stock', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('project_site_stock')
        .select('*')
        .eq('project_id', projectId!)
        .order('item_name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as SiteStockRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const safetyQuery = useQuery({
    queryKey: ['safety_incidents', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('safety_incidents')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('incident_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SafetyIncidentRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  return {
    snagsQuery,
    rfisQuery,
    submittalsQuery,
    inspectionsQuery,
    minutesQuery,
    stockQuery,
    safetyQuery,
  };
}
