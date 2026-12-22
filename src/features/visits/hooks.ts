import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { offlineDb } from '@/lib/offlineDb';
import { supabase } from '@/lib/supabase';
import type { AttachmentRow, RoomRow, SiteVisitRow } from './schemas';

export function useOfflineSync(onSynced?: () => void) {
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refreshCount = useCallback(async () => {
    const [v, r, p] = await Promise.all([
      offlineDb.queuedVisits.count(),
      offlineDb.queuedRooms.count(),
      offlineDb.queuedPhotos.count(),
    ]);
    setPendingCount(v + r + p);
  }, []);

  const syncNow = useCallback(async () => {
    if (!navigator.onLine || !isSupabaseConfigured || syncing) return;
    setSyncing(true);
    try {
      const visits = await offlineDb.queuedVisits.toArray();
      for (const item of visits) {
        const { data: current } = await supabase
          .from('site_visits')
          .select('updated_at, lead_id')
          .eq('id', item.visitId)
          .maybeSingle();

        if (
          current?.updated_at &&
          new Date(current.updated_at).getTime() > new Date(item.clientUpdatedAt).getTime()
        ) {
          // Newer server edit exists; keep newest edit and log conflict in activities
          await supabase.from('activities').insert({
            entity_type: 'lead',
            entity_id: current.lead_id ?? item.visitId,
            kind: 'system',
            body: `Offline visit edit skipped due to newer server update (${item.clientUpdatedAt}).`,
          });
        } else {
          const { error } = await supabase
            .from('site_visits')
            .update({ ...item.patch, client_updated_at: item.clientUpdatedAt })
            .eq('id', item.visitId);
          if (error) throw error;
        }
        if (item.id !== undefined) await offlineDb.queuedVisits.delete(item.id);
      }

      const rooms = await offlineDb.queuedRooms.toArray();
      for (const rm of rooms) {
        const { error } = await supabase.from('rooms').insert({
          lead_id: rm.leadId,
          project_id: rm.projectId,
          site_visit_id: rm.siteVisitId,
          name: rm.name,
          length_ft: rm.lengthFt,
          width_ft: rm.widthFt,
          height_ft: rm.heightFt,
          deductions_sq_ft: rm.deductionsSqFt,
          notes: rm.notes,
          measured_at: rm.measuredAt,
          measured_by: rm.measuredBy,
          client_updated_at: rm.clientUpdatedAt,
        });
        if (error) throw error;
        if (rm.id !== undefined) await offlineDb.queuedRooms.delete(rm.id);
      }

      const photos = await offlineDb.queuedPhotos.toArray();
      for (const ph of photos) {
        const path = `${ph.entityType}/${ph.entityId}/${Date.now()}-${ph.fileName}`;
        const { error: uploadErr } = await supabase.storage
          .from('studio-files')
          .upload(path, ph.blob, { contentType: 'image/webp', upsert: false });
        if (uploadErr) throw uploadErr;

        const { error: attErr } = await supabase.from('attachments').insert({
          entity_type: ph.entityType,
          entity_id: ph.entityId,
          storage_path: path,
          kind: ph.kind,
          caption: ph.caption,
          file_size_bytes: ph.sizeBytes,
        });
        if (attErr) throw attErr;
        if (ph.id !== undefined) await offlineDb.queuedPhotos.delete(ph.id);
      }

      await refreshCount();
      if (visits.length + rooms.length + photos.length > 0) {
        toast.success('Offline site visit measurements synced');
        onSynced?.();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sync paused; will retry when online');
    } finally {
      setSyncing(false);
    }
  }, [onSynced, refreshCount, syncing]);

  useEffect(() => {
    void refreshCount();
    const onOnline = () => {
      setOnline(true);
      void syncNow();
    };
    const onOffline = () => setOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshCount, syncNow]);

  return { online, pendingCount, syncing, syncNow, refreshCount };
}

export function useLeadVisits(leadId: string | undefined) {
  return useQuery({
    queryKey: ['site_visits', 'lead', leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('site_visits')
        .select('*')
        .eq('lead_id', leadId!)
        .is('archived_at', null)
        .order('scheduled_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SiteVisitRow[];
    },
    enabled: Boolean(leadId && isSupabaseConfigured),
  });
}

export function useVisitDetail(visitId: string | undefined) {
  const visitQuery = useQuery({
    queryKey: ['site_visit', visitId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('site_visits')
        .select('*')
        .eq('id', visitId!)
        .maybeSingle();
      if (error) throw error;
      return data as SiteVisitRow | null;
    },
    enabled: Boolean(visitId && isSupabaseConfigured),
  });

  const roomsQuery = useQuery({
    queryKey: ['rooms', 'visit', visitId],
    queryFn: async () => {
      const visit = visitQuery.data;
      if (!visit) return [] as RoomRow[];
      let q = supabase.from('rooms').select('*').is('archived_at', null).order('created_at', { ascending: true });
      if (visit.lead_id) {
        q = q.eq('lead_id', visit.lead_id);
      } else {
        q = q.eq('site_visit_id', visit.id);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as RoomRow[];
    },
    enabled: Boolean(visitQuery.data && isSupabaseConfigured),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['attachments', 'site_visit', visitId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('attachments')
        .select('*')
        .eq('entity_type', 'site_visit')
        .eq('entity_id', visitId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as AttachmentRow[];
    },
    enabled: Boolean(visitId && isSupabaseConfigured),
  });

  return { visitQuery, roomsQuery, attachmentsQuery };
}

export function useBookSiteVisit() {
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();

  return useMutation({
    mutationFn: async (params: {
      leadId: string;
      leadStage: string;
      clientEmail: string | null;
      clientName: string;
      scheduledAt: string;
      address: string;
      attendees: string[];
      notes?: string;
    }) => {
      const { data, error } = await supabase
        .from('site_visits')
        .insert({
          lead_id: params.leadId,
          scheduled_at: new Date(params.scheduledAt).toISOString(),
          address: params.address,
          attendees: params.attendees,
          notes: params.notes || null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (params.leadStage === 'New enquiry' || params.leadStage === 'Contacted') {
        if (profile?.role === 'owner' || profile?.role === 'manager') {
          const { error: stageError } = await supabase
            .from('leads')
            .update({ stage: 'Site visit booked' })
            .eq('id', params.leadId);
          if (stageError) throw stageError;
        } else {
          const { error: stageError } = await supabase.rpc('save_designer_lead', {
            p_lead_id: params.leadId,
            p_stage: 'Site visit booked',
          });
          if (stageError) throw stageError;
        }
      }

      if (params.clientEmail) {
        const scheduledLabel = new Date(params.scheduledAt).toLocaleString();
        await Promise.all([
          supabase.from('activities').insert({
            entity_type: 'lead',
            entity_id: params.leadId,
            kind: 'system',
            body: `Site visit booked for ${scheduledLabel} at ${params.address}`,
            actor_id: user?.id ?? null,
          }),
          supabase.from('email_queue').insert({
            recipient_email: params.clientEmail,
            subject: `Site Visit Confirmed — ${scheduledLabel}`,
            body_text: `Hello ${params.clientName}, your site visit is confirmed for ${scheduledLabel} at ${params.address}.`,
            body_html: `<p>Hello ${params.clientName},</p><p>Your site visit is confirmed for <strong>${scheduledLabel}</strong> at <strong>${params.address}</strong>.</p>`,
            created_by: user?.id ?? null,
          }),
        ]);
        void supabase.functions.invoke('send-email');
      }

      return data as SiteVisitRow;
    },
    onSuccess: (visit) => {
      void queryClient.invalidateQueries({ queryKey: ['site_visits', 'lead', visit.lead_id] });
      void queryClient.invalidateQueries({ queryKey: ['lead'] });
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      toast.success('Site visit booked');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
