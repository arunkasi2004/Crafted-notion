/* eslint-disable react-refresh/only-export-components */
import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatCurrency } from '@/lib/format';
import type { ExecutiveReportExportInput } from './analytics';

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 9.5, fontFamily: 'Helvetica', color: '#111111' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: '#D9232A',
    paddingBottom: 10,
    marginBottom: 14,
  },
  title: { fontSize: 16, fontWeight: 'bold' },
  sub: { fontSize: 9, color: '#555555', marginTop: 2 },
  kpiGrid: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  kpiBox: {
    flex: 1,
    padding: 8,
    backgroundColor: '#F9FAFB',
    borderWidth: 0.75,
    borderColor: '#E5E7EB',
    borderRadius: 4,
  },
  kpiLabel: { fontSize: 7.5, color: '#6B7280', textTransform: 'uppercase' },
  kpiVal: { fontSize: 12, fontWeight: 'bold', marginTop: 3 },
  sectionTitle: {
    fontSize: 10.5,
    fontWeight: 'bold',
    marginTop: 12,
    marginBottom: 5,
    color: '#111111',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    paddingVertical: 4,
    paddingHorizontal: 6,
    fontWeight: 'bold',
    fontSize: 8,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E5E7EB',
  },
  colWide: { flex: 2 },
  col: { flex: 1, textAlign: 'right' },
  footer: {
    marginTop: 18,
    borderTopWidth: 0.5,
    borderTopColor: '#E5E7EB',
    paddingTop: 6,
    fontSize: 8,
    color: '#6B7280',
  },
});

export function ReportsExecutivePdf({ data }: { data: ExecutiveReportExportInput }) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>{data.companyName} — Analytics Report</Text>
            <Text style={styles.sub}>Period: {data.dateRangeLabel}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontWeight: 'bold', color: '#D9232A' }}>CRAFTED NOTION</Text>
            <Text style={styles.sub}>Generated {new Date().toISOString().slice(0, 10)}</Text>
          </View>
        </View>

        <View style={styles.kpiGrid}>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Total Leads</Text>
            <Text style={styles.kpiVal}>{data.kpis.totalLeads}</Text>
          </View>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Win Rate</Text>
            <Text style={styles.kpiVal}>{data.kpis.winRate}%</Text>
          </View>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Avg Sign Days</Text>
            <Text style={styles.kpiVal}>
              {data.kpis.avgDaysToSign != null ? `${data.kpis.avgDaysToSign}d` : '—'}
            </Text>
          </View>
          {data.canSeeMoney && (
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Revenue Collected</Text>
              <Text style={styles.kpiVal}>
                {formatCurrency(data.kpis.totalRevenue, data.currency)}
              </Text>
            </View>
          )}
        </View>

        <Text style={styles.sectionTitle}>1. Pipeline Conversion Funnel</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.colWide}>Stage</Text>
          <Text style={styles.col}>In Stage</Text>
          <Text style={styles.col}>Reached</Text>
          <Text style={styles.col}>Conversion</Text>
          {data.canSeeMoney && <Text style={styles.col}>Value</Text>}
        </View>
        {data.funnel.map((f) => (
          <View key={f.stage} style={styles.tableRow}>
            <Text style={styles.colWide}>{f.stage}</Text>
            <Text style={styles.col}>{f.count}</Text>
            <Text style={styles.col}>{f.cumulativeReached}</Text>
            <Text style={styles.col}>{f.conversionPct}%</Text>
            {data.canSeeMoney && (
              <Text style={styles.col}>{formatCurrency(f.value, data.currency)}</Text>
            )}
          </View>
        ))}

        <Text style={styles.sectionTitle}>2. Conversion by Lead Source</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.colWide}>Source</Text>
          <Text style={styles.col}>Leads</Text>
          <Text style={styles.col}>Won</Text>
          <Text style={styles.col}>Win %</Text>
          {data.canSeeMoney && <Text style={styles.col}>Pipeline Value</Text>}
        </View>
        {data.bySource.map((s) => (
          <View key={s.group} style={styles.tableRow}>
            <Text style={styles.colWide}>{s.group}</Text>
            <Text style={styles.col}>{s.totalLeads}</Text>
            <Text style={styles.col}>{s.wonLeads}</Text>
            <Text style={styles.col}>{s.conversionPercent}%</Text>
            {data.canSeeMoney && (
              <Text style={styles.col}>{formatCurrency(s.pipelineValue, data.currency)}</Text>
            )}
          </View>
        ))}

        <Text style={styles.sectionTitle}>3. Designer Performance</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.colWide}>Designer</Text>
          <Text style={styles.col}>Leads</Text>
          <Text style={styles.col}>Won</Text>
          <Text style={styles.col}>Win %</Text>
        </View>
        {data.byDesigner.map((d) => (
          <View key={d.group} style={styles.tableRow}>
            <Text style={styles.colWide}>{d.group}</Text>
            <Text style={styles.col}>{d.totalLeads}</Text>
            <Text style={styles.col}>{d.wonLeads}</Text>
            <Text style={styles.col}>{d.conversionPercent}%</Text>
          </View>
        ))}

        {data.canSeeMoney && data.financials.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>4. Project Budget Health (Top 10)</Text>
            <View style={styles.tableHeader}>
              <Text style={styles.colWide}>Project</Text>
              <Text style={styles.col}>Stage</Text>
              <Text style={styles.col}>Budget</Text>
              <Text style={styles.col}>Spent</Text>
              <Text style={styles.col}>Used %</Text>
            </View>
            {data.financials.slice(0, 10).map((pf) => (
              <View key={pf.project_id} style={styles.tableRow}>
                <Text style={styles.colWide}>{pf.project_name}</Text>
                <Text style={styles.col}>{pf.project_stage}</Text>
                <Text style={styles.col}>{formatCurrency(pf.budget_total, data.currency)}</Text>
                <Text style={styles.col}>{formatCurrency(pf.spent_total, data.currency)}</Text>
                <Text style={styles.col}>{pf.percent_used}%</Text>
              </View>
            ))}
          </>
        )}

        <Text style={styles.footer}>
          Crafted Notion — Studio CRM Executive Analytics Summary
        </Text>
      </Page>
    </Document>
  );
}

export async function downloadExecutiveReportPdf(data: ExecutiveReportExportInput) {
  const blob = await pdf(<ReportsExecutivePdf data={data} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crafted-notion-executive-report-${new Date().toISOString().slice(0, 10)}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
