import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type {
  ClientTouchpointRow,
  CollectionPromiseRow,
  HandoverSurveyRow,
  PortalLinkRow,
  ProjectProfitabilityRow,
  SalesForecastRow,
  SalesTargetRow,
} from './schemas';

export function useSalesGrowthData() {
  const { profile } = useAuth();
  const isDesignTeam = profile?.role && profile.role !== 'site_engineer';
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  const targetsQuery = useQuery({
    queryKey: ['sales_targets', profile?.id, profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sales_targets')
        .select('*')
        .is('archived_at', null)
        .order('period_start', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SalesTargetRow[];
    },
    enabled: Boolean(isDesignTeam && isSupabaseConfigured),
  });

  const forecastQuery = useQuery({
    queryKey: ['sales_forecast', profile?.id, profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales_forecast').select('*');
      if (error) throw error;
      return (data ?? []) as SalesForecastRow[];
    },
    enabled: Boolean(isDesignTeam && isSupabaseConfigured),
  });

  const profitabilityQuery = useQuery({
    queryKey: ['project_profitability'],
    queryFn: async () => {
      const { data, error } = await supabase.from('project_profitability').select('*');
      if (error) throw error;
      return (data ?? []) as ProjectProfitabilityRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const surveysQuery = useQuery({
    queryKey: ['handover_surveys', profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('handover_surveys')
        .select('*')
        .is('archived_at', null)
        .order('submitted_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as HandoverSurveyRow[];
    },
    enabled: Boolean(isDesignTeam && isSupabaseConfigured),
  });

  return { targetsQuery, forecastQuery, profitabilityQuery, surveysQuery };
}

export function useClient360Growth(clientId: string | undefined) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  const healthQuery = useQuery({
    queryKey: ['client_health', clientId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('calc_client_health', {
        p_client_id: clientId!,
      });
      if (error) throw error;
      return (data ?? 'Good') as 'Good' | 'Watch' | 'At risk';
    },
    enabled: Boolean(clientId && isSupabaseConfigured),
  });

  const touchpointsQuery = useQuery({
    queryKey: ['client_touchpoints', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('client_touchpoints')
        .select('*')
        .eq('client_id', clientId!)
        .is('archived_at', null)
        .order('touched_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ClientTouchpointRow[];
    },
    enabled: Boolean(clientId && isSupabaseConfigured),
  });

  const promisesQuery = useQuery({
    queryKey: ['collection_promises', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('collection_promises')
        .select('*')
        .eq('client_id', clientId!)
        .is('archived_at', null)
        .order('promised_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as CollectionPromiseRow[];
    },
    enabled: Boolean(clientId && isAdmin && isSupabaseConfigured),
  });

  const portalLinksQuery = useQuery({
    queryKey: ['portal_links', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('portal_links')
        .select('*')
        .eq('client_id', clientId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PortalLinkRow[];
    },
    enabled: Boolean(clientId && isSupabaseConfigured),
  });

  const clientSurveysQuery = useQuery({
    queryKey: ['handover_surveys', 'client', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('handover_surveys')
        .select('*')
        .eq('client_id', clientId!)
        .is('archived_at', null)
        .order('submitted_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as HandoverSurveyRow[];
    },
    enabled: Boolean(clientId && isSupabaseConfigured),
  });

  return {
    healthQuery,
    touchpointsQuery,
    promisesQuery,
    portalLinksQuery,
    clientSurveysQuery,
  };
}
