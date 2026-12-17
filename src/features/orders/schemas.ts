import { z } from 'zod';

export const PRICE_UNITS = ['sq ft', 'box', 'piece', 'linear ft', 'roll', 'set'] as const;
export const PO_STATUSES = ['Draft', 'Sent', 'Confirmed', 'Shipped', 'Delivered', 'Closed'] as const;
export const SELECTION_STATUSES = [
  'Proposed',
  'Client approved',
  'Ordered',
  'Delivered',
  'Installed',
] as const;

export type PriceUnit = (typeof PRICE_UNITS)[number];
export type PoStatus = (typeof PO_STATUSES)[number];
export type SelectionStatus = (typeof SELECTION_STATUSES)[number];

export const vendorFormSchema = z.object({
  name: z.string().trim().min(2, 'Vendor name is required'),
  contact_name: z.string().trim().optional().or(z.literal('')),
  email: z.string().trim().email('Enter valid email').optional().or(z.literal('')),
  phone: z.string().trim().optional().or(z.literal('')),
  default_lead_time_days: z.coerce.number().int().min(0).default(14),
  payment_terms: z.string().trim().optional().or(z.literal('')),
  notes: z.string().trim().optional().or(z.literal('')),
});

export type VendorFormInput = z.infer<typeof vendorFormSchema>;

export const productFormSchema = z.object({
  vendor_id: z.string().uuid().optional().or(z.literal('')),
  sku: z.string().trim().min(1, 'SKU is required'),
  name: z.string().trim().min(2, 'Product name is required'),
  category: z.string().trim().optional().or(z.literal('')),
  price_unit: z.enum(PRICE_UNITS),
  coverage_per_unit: z.coerce.number().positive('Coverage must be > 0').default(1),
  waste_percent: z.coerce.number().min(0).default(10),
  lead_time_days: z.coerce.number().int().min(0).default(14),
  dimensions: z.string().trim().optional().or(z.literal('')),
  finish: z.string().trim().optional().or(z.literal('')),
  trade_cost: z.coerce.number().min(0).optional().or(z.literal('')),
  retail_price: z.coerce.number().min(0).optional().or(z.literal('')),
  notes: z.string().trim().optional().or(z.literal('')),
});

export type ProductFormInput = z.infer<typeof productFormSchema>;

export interface VendorRow {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  default_lead_time_days: number;
  payment_terms: string | null;
  notes: string | null;
}

export interface ProductRow {
  id: string;
  vendor_id: string | null;
  sku: string;
  name: string;
  category: string | null;
  image_path?: string | null;
  price_unit: PriceUnit;
  coverage_per_unit: number;
  waste_percent: number;
  lead_time_days: number;
  dimensions: string | null;
  finish: string | null;
  stock_qty: number;
  low_stock_threshold: number;
  notes: string | null;
  vendors?: { name: string } | null;
  trade_cost?: number | null;
  retail_price?: number | null;
}

export interface PurchaseOrderRow {
  id: string;
  project_id: string | null;
  vendor_id: string;
  po_number: string;
  status: PoStatus;
  expected_delivery_date: string | null;
  total_cost: number;
  payment_status: 'Unpaid' | 'Paid';
  paid_at: string | null;
  notes: string | null;
  created_at: string;
  vendors?: { name: string; email: string | null } | null;
  projects?: { name: string } | null;
}

export interface ProjectOrderSummaryRow {
  id: string;
  project_id: string;
  vendor_id: string;
  vendor_name: string | null;
  po_number: string;
  status: PoStatus;
  expected_delivery_date: string | null;
  item_count: number;
  created_at: string;
}

export interface PoLineRow {
  id: string;
  po_id: string;
  product_id: string | null;
  room_id: string | null;
  description: string;
  quantity: number;
  unit: string;
  unit_cost: number;
  line_total: number;
}

export interface DeliveryRow {
  id: string;
  po_id: string;
  expected_date: string | null;
  actual_date: string | null;
  received_by: string | null;
  damage_notes: string | null;
  purchase_orders?: {
    po_number: string;
    project_id: string | null;
    vendor_id: string;
  } | null;
}

export interface MaterialEstimateResult {
  room_id: string;
  room_name: string;
  product_id: string;
  product_name: string;
  sku: string;
  area_kind: 'floor' | 'wall';
  area_sq_ft: number;
  waste_percent: number;
  coverage_per_unit: number;
  price_unit: PriceUnit;
  units_needed: number;
  trade_unit_cost: number | null;
  trade_total: number | null;
  retail_unit_price: number | null;
  retail_total: number | null;
  markup_percent: number | null;
}
