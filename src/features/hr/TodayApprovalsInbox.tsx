import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Inbox, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/authContext';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { useSettings } from '@/features/settings/hooks';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type EmployeeJoin =
  | { full_name: string; user_id: string | null }
  | Array<{ full_name: string; user_id: string | null }>
  | null
  | undefined;

function unwrapEmployee(emp: EmployeeJoin): { full_name: string; user_id: string | null } | null {
  if (!emp) return null;
  return Array.isArray(emp) ? (emp[0] ?? null) : emp;
}

export function TodayApprovalsInbox({ currency }: { currency: string }) {
  const { user } = useAuth();
  const { can } = useRbac();
  const { data: settings } = useSettings();
  const queryClient = useQueryClient();

  const hrEnabled = Boolean(settings?.v22_features?.hr_module);
  const canApproveLeave = hrEnabled && can('hr_attendance_leave', 'approve');
  const canApproveClaims = hrEnabled && can('hr_claims', 'approve');
  const canApproveBills = can('accounts', 'approve');

  const pendingLeavesQuery = useQuery({
    queryKey: ['today', 'approvals', 'leave', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('id, start_date, end_date, days_count, reason, employee_id, employees(full_name, user_id)')
        .eq('status', 'Pending')
        .is('archived_at', null)
        .order('created_at', { ascending: true })
        .limit(8);
      if (error) throw error;
      return (data ?? []) as unknown as Array<{
        id: string;
        start_date: string;
        end_date: string;
        days_count: number;
        reason: string;
        employee_id: string;
        employees: EmployeeJoin;
      }>;
    },
    enabled: Boolean(canApproveLeave && isSupabaseConfigured),
  });

  const pendingClaimsQuery = useQuery({
    queryKey: ['today', 'approvals', 'claims', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expense_claims')
        .select('id, claim_number, category, amount, description, submitted_by, employees(full_name, user_id)')
        .eq('status', 'Submitted')
        .is('archived_at', null)
        .order('created_at', { ascending: true })
        .limit(8);
      if (error) throw error;
      return (data ?? []) as unknown as Array<{
        id: string;
        claim_number: string;
        category: string;
        amount: number;
        description: string;
        submitted_by: string | null;
        employees: EmployeeJoin;
      }>;
    },
    enabled: Boolean(canApproveClaims && isSupabaseConfigured),
  });

  const pendingBillsQuery = useQuery({
    queryKey: ['today', 'approvals', 'bills', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vendor_bills')
        .select('id, bill_number, total_amount, due_date, submitted_by')
        .eq('status', 'Submitted')
        .is('archived_at', null)
        .order('created_at', { ascending: true })
        .limit(6);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        bill_number: string;
        total_amount: number;
        due_date: string | null;
        submitted_by: string | null;
      }>;
    },
    enabled: Boolean(canApproveBills && isSupabaseConfigured),
  });

  const leaves = (pendingLeavesQuery.data ?? []).filter(
    (l) => unwrapEmployee(l.employees)?.user_id !== user?.id
  );
  const claims = (pendingClaimsQuery.data ?? []).filter(
    (c) => c.submitted_by !== user?.id && unwrapEmployee(c.employees)?.user_id !== user?.id
  );
  const bills = (pendingBillsQuery.data ?? []).filter((b) => b.submitted_by !== user?.id);

  const totalPending = leaves.length + claims.length + bills.length;
  if (totalPending === 0) return null;

  const decideLeave = async (id: string, status: 'Approved' | 'Rejected') => {
    try {
      const { error } = await supabase.from('leave_requests').update({ status }).eq('id', id);
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['today', 'approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      toast.success(`Leave ${status.toLowerCase()}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const decideClaim = async (id: string, status: 'Approved' | 'Rejected') => {
    try {
      const { error } = await supabase.from('expense_claims').update({ status }).eq('id', id);
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['today', 'approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      toast.success(`Claim ${status.toLowerCase()}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Inbox className="h-5 w-5 text-primary" />
            <span>Approvals Inbox ({totalPending})</span>
          </CardTitle>
          <CardDescription>
            Pending team leave, expense claims, and vendor bills awaiting your decision.
          </CardDescription>
        </div>
        {hrEnabled && (
          <Link to="/hr">
            <Button variant="outline" size="sm">
              Open HR
            </Button>
          </Link>
        )}
      </CardHeader>
      <CardContent className="space-y-2.5">
        {leaves.map((l) => (
          <div
            key={l.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
          >
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">Leave</Badge>
                <span className="font-semibold">{unwrapEmployee(l.employees)?.full_name ?? 'Team Member'}</span>
                <span className="text-xs text-muted-foreground">
                  {l.start_date} to {l.end_date} ({l.days_count}d)
                </span>
              </div>
              <p className="text-xs text-muted-foreground">{l.reason}</p>
            </div>
            <div className="flex gap-1.5">
              <Button type="button" size="sm" onClick={() => void decideLeave(l.id, 'Approved')}>
                <Check className="mr-1 h-3.5 w-3.5" /> Approve
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void decideLeave(l.id, 'Rejected')}
              >
                <X className="mr-1 h-3.5 w-3.5" /> Reject
              </Button>
            </div>
          </div>
        ))}

        {claims.map((c) => (
          <div
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
          >
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="warning">Claim</Badge>
                <span className="font-semibold">
                  {c.claim_number} · {unwrapEmployee(c.employees)?.full_name ?? 'Staff'}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatCurrency(c.amount, currency)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {c.category} — {c.description}
              </p>
            </div>
            <div className="flex gap-1.5">
              <Button type="button" size="sm" onClick={() => void decideClaim(c.id, 'Approved')}>
                <Check className="mr-1 h-3.5 w-3.5" /> Approve
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void decideClaim(c.id, 'Rejected')}
              >
                <X className="mr-1 h-3.5 w-3.5" /> Reject
              </Button>
            </div>
          </div>
        ))}

        {bills.map((b) => (
          <Link
            key={b.id}
            to="/accounts"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm hover:bg-secondary/40"
          >
            <div className="flex items-center gap-2">
              <Badge variant="outline">Vendor Bill</Badge>
              <span className="font-semibold">{b.bill_number}</span>
              {b.due_date && (
                <span className="text-xs text-muted-foreground">Due {b.due_date}</span>
              )}
            </div>
            <span className="font-semibold tabular-nums">{formatCurrency(b.total_amount, currency)}</span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
