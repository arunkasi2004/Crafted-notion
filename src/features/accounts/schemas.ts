import { z } from 'zod';

export const VOUCHER_TYPES = [
  'Sales',
  'Purchase',
  'Receipt',
  'Payment',
  'Contra',
  'Journal',
  'Credit Note',
  'Debit Note',
] as const;

export const ACCOUNT_GROUPS = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'] as const;

export const voucherLineInputSchema = z
  .object({
    account_id: z.string().uuid('Select an account'),
    party_id: z.string().optional().nullable(),
    project_id: z.string().optional().nullable(),
    debit: z.coerce.number().min(0).default(0),
    credit: z.coerce.number().min(0).default(0),
    line_narration: z.string().optional(),
  })
  .refine((l) => !(l.debit > 0 && l.credit > 0), 'A line cannot have both Debit and Credit')
  .refine((l) => l.debit > 0 || l.credit > 0, 'Enter a positive Debit or Credit amount');

export const voucherFormSchema = z.object({
  voucher_type: z.enum(VOUCHER_TYPES),
  voucher_date: z.string().min(1),
  narration: z.string().trim().min(1, 'Narration is required'),
  project_id: z.string().optional().nullable(),
  party_id: z.string().optional().nullable(),
  lines: z.array(voucherLineInputSchema).min(2, 'At least 2 balanced lines are required'),
});

export interface AccountRow {
  id: string;
  code: string;
  name: string;
  account_group: (typeof ACCOUNT_GROUPS)[number];
  normal_balance: 'Debit' | 'Credit';
  is_system: boolean;
  opening_balance: number;
  opening_side: 'Debit' | 'Credit';
  gst_tag: string | null;
  active: boolean;
}

export interface PeriodRow {
  id: string;
  fin_year_id: string;
  label: string;
  start_date: string;
  end_date: string;
  status: 'Open' | 'Locked';
}

export interface PartyRow {
  id: string;
  kind: 'Client' | 'Vendor' | 'Employee';
  client_id: string | null;
  vendor_id: string | null;
  profile_id: string | null;
  name: string;
  gstin: string | null;
  state: string | null;
}

export interface VoucherLineRow {
  id: string;
  voucher_id: string;
  account_id: string;
  party_id: string | null;
  project_id: string | null;
  debit: number;
  credit: number;
  line_narration: string | null;
  accounts?: { code: string; name: string } | null;
}

export interface VoucherRow {
  id: string;
  voucher_number: string;
  voucher_type: (typeof VOUCHER_TYPES)[number];
  voucher_date: string;
  status: 'Draft' | 'Posted' | 'Reversed';
  narration: string | null;
  source_type: string | null;
  source_id: string | null;
  project_id: string | null;
  party_id: string | null;
  posted_at: string | null;
  created_at: string;
  voucher_lines?: VoucherLineRow[];
}

export interface TrialBalanceRow {
  account_id: string;
  code: string;
  name: string;
  account_group: string;
  normal_balance: 'Debit' | 'Credit';
  total_debit: number;
  total_credit: number;
  closing_debit: number;
  closing_credit: number;
}

export interface AccountLedgerRow {
  line_id: string;
  voucher_id: string;
  voucher_number: string;
  voucher_type: string;
  voucher_date: string;
  narration: string | null;
  project_id: string | null;
  account_id: string;
  account_code: string;
  account_name: string;
  party_id: string | null;
  party_name: string | null;
  debit: number;
  credit: number;
  line_narration: string | null;
  source_type: string | null;
}

export interface PartyAgeingRow {
  party_id: string;
  party_name: string;
  ledger_side: 'Receivable' | 'Payable';
  bucket_0_30: number;
  bucket_31_60: number;
  bucket_61_90: number;
  bucket_90_plus: number;
  total_outstanding: number;
}

export interface GstSummaryRow {
  output_cgst: number;
  output_sgst: number;
  output_igst: number;
  input_gst_credit: number;
}

export interface VendorBillLineRow {
  id: string;
  bill_id: string;
  po_line_id: string | null;
  grn_line_id: string | null;
  description: string;
  ordered_qty: number;
  received_qty: number;
  billed_qty: number;
  unit_rate: number;
  tax_pct: number;
  line_subtotal: number;
  line_tax: number;
}

