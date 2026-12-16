import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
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
