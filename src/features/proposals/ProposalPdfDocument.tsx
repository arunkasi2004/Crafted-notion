import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatCurrency } from '@/lib/format';
/* eslint-disable react-refresh/only-export-components */

export interface ProposalPdfItem {
  description: string;
  kind: string;
  quantity: number;
  unit: string;
  unit_price: number;
  markup_percent: number;
  line_total: number;
}

export interface ProposalPdfPayload {
  companyName: string;
  companyAddress?: string | null;
  companyEmail?: string | null;
  companyPhone?: string | null;
  currency: string;
  title: string;
  version: number;
  status: string;
  projectName: string;
  clientName?: string | null;
  siteAddress?: string | null;
  items: ProposalPdfItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  depositType: 'percent' | 'flat';
  depositValue: number;
  terms?: string | null;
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
  brand: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  brandAccent: {
    color: '#D9232A',
  },
  metaText: {
    fontSize: 9,
    color: '#525252',
    marginTop: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  section: {
    marginBottom: 14,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    padding: 6,
    fontWeight: 'bold',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  tableRow: {
    flexDirection: 'row',
    padding: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  colDesc: { flex: 4 },
  colQty: { flex: 1, textAlign: 'right' },
  colRate: { flex: 1.5, textAlign: 'right' },
  colTotal: { flex: 1.5, textAlign: 'right' },
  totalsBox: {
    marginTop: 12,
    alignSelf: 'flex-end',
    width: 220,
    borderTopWidth: 1,
    borderTopColor: '#111111',
    paddingTop: 8,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  grandTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 12,
    fontWeight: 'bold',
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#E5E5E5',
  },
  termsBox: {
    marginTop: 16,
    padding: 10,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#E5E5E5',
  },
});

function ProposalPdfDocument({ data }: { data: ProposalPdfPayload }) {
  const depositText =
    data.depositType === 'percent'
      ? `${data.depositValue}% (${formatCurrency((data.totalAmount * data.depositValue) / 100, data.currency)})`
      : formatCurrency(data.depositValue, data.currency);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>
              {data.companyName} <Text style={styles.brandAccent}>.</Text>
            </Text>
            {data.companyAddress && <Text style={styles.metaText}>{data.companyAddress}</Text>}
            {(data.companyPhone || data.companyEmail) && (
              <Text style={styles.metaText}>
                {[data.companyPhone, data.companyEmail].filter(Boolean).join(' · ')}
              </Text>
            )}
          </View>
          <View>
            <Text style={{ fontWeight: 'bold', textAlign: 'right' }}>
              Proposal v{data.version}
            </Text>
            <Text style={[styles.metaText, { textAlign: 'right' }]}>Status: {data.status}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.title}>{data.title}</Text>
          <Text style={styles.metaText}>
            Project: {data.projectName}
            {data.clientName ? ` · Client: ${data.clientName}` : ''}
          </Text>
          {data.siteAddress && <Text style={styles.metaText}>Site: {data.siteAddress}</Text>}
        </View>

        <View style={styles.section}>
          <View style={styles.tableHeader}>
            <Text style={styles.colDesc}>Description</Text>
            <Text style={styles.colQty}>Qty</Text>
            <Text style={styles.colRate}>Rate</Text>
            <Text style={styles.colTotal}>Amount</Text>
          </View>
          {data.items.map((item, idx) => (
            <View key={idx} style={styles.tableRow}>
              <Text style={styles.colDesc}>{item.description}</Text>
              <Text style={styles.colQty}>
                {item.quantity} {item.unit}
              </Text>
              <Text style={styles.colRate}>
                {formatCurrency(item.unit_price * (1 + item.markup_percent / 100), data.currency)}
              </Text>
              <Text style={styles.colTotal}>{formatCurrency(item.line_total, data.currency)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.totalsBox}>
          <View style={styles.totalRow}>
            <Text>Subtotal</Text>
            <Text>{formatCurrency(data.subtotal, data.currency)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text>Tax</Text>
            <Text>{formatCurrency(data.taxAmount, data.currency)}</Text>
          </View>
          <View style={styles.grandTotal}>
            <Text>Total</Text>
            <Text>{formatCurrency(data.totalAmount, data.currency)}</Text>
          </View>
          <View style={[styles.totalRow, { marginTop: 6 }]}>
            <Text>Booking Deposit</Text>
            <Text>{depositText}</Text>
          </View>
        </View>

        {data.terms && (
          <View style={styles.termsBox}>
            <Text style={{ fontWeight: 'bold', marginBottom: 4 }}>Terms & Schedule</Text>
            <Text style={{ lineHeight: 1.4 }}>{data.terms}</Text>
          </View>
        )}
      </Page>
    </Document>
  );
}

export async function downloadProposalPdf(payload: ProposalPdfPayload): Promise<void> {
  const blob = await pdf(<ProposalPdfDocument data={payload} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payload.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-v${payload.version}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
