import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { QUERY_STALE } from '@/lib/queryClient';
import { supabase, type ProfileRow, type UserRole } from '@/lib/supabase';
import type { LookupKind, LookupValueRow, SettingsRow } from './schemas';

export const DEFAULT_SETTINGS: Omit<SettingsRow, 'id'> = {
  company_name: 'Crafted Notion',
  address: '',
  phone: '',
  email: '',
  currency: 'INR',
  tax_mode: 'gst_split',
  state: 'Karnataka',
  timezone: 'Asia/Kolkata',
  date_format: 'DD MMM YYYY',
  default_lead_time_days: 14,
  round_robin_enabled: true,
  invoice_prefix: 'CN',
  measurement_unit: 'sqft',
  office_hours: { start: '10:00', end: '19:00' },
  digest_time: '10:00',
  size_thresholds: { small_max_sqft: 500, medium_max_sqft: 1500 },
  v22_features: {
    rbac_editor: false,
    grouped_nav: false,
    hr_module: false,
    payroll_module: false,
    tally_mode: false,
    designer_workspace: false,
  },
  tax_rates: { flat_percent: 18, cgst_percent: 9, sgst_percent: 9, igst_percent: 18 },
  whatsapp_templates: {
    first_response:
      'Hi {{name}}, thank you for reaching out to {{company_name}} regarding your {{project_type}}. When is a good time for a quick discovery call?',
    follow_up:
      'Hi {{name}}, checking in from {{company_name}} on your {{project_type}}. Would you like to schedule a site visit this week?',
    site_visit_confirm:
      'Hi {{name}}, your site visit with {{company_name}} is confirmed. Looking forward to meeting you!',
  },
};

export function useSettings() {
  const { profile } = useAuth();
  const isOwner = profile?.role === 'owner';

  return useQuery({
    queryKey: ['settings', profile?.role ?? 'anon'],
    queryFn: async () => {
      if (isOwner) {
        const { data, error } = await supabase
          .from('settings')
          .select('*')
          .is('archived_at', null)
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        return data as SettingsRow | null;
      }

      const { data, error } = await supabase
        .from('studio_display_config')
        .select('*')
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        ...DEFAULT_SETTINGS,
        ...(data as Partial<SettingsRow>),
        id: '00000000-0000-0000-0000-000000000000',
      } as SettingsRow;
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(profile && isSupabaseConfigured),
  });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  return useMutation({
    mutationFn: async (patch: Partial<SettingsRow> & { id: string }) => {
      const { id, ...fields } = patch;
      const { data, error } = await supabase
        .from('settings')
        .update(fields)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return data as SettingsRow;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['settings', profile?.role ?? 'anon'], updated);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      toast.success('Settings saved');
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });
}

export function useLookupValues(kind?: LookupKind) {
  return useQuery({
    queryKey: ['lookup_values', kind ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('lookup_values')
        .select('*')
        .is('archived_at', null)
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true });
      if (kind) {
        q = q.eq('kind', kind);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as LookupValueRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: isSupabaseConfigured,
  });
}

export function useTeamProfiles() {
  return useQuery({
    queryKey: ['team_profiles'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ProfileRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: isSupabaseConfigured,
  });
}

export function useUpdateTeamProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      id: string;
      role?: UserRole;
      active?: boolean;
      labour_rate_per_hour?: number;
    }) => {
      const { id, ...fields } = params;
      const { data, error } = await supabase
        .from('profiles')
        .update(fields)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return data as ProfileRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['team_profiles'] });
      toast.success('Team member updated');
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });
}