export interface VendorBillRow {
  id: string;
  vendor_id: string;
  project_id: string | null;
  po_id: string | null;
  grn_id: string | null;
  bill_number: string;
  bill_date: string;
  due_date: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  status: 'Draft' | 'Submitted' | 'Approved' | 'Paid' | 'Rejected';
  submitted_by: string | null;
  approved_by: string | null;
  voucher_id: string | null;
  notes: string | null;
  created_by: string | null;
  vendor_bill_lines?: VendorBillLineRow[];
}

export interface BankAccountRow {
  id: string;
  account_id: string;
  bank_name: string;
  account_last4: string | null;
  ifsc_code: string | null;
  opening_balance: number;
}

export interface BankStatementLineRow {
  id: string;
  bank_account_id: string;
  txn_date: string;
  description: string;
  reference: string | null;
  debit: number;
  credit: number;
  matched_voucher_id: string | null;
  reconciled_at: string | null;
}

export interface PettyCashRow {
  id: string;
  project_id: string | null;
  entry_date: string;
  entry_type: 'Top-up' | 'Expense';
  description: string;
  amount: number;
  voucher_id: string | null;
}

/** Check whether a voucher's debit and credit totals balance to the paisa. */
export function isVoucherBalanced(lines: Array<{ debit: number; credit: number }>): {
  totalDebit: number;
  totalCredit: number;
  diff: number;
  balanced: boolean;
} {
  const totalDebit = Number(
    lines.reduce((acc, l) => acc + (Number(l.debit) || 0), 0).toFixed(2)
  );
  const totalCredit = Number(
    lines.reduce((acc, l) => acc + (Number(l.credit) || 0), 0).toFixed(2)
  );
  const diff = Number((totalDebit - totalCredit).toFixed(2));
  return {
    totalDebit,
    totalCredit,
    diff,
    balanced: lines.length >= 2 && totalDebit > 0 && Math.abs(diff) < 0.005,
  };
}

/** Summarize Trial Balance closing totals to prove Dr == Cr across all accounts. */
export function computeTrialBalanceTotals(rows: TrialBalanceRow[]) {
  const closingDebit = Number(
    rows.reduce((acc, r) => acc + (Number(r.closing_debit) || 0), 0).toFixed(2)
  );
  const closingCredit = Number(
    rows.reduce((acc, r) => acc + (Number(r.closing_credit) || 0), 0).toFixed(2)
  );
  return {
    closingDebit,
    closingCredit,
    isBalanced: Math.abs(closingDebit - closingCredit) < 0.005,
  };
}

/** Evaluate 3-way match status between Ordered (PO), Received (GRN), and Billed quantities. */
export function computeThreeWayMatchVariance(params: {
  orderedQty: number;
  receivedQty: number;
  billedQty: number;
}): {
  matched: boolean;
  warning: string | null;
} {
  if (params.billedQty > params.orderedQty && params.orderedQty > 0) {
    return {
      matched: false,
      warning: `Billed (${params.billedQty}) exceeds PO ordered (${params.orderedQty})`,
    };
  }
  if (params.billedQty > params.receivedQty && params.receivedQty > 0) {
    return {
      matched: false,
      warning: `Billed (${params.billedQty}) exceeds GRN received (${params.receivedQty})`,
    };
  }
  return { matched: true, warning: null };
}

/** Build Tally / Zoho Books compatible CSV rows from posted vouchers. */
export function buildTallyVoucherCsv(vouchers: VoucherRow[]): {
  headers: string[];
  rows: Array<Array<string | number>>;
} {
  const headers = [
    'Voucher Date',
    'Voucher Number',
    'Voucher Type',
    'Status',
    'Account Code',
    'Account Name',
    'Debit',
    'Credit',
    'Narration',
  ];
  const rows: Array<Array<string | number>> = [];
  for (const v of vouchers) {
    for (const line of v.voucher_lines ?? []) {
      rows.push([
        v.voucher_date,
        v.voucher_number,
        v.voucher_type,
        v.status,
        line.accounts?.code ?? '',
        line.accounts?.name ?? '',
        Number(line.debit).toFixed(2),
        Number(line.credit).toFixed(2),
        line.line_narration || v.narration || '',
      ]);
    }
  }
  return { headers, rows };
}
