import { z } from 'zod';

export interface SalaryStructureRow {
  id: string;
  employee_id: string;
  effective_from: string;
  basic_pay: number;
  hra: number;
  special_allowance: number;
  conveyance: number;
  overtime_hourly_rate: number;
  working_days_per_month: number;
  is_active: boolean;
}

export interface EmployeeBankRow {
  id: string;
  employee_id: string;
  account_holder_name: string;
  bank_name: string;
  account_number: string;
  ifsc_code: string;
  upi_id: string | null;
  pan_last4: string | null;
}

export interface StatutorySettingRow {
  id: string;
  effective_from: string;
  confirmed_by_accountant: boolean;
  pf_enabled: boolean;
  pf_employee_pct: number;
  pf_employer_pct: number;
  pf_wage_cap: number;
  esi_enabled: boolean;
  esi_employee_pct: number;
  esi_employer_pct: number;
  esi_wage_limit: number;
  pt_enabled: boolean;
  pt_flat_amount: number;
  tds_enabled: boolean;
  tds_default_pct: number;
  lwf_enabled: boolean;
  lwf_amount: number;
  lwf_month: number | null;
  notes: string | null;
}

export interface AdvanceRow {
  id: string;
  employee_id: string;
  advance_date: string;
  amount: number;
  monthly_recovery: number;
  recovered_amount: number;
  reason: string | null;
  status: 'Pending' | 'Approved' | 'Disbursed' | 'Closed' | 'Rejected';
  voucher_id: string | null;
}

export interface PayrollRunRow {
  id: string;
  run_month: string;
  period_start: string;
  period_end: string;
  status: 'Draft' | 'Reviewed' | 'Approved' | 'Locked';
  statutory_setting_id: string | null;
  total_gross: number;
  total_employer_contrib: number;
  total_deductions: number;
  total_net: number;
  total_labour_absorbed: number;
  prepared_by: string | null;
  reviewed_by: string | null;
  approved_by: string | null;
  voucher_id: string | null;
  payment_voucher_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface PayrollLineRow {
  id: string;
  payroll_run_id: string;
  employee_id: string;
  paid_days: number;
  lop_days: number;
  overtime_hours: number;
  basic_amount: number;
  hra_amount: number;
  allowance_amount: number;
  overtime_amount: number;
  lop_deduction: number;
  gross_pay: number;
  pf_employee: number;
  pf_employer: number;
  esi_employee: number;
  esi_employer: number;
  pt_amount: number;
  tds_amount: number;
  lwf_amount: number;
  advance_recovery: number;
  total_deductions: number;
  net_pay: number;
  project_labour_absorbed: number;
}

export const salaryStructureSchema = z.object({
  employee_id: z.string().uuid('Select an employee'),
  effective_from: z.string().min(1),
  basic_pay: z.coerce.number().min(0),
  hra: z.coerce.number().min(0),
  special_allowance: z.coerce.number().min(0),
  conveyance: z.coerce.number().min(0),
  overtime_hourly_rate: z.coerce.number().min(0),
  working_days_per_month: z.coerce.number().min(1).max(31).default(26),
});

export const employeeBankSchema = z.object({
  employee_id: z.string().uuid('Select an employee'),
  account_holder_name: z.string().trim().min(2, 'Account holder required'),
  bank_name: z.string().trim().min(2, 'Bank name required'),
  account_number: z.string().trim().min(4, 'Account number required'),
  ifsc_code: z.string().trim().min(4, 'IFSC code required'),
  upi_id: z.string().trim().optional().or(z.literal('')),
  pan_last4: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{4}$/, 'Enter only last 4 chars of PAN')
    .optional()
    .or(z.literal('')),
});

export const advanceSchema = z.object({
  employee_id: z.string().uuid('Select an employee'),
  advance_date: z.string().min(1),
  amount: z.coerce.number().positive('Advance must be positive'),
  monthly_recovery: z.coerce.number().min(0),
  reason: z.string().trim().optional(),
});

