import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import type { ClientRow } from '@/features/clients/schemas';
import type { AttachmentRow, RoomRow } from '@/features/visits/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import { patchListOrInfiniteCache } from '@/lib/queryCache';
import { supabase } from '@/lib/supabase';
import type {
  InvoiceSummaryRow,
  ProjectFormInput,
  ProjectRow,
  ProposalSummaryRow,
} from './schemas';

export function useProjects(search = '') {
  const { profile } = useAuth();
  const role = profile?.role;

  return useQuery({
    queryKey: ['projects', role, search],
    queryFn: async () => {
      if (role === 'site_engineer') {
        let query = supabase
          .from('contractor_assigned_projects')
          .select('*')
          .order('updated_at', { ascending: false });
        if (search.trim()) {
          const term = `%${search.trim()}%`;
          query = query.or(`name.ilike.${term},site_address.ilike.${term},client_name.ilike.${term}`);
        }
        const { data, error } = await query;
        if (error) throw error;
        return ((data ?? []) as Array<{ id: string; name: string; stage: ProjectRow['stage']; site_address: string | null; updated_at: string }>).map(
          (row) =>
            ({
              id: row.id,
              name: row.name,
              client_id: null,
              site_address: row.site_address,
              project_type: 'Assigned site project',
              stage: row.stage,
              stage_entered_at: row.updated_at,
              size: null,
              start_date: null,
              target_date: null,
              budget: 0,
              owner_id: null,
              member_ids: [],
              lead_id: null,
              notes: null,
              created_at: row.updated_at,
              updated_at: row.updated_at,
              archived_at: null,
            }) as ProjectRow
        );
      }

      const table = role === 'owner' || role === 'manager' ? 'projects' : 'designer_projects';
      let query = supabase
        .from(table)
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
    placeholderData: keepPreviousData,
    enabled: Boolean(role && isSupabaseConfigured),
  });
}

export function useProjectDetail(projectId: string | undefined) {
  const { profile } = useAuth();
  const role = profile?.role;
  const canSeeMoney = role === 'owner' || role === 'manager';

  const projectQuery = useQuery({
    queryKey: ['project', role, projectId],
    queryFn: async () => {
      if (role === 'site_engineer') {
        const { data, error } = await supabase
          .from('contractor_assigned_projects')
          .select('*')
          .eq('id', projectId!)
          .maybeSingle();
        if (error) throw error;
        if (!data) return null;
        return {
          id: data.id,
          name: data.name,
          client_id: null,
          site_address: data.site_address,
          project_type: 'Assigned site project',
          stage: data.stage,
          stage_entered_at: data.updated_at,
          size: null,
          start_date: null,
          target_date: null,
          budget: 0,
          owner_id: null,
          member_ids: [],
          lead_id: null,
          notes: null,
          created_at: data.updated_at,
          updated_at: data.updated_at,
          archived_at: null,
        } as ProjectRow;
      }

      const table = canSeeMoney ? 'projects' : 'designer_projects';
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('id', projectId!)
        .maybeSingle();
      if (error) throw error;
      return data as ProjectRow | null;
    },
    enabled: Boolean(projectId && role && isSupabaseConfigured),
  });

  const clientQuery = useQuery({
    queryKey: ['client', role, projectId, projectQuery.data?.client_id],
    queryFn: async () => {
      if (role === 'site_engineer') {
        const { data, error } = await supabase
          .from('site_engineer_project_clients')
          .select('*')
          .eq('project_id', projectId!)
          .maybeSingle();
        if (error) throw error;
        if (!data) return null;
        return {
          id: projectId!,
          name: (data as { client_name: string }).client_name ?? 'Client',
          site_address: (data as { site_address: string | null }).site_address ?? null,
          phone: null,
          email: null,
          billing_address: null,
          state: null,
          style_notes: null,
          palette: null,
          notes: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } as ClientRow;
      }

      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .eq('id', projectQuery.data!.client_id!)
        .maybeSingle();
      if (error) throw error;
      return data as ClientRow | null;
    },
    enabled: Boolean(
      isSupabaseConfigured &&
        ((role === 'site_engineer' && projectId) ||
          (role !== 'site_engineer' && projectQuery.data?.client_id))
    ),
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
    enabled: Boolean(projectId && canSeeMoney && isSupabaseConfigured),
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
    enabled: Boolean(projectId && canSeeMoney && isSupabaseConfigured),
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
  const { user, profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useMutation({
    mutationFn: async (values: ProjectFormInput) => {
      if (!canSeeMoney) {
        const { data: newId, error } = await supabase.rpc('save_designer_project', {
          p_name: values.name.trim(),
          p_client_id: values.client_id,
          p_site_address: values.site_address?.trim() || null,
          p_project_type: values.project_type.trim(),
          p_size: values.size,
          p_start_date: values.start_date || null,
          p_target_date: values.target_date || null,
          p_notes: values.notes?.trim() || null,
        });
        if (error) throw error;
        const { data: created, error: readErr } = await supabase
          .from('designer_projects')
          .select('*')
          .eq('id', newId as string)
          .single();
        if (readErr) throw readErr;
        return created as ProjectRow;
      }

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
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<ProjectRow> }) => {
      if (!canSeeMoney) {
        const { error } = await supabase.rpc('save_designer_project', {
          p_project_id: params.id,
          p_name: params.patch.name ?? null,
          p_site_address: params.patch.site_address ?? null,
          p_project_type: params.patch.project_type ?? null,
          p_stage: params.patch.stage ?? null,
          p_size: params.patch.size ?? null,
          p_start_date: params.patch.start_date ?? null,
          p_target_date: params.patch.target_date ?? null,
          p_notes: params.patch.notes ?? null,
          p_archived_at: params.patch.archived_at ?? null,
        });
        if (error) throw error;
        const { data: refreshed } = await supabase
          .from('designer_projects')
          .select('*')
          .eq('id', params.id)
          .maybeSingle();
        return (refreshed ?? { id: params.id, ...params.patch }) as ProjectRow;
      }

      const { data, error } = await supabase
        .from('projects')
        .update(params.patch)
        .eq('id', params.id)
        .select('*')
        .single();
      if (error) throw error;
      return data as ProjectRow;
    },
    onMutate: async (params) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['project', profile?.role, params.id] }),
        queryClient.cancelQueries({ queryKey: ['projects'] }),
      ]);
      const previousDetail = queryClient.getQueryData<ProjectRow>([
        'project',
        profile?.role,
        params.id,
      ]);
      const previousLists = queryClient.getQueriesData<ProjectRow[]>({ queryKey: ['projects'] });
      const optimisticPatch: Partial<ProjectRow> = {
        ...params.patch,
        updated_at: new Date().toISOString(),
      };
      if (previousDetail) {
        queryClient.setQueryData<ProjectRow>(['project', profile?.role, params.id], {
          ...previousDetail,
          ...optimisticPatch,
        });
      }
      queryClient.setQueriesData({ queryKey: ['projects'] }, (old) =>
        patchListOrInfiniteCache<ProjectRow>(old, (items) =>
          items.map((item) => (item.id === params.id ? { ...item, ...optimisticPatch } : item))
        )
      );
      return { previousDetail, previousLists };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['project', profile?.role, updated.id], updated);
      queryClient.setQueriesData({ queryKey: ['projects'] }, (old) =>
        patchListOrInfiniteCache<ProjectRow>(old, (items) =>
          items.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
        )
      );
    },
    onError: (err: Error, params, context) => {
      if (context?.previousDetail) {
        queryClient.setQueryData(['project', profile?.role, params.id], context.previousDetail);
      }
      context?.previousLists?.forEach(([key, data]) => {
        queryClient.setQueryData(key, data);
      });
      toast.error(err.message || 'Could not update project — reverted');
    },
    onSettled: (_data, _err, params) => {
      void queryClient.invalidateQueries({ queryKey: ['project', profile?.role, params.id] });
      void queryClient.invalidateQueries({ queryKey: ['project_stage_history', params.id] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export function useProjectStageHistory(projectId: string | undefined) {
  return useQuery({
    queryKey: ['project_stage_history', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('project_stage_history')
        .select('*')
        .eq('project_id', projectId!)
        .order('entered_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        project_id: string;
        from_stage: string | null;
        to_stage: string;
        entered_at: string;
        left_at: string | null;
        changed_by: string | null;
        duration_seconds: number | null;
      }>;
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });
}

export function useArchivedProjects(enabled: boolean) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['projects', 'archived', profile?.role],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .not('archived_at', 'is', null)
        .order('archived_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as ProjectRow[];
    },
    enabled: Boolean(enabled && canSeeMoney && isSupabaseConfigured),
  });
}

export function useRestoreProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('projects')
        .update({ archived_at: null })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast.success('Project restored');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useArchiveProject() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';

  return useMutation({
    mutationFn: async (id: string) => {
      if (!canSeeMoney) {
        const { error } = await supabase.rpc('save_designer_project', {
          p_project_id: id,
          p_archived_at: new Date().toISOString(),
        });
        if (error) throw error;
        return id;
      }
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
            if (!canSeeMoney) {
              await supabase.rpc('save_designer_project', {
                p_project_id: id,
                p_archived_at: null,
              });
            } else {
              await supabase.from('projects').update({ archived_at: null }).eq('id', id);
            }
            void queryClient.invalidateQueries({ queryKey: ['projects'] });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useManageProjectMembers() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();

  return useMutation({
    mutationFn: async (params: {
      projectId: string;
      memberIds: string[];
      ownerId?: string | null;
      previousMemberIds?: string[];
      previousOwnerId?: string | null;
      actionLabel?: string;
    }) => {
      const { data, error } = await supabase.rpc('manage_project_members', {
        p_project_id: params.projectId,
        p_member_ids: params.memberIds,
        p_owner_id: params.ownerId ?? null,
      });
      if (error) throw error;
      return data as { project_id: string; owner_id: string | null; member_ids: string[] };
    },
    onMutate: async (params) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['project', profile?.role, params.projectId] }),
        queryClient.cancelQueries({ queryKey: ['projects'] }),
      ]);
      const previousDetail = queryClient.getQueryData<ProjectRow>([
        'project',
        profile?.role,
        params.projectId,
      ]);
      const previousLists = queryClient.getQueriesData<ProjectRow[]>({ queryKey: ['projects'] });
      const nextOwner = params.ownerId !== undefined ? params.ownerId : previousDetail?.owner_id ?? null;
      const cleanMembers = Array.from(
        new Set(params.memberIds.filter((id) => Boolean(id) && id !== nextOwner))
      );
      const patch: Partial<ProjectRow> = {
        member_ids: cleanMembers,
        ...(params.ownerId !== undefined ? { owner_id: nextOwner } : {}),
        updated_at: new Date().toISOString(),
      };
      if (previousDetail) {
        queryClient.setQueryData<ProjectRow>(['project', profile?.role, params.projectId], {
          ...previousDetail,
          ...patch,
        });
      }
      queryClient.setQueriesData({ queryKey: ['projects'] }, (old) =>
        patchListOrInfiniteCache<ProjectRow>(old, (items) =>
          items.map((item) => (item.id === params.projectId ? { ...item, ...patch } : item))
        )
      );
      return { previousDetail, previousLists };
    },
    onSuccess: (res, params) => {
      if (params.previousMemberIds && params.actionLabel) {
        const prevMembers = params.previousMemberIds;
        const prevOwner = params.previousOwnerId ?? res.owner_id;
        toast.success(params.actionLabel, {
          duration: 10_000,
          action: {
            label: 'Undo',
            onClick: async () => {
              await supabase.rpc('manage_project_members', {
                p_project_id: params.projectId,
                p_member_ids: prevMembers,
                p_owner_id: prevOwner ?? null,
              });
              void queryClient.invalidateQueries({ queryKey: ['project'] });
              void queryClient.invalidateQueries({ queryKey: ['projects'] });
            },
          },
        });
      }
    },
    onError: (err: Error, params, context) => {
      if (context?.previousDetail) {
        queryClient.setQueryData(['project', profile?.role, params.projectId], context.previousDetail);
      }
      context?.previousLists?.forEach(([key, data]) => {
        queryClient.setQueryData(key, data);
      });
      toast.error(err.message || 'Could not update project members');
    },
    onSettled: (_data, _err, params) => {
      void queryClient.invalidateQueries({ queryKey: ['project', profile?.role, params.projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}
