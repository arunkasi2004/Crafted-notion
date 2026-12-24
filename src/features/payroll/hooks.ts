import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type {
  AdvanceRow,
  EmployeeBankRow,
  PayrollLineRow,
  PayrollRunRow,
  SalaryStructureRow,
  StatutorySettingRow,
} from './schemas';

export function usePayrollData(selectedRunId: string | undefined) {
  const { user, profile } = useAuth();
  const { effective, can } = useRbac();
  const canSeeSalaries =
    profile?.role === 'owner' ||
    profile?.role === 'hr' ||
    profile?.role === 'accountant' ||
    Boolean(effective?.flags?.can_see_salaries);
  const canSeeBank =
    profile?.role === 'owner' ||
    profile?.role === 'hr' ||
    profile?.role === 'accountant' ||
    Boolean(effective?.flags?.can_see_bank_details);
  const enabled = Boolean(user && profile && isSupabaseConfigured);

  const structuresQuery = useQuery({
    queryKey: ['payroll', 'salary_structures', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('salary_structures')
        .select('*')
        .is('archived_at', null)
        .order('effective_from', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SalaryStructureRow[];
    },
    enabled: Boolean(enabled && canSeeSalaries),
  });

  const bankQuery = useQuery({
    queryKey: ['payroll', 'employee_bank', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employee_bank')
        .select('*')
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as EmployeeBankRow[];
    },
    enabled: Boolean(enabled && canSeeBank),
  });

  const statutoryQuery = useQuery({
    queryKey: ['payroll', 'statutory_settings'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('statutory_settings')
        .select('*')
        .is('archived_at', null)
        .order('effective_from', { ascending: false });
      if (error) throw error;
      return (data ?? []) as StatutorySettingRow[];
    },
    enabled: Boolean(enabled && (canSeeSalaries || can('hr_payroll', 'edit'))),
  });

  const advancesQuery = useQuery({
    queryKey: ['payroll', 'advances', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('advances')
        .select('*')
        .is('archived_at', null)
        .order('advance_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as AdvanceRow[];
    },
    enabled,
  });

  const runsQuery = useQuery({
    queryKey: ['payroll', 'runs', user?.id, canSeeSalaries],
    queryFn: async () => {
      const tableName =
        canSeeSalaries || can('hr_payroll', 'edit') || can('hr_payroll', 'approve')
          ? 'payroll_runs'
          : 'payroll_runs_safe';
      const { data, error } = await supabase
        .from(tableName)
        .select('*')
        .is('archived_at', null)
        .order('run_month', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PayrollRunRow[];
    },
    enabled,
  });

  const linesQuery = useQuery({
    queryKey: ['payroll', 'lines', selectedRunId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('payroll_lines')
        .select('*')
        .eq('payroll_run_id', selectedRunId!)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as PayrollLineRow[];
    },
    enabled: Boolean(enabled && selectedRunId),
  });

  return {
    canSeeSalaries,
    canSeeBank,
    structuresQuery,
    bankQuery,
    statutoryQuery,
    advancesQuery,
    runsQuery,
    linesQuery,
  };
}

export function usePayrollMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const invalidatePayroll = () => {
    void queryClient.invalidateQueries({ queryKey: ['payroll'] });
    void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
  };

  const saveSalaryStructure = useMutation({
    mutationFn: async (params: {
      employee_id: string;
      effective_from: string;
      basic_pay: number;
      hra: number;
      special_allowance: number;
      conveyance: number;
      overtime_hourly_rate: number;
      working_days_per_month: number;
    }) => {
      const { error } = await supabase.from('salary_structures').insert({
        ...params,
        is_active: true,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Salary structure saved');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const saveEmployeeBank = useMutation({
    mutationFn: async (params: {
      employee_id: string;
      account_holder_name: string;
      bank_name: string;
      account_number: string;
      ifsc_code: string;
      upi_id?: string;
      pan_last4?: string;
    }) => {
      const { error } = await supabase.from('employee_bank').upsert(
        {
          employee_id: params.employee_id,
          account_holder_name: params.account_holder_name,
          bank_name: params.bank_name,
          account_number: params.account_number,
          ifsc_code: params.ifsc_code,
          upi_id: params.upi_id || null,
          pan_last4: params.pan_last4 || null,
          created_by: user?.id ?? null,
        },
        { onConflict: 'employee_id' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Bank details saved');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const upsertStatutorySettings = useMutation({
    mutationFn: async (params: Partial<StatutorySettingRow> & { effective_from: string }) => {
      const { error } = await supabase.from('statutory_settings').upsert(
        {
          ...params,
          created_by: user?.id ?? null,
        },
        { onConflict: 'effective_from' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Effective-dated statutory rules saved');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const createAdvance = useMutation({
    mutationFn: async (params: {
      employee_id: string;
      advance_date: string;
      amount: number;
      monthly_recovery: number;
      reason?: string;
    }) => {
      const { error } = await supabase.from('advances').insert({
        ...params,
        reason: params.reason || null,
        status: 'Pending',
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Salary advance requested');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const disburseAdvance = useMutation({
    mutationFn: async (advanceId: string) => {
      const { error: appErr } = await supabase
        .from('advances')
        .update({ status: 'Approved', approved_by: user?.id ?? null })
        .eq('id', advanceId);
      if (appErr) throw appErr;
      const { error } = await supabase.rpc('post_from_event', {
        p_source_type: 'salary_advance',
        p_source_id: advanceId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Advance approved, disbursed & posted');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const createAndCalculateRun = useMutation({
    mutationFn: async (params: { run_month: string }) => {
      const [yStr, mStr] = params.run_month.split('-');
      const y = Number(yStr);
      const m = Number(mStr);
      const start = `${params.run_month}-01`;
      const endDate = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

      const { data: run, error } = await supabase
        .from('payroll_runs')
        .insert({
          run_month: params.run_month,
          period_start: start,
          period_end: endDate,
          status: 'Draft',
          prepared_by: user?.id ?? null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      const { error: calcErr } = await supabase.rpc('calculate_payroll_run', {
        p_run_id: run.id,
      });
      if (calcErr) throw calcErr;
      return run as PayrollRunRow;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Draft payroll run created & calculated');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const recalcRun = useMutation({
    mutationFn: async (runId: string) => {
      const { error } = await supabase.rpc('calculate_payroll_run', { p_run_id: runId });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidatePayroll();
      toast.success('Payroll run recalculated');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const transitionRun = useMutation({
    mutationFn: async (params: { runId: string; status: PayrollRunRow['status'] }) => {
      const { error } = await supabase
        .from('payroll_runs')
        .update({ status: params.status })
        .eq('id', params.runId);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      invalidatePayroll();
      toast.success(`Payroll run marked ${vars.status}`);
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const postPayrollVoucher = useMutation({
    mutationFn: async (params: {
      runId: string;
      eventType: 'payroll_run' | 'payroll_payment';
    }) => {
      const { error } = await supabase.rpc('post_from_event', {
        p_source_type: params.eventType,
        p_source_id: params.runId,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      invalidatePayroll();
      toast.success(
        vars.eventType === 'payroll_run'
          ? 'Salary journal posted (cleared accrued project labour)'
          : 'Salary bank payout voucher posted'
      );
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  return {
    saveSalaryStructure,
    saveEmployeeBank,
    upsertStatutorySettings,
    createAdvance,
    disburseAdvance,
    createAndCalculateRun,
    recalcRun,
    transitionRun,
    postPayrollVoucher,
  };
}