/** Pure JS mirror of calculate_payroll_run() for verification & live preview against hand-worked sheets. */
export function computePayslipNumbers(params: {
  basicPay: number;
  hra: number;
  specialAllowance: number;
  conveyance: number;
  workingDays: number;
  lopDays: number;
  overtimeHours?: number;
  overtimeHourlyRate?: number;
  advanceRecovery?: number;
  projectLabourLogged?: number;
  statutory: Pick<
    StatutorySettingRow,
    | 'pf_enabled'
    | 'pf_employee_pct'
    | 'pf_employer_pct'
    | 'pf_wage_cap'
    | 'esi_enabled'
    | 'esi_employee_pct'
    | 'esi_employer_pct'
    | 'esi_wage_limit'
    | 'pt_enabled'
    | 'pt_flat_amount'
    | 'tds_enabled'
    | 'tds_default_pct'
    | 'lwf_enabled'
    | 'lwf_amount'
  >;
}) {
  const paidDays = Math.max(0, params.workingDays - params.lopDays);
  const fullGross = Number(
    (params.basicPay + params.hra + params.specialAllowance + params.conveyance).toFixed(2)
  );
  const lopDeduction = Number(((fullGross / params.workingDays) * params.lopDays).toFixed(2));
  const overtimePay = Number(
    ((params.overtimeHours ?? 0) * (params.overtimeHourlyRate ?? 0)).toFixed(2)
  );
  const grossPay = Math.max(0, Number((fullGross - lopDeduction + overtimePay).toFixed(2)));
  const basicEarned = Math.max(
    0,
    Number((params.basicPay * (paidDays / params.workingDays)).toFixed(2))
  );

  const st = params.statutory;
  const pfBase =
    st.pf_wage_cap > 0 ? Math.min(basicEarned, st.pf_wage_cap) : basicEarned;
  const pfEmployee = st.pf_enabled ? Number((pfBase * (st.pf_employee_pct / 100)).toFixed(2)) : 0;
  const pfEmployer = st.pf_enabled ? Number((pfBase * (st.pf_employer_pct / 100)).toFixed(2)) : 0;

  const esiEligible = st.esi_enabled && (st.esi_wage_limit === 0 || grossPay <= st.esi_wage_limit);
  const esiEmployee = esiEligible ? Number((grossPay * (st.esi_employee_pct / 100)).toFixed(2)) : 0;
  const esiEmployer = esiEligible ? Number((grossPay * (st.esi_employer_pct / 100)).toFixed(2)) : 0;

  const ptAmount = st.pt_enabled && grossPay > 0 ? Number(st.pt_flat_amount.toFixed(2)) : 0;
  const tdsAmount = st.tds_enabled ? Number((grossPay * (st.tds_default_pct / 100)).toFixed(2)) : 0;
  const lwfAmount = st.lwf_enabled ? Number(st.lwf_amount.toFixed(2)) : 0;
  const advanceRecovery = Number((params.advanceRecovery ?? 0).toFixed(2));

  const totalDeductions = Number(
    (pfEmployee + esiEmployee + ptAmount + tdsAmount + lwfAmount + advanceRecovery).toFixed(2)
  );
  const netPay = Math.max(0, Number((grossPay - totalDeductions).toFixed(2)));
  const projectLabourAbsorbed = Math.min(
    grossPay,
    Number((params.projectLabourLogged ?? 0).toFixed(2))
  );
  const unallocatedOverheadSalary = Math.max(
    0,
    Number((grossPay + pfEmployer + esiEmployer - projectLabourAbsorbed).toFixed(2))
  );

  return {
    paidDays,
    fullGross,
    lopDeduction,
    overtimePay,
    grossPay,
    pfEmployee,
    pfEmployer,
    esiEmployee,
    esiEmployer,
    ptAmount,
    tdsAmount,
    lwfAmount,
    advanceRecovery,
    totalDeductions,
    netPay,
    projectLabourAbsorbed,
    unallocatedOverheadSalary,
  };
}
