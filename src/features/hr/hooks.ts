import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { compressImageForUpload } from '@/lib/imageCompression';
import { QUERY_STALE } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type {
  EmployeeDocumentRow,
  EmployeeRow,
  ExpenseClaimRow,
  HolidayRow,
  HrAttendanceRow,
  LeaveBalanceRow,
  LeaveRequestRow,
  LeaveTypeRow,
  ShiftRow,
} from './schemas';

export function useHrData() {
  const { user, profile } = useAuth();
  const enabled = Boolean(user && profile && isSupabaseConfigured);

  const shiftsQuery = useQuery({
    queryKey: ['hr', 'shifts'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('shifts')
        .select('*')
        .is('archived_at', null)
        .order('is_default', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ShiftRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled,
  });

  const employeesQuery = useQuery({
    queryKey: ['hr', 'employees', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employees')
        .select('*')
        .is('archived_at', null)
        .order('employee_code', { ascending: true });
      if (error) throw error;
      return (data ?? []) as EmployeeRow[];
    },
    enabled,
  });

  const documentsQuery = useQuery({
    queryKey: ['hr', 'employee_documents', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as EmployeeDocumentRow[];
    },
    enabled,
  });

  const attendanceRegisterQuery = useQuery({
    queryKey: ['hr', 'attendance_register', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('hr_attendance_register')
        .select('*')
        .order('check_in_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as HrAttendanceRow[];
    },
    enabled,
  });

  const holidaysQuery = useQuery({
    queryKey: ['hr', 'holidays'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('holidays')
        .select('*')
        .is('archived_at', null)
        .order('holiday_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as HolidayRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['hr', 'leave_types'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leave_types')
        .select('*')
        .is('archived_at', null)
        .order('code', { ascending: true });
      if (error) throw error;
      return (data ?? []) as LeaveTypeRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled,
  });

  const leaveBalancesQuery = useQuery({
    queryKey: ['hr', 'leave_balances', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leave_balances')
        .select('*')
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as LeaveBalanceRow[];
    },
    enabled,
  });

  const leaveRequestsQuery = useQuery({
    queryKey: ['hr', 'leave_requests', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as LeaveRequestRow[];
    },
    enabled,
  });

  const claimsQuery = useQuery({
    queryKey: ['hr', 'expense_claims', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expense_claims')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as ExpenseClaimRow[];
    },
    enabled,
  });

  return {
    shiftsQuery,
    employeesQuery,
    documentsQuery,
    attendanceRegisterQuery,
    holidaysQuery,
    leaveTypesQuery,
    leaveBalancesQuery,
    leaveRequestsQuery,
    claimsQuery,
  };
}

export function useHrMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const invalidateHr = () => {
    void queryClient.invalidateQueries({ queryKey: ['hr'] });
    void queryClient.invalidateQueries({ queryKey: ['today'] });
  };

  const createEmployee = useMutation({
    mutationFn: async (params: {
      employee_code: string;
      full_name: string;
      email?: string;
      phone?: string;
      department: string;
      designation: string;
      joined_on: string;
      shift_id?: string | null;
    }) => {
      const { data, error } = await supabase
        .from('employees')
        .insert({
          employee_code: params.employee_code,
          full_name: params.full_name,
          email: params.email || null,
          phone: params.phone || null,
          department: params.department,
          designation: params.designation,
          joined_on: params.joined_on,
          shift_id: params.shift_id || null,
          employment_status: 'Onboarding',
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      return data as EmployeeRow;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Employee file created');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const updateEmployee = useMutation({
    mutationFn: async (patch: Partial<EmployeeRow> & { id: string }) => {
      const { id, ...fields } = patch;
      const { error } = await supabase.from('employees').update(fields).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Employee file updated');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const addEmployeeDocument = useMutation({
    mutationFn: async (params: {
      employeeId: string;
      docKind: EmployeeDocumentRow['doc_kind'];
      title: string;
      aadhaarLast4?: string;
      file?: File | null;
    }) => {
      let storagePath: string | null = null;
      if (params.file) {
        const isImg = params.file.type.startsWith('image/');
        const payload = isImg ? (await compressImageForUpload(params.file)).blob : params.file;
        const ext = isImg ? 'webp' : params.file.name.split('.').pop() || 'bin';
        const path = `hr-docs/${params.employeeId}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from('studio-files')
          .upload(path, payload, { upsert: false });
        if (upErr) throw upErr;
        storagePath = path;
      }

      const { error } = await supabase.from('employee_documents').insert({
        employee_id: params.employeeId,
        doc_kind: params.docKind,
        title: params.title,
        aadhaar_last4: params.aadhaarLast4 || null,
        storage_path: storagePath,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Document attached');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const addHoliday = useMutation({
    mutationFn: async (params: { holiday_date: string; name: string; optional_flag?: boolean }) => {
      const { error } = await supabase.from('holidays').insert({
        holiday_date: params.holiday_date,
        name: params.name,
        optional_flag: Boolean(params.optional_flag),
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Holiday added');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const applyLeave = useMutation({
    mutationFn: async (params: {
      employee_id: string;
      leave_type_id: string;
      start_date: string;
      end_date: string;
      days_count: number;
      reason: string;
    }) => {
      const { error } = await supabase.from('leave_requests').insert({
        ...params,
        status: 'Pending',
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Leave request submitted');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const decideLeave = useMutation({
    mutationFn: async (params: {
      id: string;
      status: 'Approved' | 'Rejected';
      decision_note?: string;
    }) => {
      const { error } = await supabase
        .from('leave_requests')
        .update({
          status: params.status,
          decision_note: params.decision_note || null,
        })
        .eq('id', params.id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Leave decision recorded');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const submitClaim = useMutation({
    mutationFn: async (params: {
      claim_number: string;
      employee_id: string;
      project_id: string | null;
      claim_date: string;
      category: ExpenseClaimRow['category'];
      description: string;
      amount: number;
      payment_method: 'Bank' | 'Cash';
      receiptFile?: File | null;
    }) => {
      let receiptPath: string | null = null;
      if (params.receiptFile) {
        const isImg = params.receiptFile.type.startsWith('image/');
        const payload = isImg
          ? (await compressImageForUpload(params.receiptFile)).blob
          : params.receiptFile;
        const ext = isImg ? 'webp' : params.receiptFile.name.split('.').pop() || 'bin';
        const path = `hr-claims/${params.employee_id}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from('studio-files')
          .upload(path, payload, { upsert: false });
        if (upErr) throw upErr;
        receiptPath = path;
      }

      const { error } = await supabase.from('expense_claims').insert({
        claim_number: params.claim_number,
        employee_id: params.employee_id,
        project_id: params.project_id || null,
        claim_date: params.claim_date,
        category: params.category,
        description: params.description,
        amount: params.amount,
        payment_method: params.payment_method,
        receipt_path: receiptPath,
        status: 'Submitted',
        submitted_by: user?.id ?? null,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Expense claim submitted');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const decideClaim = useMutation({
    mutationFn: async (params: {
      id: string;
      status: 'Approved' | 'Rejected';
      decision_note?: string;
    }) => {
      const { error } = await supabase
        .from('expense_claims')
        .update({
          status: params.status,
          decision_note: params.decision_note || null,
        })
        .eq('id', params.id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateHr();
      toast.success('Claim decision saved');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  const payAndPostClaim = useMutation({
    mutationFn: async (claimId: string) => {
      const { data, error } = await supabase.rpc('post_from_event', {
        p_source_type: 'expense_claim',
        p_source_id: claimId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      invalidateHr();
      void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      toast.success('Claim paid & posted to Accounts');
    },
    onError: (err: Error) => toast.error(humanizeDbError(err)),
  });

  return {
    createEmployee,
    updateEmployee,
    addEmployeeDocument,
    addHoliday,
    applyLeave,
    decideLeave,
    submitClaim,
    decideClaim,
    payAndPostClaim,
  };
}
