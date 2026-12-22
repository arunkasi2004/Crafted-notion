import { useEffect } from 'react';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { patchListOrInfiniteCache } from '@/lib/queryCache';
import { nextRealtimeChannelName, supabase } from '@/lib/supabase';
import type {
  ActivityRow,
  LeadRow,
  LeadStage,
  LeadStageHistoryRow,
  QuickLeadInput,
} from './schemas';

export const LEADS_PAGE_SIZE = 50;

export function useInfiniteLeads(search = '') {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useInfiniteQuery({
    queryKey: ['leads', 'paged', profile?.role, search],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * LEADS_PAGE_SIZE;
      const to = from + LEADS_PAGE_SIZE - 1;
      const table = canSeeMoney ? 'leads' : 'designer_leads';
      let query = supabase
        .from(table)
        .select('*')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .range(from, to);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(
          `name.ilike.${term},phone.ilike.${term},email.ilike.${term},city.ilike.${term},project_type.ilike.${term}`
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as LeadRow[];
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === LEADS_PAGE_SIZE ? allPages.length : undefined,
    placeholderData: keepPreviousData,
    enabled: Boolean(profile && profile.role !== 'site_engineer' && isSupabaseConfigured),
  });
}

export function useLeads(search = '') {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const channel = supabase
      .channel(nextRealtimeChannelName('leads-board-realtime'))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leads' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['leads'] });
          void queryClient.invalidateQueries({ queryKey: ['today'] });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({
    queryKey: ['leads', profile?.role, search],
    queryFn: async () => {
      const table = canSeeMoney ? 'leads' : 'designer_leads';
      let query = supabase
        .from(table)
        .select('*')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .limit(200);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(
          `name.ilike.${term},phone.ilike.${term},email.ilike.${term},city.ilike.${term},project_type.ilike.${term}`
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as LeadRow[];
    },
    placeholderData: keepPreviousData,
    enabled: Boolean(profile && profile.role !== 'site_engineer' && isSupabaseConfigured),
  });
}

export function useLeadDetail(leadId: string | undefined) {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  useEffect(() => {
    if (!isSupabaseConfigured || !leadId) return;

    const channel = supabase
      .channel(nextRealtimeChannelName(`lead-detail-${leadId}`))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leads', filter: `id=eq.${leadId}` },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['lead', leadId] });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [leadId, queryClient]);

  const leadQuery = useQuery({
    queryKey: ['lead', profile?.role, leadId],
    queryFn: async () => {
      const table = canSeeMoney ? 'leads' : 'designer_leads';
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('id', leadId!)
        .maybeSingle();
      if (error) throw error;
      return data as LeadRow | null;
    },
    enabled: Boolean(leadId && profile && isSupabaseConfigured),
  });

  const historyQuery = useQuery({
    queryKey: ['lead_stage_history', leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_stage_history')
        .select('*')
        .eq('lead_id', leadId!)
        .order('entered_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as LeadStageHistoryRow[];
    },
    enabled: Boolean(leadId && isSupabaseConfigured),
  });

  const activitiesQuery = useQuery({
    queryKey: ['activities', 'lead', leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activities')
        .select('*')
        .eq('entity_type', 'lead')
        .eq('entity_id', leadId!)
        .is('archived_at', null)
        .order('occurred_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ActivityRow[];
    },
    enabled: Boolean(leadId && isSupabaseConfigured),
  });

  return { leadQuery, historyQuery, activitiesQuery };
}

export function useCreateLead() {
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useMutation({
    mutationFn: async (params: { values: QuickLeadInput; roundRobinEnabled: boolean }) => {
      if (!canSeeMoney) {
        const { data: newId, error } = await supabase.rpc('save_designer_lead', {
          p_name: params.values.name.trim(),
          p_phone: params.values.phone?.trim() || null,
          p_email: params.values.email?.trim() || null,
          p_source: params.values.source,
          p_project_type: params.values.project_type.trim(),
          p_city: params.values.city?.trim() || null,
          p_next_follow_up: new Date(params.values.next_follow_up).toISOString(),
          p_notes: params.values.notes?.trim() || null,
        });
        if (error) throw error;
        const { data: created, error: readErr } = await supabase
          .from('designer_leads')
          .select('*')
          .eq('id', newId as string)
          .single();
        if (readErr) throw readErr;
        return created as LeadRow;
      }

      let ownerId = params.values.owner_id?.trim() || null;

      if (!ownerId && params.roundRobinEnabled) {
        const { data: rrId } = await supabase.rpc('assign_round_robin');
        ownerId = (rrId as string | null) ?? user?.id ?? null;
      } else if (!ownerId) {
        ownerId = user?.id ?? null;
      }

      const roughBudget =
        params.values.rough_budget === '' || params.values.rough_budget === undefined
          ? null
          : Number(params.values.rough_budget);

      const { data, error } = await supabase
        .from('leads')
        .insert({
          name: params.values.name.trim(),
          phone: params.values.phone?.trim() || null,
          email: params.values.email?.trim() || null,
          source: params.values.source,
          project_type: params.values.project_type.trim(),
          next_follow_up: new Date(params.values.next_follow_up).toISOString(),
          owner_id: ownerId,
          rough_budget: roughBudget,
          city: params.values.city?.trim() || null,
          notes: params.values.notes?.trim() || null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();

      if (error) throw error;
      return data as LeadRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      toast.success('Lead added');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });
}

export function useUpdateLead() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<LeadRow> }) => {
      if (!canSeeMoney) {
        const { error } = await supabase.rpc('save_designer_lead', {
          p_lead_id: params.id,
          p_name: params.patch.name ?? null,
          p_phone: params.patch.phone ?? null,
          p_email: params.patch.email ?? null,
          p_source: params.patch.source ?? null,
          p_project_type: params.patch.project_type ?? null,
          p_city: params.patch.city ?? null,
          p_next_follow_up: params.patch.next_follow_up ?? null,
          p_stage: params.patch.stage ?? null,
          p_project_size: params.patch.project_size ?? null,
          p_lost_reason: params.patch.lost_reason ?? null,
          p_notes: params.patch.notes ?? null,
          p_archived_at: params.patch.archived_at ?? null,
        });
        if (error) throw error;
        const { data: refreshed } = await supabase
          .from('designer_leads')
          .select('*')
          .eq('id', params.id)
          .maybeSingle();
        return (refreshed ?? { id: params.id, ...params.patch }) as LeadRow;
      }

      const { data, error } = await supabase
        .from('leads')
        .update(params.patch)
        .eq('id', params.id)
        .select('*')
        .single();
      if (error) throw error;
      return data as LeadRow;
    },
    onMutate: async (params) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['leads'] }),
        queryClient.cancelQueries({ queryKey: ['today', 'leads'] }),
        queryClient.cancelQueries({ queryKey: ['lead', profile?.role, params.id] }),
      ]);

      const previousDetail = queryClient.getQueryData<LeadRow>([
        'lead',
        profile?.role,
        params.id,
      ]);
      const previousLists = queryClient.getQueriesData<LeadRow[]>({ queryKey: ['leads'] });
      const previousToday = queryClient.getQueriesData<LeadRow[]>({
        queryKey: ['today', 'leads'],
      });

      const optimisticPatch: Partial<LeadRow> = {
        ...params.patch,
        updated_at: new Date().toISOString(),
      };

      if (previousDetail) {
        queryClient.setQueryData<LeadRow>(['lead', profile?.role, params.id], {
          ...previousDetail,
          ...optimisticPatch,
        });
      }

      queryClient.setQueriesData({ queryKey: ['leads'] }, (old) =>
        patchListOrInfiniteCache<LeadRow>(old, (items) =>
          items.map((item) => (item.id === params.id ? { ...item, ...optimisticPatch } : item))
        )
      );
      queryClient.setQueriesData({ queryKey: ['today', 'leads'] }, (old) =>
        patchListOrInfiniteCache<LeadRow>(old, (items) =>
          items.map((item) => (item.id === params.id ? { ...item, ...optimisticPatch } : item))
        )
      );

      return { previousDetail, previousLists, previousToday };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['lead', profile?.role, updated.id], updated);
      queryClient.setQueriesData({ queryKey: ['leads'] }, (old) =>
        patchListOrInfiniteCache<LeadRow>(old, (items) =>
          items.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
        )
      );
    },
    onError: (err: Error, params, context) => {
      if (context?.previousDetail) {
        queryClient.setQueryData(['lead', profile?.role, params.id], context.previousDetail);
      }
      context?.previousLists?.forEach(([key, data]) => {
        queryClient.setQueryData(key, data);
      });
      context?.previousToday?.forEach(([key, data]) => {
        queryClient.setQueryData(key, data);
      });
      toast.error(humanizeDbError(err));
    },
    onSettled: (_data, _err, params) => {
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['lead', profile?.role, params.id] });
      void queryClient.invalidateQueries({ queryKey: ['lead_stage_history', params.id] });
      void queryClient.invalidateQueries({ queryKey: ['activities', 'lead', params.id] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
}

export function useMoveLeadStage() {
  const updateLead = useUpdateLead();
  return {
    ...updateLead,
    moveStage: (
      id: string,
      stage: LeadStage,
      lostReason?: string,
      extraPatch?: Partial<LeadRow>
    ) =>
      updateLead.mutateAsync({
        id,
        patch: {
          stage,
          ...(stage === 'Lost' ? { lost_reason: lostReason ?? null } : { lost_reason: null }),
          ...extraPatch,
        },
      }),
  };
}

export function useLogActivity() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (params: {
      entity_type: 'lead' | 'client' | 'project';
      entity_id: string;
      kind: ActivityRow['kind'];
      body: string;
    }) => {
      const { data, error } = await supabase
        .from('activities')
        .insert({
          ...params,
          actor_id: user?.id ?? null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      return data as ActivityRow;
    },
    onMutate: async (vars) => {
      const key = ['activities', vars.entity_type, vars.entity_id] as const;
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ActivityRow[]>(key);
      const optimistic: ActivityRow = {
        id: `optimistic-${Date.now()}`,
        entity_type: vars.entity_type,
        entity_id: vars.entity_id,
        kind: vars.kind,
        body: vars.body,
        actor_id: user?.id ?? null,
        occurred_at: new Date().toISOString(),
      };
      queryClient.setQueryData<ActivityRow[]>(key, [optimistic, ...(previous ?? [])]);
      return { previous, key };
    },
    onError: (err: Error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.key, context.previous);
      }
      toast.error(humanizeDbError(err));
    },
    onSettled: (_data, _err, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['activities', vars.entity_type, vars.entity_id],
      });
    },
  });
}

export function useArchiveLead() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useMutation({
    mutationFn: async (id: string) => {
      if (!canSeeMoney) {
        const { error } = await supabase.rpc('save_designer_lead', {
          p_lead_id: id,
          p_archived_at: new Date().toISOString(),
        });
        if (error) throw error;
        return id;
      }
      const { error } = await supabase
        .from('leads')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['lead'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      toast('Lead deleted from active pipeline', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              if (!canSeeMoney) {
                const { error } = await supabase.rpc('save_designer_lead', {
                  p_lead_id: id,
                  p_archived_at: null,
                });
                if (error) throw error;
              } else {
                const { error } = await supabase
                  .from('leads')
                  .update({ archived_at: null })
                  .eq('id', id);
                if (error) throw error;
              }
              void queryClient.invalidateQueries({ queryKey: ['leads'] });
              void queryClient.invalidateQueries({ queryKey: ['lead'] });
              void queryClient.invalidateQueries({ queryKey: ['today'] });
              toast.success('Lead restored');
            } catch (err) {
              toast.error(humanizeDbError(err));
            }
          },
        },
      });
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });
}
