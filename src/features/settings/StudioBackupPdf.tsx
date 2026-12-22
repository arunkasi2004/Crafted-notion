import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatDateTimeToSecond } from '@/lib/format';

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 10, fontFamily: 'Helvetica', color: '#111111' },
  title: { fontSize: 18, fontWeight: 700, marginBottom: 4 },
  meta: { fontSize: 9, color: '#555555', marginBottom: 16 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: 700,
    marginTop: 14,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
    paddingBottom: 3,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  muted: { color: '#555555' },
});

export interface StudioSummaryExportData {
  companyName: string;
  timezone: string;
  currency: string;
  exportedAtIso: string;
  counts: {
    leads: number;
    clients: number;
    projects: number;
    proposals: number;
    invoices: number;
    purchaseOrders: number;
  };
  recentProjects: Array<{ name: string; stage: string; budget: number }>;
}

export async function downloadStudioSummaryPdf(data: StudioSummaryExportData) {
  const doc = (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>{data.companyName} — Studio Data Summary</Text>
        <Text style={styles.meta}>
          Generated {formatDateTimeToSecond(data.exportedAtIso, data.timezone)} ({data.timezone})
        </Text>

        <Text style={styles.sectionTitle}>Studio Record Counts</Text>
        <View style={styles.row}>
          <Text>Leads</Text>
          <Text>{data.counts.leads}</Text>
        </View>
        <View style={styles.row}>
          <Text>Clients</Text>
          <Text>{data.counts.clients}</Text>
        </View>
        <View style={styles.row}>
          <Text>Projects</Text>
          <Text>{data.counts.projects}</Text>
        </View>
        <View style={styles.row}>
          <Text>Proposals</Text>
          <Text>{data.counts.proposals}</Text>
        </View>
        <View style={styles.row}>
          <Text>Invoices</Text>
          <Text>{data.counts.invoices}</Text>
        </View>
        <View style={styles.row}>
          <Text>Purchase Orders</Text>
          <Text>{data.counts.purchaseOrders}</Text>
        </View>

        <Text style={styles.sectionTitle}>Recent Projects Snapshot</Text>
        {data.recentProjects.length === 0 ? (
          <Text style={styles.muted}>No active projects.</Text>
        ) : (
          data.recentProjects.map((p, idx) => (
            <View key={idx} style={styles.row}>
              <Text>{p.name}</Text>
              <Text>
                {p.stage} · {data.currency} {Number(p.budget).toFixed(2)}
              </Text>
            </View>
          ))
        )}
      </Page>
    </Document>
  );
  const blob = await pdf(doc).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crafted-notion-studio-summary-${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
