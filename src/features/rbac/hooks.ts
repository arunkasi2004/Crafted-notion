import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { QUERY_STALE } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type {
  ApprovalDocKind,
  ApprovalLimitRow,
  EffectivePermissionsPayload,
  PermissionRow,
  RecordScope,
  RolePermissionRow,
  RoleRow,
  UserRoleRow,
} from './schemas';

export function useEffectivePermissions(targetUserId?: string | null) {
  const { user, profile } = useAuth();
  const effectiveUid = targetUserId || user?.id || null;

  return useQuery({
    queryKey: ['rbac', 'effective', effectiveUid, profile?.role ?? 'anon'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_effective_permissions', {
        p_target_user_id: targetUserId || null,
      });
      if (error) throw error;
      return (data ?? null) as EffectivePermissionsPayload | null;
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(user && profile && isSupabaseConfigured),
  });
}

export function useRbacMatrixData(enabled: boolean) {
  const rolesQuery = useQuery({
    queryKey: ['rbac', 'roles'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('roles')
        .select('*')
        .is('archived_at', null)
        .order('is_system', { ascending: false })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RoleRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(enabled && isSupabaseConfigured),
  });

  const permissionsQuery = useQuery({
    queryKey: ['rbac', 'permissions'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('permissions')
        .select('*')
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as PermissionRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(enabled && isSupabaseConfigured),
  });

  const rolePermissionsQuery = useQuery({
    queryKey: ['rbac', 'role_permissions'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('role_permissions')
        .select('*')
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as RolePermissionRow[];
    },
    enabled: Boolean(enabled && isSupabaseConfigured),
  });

  const userRolesQuery = useQuery({
    queryKey: ['rbac', 'user_roles'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_roles')
        .select('*')
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as UserRoleRow[];
    },
    enabled: Boolean(enabled && isSupabaseConfigured),
  });

  const approvalLimitsQuery = useQuery({
    queryKey: ['rbac', 'approval_limits'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('approval_limits')
        .select('*')
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as ApprovalLimitRow[];
    },
    enabled: Boolean(enabled && isSupabaseConfigured),
  });

  return {
    rolesQuery,
    permissionsQuery,
    rolePermissionsQuery,
    userRolesQuery,
    approvalLimitsQuery,
  };
}

export function useRbacMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const invalidateRbac = () => {
    void queryClient.invalidateQueries({ queryKey: ['rbac'] });
  };

  const createRole = useMutation({
    mutationFn: async (params: {
      slug: string;
      name: string;
      description?: string;
      record_scope: RecordScope;
      copyFromRoleId?: string;
    }) => {
      const { data: created, error } = await supabase
        .from('roles')
        .insert({
          slug: params.slug,
          name: params.name,
          description: params.description || null,
          is_system: false,
          record_scope: params.record_scope,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (params.copyFromRoleId) {
        const [{ data: srcPerms }, { data: srcLimits }] = await Promise.all([
          supabase
            .from('role_permissions')
            .select('permission_id, allowed')
            .eq('role_id', params.copyFromRoleId)
            .is('archived_at', null),
          supabase
            .from('approval_limits')
            .select('doc_kind, max_amount')
            .eq('role_id', params.copyFromRoleId)
            .is('archived_at', null),
        ]);

        if ((srcPerms ?? []).length > 0) {
          const { error: pErr } = await supabase.from('role_permissions').insert(
            (srcPerms ?? []).map((sp) => ({
              role_id: created.id,
              permission_id: sp.permission_id,
              allowed: sp.allowed,
              created_by: user?.id ?? null,
            }))
          );
          if (pErr) throw pErr;
        }
        if ((srcLimits ?? []).length > 0) {
          const { error: lErr } = await supabase.from('approval_limits').insert(
            (srcLimits ?? []).map((sl) => ({
              role_id: created.id,
              doc_kind: sl.doc_kind,
              max_amount: sl.max_amount,
              created_by: user?.id ?? null,
            }))
          );
          if (lErr) throw lErr;
        }
      }

      return created as RoleRow;
    },
    onSuccess: () => {
      invalidateRbac();
      toast.success('Role created');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const updateRole = useMutation({
    mutationFn: async (patch: Partial<RoleRow> & { id: string }) => {
      const { id, ...fields } = patch;
      const { error } = await supabase.from('roles').update(fields).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateRbac();
      toast.success('Role settings updated');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const setRolePermissionsBatch = useMutation({
    mutationFn: async (params: {
      roleId: string;
      updates: Array<{ permissionId: string; allowed: boolean }>;
    }) => {
      const rows = params.updates.map((u) => ({
        role_id: params.roleId,
        permission_id: u.permissionId,
        allowed: u.allowed,
        created_by: user?.id ?? null,
      }));
      const { error } = await supabase
        .from('role_permissions')
        .upsert(rows, { onConflict: 'role_id,permission_id' });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateRbac();
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const upsertApprovalLimit = useMutation({
    mutationFn: async (params: {
      roleId: string;
      docKind: ApprovalDocKind;
      maxAmount: number | null;
    }) => {
      const { error } = await supabase.from('approval_limits').upsert(
        {
          role_id: params.roleId,
          doc_kind: params.docKind,
          max_amount: params.maxAmount,
          created_by: user?.id ?? null,
        },
        { onConflict: 'role_id,doc_kind' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateRbac();
      toast.success('Approval limit saved');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const assignUserRole = useMutation({
    mutationFn: async (params: {
      userId: string;
      roleId: string;
      expiresAt: string | null;
    }) => {
      const { error } = await supabase.from('user_roles').upsert(
        {
          user_id: params.userId,
          role_id: params.roleId,
          expires_at: params.expiresAt,
          archived_at: null,
          created_by: user?.id ?? null,
        },
        { onConflict: 'user_id,role_id' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateRbac();
      toast.success('User role updated');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const removeUserRole = useMutation({
    mutationFn: async (userRoleId: string) => {
      const { error } = await supabase
        .from('user_roles')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', userRoleId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateRbac();
      toast.success('Role assignment removed');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  return {
    createRole,
    updateRole,
    setRolePermissionsBatch,
    upsertApprovalLimit,
    assignUserRole,
    removeUserRole,
  };
}
