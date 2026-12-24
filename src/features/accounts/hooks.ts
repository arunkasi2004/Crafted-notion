import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { QUERY_STALE } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type {
  AccountLedgerRow,
  AccountRow,
  BankAccountRow,
  BankStatementLineRow,
  GstSummaryRow,
  PartyAgeingRow,
  PartyRow,
  PeriodRow,
  PettyCashRow,
  TrialBalanceRow,
  VendorBillRow,
  VoucherRow,
} from './schemas';

export function useAccountsCoreData() {
  const { profile } = useAuth();
  const { can } = useRbac();
  const isAdmin =
    profile?.role === 'owner' ||
    profile?.role === 'manager' ||
    profile?.role === 'accountant' ||
    can('accounts', 'view');

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('accounts')
        .select('*')
        .is('archived_at', null)
        .order('code', { ascending: true });
      if (error) throw error;
      return (data ?? []) as AccountRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const periodsQuery = useQuery({
    queryKey: ['periods'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('periods')
        .select('*')
        .is('archived_at', null)
        .order('start_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as PeriodRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const partiesQuery = useQuery({
    queryKey: ['parties'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('parties')
        .select('*')
        .is('archived_at', null)
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as PartyRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const vouchersQuery = useQuery({
    queryKey: ['vouchers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vouchers')
        .select('*, voucher_lines(*, accounts(code, name))')
        .is('archived_at', null)
        .order('voucher_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as VoucherRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const trialBalanceQuery = useQuery({
    queryKey: ['trial_balance'],
    queryFn: async () => {
      const { data, error } = await supabase.from('trial_balance').select('*');
      if (error) throw error;
      return (data ?? []) as TrialBalanceRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const ledgerQuery = useQuery({
    queryKey: ['account_ledger'],
    queryFn: async () => {
      const { data, error } = await supabase.from('account_ledger').select('*').limit(200);
      if (error) throw error;
      return (data ?? []) as AccountLedgerRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const ageingQuery = useQuery({
    queryKey: ['party_ageing'],
    queryFn: async () => {
      const { data, error } = await supabase.from('party_ageing').select('*');
      if (error) throw error;
      return (data ?? []) as PartyAgeingRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const gstQuery = useQuery({
    queryKey: ['gst_summary'],
    queryFn: async () => {
      const { data, error } = await supabase.from('gst_summary').select('*').maybeSingle();
      if (error) throw error;
      return (data ?? {
        output_cgst: 0,
        output_sgst: 0,
        output_igst: 0,
        input_gst_credit: 0,
      }) as GstSummaryRow;
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const vendorBillsQuery = useQuery({
    queryKey: ['vendor_bills'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vendor_bills')
        .select('*, vendor_bill_lines(*)')
        .is('archived_at', null)
        .order('bill_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as VendorBillRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const bankAccountsQuery = useQuery({
    queryKey: ['bank_accounts'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bank_accounts')
        .select('*')
        .is('archived_at', null)
        .order('bank_name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as BankAccountRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const bankLinesQuery = useQuery({
    queryKey: ['bank_statement_lines'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bank_statement_lines')
        .select('*')
        .is('archived_at', null)
        .order('txn_date', { ascending: false })
        .limit(150);
      if (error) throw error;
      return (data ?? []) as BankStatementLineRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const pettyCashQuery = useQuery({
    queryKey: ['petty_cash_entries'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('petty_cash_entries')
        .select('*')
        .is('archived_at', null)
        .order('entry_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PettyCashRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  return {
    accountsQuery,
    periodsQuery,
    partiesQuery,
    vouchersQuery,
    trialBalanceQuery,
    ledgerQuery,
    ageingQuery,
    gstQuery,
    vendorBillsQuery,
    bankAccountsQuery,
    bankLinesQuery,
    pettyCashQuery,
  };
}

export function useSaveVoucher() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      voucher_type: string;
      voucher_date: string;
      narration: string;
      project_id: string | null;
      party_id: string | null;
      post_now: boolean;
      lines: Array<{
        account_id: string;
        debit: number;
        credit: number;
        line_narration?: string;
      }>;
    }) => {
      const { data, error } = await supabase.rpc('save_balanced_voucher', {
        p_voucher_type: params.voucher_type,
        p_voucher_date: params.voucher_date,
        p_narration: params.narration,
        p_project_id: params.project_id || null,
        p_party_id: params.party_id || null,
        p_post_now: params.post_now,
        p_lines: params.lines,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (_id, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      void queryClient.invalidateQueries({ queryKey: ['account_ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['gst_summary'] });
      toast.success(vars.post_now ? 'Voucher posted to ledger' : 'Voucher draft saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useReverseVoucher() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ voucherId, reason }: { voucherId: string; reason: string }) => {
      const { data, error } = await supabase.rpc('reverse_voucher', {
        p_voucher_id: voucherId,
        p_reason: reason,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      void queryClient.invalidateQueries({ queryKey: ['account_ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['gst_summary'] });
      toast.success('Reversal voucher posted');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function usePostFromEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ sourceType, sourceId }: { sourceType: string; sourceId: string }) => {
      const { data, error } = await supabase.rpc('post_from_event', {
        p_source_type: sourceType,
        p_source_id: sourceId,
      });
      if (error) throw error;
      return data as string | null;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      void queryClient.invalidateQueries({ queryKey: ['account_ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['gst_summary'] });
      void queryClient.invalidateQueries({ queryKey: ['vendor_bills'] });
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      code: string;
      name: string;
      account_group: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
      normal_balance: 'Debit' | 'Credit';
      opening_balance?: number;
      opening_side?: 'Debit' | 'Credit';
    }) => {
      const { data, error } = await supabase
        .from('accounts')
        .insert({
          code: input.code.trim(),
          name: input.name.trim(),
          account_group: input.account_group,
          normal_balance: input.normal_balance,
          opening_balance: input.opening_balance ?? 0,
          opening_side: input.opening_side ?? input.normal_balance,
        })
        .select('*')
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      toast.success('Ledger account created');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useImportOpeningBalances() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      updates: Array<{ accountId: string; opening_balance: number; opening_side: 'Debit' | 'Credit' }>
    ) => {
      for (const u of updates) {
        const { error } = await supabase
          .from('accounts')
          .update({
            opening_balance: u.opening_balance,
            opening_side: u.opening_side,
          })
          .eq('id', u.accountId);
        if (error) throw error;
      }
      return updates.length;
    },
    onSuccess: (count) => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      toast.success(`Updated opening balances for ${count} accounts`);
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}
