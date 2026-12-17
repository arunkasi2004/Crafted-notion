import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { QUERY_STALE } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type {
  DeliveryRow,
  ProductRow,
  ProjectOrderSummaryRow,
  PurchaseOrderRow,
  VendorRow,
} from './schemas';

export function useVendors() {
  return useQuery({
    queryKey: ['vendors'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vendors')
        .select('*')
        .is('archived_at', null)
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as VendorRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: isSupabaseConfigured,
  });
}

export const ORDERS_PAGE_SIZE = 50;

export function useInfiniteProducts(search = '') {
  const { profile } = useAuth();
  const role = profile?.role;

  return useInfiniteQuery({
    queryKey: ['products', 'paged', role, search],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * ORDERS_PAGE_SIZE;
      const to = from + ORDERS_PAGE_SIZE - 1;
      let query = supabase
        .from('products')
        .select('*, vendors(name)')
        .is('archived_at', null)
        .order('name', { ascending: true })
        .range(from, to);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(`name.ilike.${term},sku.ilike.${term},category.ilike.${term}`);
      }

      const { data: prodData, error } = await query;
      if (error) throw error;
      const rows = (prodData ?? []) as ProductRow[];
      const canReadPrices = role === 'owner' || role === 'manager';

      const [tradeRes, retailRes] = await Promise.all([
        canReadPrices
          ? supabase.from('current_product_trade_prices').select('product_id, unit_cost')
          : Promise.resolve({ data: [] as Array<{ product_id: string; unit_cost: number }> }),
        canReadPrices
          ? supabase.from('current_product_retail_prices').select('product_id, unit_price')
          : Promise.resolve({ data: [] as Array<{ product_id: string; unit_price: number }> }),
      ]);

      const tradeMap = new Map(
        (tradeRes.data ?? []).map((t) => [t.product_id, Number(t.unit_cost)])
      );
      const retailMap = new Map(
        (retailRes.data ?? []).map((r) => [r.product_id, Number(r.unit_price)])
      );

      return rows.map((p) => ({
        ...p,
        trade_cost: tradeMap.get(p.id) ?? null,
        retail_price: retailMap.get(p.id) ?? null,
      }));
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === ORDERS_PAGE_SIZE ? allPages.length : undefined,
    staleTime: QUERY_STALE.REFERENCE,
    placeholderData: keepPreviousData,
    enabled: Boolean(role && isSupabaseConfigured),
  });
}

export function useInfinitePurchaseOrders() {
  const { profile } = useAuth();
  const canReadFullPo = profile?.role === 'owner' || profile?.role === 'manager';

  return useInfiniteQuery({
    queryKey: ['purchase_orders', 'paged', profile?.role],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * ORDERS_PAGE_SIZE;
      const to = from + ORDERS_PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from('purchase_orders')
        .select('*, vendors(name, email), projects(name)')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error) throw error;
      return (data ?? []) as PurchaseOrderRow[];
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === ORDERS_PAGE_SIZE ? allPages.length : undefined,
    placeholderData: keepPreviousData,
    enabled: Boolean(canReadFullPo && isSupabaseConfigured),
  });
}

export function useProducts(search = '') {
  const { profile } = useAuth();
  const role = profile?.role;

  return useQuery({
    queryKey: ['products', role, search],
    queryFn: async () => {
      let query = supabase
        .from('products')
        .select('*, vendors(name)')
        .is('archived_at', null)
        .order('name', { ascending: true })
        .limit(100);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(`name.ilike.${term},sku.ilike.${term},category.ilike.${term}`);
      }

      const { data: prodData, error } = await query;
      if (error) throw error;
      const rows = (prodData ?? []) as ProductRow[];

      const canReadPrices = role === 'owner' || role === 'manager';

      const [tradeRes, retailRes] = await Promise.all([
        canReadPrices
          ? supabase.from('current_product_trade_prices').select('product_id, unit_cost')
          : Promise.resolve({ data: [] as Array<{ product_id: string; unit_cost: number }> }),
        canReadPrices
          ? supabase.from('current_product_retail_prices').select('product_id, unit_price')
          : Promise.resolve({ data: [] as Array<{ product_id: string; unit_price: number }> }),
      ]);

      const tradeMap = new Map(
        (tradeRes.data ?? []).map((t) => [t.product_id, Number(t.unit_cost)])
      );
      const retailMap = new Map(
        (retailRes.data ?? []).map((r) => [r.product_id, Number(r.unit_price)])
      );

      return rows.map((p) => ({
        ...p,
        trade_cost: tradeMap.get(p.id) ?? null,
        retail_price: retailMap.get(p.id) ?? null,
      }));
    },
    staleTime: QUERY_STALE.REFERENCE,
    placeholderData: keepPreviousData,
    enabled: Boolean(role && isSupabaseConfigured),
  });
}

export function usePurchaseOrders() {
  const { profile } = useAuth();
  const canReadFullPo = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['purchase_orders', profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('purchase_orders')
        .select('*, vendors(name, email), projects(name)')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as PurchaseOrderRow[];
    },
    enabled: Boolean(canReadFullPo && isSupabaseConfigured),
  });
}

