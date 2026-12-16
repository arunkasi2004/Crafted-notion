import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import type { ClientRow } from '@/features/clients/schemas';
import type { AttachmentRow, RoomRow } from '@/features/visits/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type {
  InvoiceSummaryRow,
  ProjectFormInput,
  ProjectRow,
  ProposalSummaryRow,
} from './schemas';

export function useProjects(search = '') {
  return useQuery({
    queryKey: ['projects', search],
    queryFn: async () => {
      let query = supabase
        .from('projects')
        .select('*')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .limit(50);

      if (search.trim()) {
        const term = `%${search.trim()}%`;
        query = query.or(`name.ilike.${term},site_address.ilike.${term},project_type.ilike.${term}`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as ProjectRow[];
    },
    enabled: isSupabaseConfigured,
  });
}

export function useProjectDetail(projectId: string | undefined) {
  const projectQuery = useQuery({
    queryKey: ['project', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId!)
        .maybeSingle();
      if (error) throw error;
      return data as ProjectRow | null;
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const clientQuery = useQuery({
    queryKey: ['client', projectQuery.data?.client_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .eq('id', projectQuery.data!.client_id!)
        .maybeSingle();
      if (error) throw error;
      return data as ClientRow | null;
    },
    enabled: Boolean(projectQuery.data?.client_id && isSupabaseConfigured),
  });

  const roomsQuery = useQuery({
    queryKey: ['rooms', 'project', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rooms')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RoomRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const proposalsQuery = useQuery({
    queryKey: ['proposals', 'project', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('proposals')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('version', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ProposalSummaryRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const invoicesQuery = useQuery({
    queryKey: ['invoices', 'project', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as InvoiceSummaryRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['attachments', 'project', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('attachments')
        .select('*')
        .eq('entity_type', 'project')
        .eq('entity_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as AttachmentRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  return {
    projectQuery,
    clientQuery,
    roomsQuery,
    proposalsQuery,
    invoicesQuery,
    attachmentsQuery,
  };
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (values: ProjectFormInput) => {
      const { data, error } = await supabase
        .from('projects')
        .insert({
          name: values.name.trim(),
          client_id: values.client_id,
          site_address: values.site_address?.trim() || null,
          project_type: values.project_type.trim(),
          size: values.size,
          start_date: values.start_date || null,
          target_date: values.target_date || null,
          budget: Number(values.budget || 0),
          owner_id: user?.id ?? null,
          notes: values.notes?.trim() || null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      return data as ProjectRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast.success('Project created');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<ProjectRow> }) => {
      const { data, error } = await supabase
        .from('projects')
        .update(params.patch)
        .eq('id', params.id)
        .select('*')
        .single();
      if (error) throw error;
      return data as ProjectRow;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['project', updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useArchiveProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('projects')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast('Project archived', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            await supabase.from('projects').update({ archived_at: null }).eq('id', id);
            void queryClient.invalidateQueries({ queryKey: ['projects'] });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
