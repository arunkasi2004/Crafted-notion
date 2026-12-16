import { describe, expect, it } from 'vitest';
import {
  computeBudgetMetrics,
  computeInvoiceTaxBreakdown,
  computePaymentSummary,
  formatFyInvoiceNumber,
  getFinancialYearLabel,
} from '../finance';

describe('finance math helpers', () => {
  it('computes intra-state CGST+SGST vs inter-state IGST vs flat tax accurately', () => {
    const items = [
      { quantity: 1, unit_price: 10000, taxable: true },
      { quantity: 2, unit_price: 500, taxable: false },
    ];

    const intra = computeInvoiceTaxBreakdown({
      items,
      taxMode: 'gst_split',
      taxRates: { cgst_percent: 9, sgst_percent: 9, igst_percent: 18 },
      companyState: 'Karnataka',
      clientState: 'karnataka',
    });
    expect(intra.appliedMode).toBe('gst_intra');
    expect(intra.subtotal).toBe(11000);
    expect(intra.cgstAmount).toBe(900);
    expect(intra.sgstAmount).toBe(900);
    expect(intra.igstAmount).toBe(0);
    expect(intra.totalAmount).toBe(12800);

    const inter = computeInvoiceTaxBreakdown({
      items,
      taxMode: 'gst_split',
      taxRates: { cgst_percent: 9, sgst_percent: 9, igst_percent: 18 },
      companyState: 'Karnataka',
      clientState: 'Maharashtra',
    });
    expect(inter.appliedMode).toBe('gst_inter');
    expect(inter.cgstAmount).toBe(0);
    expect(inter.sgstAmount).toBe(0);
    expect(inter.igstAmount).toBe(1800);
    expect(inter.totalAmount).toBe(12800);

    const flat = computeInvoiceTaxBreakdown({
      items,
      taxMode: 'flat',
      taxRates: { flat_percent: 12 },
      companyState: 'Karnataka',
      clientState: 'Maharashtra',
    });
    expect(flat.appliedMode).toBe('flat');
    expect(flat.taxAmount).toBe(1200);
    expect(flat.totalAmount).toBe(12200);
  });

  it('formats April-March financial year invoice numbers', () => {
    expect(getFinancialYearLabel(new Date('2026-04-01T10:00:00Z'))).toBe('2026-27');
    expect(getFinancialYearLabel(new Date('2027-03-31T10:00:00Z'))).toBe('2026-27');
    expect(formatFyInvoiceNumber('CN', new Date('2026-12-17T00:00:00Z'), 7)).toBe('CN-2026-27-0007');
  });

  it('computes budget vs spent, 90% threshold, and partial payment balances', () => {
    const under = computeBudgetMetrics({
      approvedProposalTotal: 100000,
      approvedChangeOrdersTotal: 20000,
      paidPoTotal: 100000,
      labourCostTotal: 5000,
    });
    expect(under.budgetTotal).toBe(120000);
    expect(under.spentTotal).toBe(105000);
    expect(under.percentUsed).toBe(87.5);
    expect(under.over90Percent).toBe(false);

    const over = computeBudgetMetrics({
      approvedProposalTotal: 100000,
      approvedChangeOrdersTotal: 20000,
      paidPoTotal: 106000,
      labourCostTotal: 2000,
    });
    expect(over.percentUsed).toBe(90);
    expect(over.over90Percent).toBe(true);

    const partial = computePaymentSummary(11800, [5000]);
    expect(partial.paidAmount).toBe(5000);
    expect(partial.balanceDue).toBe(6800);
    expect(partial.isFullyPaid).toBe(false);

    const paid = computePaymentSummary(11800, [5000, 6800]);
    expect(paid.balanceDue).toBe(0);
    expect(paid.isFullyPaid).toBe(true);
  });
});
