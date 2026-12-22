import { z } from 'zod';

export const RATE_CATEGORIES = ['material', 'labour', 'equipment', 'subcontract', 'composite'] as const;
export type RateCategory = (typeof RATE_CATEGORIES)[number];

export const DRAWING_DISCIPLINES = [
  'Architectural',
  'Interior',
  'MEP',
  'Lighting',
  'Joinery',
  'Civil',
  'Other',
] as const;

export const MAX_DRAWING_BYTES = 10 * 1024 * 1024;
export const WARN_DRAWING_BYTES = 5 * 1024 * 1024;

export const rateItemFormSchema = z.object({
  code: z.string().trim().min(1, 'Code is required'),
  name: z.string().trim().min(1, 'Name is required'),
  category: z.enum(RATE_CATEGORIES),
  unit: z.string().trim().min(1, 'Unit is required'),
  client_rate: z.coerce.number().min(0, 'Rate must be >= 0'),
  default_waste_pct: z.coerce.number().min(0).max(100),
  taxable: z.boolean().default(true),
  effective_from: z.string().min(1),
  material_cost: z.coerce.number().min(0).optional(),
  labour_cost: z.coerce.number().min(0).optional(),
  equipment_cost: z.coerce.number().min(0).optional(),
  notes: z.string().optional(),
});

export type RateItemFormInput = z.infer<typeof rateItemFormSchema>;

export const assemblyFormSchema = z.object({
  code: z.string().trim().min(1, 'Code is required'),
  name: z.string().trim().min(1, 'Name is required'),
  category: z.string().trim().min(1),
  unit: z.string().trim().min(1),
  description: z.string().optional(),
});

export type AssemblyFormInput = z.infer<typeof assemblyFormSchema>;

export const drawingUploadSchema = z.object({
  drawing_number: z.string().trim().min(1, 'Drawing number is required'),
  title: z.string().trim().min(1, 'Title is required'),
  discipline: z.enum(DRAWING_DISCIPLINES),
  revision: z.string().trim().min(1).default('R0'),
  file_size_bytes: z.number().int().positive().max(MAX_DRAWING_BYTES, 'Drawing must be <= 10 MB'),
});

export interface RateItemRow {
  id: string;
  code: string;
  name: string;
  category: RateCategory;
  unit: string;
  client_rate: number;
  default_waste_pct: number;
  taxable: boolean;
  effective_from: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RateItemCostRow {
  id: string;
  rate_item_id: string;
  material_cost: number;
  labour_cost: number;
  equipment_cost: number;
  total_cost: number;
  effective_from: string;
  notes: string | null;
}

export interface AssemblyRow {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  description: string | null;
  assembly_lines?: AssemblyLineRow[];
}

export interface AssemblyLineRow {
  id: string;
  assembly_id: string;
  rate_item_id: string | null;
  product_id: string | null;
  description: string;
  unit: string;
  quantity_per_unit: number;
  waste_pct: number;
  sort_order: number;
}

export interface DrawingRow {
  id: string;
  project_id: string;
  drawing_number: string;
  title: string;
  discipline: string;
  revision: string;
  status: 'Active' | 'Superseded';
  storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  page_count: number;
  calibration: Record<string, {
    pixelsPerUnit: number;
    unit: 'ft' | 'm';
    p1: { x: number; y: number };
    p2: { x: number; y: number };
    realDistance: number;
  }>;
  supersedes_drawing_id: string | null;
  superseded_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TakeoffMeasurementRow {
  id: string;
  drawing_id: string;
  project_id: string;
  page_number: number;
  room_id: string | null;
  kind: 'polyline' | 'polygon' | 'count';
  label: string;
  trade: string;
  unit: string;
  points_json: Array<{ x: number; y: number }>;
  cutouts_json: Array<Array<{ x: number; y: number }>>;
  raw_quantity: number;
  waste_pct: number;
  final_quantity: number;
  needs_review: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EstimateRow {
  id: string;
  project_id: string;
  version: number;
  title: string;
  status: 'Draft' | 'Issued' | 'Superseded';
  overhead_pct: number;
  profit_pct: number;
  contingency_pct: number;
  escalation_pct: number;
  issued_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EstimateLineRow {
  id: string;
  estimate_id: string;
  section_name: string;
  room_id: string | null;
  rate_item_id: string | null;
  assembly_id: string | null;
  product_id: string | null;
  takeoff_id: string | null;
  description: string;
  unit: string;
  quantity: number;
  client_rate: number;
  line_amount: number;
  taxable: boolean;
  sort_order: number;
}

export interface EstimateSummaryRow {
  estimate_id: string;
  project_id: string;
  version: number;
  title: string;
  status: string;
  subtotal: number;
  overhead_amount: number;
  profit_amount: number;
  contingency_amount: number;
  escalation_amount: number;
  grand_total: number;
  line_count: number;
}

export interface EstimateMarginRow {
  estimate_id: string;
  total_cost: number;
  margin_amount: number;
  margin_pct: number;
}

export interface BoqRow {
  id: string;
  project_id: string;
  estimate_id: string | null;
  version: number;
  title: string;
  status: 'Draft' | 'Issued' | 'Superseded';
  issued_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface BoqItemRow {
  id: string;
  boq_id: string;
  project_id: string;
  section_code: string;
  item_code: string;
  description: string;
  room_id: string | null;
  takeoff_id: string | null;
  kind: 'work' | 'supply' | 'lumpsum' | 'provisional';
  source: 'manual' | 'estimate' | 'takeoff' | 'csv';
  is_variation: boolean;
  needs_review: boolean;
  unit: string;
  quantity: number;
  unit_rate: number;
  amount: number;
  taxable: boolean;
  sort_order: number;
}

export interface SiteEngineerBoqItemRow {
  id: string;
  boq_id: string;
  boq_version: number;
  boq_title: string;
  boq_status: string;
  project_id: string;
  section_code: string;
  item_code: string;
  description: string;
  room_id: string | null;
  kind: string;
  source: string;
  is_variation: boolean;
  needs_review: boolean;
  unit: string;
  quantity: number;
  proposed_qty_total: number;
  certified_qty_total: number;
  sort_order: number;
}

export interface BoqProgressRow {
  id: string;
  boq_item_id: string;
  project_id: string;
  period_label: string;
  period_date: string;
  proposed_qty: number;
  certified_qty: number;
  status: 'Submitted' | 'Certified' | 'Billed';
  submitted_by: string | null;
  certified_by: string | null;
  running_bill_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface RunningBillRow {
  id: string;
  project_id: string;
  boq_id: string;
  bill_number: string;
  period_label: string;
  gross_amount: number;
  previous_billed_amount: number;
  this_bill_amount: number;
  retention_pct: number;
  retention_amount: number;
  advance_recovery_amount: number;
  net_payable: number;
  invoice_id: string | null;
  created_at: string;
}
