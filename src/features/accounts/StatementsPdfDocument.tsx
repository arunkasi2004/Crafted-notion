/* eslint-disable react-refresh/only-export-components */
import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatCurrency } from '@/lib/format';
import {
  computeBalanceSheetInvariant,
  computeProfitLossSummary,
  type BalanceSheetRow,
  type CashFlowRow,
  type ProfitLossRow,
} from './statements';

export interface StatementsPdfPayload {
  companyName: string;
  currency: string;
  generatedAt: string;
  profitLoss: ProfitLossRow[];
  balanceSheet: BalanceSheetRow[];
  cashFlow: CashFlowRow[];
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
  sectionTitle: { fontSize: 11, fontWeight: 'bold', marginTop: 12, marginBottom: 5 },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    padding: 5,
    fontWeight: 'bold',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  row: { flexDirection: 'row', padding: 5, borderBottomWidth: 1, borderBottomColor: '#EEEEEE' },
  totalRow: {
    flexDirection: 'row',
    padding: 6,
    fontWeight: 'bold',
    backgroundColor: '#FAFAFA',
    borderTopWidth: 1,
    borderTopColor: '#111111',
  },
});

function StatementsPdfDocument({ data }: { data: StatementsPdfPayload }) {
  const pl = computeProfitLossSummary(data.profitLoss);
  const bs = computeBalanceSheetInvariant(data.balanceSheet);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>{data.companyName}</Text>
            <Text style={styles.meta}>Financial Statements (P&amp;L, Balance Sheet, Cash Flow)</Text>
          </View>
          <View>
            <Text style={styles.meta}>Generated: {data.generatedAt}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>1. Profit &amp; Loss</Text>
        <View style={styles.tableHeader}>
          <Text style={{ flex: 1 }}>Code</Text>
          <Text style={{ flex: 3 }}>Account</Text>
          <Text style={{ flex: 1.5 }}>Group</Text>
          <Text style={{ flex: 1.5, textAlign: 'right' }}>Amount</Text>
        </View>
        {data.profitLoss.map((r) => (
          <View key={r.account_id} style={styles.row}>
            <Text style={{ flex: 1 }}>{r.code}</Text>
            <Text style={{ flex: 3 }}>{r.name}</Text>
            <Text style={{ flex: 1.5 }}>{r.account_group}</Text>
            <Text style={{ flex: 1.5, textAlign: 'right' }}>{formatCurrency(r.amount, data.currency)}</Text>
          </View>
        ))}
        <View style={styles.totalRow}>
          <Text style={{ flex: 5.5 }}>Net Profit / (Loss)</Text>
          <Text style={{ flex: 1.5, textAlign: 'right' }}>{formatCurrency(pl.netProfit, data.currency)}</Text>
        </View>

        <Text style={styles.sectionTitle}>2. Balance Sheet</Text>
        <View style={styles.tableHeader}>
          <Text style={{ flex: 1 }}>Code</Text>
          <Text style={{ flex: 3 }}>Account</Text>
          <Text style={{ flex: 1.5 }}>Group</Text>
          <Text style={{ flex: 1.5, textAlign: 'right' }}>Balance</Text>
        </View>
        {data.balanceSheet.map((r) => (
          <View key={`${r.code}-${r.name}`} style={styles.row}>
            <Text style={{ flex: 1 }}>{r.code}</Text>
            <Text style={{ flex: 3 }}>{r.name}</Text>
            <Text style={{ flex: 1.5 }}>{r.account_group}</Text>
            <Text style={{ flex: 1.5, textAlign: 'right' }}>{formatCurrency(r.amount, data.currency)}</Text>
          </View>
        ))}
        <View style={styles.totalRow}>
          <Text style={{ flex: 3.5 }}>Total Assets: {formatCurrency(bs.totalAssets, data.currency)}</Text>
          <Text style={{ flex: 3.5, textAlign: 'right' }}>
            Total Liab &amp; Equity: {formatCurrency(bs.totalLiabAndEquity, data.currency)}
          </Text>
        </View>

        <Text style={styles.sectionTitle}>3. Cash Flow (Indirect Method)</Text>
        <View style={styles.tableHeader}>
          <Text style={{ flex: 1.5 }}>Section</Text>
          <Text style={{ flex: 4 }}>Line Item</Text>
          <Text style={{ flex: 1.5, textAlign: 'right' }}>Amount</Text>
        </View>
        {data.cashFlow.map((c, idx) => (
          <View key={idx} style={styles.row}>
            <Text style={{ flex: 1.5 }}>{c.section}</Text>
            <Text style={{ flex: 4 }}>{c.label}</Text>
            <Text style={{ flex: 1.5, textAlign: 'right' }}>{formatCurrency(c.amount, data.currency)}</Text>
          </View>
        ))}
      </Page>
    </Document>
  );
}

export async function downloadStatementsPdf(payload: StatementsPdfPayload): Promise<void> {
  const blob = await pdf(<StatementsPdfDocument data={payload} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `financial-statements-${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
