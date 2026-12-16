export interface TaxRatesConfig {
  flat_percent?: number;
  cgst_percent?: number;
  sgst_percent?: number;
  igst_percent?: number;
}

export interface InvoiceTaxBreakdown {
  subtotal: number;
  taxableSubtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
  totalAmount: number;
  appliedMode: 'flat' | 'gst_intra' | 'gst_inter';
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Pure TypeScript mirror of SQL recalculate_invoice_totals() for live UI previews and unit tests.
 */
export function computeInvoiceTaxBreakdown(params: {
  items: Array<{ quantity: number; unit_price: number; taxable: boolean }>;
  taxMode: 'flat' | 'gst_split';
  taxRates?: TaxRatesConfig | null;
  companyState?: string | null;
  clientState?: string | null;
}): InvoiceTaxBreakdown {
  let subtotal = 0;
  let taxableSubtotal = 0;

  for (const item of params.items) {
    const line = roundMoney(Math.max(0, item.quantity) * Math.max(0, item.unit_price));
    subtotal += line;
    if (item.taxable) taxableSubtotal += line;
  }

  subtotal = roundMoney(subtotal);
  taxableSubtotal = roundMoney(taxableSubtotal);

  const rates = params.taxRates ?? {};
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  let taxAmount = 0;
  let appliedMode: InvoiceTaxBreakdown['appliedMode'] = 'flat';

  if (params.taxMode === 'flat') {
    const flatPct = rates.flat_percent ?? 18;
    taxAmount = roundMoney(taxableSubtotal * (flatPct / 100));
    appliedMode = 'flat';
  } else {
    const comp = (params.companyState ?? '').trim().toLowerCase();
    const cli = (params.clientState ?? '').trim().toLowerCase();
    const isIntra = !cli || !comp || cli === comp;

    if (isIntra) {
      const cgstPct = rates.cgst_percent ?? 9;
      const sgstPct = rates.sgst_percent ?? 9;
      cgstAmount = roundMoney(taxableSubtotal * (cgstPct / 100));
      sgstAmount = roundMoney(taxableSubtotal * (sgstPct / 100));
      taxAmount = roundMoney(cgstAmount + sgstAmount);
      appliedMode = 'gst_intra';
    } else {
      const igstPct = rates.igst_percent ?? 18;
      igstAmount = roundMoney(taxableSubtotal * (igstPct / 100));
      taxAmount = igstAmount;
      appliedMode = 'gst_inter';
    }
  }

  return {
    subtotal,
    taxableSubtotal,
    cgstAmount,
    sgstAmount,
    igstAmount,
    taxAmount,
    totalAmount: roundMoney(subtotal + taxAmount),
    appliedMode,
  };
}

/**
 * Computes April-March Indian financial year label (e.g. 2026-27).
 */
export function getFinancialYearLabel(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const fyStart = month >= 4 ? year : year - 1;
  const fyEnd = (fyStart + 1) % 100;
  return `${fyStart}-${String(fyEnd).padStart(2, '0')}`;
}

export function formatFyInvoiceNumber(prefix: string, date: Date, sequence: number): string {
  const cleanPrefix = prefix.trim() || 'CN';
  const fy = getFinancialYearLabel(date);
  return `${cleanPrefix}-${fy}-${String(Math.max(1, sequence)).padStart(4, '0')}`;
}

export interface ProjectBudgetMetrics {
  budgetTotal: number;
  spentTotal: number;
  remainingAmount: number;
  percentUsed: number;
  over90Percent: boolean;
}

/**
 * Pure mirror of SQL project_financials view math:
 * Budget = approved proposal + approved change orders;
 * Spent = paid POs + logged labour.
 */
export function computeBudgetMetrics(params: {
  approvedProposalTotal: number;
  approvedChangeOrdersTotal: number;
  paidPoTotal: number;
  labourCostTotal: number;
}): ProjectBudgetMetrics {
  const budgetTotal = roundMoney(
    Math.max(0, params.approvedProposalTotal + params.approvedChangeOrdersTotal)
  );
  const spentTotal = roundMoney(Math.max(0, params.paidPoTotal) + Math.max(0, params.labourCostTotal));
  const remainingAmount = roundMoney(budgetTotal - spentTotal);
  const percentUsed = budgetTotal > 0 ? roundMoney((spentTotal / budgetTotal) * 100) : 0;

  return {
    budgetTotal,
    spentTotal,
    remainingAmount,
    percentUsed,
    over90Percent: budgetTotal > 0 && percentUsed >= 90,
  };
}

export function computePaymentSummary(totalAmount: number, payments: number[]): {
  paidAmount: number;
  balanceDue: number;
  isFullyPaid: boolean;
} {
  const paidAmount = roundMoney(payments.reduce((acc, amt) => acc + Math.max(0, amt), 0));
  const balanceDue = roundMoney(Math.max(0, totalAmount - paidAmount));
  return {
    paidAmount,
    balanceDue,
    isFullyPaid: totalAmount > 0 && paidAmount >= totalAmount,
  };
}
