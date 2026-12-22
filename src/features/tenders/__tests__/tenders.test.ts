import { describe, expect, it } from 'vitest';
import { analyzeBidMatrix, isRfqSubmissionOpen } from '../schemas';

describe('tenders and vendor RFQ helpers', () => {
  it('identifies lowest rate per line item and lowest overall vendor total', () => {
    const items = [
      {
        id: 'item-1',
        rfq_package_id: 'pkg-1',
        boq_item_id: null,
        item_code: '01.001',
        description: 'Workstation',
        unit: 'nos',
        quantity: 10,
        sort_order: 1,
      },
      {
        id: 'item-2',
        rfq_package_id: 'pkg-1',
        boq_item_id: null,
        item_code: '01.002',
        description: 'Chair',
        unit: 'nos',
        quantity: 10,
        sort_order: 2,
      },
    ];

    const bids = [
      {
        id: 'b1',
        rfq_package_id: 'pkg-1',
        rfq_invite_id: 'inv-a',
        rfq_item_id: 'item-1',
        vendor_id: 'vendor-a',
        unit_rate: 1000,
        lead_time_days: 14,
        validity_days: 30,
        exclusions: null,
        notes: null,
      },
      {
        id: 'b2',
        rfq_package_id: 'pkg-1',
        rfq_invite_id: 'inv-a',
        rfq_item_id: 'item-2',
        vendor_id: 'vendor-a',
        unit_rate: 500,
        lead_time_days: 14,
        validity_days: 30,
        exclusions: null,
        notes: null,
      },
      {
        id: 'b3',
        rfq_package_id: 'pkg-1',
        rfq_invite_id: 'inv-b',
        rfq_item_id: 'item-1',
        vendor_id: 'vendor-b',
        unit_rate: 900,
        lead_time_days: 10,
        validity_days: 30,
        exclusions: null,
        notes: null,
      },
      {
        id: 'b4',
        rfq_package_id: 'pkg-1',
        rfq_invite_id: 'inv-b',
        rfq_item_id: 'item-2',
        vendor_id: 'vendor-b',
        unit_rate: 550,
        lead_time_days: 10,
        validity_days: 30,
        exclusions: null,
        notes: null,
      },
    ];

    const res = analyzeBidMatrix(items, bids);
    expect(res.lowestRateByItem.get('item-1')).toBe(900);
    expect(res.lowestRateByItem.get('item-2')).toBe(500);
    expect(res.vendorTotals.get('vendor-a')).toBe(15000);
    expect(res.vendorTotals.get('vendor-b')).toBe(14500);
    expect(res.lowestVendorId).toBe('vendor-b');
  });

  it('locks submissions when due_date passes or package is not Open', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    expect(
      isRfqSubmissionOpen({
        status: 'Open',
        dueDate: '2026-12-23T10:00:00Z',
        isLocked: false,
        nowMs: now,
      })
    ).toBe(true);

    expect(
      isRfqSubmissionOpen({
        status: 'Open',
        dueDate: '2026-12-22T09:00:00Z',
        isLocked: false,
        nowMs: now,
      })
    ).toBe(false);

    expect(
      isRfqSubmissionOpen({
        status: 'Locked',
        dueDate: '2026-12-23T10:00:00Z',
        isLocked: false,
        nowMs: now,
      })
    ).toBe(false);
  });
});
