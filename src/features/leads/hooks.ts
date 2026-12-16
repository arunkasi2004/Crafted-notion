import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type {
  ActivityRow,
  LeadRow,
  LeadStage,
  LeadStageHistoryRow,
  QuickLeadInput,
} from './schemas';

export function useLeads(search = '') {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const channel = supabase
      .channel('leads-board-realtime')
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
    queryKey: ['leads', search],
    queryFn: async () => {
      let query = supabase
        .from('leads')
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
    enabled: isSupabaseConfigured,
  });
}

export function useLeadDetail(leadId: string | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isSupabaseConfigured || !leadId) return;

    const channel = supabase
      .channel(`lead-detail-${leadId}`)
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
    queryKey: ['lead', leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leads')
        .select('*')
        .eq('id', leadId!)
        .maybeSingle();
      if (error) throw error;
      return data as LeadRow | null;
    },
    enabled: Boolean(leadId && isSupabaseConfigured),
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
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (params: { values: QuickLeadInput; roundRobinEnabled: boolean }) => {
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
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useUpdateLead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<LeadRow> }) => {
      const { data, error } = await supabase
        .from('leads')
        .update(params.patch)
        .eq('id', params.id)
        .select('*')
        .single();
      if (error) throw error;
      return data as LeadRow;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['lead', updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['lead_stage_history', updated.id] });
      void queryClient.invalidateQueries({ queryKey: ['activities', 'lead', updated.id] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useMoveLeadStage() {
  const updateLead = useUpdateLead();
  return {
    ...updateLead,
    moveStage: (id: string, stage: LeadStage, lostReason?: string) =>
      updateLead.mutateAsync({
        id,
        patch: {
          stage,
          ...(stage === 'Lost' ? { lost_reason: lostReason ?? null } : {}),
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
    onSuccess: (_row, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['activities', vars.entity_type, vars.entity_id],
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useArchiveLead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('leads')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      toast('Lead archived', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            await supabase.from('leads').update({ archived_at: null }).eq('id', id);
            void queryClient.invalidateQueries({ queryKey: ['leads'] });
            void queryClient.invalidateQueries({ queryKey: ['today'] });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
