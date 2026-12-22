import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { offlineDb } from '@/lib/offlineDb';
import { nextRealtimeChannelName, supabase } from '@/lib/supabase';

export type WorkMode = 'Office' | 'Project site' | 'Client meeting';

export interface AttendanceRow {
  id: string;
  user_id: string;
  work_mode: WorkMode;
  project_id: string | null;
  site_visit_id: string | null;
  check_in_at: string;
  device_check_in_at: string | null;
  check_out_at: string | null;
  device_check_out_at: string | null;
  latitude: number | null;
  longitude: number | null;
  duration_minutes: number | null;
  auto_closed: boolean;
  edited_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  profiles?: { full_name: string; role: string } | null;
  projects?: { name: string } | null;
}

const LAST_MODE_KEY = 'cn_last_work_mode';
const LAST_PROJECT_KEY = 'cn_last_work_project_id';
const OFFLINE_OPEN_KEY = 'cn_offline_open_attendance';

export function getRememberedWorkLocation(): { mode: WorkMode; projectId: string } {
  try {
    const mode = window.localStorage.getItem(LAST_MODE_KEY);
    const projectId = window.localStorage.getItem(LAST_PROJECT_KEY) ?? '';
    if (mode === 'Office' || mode === 'Project site' || mode === 'Client meeting') {
      return { mode, projectId };
    }
  } catch {
    // ignore storage errors
  }
  return { mode: 'Office', projectId: '' };
}

export function rememberWorkLocation(mode: WorkMode, projectId: string | null | undefined) {
  try {
    window.localStorage.setItem(LAST_MODE_KEY, mode);
    if (projectId) window.localStorage.setItem(LAST_PROJECT_KEY, projectId);
    else window.localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function readOfflineOpenAttendance(userId: string | undefined): AttendanceRow | null {
  if (!userId) return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_OPEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AttendanceRow;
    return parsed.user_id === userId && !parsed.check_out_at ? parsed : null;
  } catch {
    return null;
  }
}

function writeOfflineOpenAttendance(row: AttendanceRow | null) {
  try {
    if (row) window.localStorage.setItem(OFFLINE_OPEN_KEY, JSON.stringify(row));
    else window.localStorage.removeItem(OFFLINE_OPEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function captureOptionalLocation(): Promise<{
  latitude: number | null;
  longitude: number | null;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({ latitude: null, longitude: null });
  }
  return new Promise((resolve) => {
    const timer = window.setTimeout(
      () => resolve({ latitude: null, longitude: null }),
      2000
    );
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(timer);
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => {
        window.clearTimeout(timer);
        resolve({ latitude: null, longitude: null });
      },
      { enableHighAccuracy: false, timeout: 1800, maximumAge: 60_000 }
    );
  });
}

export function formatDurationTimer(startIso: string, nowMs: number): string {
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs)) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function useMyOpenAttendance() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const syncPendingAttendance = useCallback(async () => {
    if (!navigator.onLine || !isSupabaseConfigured || !user?.id) return;
    const pending = await offlineDb.queuedAttendance.orderBy('id').toArray();
    if (pending.length === 0) return;

    try {
      for (const ev of pending) {
        if (ev.action === 'check_in') {
          const { error } = await supabase.rpc('check_in_attendance', {
            p_work_mode: ev.workMode,
            p_project_id: ev.projectId,
            p_site_visit_id: ev.siteVisitId,
            p_device_time: ev.deviceTime,
            p_latitude: ev.latitude,
            p_longitude: ev.longitude,
            p_notes: ev.notes,
          });
          if (error && !error.message.includes('already checked in')) {
            throw error;
          }
        } else {
          const { error } = await supabase.rpc('check_out_attendance', {
            p_device_time: ev.deviceTime,
            p_notes: ev.notes,
          });
          if (error && !error.message.includes('No active check-in')) {
            throw error;
          }
        }
        if (ev.id !== undefined) {
          await offlineDb.queuedAttendance.delete(ev.id);
        }
      }
      writeOfflineOpenAttendance(null);
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      toast.success('Offline check-in/out synced');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  }, [queryClient, user?.id]);

  useEffect(() => {
    if (!isSupabaseConfigured || !user?.id) return;
    void syncPendingAttendance();
    const onOnline = () => void syncPendingAttendance();
    window.addEventListener('online', onOnline);

    const channel = supabase
      .channel(nextRealtimeChannelName(`attendance-${user.id}`))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['attendance'] });
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('online', onOnline);
      void supabase.removeChannel(channel);
    };
  }, [queryClient, syncPendingAttendance, user?.id]);

  return useQuery({
    queryKey: ['attendance', 'open', user?.id],
    queryFn: async () => {
      const offlineOpen = readOfflineOpenAttendance(user?.id);
      if (typeof navigator !== 'undefined' && !navigator.onLine && offlineOpen) {
        return offlineOpen;
      }
      const { data, error } = await supabase
        .from('attendance')
        .select('*, projects(name)')
        .eq('user_id', user!.id)
        .is('check_out_at', null)
        .is('archived_at', null)
        .maybeSingle();
      if (error) {
        if (offlineOpen) return offlineOpen;
        throw error;
      }
      return (data as AttendanceRow | null) ?? offlineOpen;
    },
    enabled: Boolean(user?.id && isSupabaseConfigured),
  });
}

