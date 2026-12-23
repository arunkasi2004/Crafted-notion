import { useMemo, useState } from 'react';
import { Copy, Eye, Plus, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';
import type { ProfileRow } from '@/lib/supabase';
import { useRbacMutations, useRbacMatrixData } from './hooks';
import { useRbac } from './rbacContextDef';
import {
  APPROVAL_DOC_KINDS,
  PERMISSION_ACTIONS,
  RECORD_SCOPES,
  customRoleSchema,
  slugifyRoleName,
  type ApprovalDocKind,
  type PermissionAction,
  type PermissionRow,
  type RecordScope,
} from './schemas';

const DOC_KIND_LABELS: Record<ApprovalDocKind, string> = {
  vendor_bill: 'Vendor Bills',
  purchase_order: 'Purchase Orders',
  discount: 'Proposal Discounts',
  expense_claim: 'Expense Claims',
};

const SCOPE_LABELS: Record<RecordScope, string> = {
  own: 'Own records only',
  assigned: 'Assigned projects only',
  all: 'All studio records',
};

export function RoleEditorCard({
  team,
  currency,
}: {
  team: ProfileRow[];
  currency: string;
}) {
  const { setViewAsUserId, viewAsUserId } = useRbac();
  const {
    rolesQuery,
    permissionsQuery,
    rolePermissionsQuery,
    userRolesQuery,
    approvalLimitsQuery,
  } = useRbacMatrixData(true);
  const {
    createRole,
    updateRole,
    setRolePermissionsBatch,
    upsertApprovalLimit,
    assignUserRole,
    removeUserRole,
  } = useRbacMutations();

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const permissions = useMemo(() => permissionsQuery.data ?? [], [permissionsQuery.data]);
  const rolePermissions = useMemo(
    () => rolePermissionsQuery.data ?? [],
    [rolePermissionsQuery.data]
  );
  const userRoles = useMemo(() => userRolesQuery.data ?? [], [userRolesQuery.data]);
  const approvalLimits = useMemo(() => approvalLimitsQuery.data ?? [], [approvalLimitsQuery.data]);

  const [selectedRoleId, setSelectedRoleId] = useState('');
  const activeRole = roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null;

  // Create/Copy Role form
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleScope, setNewRoleScope] = useState<RecordScope>('assigned');
  const [copyFromId, setCopyFromId] = useState('');

  // Extra Role Assignment form
  const [assignUserId, setAssignUserId] = useState('');
  const [assignRoleId, setAssignRoleId] = useState('');
  const [assignExpires, setAssignExpires] = useState('');

  // Approval limit draft overrides
  const [limitDrafts, setLimitDrafts] = useState<Partial<Record<ApprovalDocKind, string>>>({});

  const permGridByArea = useMemo(() => {
    const map = new Map<
      string,
      { area: string; description: string; actions: Partial<Record<PermissionAction, PermissionRow>> }
    >();
    for (const p of permissions) {
      const existing = map.get(p.area) ?? {
        area: p.area,
        description: p.description.replace(/^[^:]+:\s*/, ''),
        actions: {},
      };
      existing.actions[p.action] = p;
      map.set(p.area, existing);
    }
    return Array.from(map.values());
  }, [permissions]);

  const allowedSet = useMemo(() => {
    const set = new Set<string>();
    if (!activeRole) return set;
    for (const rp of rolePermissions) {
      if (rp.role_id === activeRole.id && rp.allowed) {
        set.add(rp.permission_id);
      }
    }
    return set;
  }, [activeRole, rolePermissions]);

  const handleToggleCell = (permId: string) => {
    if (!activeRole) return;
    setRolePermissionsBatch.mutate({
      roleId: activeRole.id,
      updates: [{ permissionId: permId, allowed: !allowedSet.has(permId) }],
    });
  };

  const handleToggleRow = (rowActions: Partial<Record<PermissionAction, PermissionRow>>) => {
    if (!activeRole) return;
    const ids = PERMISSION_ACTIONS.map((a) => rowActions[a]?.id).filter(Boolean) as string[];
    if (ids.length === 0) return;
    const allAllowed = ids.every((id) => allowedSet.has(id));
    setRolePermissionsBatch.mutate({
      roleId: activeRole.id,
      updates: ids.map((id) => ({ permissionId: id, allowed: !allAllowed })),
    });
  };

  const handleToggleColumn = (action: PermissionAction) => {
    if (!activeRole) return;
    const ids = permGridByArea
      .map((r) => r.actions[action]?.id)
      .filter(Boolean) as string[];
    if (ids.length === 0) return;
    const allAllowed = ids.every((id) => allowedSet.has(id));
    setRolePermissionsBatch.mutate({
      roleId: activeRole.id,
      updates: ids.map((id) => ({ permissionId: id, allowed: !allAllowed })),
    });
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = customRoleSchema.safeParse({
      name: newRoleName,
      record_scope: newRoleScope,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid role name');
      return;
    }
    const slug = slugifyRoleName(parsed.data.name);
    if (slug.length < 2) {
      toast.error('Role name must contain at least 2 letters or numbers');
      return;
    }
    const created = await createRole.mutateAsync({
      slug,
      name: parsed.data.name,
      record_scope: parsed.data.record_scope,
      copyFromRoleId: copyFromId || undefined,
    });
    setSelectedRoleId(created.id);
    setNewRoleName('');
    setCopyFromId('');
  };

  const handleAssignUserRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignUserId || !assignRoleId) {
      toast.error('Choose both a team member and a role');
      return;
    }
    await assignUserRole.mutateAsync({
      userId: assignUserId,
      roleId: assignRoleId,
      expiresAt: assignExpires ? new Date(`${assignExpires}T23:59:59`).toISOString() : null,
    });
    setAssignExpires('');
  };

  if (rolesQuery.isLoading || permissionsQuery.isLoading) {
    return <Skeleton className="h-72 w-full rounded-xl" />;
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <span>Flexible Roles, Permissions &amp; Approval Limits</span>
          </CardTitle>
          <CardDescription>
            Customize role templates, add custom roles, set rupee approval limits, assign time-bound roles, and preview with View As.
          </CardDescription>
        </div>
        {activeRole && (
          <Badge variant={activeRole.is_system ? 'neutral' : 'outline'}>
            {activeRole.is_system ? 'System Template' : 'Custom Role'} · {activeRole.slug}
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Role Switcher & Copy/Create */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-border p-3.5">
            <Label htmlFor="rbac-role-select">Select Role to Edit</Label>
            <Select
              id="rbac-role-select"
              value={activeRole?.id ?? ''}
              onChange={(e) => {
                setSelectedRoleId(e.target.value);
                setLimitDrafts({});
              }}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({SCOPE_LABELS[r.record_scope]})
                </option>
              ))}
            </Select>
            {activeRole?.description && (
              <p className="text-xs text-muted-foreground">{activeRole.description}</p>
            )}
          </div>

          <form
            onSubmit={(e) => void handleCreateRole(e)}
            className="space-y-2 rounded-lg border border-border p-3.5"
          >
            <Label htmlFor="rbac-new-role">Create or Copy Role</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                id="rbac-new-role"
                placeholder="e.g. Junior Buyer"
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
              />
              <Select
                aria-label="New role scope"
                value={newRoleScope}
                onChange={(e) => setNewRoleScope(e.target.value as RecordScope)}
              >
                {RECORD_SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {SCOPE_LABELS[s]}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Copy permissions from role"
                value={copyFromId}
                onChange={(e) => setCopyFromId(e.target.value)}
              >
                <option value="">Blank role</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    Copy: {r.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" size="sm" disabled={createRole.isPending}>
              {copyFromId ? (
                <Copy className="mr-1.5 h-3.5 w-3.5" />
              ) : (
                <Plus className="mr-1.5 h-3.5 w-3.5" />
              )}
              {copyFromId ? 'Copy Role' : 'Create Role'}
            </Button>
          </form>
        </div>

        {activeRole && (
          <>
            {/* Scope & Sensitive Switches */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 rounded-lg border border-border p-3.5">
              <div className="space-y-1">
                <Label htmlFor="rbac-scope">Record Scope</Label>
                <Select
                  id="rbac-scope"
                  value={activeRole.record_scope}
                  onChange={(e) =>
                    updateRole.mutate({
                      id: activeRole.id,
                      record_scope: e.target.value as RecordScope,
                    })
                  }
                >
                  {RECORD_SCOPES.map((s) => (
                    <option key={s} value={s}>
                      {SCOPE_LABELS[s]}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-1 lg:col-span-2 flex flex-wrap items-center gap-4 text-sm">
                {(
                  [
                    ['can_see_cost_margin', 'See cost & margins'],
                    ['can_see_salaries', 'See salaries'],
                    ['can_see_bank_details', 'See bank details'],
                    ['can_close_periods', 'Close periods'],
                    ['can_manage_users', 'Manage users'],
                  ] as const
                ).map(([flag, label]) => (
                  <label key={flag} className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(activeRole[flag])}
                      onChange={(e) =>
                        updateRole.mutate({
                          id: activeRole.id,
                          [flag]: e.target.checked,
                        })
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Area x Action Permission Matrix */}
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-xs">
                    <th className="p-2.5 min-w-[220px]">Area &amp; Description</th>
                    {PERMISSION_ACTIONS.map((action) => (
                      <th key={action} className="p-2 text-center capitalize">
                        <button
                          type="button"
                          onClick={() => handleToggleColumn(action)}
                          className="rounded px-2 py-1 font-semibold hover:bg-secondary"
                          title={`Toggle entire ${action} column`}
                        >
                          {action}
                        </button>
                      </th>
                    ))}
                    <th className="p-2 text-right">Row</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {permGridByArea.map((row) => (
                    <tr key={row.area} className="hover:bg-muted/20">
                      <td className="p-2.5">
                        <p className="font-medium capitalize">{row.area.replace(/_/g, ' ')}</p>
                        <p className="text-xs text-muted-foreground">{row.description}</p>
                      </td>
                      {PERMISSION_ACTIONS.map((action) => {
                        const perm = row.actions[action];
                        const checked = perm ? allowedSet.has(perm.id) : false;
                        return (
                          <td key={action} className="p-2 text-center">
                            {perm && (
                              <input
                                type="checkbox"
                                className="h-4 w-4 cursor-pointer accent-[#D9232A]"
                                aria-label={`${row.area} ${action}`}
                                checked={checked}
                                onChange={() => handleToggleCell(perm.id)}
                              />
                            )}
                          </td>
                        );
                      })}
                      <td className="p-2 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleToggleRow(row.actions)}
                        >
                          Toggle
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Rupee Approval Limits */}
            <div className="space-y-2 rounded-lg border border-border p-3.5">
              <p className="text-sm font-semibold">Approval Limits ({currency})</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {APPROVAL_DOC_KINDS.map((kind) => {
                  const row = approvalLimits.find(
                    (l) => l.role_id === activeRole.id && l.doc_kind === kind
                  );
                  const currentVal =
                    limitDrafts[kind] !== undefined
                      ? limitDrafts[kind]
                      : row?.max_amount === null || row?.max_amount === undefined
                        ? ''
                        : String(row.max_amount);
                  return (
                    <div key={kind} className="space-y-1">
                      <Label htmlFor={`lim-${kind}`}>{DOC_KIND_LABELS[kind]}</Label>
                      <div className="flex gap-1.5">
                        <Input
                          id={`lim-${kind}`}
                          type="number"
                          min="0"
                          step="100"
                          placeholder={row?.max_amount === null ? 'Unlimited' : '0'}
                          value={currentVal}
                          onChange={(e) =>
                            setLimitDrafts((prev) => ({ ...prev, [kind]: e.target.value }))
                          }
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const raw = (limitDrafts[kind] ?? currentVal ?? '').trim();
                            const maxAmount = raw === '' ? null : Number(raw);
                            if (maxAmount !== null && (!Number.isFinite(maxAmount) || maxAmount < 0)) {
                              toast.error('Enter a valid non-negative limit or leave blank for unlimited');
                              return;
                            }
                            upsertApprovalLimit.mutate({
                              roleId: activeRole.id,
                              docKind: kind,
                              maxAmount,
                            });
                          }}
                        >
                          Save
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Current:{' '}
                        {row?.max_amount === null
                          ? 'Unlimited'
                          : formatCurrency(row?.max_amount ?? 0, currency)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Team Multi-Role, Expiry & View As */}
        <div className="space-y-3 rounded-lg border border-border p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">Extra Role Grants, Expiry &amp; Read-Only View As</p>
              <p className="text-xs text-muted-foreground">
                Users can hold multiple roles (with optional expiry date). At least one active Owner is enforced.
              </p>
            </div>
            {viewAsUserId && (
              <Button type="button" size="sm" variant="outline" onClick={() => setViewAsUserId(null)}>
                Exit View As
              </Button>
            )}
          </div>

          <form onSubmit={(e) => void handleAssignUserRole(e)} className="grid gap-2 sm:grid-cols-4">
            <Select
              aria-label="Team member for role grant"
              value={assignUserId}
              onChange={(e) => setAssignUserId(e.target.value)}
            >
              <option value="">Select user...</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.role})
                </option>
              ))}
            </Select>
            <Select
              aria-label="Role to grant"
              value={assignRoleId}
              onChange={(e) => setAssignRoleId(e.target.value)}
            >
              <option value="">Select role...</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            <Input
              type="date"
              aria-label="Optional expiry date"
              value={assignExpires}
              onChange={(e) => setAssignExpires(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={assignUserRole.isPending}>
              <UserCheck className="mr-1.5 h-3.5 w-3.5" /> Assign Role
            </Button>
          </form>

          <div className="divide-y divide-border rounded-lg border border-border">
            {team.map((m) => {
              const memberGrants = userRoles.filter((ur) => ur.user_id === m.id);
              return (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm">{m.full_name}</span>
                    {memberGrants.map((g) => {
                      const roleObj = roles.find((r) => r.id === g.role_id);
                      return (
                        <span
                          key={g.id}
                          className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-0.5"
                        >
                          <span>{roleObj?.name ?? g.role_id}</span>
                          {g.expires_at && (
                            <span className="text-muted-foreground">
                              (exp {g.expires_at.slice(0, 10)})
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${roleObj?.name ?? 'role'} from ${m.full_name}`}
                            onClick={() => removeUserRole.mutate(g.id)}
                            className="ml-0.5 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={viewAsUserId === m.id ? 'default' : 'outline'}
                    onClick={() => setViewAsUserId(viewAsUserId === m.id ? null : m.id)}
                  >
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    {viewAsUserId === m.id ? 'Previewing' : 'View as'}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
