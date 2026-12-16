import { z } from 'zod';

export const CHANGE_ORDER_STATUSES = ['Draft', 'Sent', 'Approved', 'Declined'] as const;
export type ChangeOrderStatus = (typeof CHANGE_ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['UPI', 'Bank transfer', 'Cash', 'Cheque', 'Card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const changeOrderFormSchema = z.object({
  title: z.string().trim().min(2, 'Change order title is required'),
  description: z.string().trim().min(3, 'Description is required'),
  reason: z.string().trim().optional().or(z.literal('')),
  cost_impact: z.coerce.number().finite('Enter a valid cost delta'),
  time_impact_days: z.coerce.number().int().default(0),
});

export type ChangeOrderFormInput = z.infer<typeof changeOrderFormSchema>;

export interface ChangeOrderRow {
  id: string;
  project_id: string;
  co_number: string;
  title: string;
  description: string;
  reason: string | null;
  cost_impact: number;
  time_impact_days: number;
  status: ChangeOrderStatus;
  secret_token: string;
  token_expires_at: string | null;
  token_revoked_at: string | null;
  sent_at: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectFinancialsRow {
  project_id: string;
  project_name: string;
  project_stage: string;
  owner_id: string | null;
  approved_proposal_total: number;
  approved_change_orders_total: number;
  pending_change_orders_total: number;
  budget_total: number;
  paid_po_total: number;
  labour_cost_total: number;
  spent_total: number;
  remaining_amount: number;
  percent_used: number;
  over_90_percent: boolean;
}

export const invoiceItemInputSchema = z.object({
  description: z.string().trim().min(1, 'Line description is required'),
  quantity: z.coerce.number().positive('Quantity must be > 0').default(1),
  unit_price: z.coerce.number().min(0, 'Unit price cannot be negative'),
  taxable: z.boolean().default(true),
});

export const invoiceFormSchema = z.object({
  due_date: z.string().min(1, 'Due date is required'),
  notes: z.string().trim().optional().or(z.literal('')),
  items: z.array(invoiceItemInputSchema).min(1, 'Add at least one invoice line item'),
});

export type InvoiceFormInput = z.infer<typeof invoiceFormSchema>;

export const paymentFormSchema = z.object({
  paid_at: z.string().min(1, 'Payment date is required'),
  amount: z.coerce.number().positive('Payment amount must be greater than zero'),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().optional().or(z.literal('')),
  notes: z.string().trim().optional().or(z.literal('')),
});

export type PaymentFormInput = z.infer<typeof paymentFormSchema>;

export interface InvoiceItemRow {
  id: string;
  invoice_id: string;
  description: string;
  quantity: number;
  unit_price: number;
  taxable: boolean;
  line_total: number;
  archived_at?: string | null;
}

export interface PaymentRow {
  id: string;
  invoice_id: string;
  paid_at: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  created_at: string;
  archived_at?: string | null;
}

export interface InvoiceDetailRow {
  id: string;
  project_id: string;
  proposal_id: string | null;
  invoice_number: string;
  status: 'Draft' | 'Sent' | 'Paid' | 'Overdue';
  issue_date: string;
  due_date: string;
  subtotal: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  tax_mode_snapshot: string | null;
  notes: string | null;
  created_at: string;
  invoice_items?: InvoiceItemRow[];
  payments?: PaymentRow[];
}