export function useProjectOrderSummaries(projectId?: string) {
  return useQuery({
    queryKey: ['project_order_summaries', projectId ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('project_order_summaries')
        .select('*')
        .order('created_at', { ascending: false });
      if (projectId) {
        q = q.eq('project_id', projectId);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as ProjectOrderSummaryRow[];
    },
    enabled: isSupabaseConfigured,
  });
}

export function useDeliveries() {
  return useQuery({
    queryKey: ['deliveries'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('deliveries')
        .select('*, purchase_orders(po_number, project_id, vendor_id)')
        .is('archived_at', null)
        .order('expected_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as DeliveryRow[];
    },
    enabled: isSupabaseConfigured,
  });
}

export function useMarkDeliveryReceived() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (params: {
      id: string;
      actual_date?: string | null;
      damage_notes?: string | null;
    }) => {
      const actualDate = params.actual_date ?? new Date().toISOString().slice(0, 10);
      const { error } = await supabase
        .from('deliveries')
        .update({
          actual_date: actualDate,
          received_by: user?.id ?? null,
          ...(params.damage_notes !== undefined ? { damage_notes: params.damage_notes } : {}),
        })
        .eq('id', params.id);
      if (error) throw error;
    },
    onMutate: async (params) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['deliveries'] }),
        queryClient.cancelQueries({ queryKey: ['site_engineer_deliveries'] }),
      ]);
      const prevDeliveries = queryClient.getQueryData<DeliveryRow[]>(['deliveries']);
      const prevSe = queryClient.getQueriesData<
        Array<{ id: string; expected_date: string | null; actual_date: string | null; damage_notes: string | null }>
      >({ queryKey: ['site_engineer_deliveries'] });
      const actualDate = params.actual_date ?? new Date().toISOString().slice(0, 10);

      queryClient.setQueryData<DeliveryRow[]>(['deliveries'], (old) =>
        old?.map((d) =>
          d.id === params.id
            ? {
                ...d,
                actual_date: actualDate,
                ...(params.damage_notes !== undefined ? { damage_notes: params.damage_notes } : {}),
              }
            : d
        )
      );
      queryClient.setQueriesData<
        Array<{ id: string; expected_date: string | null; actual_date: string | null; damage_notes: string | null }>
      >({ queryKey: ['site_engineer_deliveries'] }, (old) =>
        old?.map((d) =>
          d.id === params.id
            ? {
                ...d,
                actual_date: actualDate,
                ...(params.damage_notes !== undefined ? { damage_notes: params.damage_notes } : {}),
              }
            : d
        )
      );
      return { prevDeliveries, prevSe };
    },
    onSuccess: () => {
      toast.success('Delivery updated');
    },
    onError: (err: Error, _vars, ctx) => {
      if (ctx?.prevDeliveries) queryClient.setQueryData(['deliveries'], ctx.prevDeliveries);
      ctx?.prevSe?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(humanizeDbError(err));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['deliveries'] });
      void queryClient.invalidateQueries({ queryKey: ['site_engineer_deliveries'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
}

export function useArchiveProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('products')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      toast('Product removed from catalogue', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              const { error } = await supabase
                .from('products')
                .update({ archived_at: null })
                .eq('id', id);
              if (error) throw error;
              void queryClient.invalidateQueries({ queryKey: ['products'] });
              toast.success('Product restored');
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

export function useArchiveVendor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('vendors')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['vendors'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      toast('Vendor removed', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              const { error } = await supabase
                .from('vendors')
                .update({ archived_at: null })
                .eq('id', id);
              if (error) throw error;
              void queryClient.invalidateQueries({ queryKey: ['vendors'] });
              void queryClient.invalidateQueries({ queryKey: ['products'] });
              toast.success('Vendor restored');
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

export function useArchivePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('purchase_orders')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
      void queryClient.invalidateQueries({ queryKey: ['project_order_summaries'] });
      void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      toast('Purchase order deleted', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              const { error } = await supabase
                .from('purchase_orders')
                .update({ archived_at: null })
                .eq('id', id);
              if (error) throw error;
              void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
              void queryClient.invalidateQueries({ queryKey: ['project_order_summaries'] });
              void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
              void queryClient.invalidateQueries({ queryKey: ['today'] });
              toast.success('Purchase order restored');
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

export function useArchivePoLine() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; poId: string }) => {
      const { error } = await supabase
        .from('po_lines')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', params.id);
      if (error) throw error;
      return params;
    },
    onSuccess: ({ id, poId }) => {
      void queryClient.invalidateQueries({ queryKey: ['po_lines', poId] });
      void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
      void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
      toast('PO item removed', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              const { error } = await supabase
                .from('po_lines')
                .update({ archived_at: null })
                .eq('id', id);
              if (error) throw error;
              void queryClient.invalidateQueries({ queryKey: ['po_lines', poId] });
              void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
              void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
              toast.success('PO item restored');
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
