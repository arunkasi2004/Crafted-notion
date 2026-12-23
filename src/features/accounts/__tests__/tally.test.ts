import { describe, expect, it } from 'vitest';
import { formatIndianNumber } from '@/lib/format';
import type { AccountRow, VoucherRow } from '../schemas';
import {
  TALLY_VOUCHER_SHORTCUTS,
  buildTallyEnvelopeXml,
  parseOpeningBalanceRows,
} from '../tally';

describe('Phase 18 Tally Prime Helpers', () => {
  it('formats numbers using Indian lakh and crore grouping', () => {
    expect(formatIndianNumber(1234567)).toBe('12,34,567.00');
    expect(formatIndianNumber(45000.5)).toBe('45,000.50');
  });

  it('includes all required Tally voucher hotkeys (F4-F9, Alt+F5, Alt+F6)', () => {
    const labels = TALLY_VOUCHER_SHORTCUTS.map((s) => `${s.keyLabel}:${s.voucherType}`);
    expect(labels).toEqual([
      'F4:Contra',
      'F5:Payment',
      'F6:Receipt',
      'F7:Journal',
      'F8:Sales',
      'F9:Purchase',
      'Alt+F5:Debit Note',
      'Alt+F6:Credit Note',
    ]);
  });

  it('builds balanced Tally ENVELOPE XML from Posted vouchers only', () => {
    const vouchers: VoucherRow[] = [
      {
        id: 'v1',
        voucher_number: 'PAY-20261223-0001',
        voucher_type: 'Payment',
        voucher_date: '2026-12-23',
        status: 'Posted',
        narration: 'Vendor ply purchase & freight',
        source_type: null,
        source_id: null,
        project_id: null,
        party_id: null,
        posted_at: '2026-12-23T09:00:00Z',
        created_at: '2026-12-23T09:00:00Z',
        voucher_lines: [
          {
            id: 'l1',
            voucher_id: 'v1',
            account_id: 'a1',
            party_id: null,
            project_id: null,
            debit: 25000,
            credit: 0,
            line_narration: null,
            accounts: { code: '5010', name: 'Material Purchases' },
          },
          {
            id: 'l2',
            voucher_id: 'v1',
            account_id: 'a2',
            party_id: null,
            project_id: null,
            debit: 0,
            credit: 25000,
            line_narration: null,
            accounts: { code: '1030', name: 'Studio Bank Account' },
          },
        ],
      },
      {
        id: 'v2',
        voucher_number: 'JRN-20261223-0002',
        voucher_type: 'Journal',
        voucher_date: '2026-12-23',
        status: 'Draft',
        narration: 'Unposted draft',
        source_type: null,
        source_id: null,
        project_id: null,
        party_id: null,
        posted_at: null,
        created_at: '2026-12-23T09:05:00Z',
        voucher_lines: [],
      },
    ];

    const xml = buildTallyEnvelopeXml(vouchers, 'Crafted Notion');
    expect(xml).toContain('<ENVELOPE>');
    expect(xml).toContain('<SVCURRENTCOMPANY>Crafted Notion</SVCURRENTCOMPANY>');
    expect(xml).toContain('<VOUCHER VCHTYPE="Payment" ACTION="Create">');
    expect(xml).toContain('<DATE>20261223</DATE>');
    expect(xml).toContain('<AMOUNT>-25000.00</AMOUNT>');
    expect(xml).toContain('<AMOUNT>25000.00</AMOUNT>');
    expect(xml).not.toContain('JRN-20261223-0002');
  });

  it('parses Opening Balance CSV rows, tracks unmatched codes, and reports Dr/Cr imbalance', () => {
    const accounts: AccountRow[] = [
      {
        id: 'acc-1',
        code: '1030',
        name: 'Bank',
        account_group: 'Asset',
        normal_balance: 'Debit',
        is_system: true,
        opening_balance: 0,
        opening_side: 'Debit',
        gst_tag: null,
        active: true,
      },
      {
        id: 'acc-2',
        code: '3010',
        name: 'Owner Capital',
        account_group: 'Equity',
        normal_balance: 'Credit',
        is_system: true,
        opening_balance: 0,
        opening_side: 'Credit',
        gst_tag: null,
        active: true,
      },
    ];

    const parsed = parseOpeningBalanceRows(
      [
        ['Code', 'Opening Balance', 'Side'],
        ['1030', '5,00,000.00', 'Debit'],
        ['3010', '5,00,000.00', 'Credit'],
        ['9999', '1000', 'Debit'],
      ],
      accounts
    );

    expect(parsed.updates).toHaveLength(2);
    expect(parsed.unmatchedCodes).toEqual(['9999']);
    expect(parsed.totalDebit).toBe(500000);
    expect(parsed.totalCredit).toBe(500000);
    expect(parsed.diff).toBe(0);
  });
});
