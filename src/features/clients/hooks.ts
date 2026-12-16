import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { isSupabaseConfigured } from '@/lib/env';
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success('Client saved');
    },
    onError: (err: Error) => toast.error(err.message),
  });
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
      toast('Client archived', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            await supabase.from('clients').update({ archived_at: null }).eq('id', id);
            void queryClient.invalidateQueries({ queryKey: ['clients'] });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
