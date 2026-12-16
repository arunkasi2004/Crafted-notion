import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type {
  ChangeOrderFormInput,
  ChangeOrderRow,
  InvoiceDetailRow,
  InvoiceFormInput,
  PaymentFormInput,
  ProjectFinancialsRow,
} from './schemas';

export function useProjectFinancials(projectId: string | undefined) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['project_financials', profile?.role, projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('project_financials')
        .select('*')
        .eq('project_id', projectId!)
        .maybeSingle();
      if (error) throw error;
      return data as ProjectFinancialsRow | null;
    },
    enabled: Boolean(projectId && canSeeMoney && isSupabaseConfigured),
  });
}

export function useAllProjectFinancials(ownerOnlyUserId?: string) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['project_financials', 'all', profile?.role, ownerOnlyUserId ?? 'studio'],
    queryFn: async () => {
      let query = supabase.from('project_financials').select('*').neq('project_stage', 'Closed');
      if (ownerOnlyUserId) {
        query = query.eq('owner_id', ownerOnlyUserId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as ProjectFinancialsRow[];
    },
    enabled: Boolean(canSeeMoney && isSupabaseConfigured),
  });
}

export function useChangeOrders(projectId: string | undefined) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['change_orders', profile?.role, projectId],
    queryFn: async () => {
      const table = canSeeMoney ? 'change_orders' : 'change_requests_safe';
      let query = supabase
        .from(table)
        .select('*')
        .eq('project_id', projectId!);
      if (canSeeMoney) {
        query = query.is('archived_at', null);
      }
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) throw error;
      return ((data ?? []) as Array<Partial<ChangeOrderRow>>).map((row) => ({
        ...row,
        cost_impact: row.cost_impact ?? 0,
        secret_token: row.secret_token ?? '',
      })) as ChangeOrderRow[];
    },
    enabled: Boolean(projectId && profile && isSupabaseConfigured),
  });
}