export function useAttendanceHistory(days = 14) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['attendance', 'history', profile?.role, user?.id, days],
    queryFn: async () => {
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      let q = supabase
        .from('attendance')
        .select('*, profiles(full_name, role), projects(name)')
        .is('archived_at', null)
        .gte('check_in_at', since)
        .order('check_in_at', { ascending: false })
        .limit(200);

      if (!isAdmin && user?.id) {
        q = q.eq('user_id', user.id);
      }

      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as AttendanceRow[];
    },
    enabled: Boolean(user?.id && isSupabaseConfigured),
  });
}

export function useCheckIn() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      workMode: WorkMode;
      projectId?: string | null;
      siteVisitId?: string | null;
      notes?: string | null;
    }) => {
      rememberWorkLocation(params.workMode, params.projectId);
      const deviceTime = new Date().toISOString();
      const loc = await captureOptionalLocation();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offlineRow: AttendanceRow = {
          id: `offline-${Date.now()}`,
          user_id: user!.id,
          work_mode: params.workMode,
          project_id: params.projectId ?? null,
          site_visit_id: params.siteVisitId ?? null,
          check_in_at: deviceTime,
          device_check_in_at: deviceTime,
          check_out_at: null,
          device_check_out_at: null,
          latitude: loc.latitude,
          longitude: loc.longitude,
          duration_minutes: null,
          auto_closed: false,
          edited_by: null,
          notes: params.notes ?? null,
          created_at: deviceTime,
          updated_at: deviceTime,
        };
        await offlineDb.queuedAttendance.add({
          localId: crypto.randomUUID(),
          action: 'check_in',
          userId: user!.id,
          workMode: params.workMode,
          projectId: params.projectId ?? null,
          siteVisitId: params.siteVisitId ?? null,
          deviceTime,
          latitude: loc.latitude,
          longitude: loc.longitude,
          notes: params.notes ?? null,
        });
        writeOfflineOpenAttendance(offlineRow);
        return { row: offlineRow, offline: true };
      }

      const { data, error } = await supabase.rpc('check_in_attendance', {
        p_work_mode: params.workMode,
        p_project_id: params.projectId ?? null,
        p_site_visit_id: params.siteVisitId ?? null,
        p_device_time: deviceTime,
        p_latitude: loc.latitude,
        p_longitude: loc.longitude,
        p_notes: params.notes ?? null,
      });
      if (error) throw error;
      return { row: data as AttendanceRow, offline: false };
    },
    onSuccess: (res) => {
      queryClient.setQueryData(['attendance', 'open', user?.id], res.row);
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      toast.success(res.offline ? 'Checked in offline — will sync' : 'Checked in');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });
}

export function useCheckOut() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (notes?: string | null) => {
      const deviceTime = new Date().toISOString();
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const last = getRememberedWorkLocation();
        await offlineDb.queuedAttendance.add({
          localId: crypto.randomUUID(),
          action: 'check_out',
          userId: user!.id,
          workMode: last.mode,
          projectId: last.projectId || null,
          siteVisitId: null,
          deviceTime,
          latitude: null,
          longitude: null,
          notes: notes ?? null,
        });
        writeOfflineOpenAttendance(null);
        return { offline: true };
      }

      const { error } = await supabase.rpc('check_out_attendance', {
        p_device_time: deviceTime,
        p_notes: notes ?? null,
      });
      if (error) throw error;
      writeOfflineOpenAttendance(null);
      return { offline: false };
    },
    onSuccess: (res) => {
      queryClient.setQueryData(['attendance', 'open', user?.id], null);
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      toast.success(res.offline ? 'Checked out offline — will sync' : 'Checked out');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });
}

export function useEditAttendance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      id: string;
      checkInAt: string;
      checkOutAt: string | null;
      workMode: WorkMode;
      notes?: string | null;
    }) => {
      const { data, error } = await supabase.rpc('edit_attendance_times', {
        p_attendance_id: params.id,
        p_check_in_at: new Date(params.checkInAt).toISOString(),
        p_check_out_at: params.checkOutAt ? new Date(params.checkOutAt).toISOString() : null,
        p_work_mode: params.workMode,
        p_notes: params.notes ?? null,
      });
      if (error) throw error;
      return data as AttendanceRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      toast.success('Attendance time updated and audited');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });
}
