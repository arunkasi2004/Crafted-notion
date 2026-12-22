import { z } from 'zod';

export const TENDER_STATUSES = ['Draft', 'Submitted', 'Won', 'Lost', 'Cancelled'] as const;
export const RFQ_STATUSES = ['Draft', 'Open', 'Locked', 'Awarded', 'Cancelled'] as const;

export const tenderFormSchema = z.object({
  tender_number: z.string().trim().min(1, 'Tender number is required'),
  title: z.string().trim().min(1, 'Title is required'),
  client_name: z.string().optional(),
  due_at: z.string().optional(),
  estimated_value: z.coerce.number().min(0).default(0),
  bid_value: z.coerce.number().min(0).default(0),
  notes: z.string().optional(),
});

export type TenderFormInput = z.infer<typeof tenderFormSchema>;

export interface TenderRow {
  id: string;
  project_id: string | null;
  lead_id: string | null;
  tender_number: string;
  title: string;
  client_name: string | null;
  status: (typeof TENDER_STATUSES)[number];
  due_at: string | null;
  submitted_at: string | null;
  estimated_value: number;
  bid_value: number;
  notes: string | null;
  created_at: string;
}

export interface TenderAddendumRow {
  id: string;
  tender_id: string;
  addendum_number: string;
  title: string;
  description: string | null;
  issued_at: string;
}

export interface RfqPackageRow {
  id: string;
  project_id: string | null;
  tender_id: string | null;
  boq_id: string | null;
  package_number: string;
  title: string;
  trade: string;
  status: (typeof RFQ_STATUSES)[number];
  due_date: string | null;
  awarded_vendor_id: string | null;
  awarded_po_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface RfqItemRow {
  id: string;
  rfq_package_id: string;
  boq_item_id: string | null;
  item_code: string;
  description: string;
  unit: string;
  quantity: number;
  sort_order: number;
}

export interface RfqInviteRow {
  id: string;
  rfq_package_id: string;
  vendor_id: string;
  secret_token: string;
  expires_at: string;
  revoked_at: string | null;
  locked_at: string | null;
  invited_at: string;
  last_viewed_at: string | null;
  submitted_at: string | null;
  vendors?: { name: string; email: string | null; phone: string | null } | null;
}

export interface RfqBidRow {
  id: string;
  rfq_package_id: string;
  rfq_invite_id: string;
  rfq_item_id: string;
  vendor_id: string;
  unit_rate: number;
  lead_time_days: number;
  validity_days: number;
  exclusions: string | null;
  notes: string | null;
}

export interface BidMatrixResult {
  lowestRateByItem: Map<string, number>;
  vendorTotals: Map<string, number>;
  lowestVendorId: string | null;
}

/** Identify lowest positive quoted rate per item and total package cost per vendor. */
export function analyzeBidMatrix(
  items: RfqItemRow[],
  bids: RfqBidRow[]
): BidMatrixResult {
  const lowestRateByItem = new Map<string, number>();
  const vendorTotals = new Map<string, number>();

  for (const item of items) {
    const itemBids = bids.filter((b) => b.rfq_item_id === item.id && Number(b.unit_rate) > 0);
    if (itemBids.length > 0) {
      const minRate = Math.min(...itemBids.map((b) => Number(b.unit_rate)));
      lowestRateByItem.set(item.id, minRate);
    }
  }

  for (const bid of bids) {
    const item = items.find((i) => i.id === bid.rfq_item_id);
    if (!item) continue;
    const prev = vendorTotals.get(bid.vendor_id) ?? 0;
    vendorTotals.set(
      bid.vendor_id,
      Number((prev + Number(item.quantity) * Number(bid.unit_rate)).toFixed(2))
    );
  }

  let lowestVendorId: string | null = null;
  let lowestTotal = Infinity;
  for (const [vendorId, total] of vendorTotals.entries()) {
    if (total > 0 && total < lowestTotal) {
      lowestTotal = total;
      lowestVendorId = vendorId;
    }
  }

  return { lowestRateByItem, vendorTotals, lowestVendorId };
}

export function isRfqSubmissionOpen(params: {
  status: string;
  dueDate: string | null;
  isLocked: boolean;
  nowMs?: number;
}): boolean {
  if (params.isLocked || params.status !== 'Open') return false;
  if (params.dueDate) {
    const dueMs = new Date(params.dueDate).getTime();
    if (!Number.isNaN(dueMs) && dueMs < (params.nowMs ?? Date.now())) {
      return false;
    }
  }
  return true;
}
