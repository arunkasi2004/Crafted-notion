import type { AccountRow, VoucherRow, VOUCHER_TYPES } from './schemas';

export interface TallyVoucherShortcut {
  keyLabel: string;
  label: string;
  voucherType: (typeof VOUCHER_TYPES)[number];
  key: string;
  altKey?: boolean;
}

export const TALLY_VOUCHER_SHORTCUTS: readonly TallyVoucherShortcut[] = [
  { keyLabel: 'F4', label: 'Contra', voucherType: 'Contra', key: 'F4' },
  { keyLabel: 'F5', label: 'Payment', voucherType: 'Payment', key: 'F5' },
  { keyLabel: 'F6', label: 'Receipt', voucherType: 'Receipt', key: 'F6' },
  { keyLabel: 'F7', label: 'Journal', voucherType: 'Journal', key: 'F7' },
  { keyLabel: 'F8', label: 'Sales', voucherType: 'Sales', key: 'F8' },
  { keyLabel: 'F9', label: 'Purchase', voucherType: 'Purchase', key: 'F9' },
  { keyLabel: 'Alt+F5', label: 'Debit Note', voucherType: 'Debit Note', key: 'F5', altKey: true },
  { keyLabel: 'Alt+F6', label: 'Credit Note', voucherType: 'Credit Note', key: 'F6', altKey: true },
] as const;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toTallyDate(isoDate: string): string {
  return isoDate.replace(/-/g, '').slice(0, 8);
}

/** Build Tally Prime compatible ENVELOPE XML for posted vouchers. */
export function buildTallyEnvelopeXml(vouchers: VoucherRow[], companyName: string): string {
  const posted = vouchers.filter((v) => v.status === 'Posted');
  const voucherNodes = posted
    .map((v) => {
      const dateStr = toTallyDate(v.voucher_date);
      const ledgerEntries = (v.voucher_lines ?? [])
        .map((line) => {
          const dr = Number(line.debit || 0);
          const cr = Number(line.credit || 0);
          const ledgerName = line.accounts ? `${line.accounts.code} - ${line.accounts.name}` : line.account_id;
          const isDeemedPositive = dr > 0;
          const signedAmount = isDeemedPositive ? (-dr).toFixed(2) : cr.toFixed(2);
          return [
            '          <ALLLEDGERENTRIES.LIST>',
            `            <LEDGERNAME>${escapeXml(ledgerName)}</LEDGERNAME>`,
            `            <ISDEEMEDPOSITIVE>${isDeemedPositive ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
            `            <AMOUNT>${signedAmount}</AMOUNT>`,
            '          </ALLLEDGERENTRIES.LIST>',
          ].join('\n');
        })
        .join('\n');

      return [
        '      <TALLYMESSAGE xmlns:UDF="TallyUDF">',
        `        <VOUCHER VCHTYPE="${escapeXml(v.voucher_type)}" ACTION="Create">`,
        `          <DATE>${escapeXml(dateStr)}</DATE>`,
        `          <VOUCHERTYPENAME>${escapeXml(v.voucher_type)}</VOUCHERTYPENAME>`,
        `          <VOUCHERNUMBER>${escapeXml(v.voucher_number)}</VOUCHERNUMBER>`,
        `          <NARRATION>${escapeXml(v.narration ?? '')}</NARRATION>`,
        ledgerEntries,
        '        </VOUCHER>',
        '      </TALLYMESSAGE>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ENVELOPE>',
    '  <HEADER>',
    '    <TALLYREQUEST>Import Data</TALLYREQUEST>',
    '  </HEADER>',
    '  <BODY>',
    '    <IMPORTDATA>',
    '      <REQUESTDESC>',
    '        <REPORTNAME>Vouchers</REPORTNAME>',
    '        <STATICVARIABLES>',
    `          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>`,
    '        </STATICVARIABLES>',
    '      </REQUESTDESC>',
    '      <REQUESTDATA>',
    voucherNodes,
    '      </REQUESTDATA>',
    '    </IMPORTDATA>',
    '  </BODY>',
    '</ENVELOPE>',
  ].join('\n');
}

export function downloadXmlFile(filename: string, xmlContent: string) {
  const blob = new Blob([xmlContent], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xml') ? filename : `${filename}.xml`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface OpeningBalanceUpdate {
  accountId: string;
  code: string;
  name: string;
  opening_balance: number;
  opening_side: 'Debit' | 'Credit';
}

export function parseOpeningBalanceRows(
  rows: string[][],
  accounts: AccountRow[]
): {
  updates: OpeningBalanceUpdate[];
  unmatchedCodes: string[];
  totalDebit: number;
  totalCredit: number;
  diff: number;
} {
  if (rows.length === 0) {
    return { updates: [], unmatchedCodes: [], totalDebit: 0, totalCredit: 0, diff: 0 };
  }

  const header = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader =
    header.some((h) => h.includes('code') || h.includes('account')) &&
    header.some((h) => h.includes('balance') || h.includes('amount') || h.includes('dr') || h.includes('side'));

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const codeIdx = hasHeader
    ? Math.max(0, header.findIndex((h) => h.includes('code')))
    : 0;
  const balIdx = hasHeader
    ? Math.max(1, header.findIndex((h) => h.includes('balance') || h.includes('amount')))
    : 1;
  const sideIdx = hasHeader
    ? header.findIndex((h) => h.includes('side') || h.includes('type') || h.includes('dr'))
    : 2;

  const byCode = new Map(accounts.map((a) => [a.code.trim().toLowerCase(), a]));
  const updates: OpeningBalanceUpdate[] = [];
  const unmatchedCodes: string[] = [];

  for (const r of dataRows) {
    const rawCode = (r[codeIdx] ?? '').trim();
    if (!rawCode) continue;
    const acc = byCode.get(rawCode.toLowerCase());
    if (!acc) {
      unmatchedCodes.push(rawCode);
      continue;
    }
    const rawAmt = Number((r[balIdx] ?? '0').replace(/,/g, '').trim());
    if (!Number.isFinite(rawAmt) || rawAmt < 0) continue;
    const rawSide = (sideIdx >= 0 ? (r[sideIdx] ?? '') : '').trim().toLowerCase();
    const opening_side: 'Debit' | 'Credit' =
      rawSide.startsWith('c') ? 'Credit' : rawSide.startsWith('d') ? 'Debit' : acc.normal_balance;

    updates.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      opening_balance: Number(rawAmt.toFixed(2)),
      opening_side,
    });
  }

  let totalDebit = 0;
  let totalCredit = 0;
  for (const u of updates) {
    if (u.opening_side === 'Debit') totalDebit += u.opening_balance;
    else totalCredit += u.opening_balance;
  }
  totalDebit = Number(totalDebit.toFixed(2));
  totalCredit = Number(totalCredit.toFixed(2));

  return {
    updates,
    unmatchedCodes,
    totalDebit,
    totalCredit,
    diff: Number((totalDebit - totalCredit).toFixed(2)),
  };
}
