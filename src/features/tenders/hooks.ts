import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type {
  RfqBidRow,
  RfqInviteRow,
  RfqItemRow,
  RfqPackageRow,
  TenderAddendumRow,
  TenderRow,
} from './schemas';

export function useTenders() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['tenders'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tenders')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as TenderRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });
}

export function useTenderAddenda(tenderId: string | undefined) {
  return useQuery({
    queryKey: ['tender_addenda', tenderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tender_addenda')
        .select('*')
        .eq('tender_id', tenderId!)
        .is('archived_at', null)
        .order('issued_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as TenderAddendumRow[];
    },
    enabled: Boolean(tenderId && isSupabaseConfigured),
  });
}

export function useRfqPackages() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['rfq_packages'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rfq_packages')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RfqPackageRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });
}

export function useRfqDetail(packageId: string | undefined) {
  const itemsQuery = useQuery({
    queryKey: ['rfq_items', packageId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rfq_items')
        .select('*')
        .eq('rfq_package_id', packageId!)
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RfqItemRow[];
    },
    enabled: Boolean(packageId && isSupabaseConfigured),
  });

  const invitesQuery = useQuery({
    queryKey: ['rfq_invites', packageId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rfq_invites')
        .select('*, vendors(name, email, phone)')
        .eq('rfq_package_id', packageId!)
        .is('archived_at', null)
        .order('invited_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RfqInviteRow[];
    },
    enabled: Boolean(packageId && isSupabaseConfigured),
  });

  const bidsQuery = useQuery({
    queryKey: ['rfq_bids', packageId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rfq_bids')
        .select('*')
        .eq('rfq_package_id', packageId!)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as RfqBidRow[];
    },
    enabled: Boolean(packageId && isSupabaseConfigured),
  });

  return { itemsQuery, invitesQuery, bidsQuery };
}

export function useAwardRfq() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { packageId: string; vendorId: string }) => {
      const { data, error } = await supabase.rpc('award_rfq', {
        p_package_id: params.packageId,
        p_vendor_id: params.vendorId,
      });
      if (error) throw error;
      return String(data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rfq_packages'] });
      void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
      toast.success('Package awarded — Draft Purchase Order created');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useConvertWonTender() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (tenderId: string) => {
      const { data, error } = await supabase.rpc('convert_won_tender', { p_tender_id: tenderId });
      if (error) throw error;
      return String(data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tenders'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast.success('Won Tender converted to Project & BOQ');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}
