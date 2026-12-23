/* eslint-disable react-refresh/only-export-components */
import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
import { formatCurrency } from '@/lib/format';
import type { PayrollLineRow, PayrollRunRow } from './schemas';

export interface PayslipPdfPayload {
  companyName: string;
  currency: string;
  run: PayrollRunRow;
  line: PayrollLineRow;
  employeeName: string;
  employeeCode: string;
  department: string;
  designation: string;
}

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 10, fontFamily: 'Helvetica', color: '#111111' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: '#D9232A',
    paddingBottom: 10,
    marginBottom: 16,
  },
  title: { fontSize: 16, fontWeight: 'bold' },
  sub: { fontSize: 9, color: '#555555', marginTop: 2 },
  sectionTitle: { fontSize: 11, fontWeight: 'bold', marginTop: 12, marginBottom: 6, color: '#111111' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E5E7EB',
  },
  netBox: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D9232A',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});

export function PayslipPdfDocument(p: PayslipPdfPayload) {
  const { line, run, currency } = p;
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>{p.companyName} — Payslip</Text>
            <Text style={styles.sub}>
              Period: {run.run_month} ({run.period_start} to {run.period_end})
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text>{p.employeeName}</Text>
            <Text style={styles.sub}>
              {p.employeeCode} · {p.designation} ({p.department})
            </Text>
          </View>
        </View>

        <Text style={styles.sub}>
          Paid Days: {line.paid_days} · LOP Days: {line.lop_days} · Overtime Hours: {line.overtime_hours}
        </Text>

        <Text style={styles.sectionTitle}>Earnings</Text>
        <View style={styles.row}>
          <Text>Basic Pay</Text>
          <Text>{formatCurrency(line.basic_amount, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>HRA</Text>
          <Text>{formatCurrency(line.hra_amount, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>Special &amp; Conveyance Allowances</Text>
          <Text>{formatCurrency(line.allowance_amount, currency)}</Text>
        </View>
        {line.overtime_amount > 0 && (
          <View style={styles.row}>
            <Text>Overtime Pay</Text>
            <Text>{formatCurrency(line.overtime_amount, currency)}</Text>
          </View>
        )}
        {line.lop_deduction > 0 && (
          <View style={styles.row}>
            <Text>Loss of Pay Deduction</Text>
            <Text>-{formatCurrency(line.lop_deduction, currency)}</Text>
          </View>
        )}
        <View style={styles.row}>
          <Text style={{ fontWeight: 'bold' }}>Earned Gross Pay</Text>
          <Text style={{ fontWeight: 'bold' }}>{formatCurrency(line.gross_pay, currency)}</Text>
        </View>

        <Text style={styles.sectionTitle}>Deductions</Text>
        <View style={styles.row}>
          <Text>Provident Fund (Employee)</Text>
          <Text>{formatCurrency(line.pf_employee, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>ESI (Employee)</Text>
          <Text>{formatCurrency(line.esi_employee, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>Professional Tax (PT)</Text>
          <Text>{formatCurrency(line.pt_amount, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>TDS / Income Tax</Text>
          <Text>{formatCurrency(line.tds_amount, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>LWF</Text>
          <Text>{formatCurrency(line.lwf_amount, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text>Salary Advance Recovery</Text>
          <Text>{formatCurrency(line.advance_recovery, currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={{ fontWeight: 'bold' }}>Total Deductions</Text>
          <Text style={{ fontWeight: 'bold' }}>{formatCurrency(line.total_deductions, currency)}</Text>
        </View>

        <View style={styles.netBox}>
          <Text style={{ fontSize: 12, fontWeight: 'bold' }}>Net Pay Transferable</Text>
          <Text style={{ fontSize: 12, fontWeight: 'bold' }}>
            {formatCurrency(line.net_pay, currency)}
          </Text>
        </View>
      </Page>
    </Document>
  );
}

export async function downloadPayslipPdf(payload: PayslipPdfPayload) {
  const blob = await pdf(<PayslipPdfDocument {...payload} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `payslip-${payload.run.run_month}-${payload.employeeCode}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