export function useRaiseChangeRequest(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      title: string;
      description: string;
      reason?: string;
      time_impact_days?: number;
    }) => {
      const { data, error } = await supabase.rpc('raise_change_request', {
        p_project_id: projectId,
        p_title: input.title,
        p_description: input.description,
        p_reason: input.reason?.trim() || null,
        p_time_impact_days: input.time_impact_days ?? 0,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['change_orders'] });
      toast.success('Scope change request submitted to Manager / Owner');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useCreateChangeOrder(projectId: string) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: ChangeOrderFormInput & { sendImmediately?: boolean }) => {
      const { data, error } = await supabase
        .from('change_orders')
        .insert({
          project_id: projectId,
          co_number: '',
          title: input.title,
          description: input.description,
          reason: input.reason?.trim() || null,
          cost_impact: input.cost_impact,
          time_impact_days: input.time_impact_days,
          status: input.sendImmediately ? 'Sent' : 'Draft',
          created_by: user?.id ?? null,
        })
        .select()
        .single();
      if (error) throw error;
      return data as ChangeOrderRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['change_orders', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      toast.success('Change order saved');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useSendChangeOrder(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (coId: string) => {
      const { data, error } = await supabase
        .from('change_orders')
        .update({ status: 'Sent' })
        .eq('id', coId)
        .select()
        .single();
      if (error) throw error;
      return data as ChangeOrderRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['change_orders', projectId] });
      toast.success('Change order ready to share with client');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useArchiveChangeOrder(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (coId: string) => {
      const { error } = await supabase
        .from('change_orders')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', coId);
      if (error) throw error;
      return coId;
    },
    onSuccess: (coId) => {
      void queryClient.invalidateQueries({ queryKey: ['change_orders', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      toast('Change order archived', {
        duration: 10000,
        action: {
          label: 'Undo',
          onClick: () => {
            void supabase
              .from('change_orders')
              .update({ archived_at: null })
              .eq('id', coId)
              .then(() => {
                void queryClient.invalidateQueries({ queryKey: ['change_orders', projectId] });
                void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
                void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
              });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useProjectInvoicesDetailed(projectId: string | undefined) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['invoices', 'project', profile?.role, projectId, 'detailed'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('invoices')
        .select('*, invoice_items(*), payments(*)')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as InvoiceDetailRow[];
      return rows.map((row) => ({
        ...row,
        invoice_items: (row.invoice_items ?? []).filter((item) => !item.archived_at),
        payments: (row.payments ?? []).filter((p) => !p.archived_at),
      }));
    },
    enabled: Boolean(projectId && canSeeMoney && isSupabaseConfigured),
  });
}

export function useOutstandingInvoices(ownerOnlyUserId?: string) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['today', 'invoices', profile?.role, ownerOnlyUserId ?? 'studio'],
    queryFn: async () => {
      const query = supabase
        .from('invoices')
        .select('id, project_id, invoice_number, status, due_date, total_amount, paid_amount, balance_due, projects(name, owner_id)')
        .in('status', ['Sent', 'Overdue'])
        .is('archived_at', null)
        .order('due_date', { ascending: true })
        .limit(50);

      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as Array<{
        id: string;
        project_id: string;
        invoice_number: string;
        status: string;
        due_date: string;
        total_amount: number;
        paid_amount: number;
        balance_due: number;
        projects?: { name?: string; owner_id?: string | null } | null;
      }>;
      if (ownerOnlyUserId) {
        return rows.filter((r) => r.projects?.owner_id === ownerOnlyUserId);
      }
      return rows;
    },
    enabled: Boolean(canSeeMoney && isSupabaseConfigured),
  });
}

export function useCreateInvoice(projectId: string) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: InvoiceFormInput & { proposalId?: string | null; sendImmediately?: boolean }) => {
      const { data: inv, error: invErr } = await supabase
        .from('invoices')
        .insert({
          project_id: projectId,
          proposal_id: input.proposalId ?? null,
          invoice_number: '',
          status: input.sendImmediately ? 'Sent' : 'Draft',
          due_date: input.due_date,
          notes: input.notes?.trim() || null,
          created_by: user?.id ?? null,
        })
        .select()
        .single();
      if (invErr) throw invErr;

      const itemsPayload = input.items.map((item) => ({
        invoice_id: inv.id,
        description: item.description.trim(),
        quantity: item.quantity,
        unit_price: item.unit_price,
        taxable: item.taxable,
        created_by: user?.id ?? null,
      }));

      const { error: itemsErr } = await supabase.from('invoice_items').insert(itemsPayload);
      if (itemsErr) throw itemsErr;

      return inv.id as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', 'project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['today', 'invoices'] });
      toast.success('Invoice created');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useCreateMilestoneInvoice(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      proposalId: string;
      label: string;
      amount: number;
      dueDate: string;
      taxable?: boolean;
    }) => {
      const { data, error } = await supabase.rpc('create_milestone_invoice', {
        p_project_id: projectId,
        p_proposal_id: params.proposalId,
        p_label: params.label,
        p_amount: params.amount,
        p_due_date: params.dueDate,
        p_taxable: params.taxable ?? true,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', 'project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['today', 'invoices'] });
      toast.success('Milestone invoice generated');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useUpdateInvoiceStatus(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ invoiceId, status }: { invoiceId: string; status: 'Draft' | 'Sent' }) => {
      const { error } = await supabase.from('invoices').update({ status }).eq('id', invoiceId);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', 'project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['today', 'invoices'] });
      toast.success('Invoice status updated');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useRecordPayment(projectId: string) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({ invoiceId, payment }: { invoiceId: string; payment: PaymentFormInput }) => {
      const { data, error } = await supabase
        .from('payments')
        .insert({
          invoice_id: invoiceId,
          paid_at: payment.paid_at,
          amount: payment.amount,
          method: payment.method,
          reference: payment.reference?.trim() || null,
          notes: payment.notes?.trim() || null,
          created_by: user?.id ?? null,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', 'project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['today', 'invoices'] });
      toast.success('Payment recorded');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useArchivePayment(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (paymentId: string) => {
      const { error } = await supabase
        .from('payments')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', paymentId);
      if (error) throw error;
      return paymentId;
    },
    onSuccess: (paymentId) => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', 'project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['today', 'invoices'] });
      toast('Payment removed', {
        duration: 10000,
        action: {
          label: 'Undo',
          onClick: () => {
            void supabase
              .from('payments')
              .update({ archived_at: null })
              .eq('id', paymentId)
              .then(() => {
                void queryClient.invalidateQueries({ queryKey: ['invoices', 'project', projectId] });
                void queryClient.invalidateQueries({ queryKey: ['today', 'invoices'] });
              });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
