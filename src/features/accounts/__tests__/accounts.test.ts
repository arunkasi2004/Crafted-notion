import { describe, expect, it } from 'vitest';
import {
  buildTallyVoucherCsv,
  computeThreeWayMatchVariance,
  computeTrialBalanceTotals,
  isVoucherBalanced,
  type TrialBalanceRow,
  type VoucherRow,
} from '../schemas';

describe('Phase 12 accounting helpers', () => {
  it('verifies double-entry debit/credit balance', () => {
    expect(
      isVoucherBalanced([
        { debit: 15000, credit: 0 },
        { debit: 0, credit: 15000 },
      ]).balanced
    ).toBe(true);

    const unbalanced = isVoucherBalanced([
      { debit: 15000, credit: 0 },
      { debit: 0, credit: 14500 },
    ]);
    expect(unbalanced.balanced).toBe(false);
    expect(unbalanced.diff).toBe(500);
  });

  it('proves trial balance closing debits equal closing credits', () => {
    const tb: TrialBalanceRow[] = [
      {
        account_id: 'a1',
        code: '1030',
        name: 'Bank',
        account_group: 'Asset',
        normal_balance: 'Debit',
        total_debit: 50000,
        total_credit: 12000,
        closing_debit: 38000,
        closing_credit: 0,
      },
      {
        account_id: 'a2',
        code: '4010',
        name: 'Revenue',
        account_group: 'Income',
        normal_balance: 'Credit',
        total_debit: 0,
        total_credit: 38000,
        closing_debit: 0,
        closing_credit: 38000,
      },
    ];
    const totals = computeTrialBalanceTotals(tb);
    expect(totals.closingDebit).toBe(38000);
    expect(totals.closingCredit).toBe(38000);
    expect(totals.isBalanced).toBe(true);
  });

  it('flags 3-way match quantity overbilling vs PO and GRN', () => {
    expect(
      computeThreeWayMatchVariance({ orderedQty: 10, receivedQty: 10, billedQty: 10 }).matched
    ).toBe(true);
    const overBilled = computeThreeWayMatchVariance({
      orderedQty: 10,
      receivedQty: 8,
      billedQty: 9,
    });
    expect(overBilled.matched).toBe(false);
    expect(overBilled.warning).toContain('GRN received');
  });

  it('exports Tally/Zoho compatible voucher CSV lines', () => {
    const vouchers: VoucherRow[] = [
      {
        id: 'v1',
        voucher_number: 'PAY-20261222-ABCD',
        voucher_type: 'Payment',
        voucher_date: '2026-12-22',
        status: 'Posted',
        narration: 'Office rent',
        source_type: null,
        source_id: null,
        project_id: null,
        party_id: null,
        posted_at: null,
        created_at: '2026-12-22T00:00:00Z',
        voucher_lines: [
          {
            id: 'l1',
            voucher_id: 'v1',
            account_id: 'a1',
            party_id: null,
            project_id: null,
            debit: 25000,
            credit: 0,
            line_narration: 'Rent expense',
            accounts: { code: '5040', name: 'Studio Overheads' },
          },
          {
            id: 'l2',
            voucher_id: 'v1',
            account_id: 'a2',
            party_id: null,
            project_id: null,
            debit: 0,
            credit: 25000,
            line_narration: 'Bank payment',
            accounts: { code: '1030', name: 'Studio Bank Account' },
          },
        ],
      },
    ];
    const csv = buildTallyVoucherCsv(vouchers);
    expect(csv.headers).toContain('Account Code');
    expect(csv.rows).toHaveLength(2);
    expect(csv.rows[0][4]).toBe('5040');
    expect(csv.rows[0][6]).toBe('25000.00');
  });
});
