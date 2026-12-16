import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatCurrency } from '@/lib/format';
import type { InvoiceDetailRow } from './schemas';
/* eslint-disable react-refresh/only-export-components */

export interface InvoicePdfPayload {
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  companyState?: string | null;
  currency: string;
  projectName: string;
  clientName?: string | null;
  clientBillingAddress?: string | null;
  clientState?: string | null;
  invoice: InvoiceDetailRow;
}

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontSize: 10,
    fontFamily: 'Helvetica',
    color: '#111111',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: '#D9232A',
    paddingBottom: 12,
    marginBottom: 16,
  },
  brand: { fontSize: 18, fontWeight: 'bold' },
  brandAccent: { color: '#D9232A' },
  metaText: { fontSize: 9, color: '#525252', marginTop: 2 },
  title: { fontSize: 16, fontWeight: 'bold', marginBottom: 4 },
  grid: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  box: { width: '48%' },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    borderBottomWidth: 1,
    borderBottomColor: '#E4E4E7',
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontWeight: 'bold',
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#F4F4F5',
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  colDesc: { width: '52%' },
  colQty: { width: '12%', textAlign: 'right' },
  colRate: { width: '18%', textAlign: 'right' },
  colAmt: { width: '18%', textAlign: 'right' },
  totalsBlock: {
    marginTop: 14,
    alignSelf: 'flex-end',
    width: '48%',
    borderTopWidth: 1,
    borderTopColor: '#E4E4E7',
    paddingTop: 8,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  grandTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#111111',
    paddingTop: 6,
    marginTop: 4,
    fontSize: 12,
    fontWeight: 'bold',
  },
  notesBox: {
    marginTop: 20,
    padding: 10,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#E4E4E7',
  },
});

export function InvoicePdfDocument({ data }: { data: InvoicePdfPayload }) {
  const { invoice } = data;
  const items = invoice.invoice_items ?? [];
  const payments = invoice.payments ?? [];

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>
              {data.companyName}
              <Text style={styles.brandAccent}>.</Text>
            </Text>
            {data.companyAddress ? <Text style={styles.metaText}>{data.companyAddress}</Text> : null}
            {data.companyState ? <Text style={styles.metaText}>State: {data.companyState}</Text> : null}
            {data.companyEmail || data.companyPhone ? (
              <Text style={styles.metaText}>
                {[data.companyEmail, data.companyPhone].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.title}>TAX INVOICE</Text>
            <Text style={styles.metaText}>{invoice.invoice_number}</Text>
            <Text style={styles.metaText}>Status: {invoice.status}</Text>
            <Text style={styles.metaText}>Issue Date: {invoice.issue_date}</Text>
            <Text style={styles.metaText}>Due Date: {invoice.due_date}</Text>
          </View>
        </View>

        <View style={styles.grid}>
          <View style={styles.box}>
            <Text style={{ fontWeight: 'bold', marginBottom: 3 }}>Bill To</Text>
            <Text>{data.clientName ?? 'Client'}</Text>
            {data.clientBillingAddress ? (
              <Text style={styles.metaText}>{data.clientBillingAddress}</Text>
            ) : null}
            {data.clientState ? <Text style={styles.metaText}>State: {data.clientState}</Text> : null}
          </View>
          <View style={styles.box}>
            <Text style={{ fontWeight: 'bold', marginBottom: 3 }}>Project</Text>
            <Text>{data.projectName}</Text>
          </View>
        </View>

        <View style={styles.tableHeader}>
          <Text style={styles.colDesc}>Description</Text>
          <Text style={styles.colQty}>Qty</Text>
          <Text style={styles.colRate}>Unit Price</Text>
          <Text style={styles.colAmt}>Amount</Text>
        </View>

        {items.map((item) => (
          <View key={item.id} style={styles.tableRow}>
            <Text style={styles.colDesc}>
              {item.description}
              {!item.taxable ? ' (Non-taxable)' : ''}
            </Text>
            <Text style={styles.colQty}>{item.quantity}</Text>
            <Text style={styles.colRate}>{formatCurrency(item.unit_price, data.currency)}</Text>
            <Text style={styles.colAmt}>{formatCurrency(item.line_total, data.currency)}</Text>
          </View>
        ))}

        <View style={styles.totalsBlock}>
          <View style={styles.totalRow}>
            <Text>Subtotal</Text>
            <Text>{formatCurrency(invoice.subtotal, data.currency)}</Text>
          </View>
          {Number(invoice.cgst_amount) > 0 && (
            <View style={styles.totalRow}>
              <Text>CGST</Text>
              <Text>{formatCurrency(invoice.cgst_amount, data.currency)}</Text>
            </View>
          )}
          {Number(invoice.sgst_amount) > 0 && (
            <View style={styles.totalRow}>
              <Text>SGST</Text>
              <Text>{formatCurrency(invoice.sgst_amount, data.currency)}</Text>
            </View>
          )}
          {Number(invoice.igst_amount) > 0 && (
            <View style={styles.totalRow}>
              <Text>IGST</Text>
              <Text>{formatCurrency(invoice.igst_amount, data.currency)}</Text>
            </View>
          )}
          {Number(invoice.tax_amount) > 0 &&
            Number(invoice.cgst_amount) === 0 &&
            Number(invoice.igst_amount) === 0 && (
              <View style={styles.totalRow}>
                <Text>Tax</Text>
                <Text>{formatCurrency(invoice.tax_amount, data.currency)}</Text>
              </View>
            )}
          <View style={styles.grandTotal}>
            <Text>Invoice Total</Text>
            <Text>{formatCurrency(invoice.total_amount, data.currency)}</Text>
          </View>
          <View style={[styles.totalRow, { marginTop: 6 }]}>
            <Text>Paid</Text>
            <Text>{formatCurrency(invoice.paid_amount, data.currency)}</Text>
          </View>
          <View style={[styles.totalRow, { fontWeight: 'bold' }]}>
            <Text>Balance Due</Text>
            <Text>{formatCurrency(invoice.balance_due, data.currency)}</Text>
          </View>
        </View>

        {payments.length > 0 && (
          <View style={styles.notesBox}>
            <Text style={{ fontWeight: 'bold', marginBottom: 4 }}>Payments Recorded</Text>
            {payments.map((p) => (
              <Text key={p.id} style={styles.metaText}>
                {p.paid_at} · {p.method}
                {p.reference ? ` (${p.reference})` : ''} — {formatCurrency(p.amount, data.currency)}
              </Text>
            ))}
          </View>
        )}

        {invoice.notes ? (
          <View style={styles.notesBox}>
            <Text style={{ fontWeight: 'bold', marginBottom: 4 }}>Notes</Text>
            <Text style={styles.metaText}>{invoice.notes}</Text>
          </View>
        ) : null}
      </Page>
    </Document>
  );
}

export async function downloadInvoicePdf(payload: InvoicePdfPayload): Promise<void> {
  const blob = await pdf(<InvoicePdfDocument data={payload} />).toBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${payload.invoice.invoice_number}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
