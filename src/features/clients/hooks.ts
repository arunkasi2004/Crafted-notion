import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { ClientFormInput, ClientRow } from './schemas';

export const CLIENTS_PAGE_SIZE = 50;

export function useInfiniteClients(search = '') {
  return useInfiniteQuery({
    queryKey: ['clients', 'paged', search],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * CLIENTS_PAGE_SIZE;
      const to = from + CLIENTS_PAGE_SIZE - 1;
      let query = supabase
        .from('clients')
        .select('*')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .range(from, to);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(`name.ilike.${term},phone.ilike.${term},email.ilike.${term},state.ilike.${term}`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as ClientRow[];
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === CLIENTS_PAGE_SIZE ? allPages.length : undefined,
    placeholderData: keepPreviousData,
    enabled: isSupabaseConfigured,
  });
}

export function useClients(search = '') {
  return useQuery({
    queryKey: ['clients', search],
    queryFn: async () => {
      let query = supabase
        .from('clients')
        .select('*')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .limit(50);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(`name.ilike.${term},phone.ilike.${term},email.ilike.${term},state.ilike.${term}`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as ClientRow[];
    },
    placeholderData: keepPreviousData,
    enabled: isSupabaseConfigured,
  });
}

export function useSaveClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id?: string; values: ClientFormInput }) => {
      const payload = {
        name: params.values.name.trim(),
        phone: params.values.phone?.trim() || null,
        email: params.values.email?.trim() || null,
        billing_address: params.values.billing_address?.trim() || null,
        site_address: params.values.site_address?.trim() || null,
        state: params.values.state?.trim() || null,
        style_notes: params.values.style_notes?.trim() || null,
        palette: params.values.palette?.trim() || null,
        notes: params.values.notes?.trim() || null,
        ...(params.values.is_repeat_client !== undefined
          ? { is_repeat_client: params.values.is_repeat_client }
          : {}),
      };

      if (params.id) {
        const { data, error } = await supabase
          .from('clients')
          .update(payload)
          .eq('id', params.id)
          .select('*')
          .single();
        if (error) throw error;
        return data as ClientRow;
      }

      const { data, error } = await supabase
        .from('clients')
        .insert(payload)
        .select('*')
        .single();
      if (error) throw error;
      return data as ClientRow;
    },
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      if (vars.id) {
        void queryClient.invalidateQueries({ queryKey: ['client', vars.id] });
      }
      toast.success('Client saved');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });
}

export function useClientDetail(clientId: string | undefined) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  const clientQuery = useQuery({
    queryKey: ['client', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .eq('id', clientId!)
        .maybeSingle();
      if (error) throw error;
      return data as ClientRow | null;
    },
    enabled: Boolean(clientId && isSupabaseConfigured),
  });

  const leadsQuery = useQuery({
    queryKey: ['client_leads', profile?.role, clientId],
    queryFn: async () => {
      const table = canSeeMoney ? 'leads' : 'designer_leads';
      const { data, error } = await supabase
        .from(table)
        .select('id, name, stage, project_type, total_sq_ft, next_follow_up, updated_at')
        .eq('client_id', clientId!)
        .is('archived_at', null)
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        name: string;
        stage: string;
        project_type: string;
        total_sq_ft: number;
        next_follow_up: string | null;
        updated_at: string;
      }>;
    },
    enabled: Boolean(clientId && profile?.role && isSupabaseConfigured),
  });

  const projectsQuery = useQuery({
    queryKey: ['client_projects', profile?.role, clientId],
    queryFn: async () => {
      const table = canSeeMoney ? 'projects' : 'designer_projects';
      const cols = canSeeMoney
        ? 'id, name, stage, size, project_type, budget, target_date, updated_at'
        : 'id, name, stage, size, project_type, target_date, updated_at';
      const { data, error } = await supabase
        .from(table)
        .select(cols)
        .eq('client_id', clientId!)
        .is('archived_at', null)
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Array<{
        id: string;
        name: string;
        stage: string;
        size: string | null;
        project_type: string;
        budget?: number;
        target_date: string | null;
        updated_at: string;
      }>;
    },
    enabled: Boolean(clientId && profile?.role && isSupabaseConfigured),
  });

  const invoicesQuery = useQuery({
    queryKey: ['client_invoices', profile?.role, clientId],
    queryFn: async () => {
      const projIds = (projectsQuery.data ?? []).map((p) => p.id);
      if (projIds.length === 0) return [];
      const { data, error } = await supabase
        .from('invoices')
        .select('id, project_id, invoice_number, status, total_amount, due_date')
        .in('project_id', projIds)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        project_id: string;
        invoice_number: string;
        status: string;
        total_amount: number;
        due_date: string;
      }>;
    },
    enabled: Boolean(
      canSeeMoney && clientId && (projectsQuery.data?.length ?? 0) > 0 && isSupabaseConfigured
    ),
  });

  return { clientQuery, leadsQuery, projectsQuery, invoicesQuery };
}

export function useArchiveClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('clients')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      void queryClient.invalidateQueries({ queryKey: ['client', id] });
      toast('Client deleted from active directory', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              const { error } = await supabase
                .from('clients')
                .update({ archived_at: null })
                .eq('id', id);
              if (error) throw error;
              void queryClient.invalidateQueries({ queryKey: ['clients'] });
              void queryClient.invalidateQueries({ queryKey: ['client', id] });
              toast.success('Client restored');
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
