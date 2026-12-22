/* eslint-disable react-refresh/only-export-components */
import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import type { DailyReportRow, SnagRow } from './schemas';

export interface SiteReportPdfPayload {
  companyName: string;
  projectName: string;
  generatedAt: string;
  snags: SnagRow[];
  reports: DailyReportRow[];
}

const styles = StyleSheet.create({
  page: { padding: 32, fontSize: 9.5, fontFamily: 'Helvetica', color: '#111111' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: '#D9232A',
    paddingBottom: 10,
    marginBottom: 14,
  },
  brand: { fontSize: 16, fontWeight: 'bold' },
  meta: { fontSize: 8.5, color: '#525252', marginTop: 2 },
  sectionTitle: { fontSize: 11, fontWeight: 'bold', marginTop: 12, marginBottom: 6 },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    padding: 5,
    fontWeight: 'bold',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  row: { flexDirection: 'row', padding: 5, borderBottomWidth: 1, borderBottomColor: '#EEEEEE' },
});

function SiteReportPdfDocument({ data }: { data: SiteReportPdfPayload }) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>{data.companyName}</Text>
            <Text style={styles.meta}>Site Operations &amp; Snag Register</Text>
          </View>
          <View>
            <Text style={{ fontWeight: 'bold', textAlign: 'right' }}>{data.projectName}</Text>
            <Text style={[styles.meta, { textAlign: 'right' }]}>{data.generatedAt}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Snag Register ({data.snags.length})</Text>
        <View style={styles.tableHeader}>
          <Text style={{ flex: 0.7 }}>#</Text>
          <Text style={{ flex: 3.3 }}>Snag</Text>
          <Text style={{ flex: 1.5 }}>Category</Text>
          <Text style={{ flex: 1.2 }}>Priority</Text>
          <Text style={{ flex: 1.3 }}>Status</Text>
        </View>
        {data.snags.map((snag) => (
          <View key={snag.id} style={styles.row}>
            <Text style={{ flex: 0.7 }}>#{snag.snag_number}</Text>
            <Text style={{ flex: 3.3 }}>{snag.title}</Text>
            <Text style={{ flex: 1.5 }}>{snag.category}</Text>
            <Text style={{ flex: 1.2 }}>{snag.priority}</Text>
            <Text style={{ flex: 1.3 }}>{snag.status}</Text>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Recent Daily Reports ({data.reports.length})</Text>
        <View style={styles.tableHeader}>
          <Text style={{ flex: 1.5 }}>Date</Text>
          <Text style={{ flex: 1.2 }}>Status</Text>
          <Text style={{ flex: 1.2 }}>Hours</Text>
          <Text style={{ flex: 4.1 }}>Work Summary</Text>
        </View>
        {data.reports.slice(0, 15).map((r) => (
          <View key={r.id} style={styles.row}>
            <Text style={{ flex: 1.5 }}>{r.report_date}</Text>
            <Text style={{ flex: 1.2 }}>{r.status}</Text>
            <Text style={{ flex: 1.2 }}>{r.attendance_hours}</Text>
            <Text style={{ flex: 4.1 }}>{r.work_summary}</Text>
          </View>
        ))}
      </Page>
    </Document>
  );
}

export async function downloadSiteReportPdf(payload: SiteReportPdfPayload): Promise<void> {
  const blob = await pdf(<SiteReportPdfDocument data={payload} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `site-report-${payload.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
