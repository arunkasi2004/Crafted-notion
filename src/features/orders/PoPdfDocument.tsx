/* eslint-disable react-refresh/only-export-components */
import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatCurrency } from '@/lib/format';

export interface PoPdfPayload {
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  currency: string;
  poNumber: string;
  status: string;
  vendorName: string;
  projectName?: string | null;
  expectedDeliveryDate?: string | null;
  lines: Array<{
    description: string;
    quantity: number;
    unit: string;
    unit_cost: number;
    line_total: number;
  }>;
  totalCost: number;
  notes?: string | null;
}

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 10, fontFamily: 'Helvetica', color: '#111111' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: '#D9232A',
    paddingBottom: 12,
    marginBottom: 16,
  },
  brand: { fontSize: 18, fontWeight: 'bold' },
  meta: { fontSize: 9, color: '#525252', marginTop: 2 },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    padding: 6,
    fontWeight: 'bold',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  row: { flexDirection: 'row', padding: 6, borderBottomWidth: 1, borderBottomColor: '#EEEEEE' },
  totalBox: { marginTop: 14, alignSelf: 'flex-end', width: 220, borderTopWidth: 1, paddingTop: 8 },
});

function PoPdfDocument({ data }: { data: PoPdfPayload }) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>{data.companyName}</Text>
            {data.companyAddress && <Text style={styles.meta}>{data.companyAddress}</Text>}
          </View>
          <View>
            <Text style={{ fontWeight: 'bold', textAlign: 'right' }}>
              Purchase Order {data.poNumber}
            </Text>
            <Text style={[styles.meta, { textAlign: 'right' }]}>Status: {data.status}</Text>
          </View>
        </View>

        <View style={{ marginBottom: 14 }}>
          <Text style={{ fontWeight: 'bold', marginBottom: 2 }}>Vendor: {data.vendorName}</Text>
          {data.projectName && <Text style={styles.meta}>Project: {data.projectName}</Text>}
          {data.expectedDeliveryDate && (
            <Text style={styles.meta}>Expected Delivery: {data.expectedDeliveryDate}</Text>
          )}
        </View>

        <View style={styles.tableHeader}>
          <Text style={{ flex: 4 }}>Item</Text>
          <Text style={{ flex: 1, textAlign: 'right' }}>Qty</Text>
          <Text style={{ flex: 1.5, textAlign: 'right' }}>Unit Cost</Text>
          <Text style={{ flex: 1.5, textAlign: 'right' }}>Total</Text>
        </View>
        {data.lines.map((line, i) => (
          <View key={i} style={styles.row}>
            <Text style={{ flex: 4 }}>{line.description}</Text>
            <Text style={{ flex: 1, textAlign: 'right' }}>
              {line.quantity} {line.unit}
            </Text>
            <Text style={{ flex: 1.5, textAlign: 'right' }}>
              {formatCurrency(line.unit_cost, data.currency)}
            </Text>
            <Text style={{ flex: 1.5, textAlign: 'right' }}>
              {formatCurrency(line.line_total, data.currency)}
            </Text>
          </View>
        ))}

        <View style={styles.totalBox}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', fontWeight: 'bold' }}>
            <Text>Total Order Cost</Text>
            <Text>{formatCurrency(data.totalCost, data.currency)}</Text>
          </View>
        </View>

        {data.notes && (
          <View style={{ marginTop: 18 }}>
            <Text style={{ fontWeight: 'bold' }}>Notes</Text>
            <Text style={styles.meta}>{data.notes}</Text>
          </View>
        )}
      </Page>
    </Document>
  );
}

export async function downloadPoPdf(payload: PoPdfPayload): Promise<void> {
  const blob = await pdf(<PoPdfDocument data={payload} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payload.poNumber.toLowerCase()}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
