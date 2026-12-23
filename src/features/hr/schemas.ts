import { z } from 'zod';

export const EMPLOYMENT_STATUSES = ['Onboarding', 'Active', 'Notice', 'Exited'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const DOC_KINDS = ['ID', 'Offer', 'Relieving', 'Certificate', 'Asset', 'Other'] as const;
export type EmployeeDocKind = (typeof DOC_KINDS)[number];

export const CLAIM_CATEGORIES = [
  'Travel',
  'Material',
  'Meals',
  'Printing',
  'Site Misc',
  'Other',
] as const;
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number];

export interface ChecklistItem {
  item: string;
  done: boolean;
}

export interface IssuedAssetItem {
  name: string;
  serial?: string;
  issued_on?: string;
}

export interface ShiftRow {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  grace_minutes: number;
  work_days: string[];
  is_default: boolean;
}

export interface EmployeeRow {
  id: string;
  user_id: string | null;
  employee_code: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  department: string;
  designation: string;
  manager_employee_id: string | null;
  shift_id: string | null;
  joined_on: string;
  exit_on: string | null;
  employment_status: EmploymentStatus;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  issued_assets: IssuedAssetItem[];
  onboarding_checklist: ChecklistItem[];
  exit_checklist: ChecklistItem[];
  notes: string | null;
}

export interface EmployeeDocumentRow {
  id: string;
  employee_id: string;
  doc_kind: EmployeeDocKind;
  title: string;
  storage_path: string | null;
  aadhaar_last4: string | null;
  notes: string | null;
  created_at: string;
}

export interface HolidayRow {
  id: string;
  holiday_date: string;
  name: string;
  optional_flag: boolean;
}

export interface LeaveTypeRow {
  id: string;
  code: string;
  name: string;
  annual_quota: number;
  carry_forward: boolean;
  is_paid: boolean;
}

export interface LeaveBalanceRow {
  id: string;
  employee_id: string;
  leave_type_id: string;
  leave_year: number;
  allocated_days: number;
  used_days: number;
  available_days: number;
}

export interface LeaveRequestRow {
  id: string;
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  approved_by: string | null;
  approved_at: string | null;
  decision_note: string | null;
  created_at: string;
  created_by: string | null;
}

export interface ExpenseClaimRow {
  id: string;
  claim_number: string;
  employee_id: string;
  project_id: string | null;
  claim_date: string;
  category: ClaimCategory;
  description: string;
  amount: number;
  receipt_path: string | null;
  status: 'Draft' | 'Submitted' | 'Approved' | 'Paid' | 'Rejected';
  payment_method: 'Bank' | 'Cash';
  submitted_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  decision_note: string | null;
  voucher_id: string | null;
  created_at: string;
  created_by: string | null;
}

export interface HrAttendanceRow {
  id: string;
  user_id: string;
  employee_id: string | null;
  full_name: string | null;
  department: string | null;
  work_mode: string;
  project_id: string | null;
  check_in_at: string;
  check_out_at: string | null;
  duration_minutes: number | null;
  auto_closed: boolean;
  shift_name: string | null;
  shift_start: string | null;
  grace_minutes: number | null;
  is_late: boolean;
}

export const employeeCreateSchema = z.object({
  full_name: z.string().trim().min(2, 'Employee name is required'),
  employee_code: z.string().trim().min(2, 'Employee code is required'),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  phone: z.string().trim().optional().or(z.literal('')),
  department: z.string().trim().min(1, 'Department is required'),
  designation: z.string().trim().min(1, 'Designation is required'),
  joined_on: z.string().min(1),
});

export const aadhaarLast4Schema = z
  .string()
  .trim()
  .regex(/^\d{4}$/, 'Store only the last 4 digits of Aadhaar (4 numeric digits)')
  .optional()
  .or(z.literal(''));

export const leaveRequestSchema = z
  .object({
    leave_type_id: z.string().uuid('Select a leave type'),
    start_date: z.string().min(1, 'Start date is required'),
    end_date: z.string().min(1, 'End date is required'),
    reason: z.string().trim().min(3, 'Reason is required'),
  })
  .refine((d) => d.end_date >= d.start_date, 'End date must be on or after start date');

export const expenseClaimSchema = z.object({
  project_id: z.string().optional().nullable(),
  claim_date: z.string().min(1),
  category: z.enum(CLAIM_CATEGORIES),
  description: z.string().trim().min(3, 'Description is required'),
  amount: z.coerce.number().positive('Amount must be greater than 0'),
  payment_method: z.enum(['Bank', 'Cash']).default('Bank'),
});

/** Compute inclusive calendar days between ISO dates (YYYY-MM-DD). */
export function computeInclusiveLeaveDays(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.round((e - s) / 86_400_000) + 1;
}

/** Generate a unique claim reference number. */
export function nextClaimNumber(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `CLM-${new Date().toISOString().slice(0, 7).replace('-', '')}-${rand}`;
}
