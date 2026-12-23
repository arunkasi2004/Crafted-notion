import { useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  FileDown,
  Landmark,
  Lock,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import type { EmployeeRow } from '@/features/hr/schemas';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency } from '@/lib/format';
import { usePayrollData, usePayrollMutations } from './hooks';
import {
  advanceSchema,
  employeeBankSchema,
  salaryStructureSchema,
  type PayrollLineRow,
} from './schemas';

export function PayrollPanel({
  employees,
  currency,
  companyName,
}: {
  employees: EmployeeRow[];
  currency: string;
  companyName: string;
}) {
  const { profile } = useAuth();
  const { can } = useRbac();
  const { data: settings } = useSettings();
  const payrollEnabled = Boolean(settings?.v22_features?.payroll_module);

  const [selectedRunId, setSelectedRunId] = useState('');
  const {
    canSeeSalaries,
    canSeeBank,
    structuresQuery,
    bankQuery,
    statutoryQuery,
    advancesQuery,
    runsQuery,
    linesQuery,
  } = usePayrollData(selectedRunId || undefined);

  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data]);
  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;

  // Keep lines synced with activeRun when selectedRunId was empty
  const { linesQuery: activeLinesQuery } = usePayrollData(activeRun?.id);
  const lines = useMemo(
    () => activeLinesQuery.data ?? linesQuery.data ?? [],
    [activeLinesQuery.data, linesQuery.data]
  );

  const structures = useMemo(() => structuresQuery.data ?? [], [structuresQuery.data]);
  const bankAccounts = useMemo(() => bankQuery.data ?? [], [bankQuery.data]);
  const statutoryList = useMemo(() => statutoryQuery.data ?? [], [statutoryQuery.data]);
  const advances = useMemo(() => advancesQuery.data ?? [], [advancesQuery.data]);
  const latestStat = statutoryList[0] ?? null;

  const {
    saveSalaryStructure,
    saveEmployeeBank,
    upsertStatutorySettings,
    createAdvance,
    disburseAdvance,
    createAndCalculateRun,
    recalcRun,
    transitionRun,
    postPayrollVoucher,
  } = usePayrollMutations();

  // Month selector
  const [newMonth, setNewMonth] = useState(new Date().toISOString().slice(0, 7));

  // Salary structure form
  const [ssEmpId, setSsEmpId] = useState('');
  const [ssEff, setSsEff] = useState(new Date().toISOString().slice(0, 10));
  const [ssBasic, setSsBasic] = useState('');
  const [ssHra, setSsHra] = useState('');
  const [ssSpec, setSsSpec] = useState('');
  const [ssConv, setSsConv] = useState('0');
  const [ssOtRate, setSsOtRate] = useState('0');

  // Bank form
  const [bkEmpId, setBkEmpId] = useState('');
  const [bkHolder, setBkHolder] = useState('');
  const [bkName, setBkName] = useState('');
  const [bkAcct, setBkAcct] = useState('');
  const [bkIfsc, setBkIfsc] = useState('');
  const [bkPan4, setBkPan4] = useState('');

  // Statutory form state (initialized from latest or blank 0)
  const [stEff, setStEff] = useState(latestStat?.effective_from ?? '2026-04-01');
  const [stConfirmed, setStConfirmed] = useState(Boolean(latestStat?.confirmed_by_accountant));
  const [stPfOn, setStPfOn] = useState(Boolean(latestStat?.pf_enabled));
  const [stPfEmp, setStPfEmp] = useState(String(latestStat?.pf_employee_pct ?? 0));
  const [stPfEr, setStPfEr] = useState(String(latestStat?.pf_employer_pct ?? 0));
  const [stPfCap, setStPfCap] = useState(String(latestStat?.pf_wage_cap ?? 0));
  const [stEsiOn, setStEsiOn] = useState(Boolean(latestStat?.esi_enabled));
  const [stEsiEmp, setStEsiEmp] = useState(String(latestStat?.esi_employee_pct ?? 0));
  const [stEsiEr, setStEsiEr] = useState(String(latestStat?.esi_employer_pct ?? 0));
  const [stEsiLimit, setStEsiLimit] = useState(String(latestStat?.esi_wage_limit ?? 0));
  const [stPtOn, setStPtOn] = useState(Boolean(latestStat?.pt_enabled));
  const [stPtAmt, setStPtAmt] = useState(String(latestStat?.pt_flat_amount ?? 0));
  const [stTdsOn, setStTdsOn] = useState(Boolean(latestStat?.tds_enabled));
  const [stTdsPct, setStTdsPct] = useState(String(latestStat?.tds_default_pct ?? 0));
  const [stLwfOn, setStLwfOn] = useState(Boolean(latestStat?.lwf_enabled));
  const [stLwfAmt, setStLwfAmt] = useState(String(latestStat?.lwf_amount ?? 0));

  // Advance form
  const [advEmpId, setAdvEmpId] = useState('');
  const [advAmount, setAdvAmount] = useState('');
  const [advRecovery, setAdvRecovery] = useState('');
  const [advReason, setAdvReason] = useState('');

  const canEditPayroll = can('hr_payroll', 'edit');
  const canApprovePayroll = can('hr_payroll', 'approve');

  if (!payrollEnabled) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-primary" />
            <span>Payroll Switched Off Until Confirmed</span>
          </CardTitle>
          <CardDescription>
            Per Section 26.8, Payroll stays switched off in Settings until your studio accountant validates statutory rates and sample calculations.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Effective-dated statutory rules, monthly payroll runs, bank sheets, and payslips are ready once enabled.
          </p>
          {profile?.role === 'owner' && (
            <Link to="/settings">
              <Button size="sm">Enable in Settings</Button>
            </Link>
          )}
        </CardContent>
      </Card>
    );
  }

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = salaryStructureSchema.safeParse({
      employee_id: ssEmpId,
      effective_from: ssEff,
      basic_pay: ssBasic || 0,
      hra: ssHra || 0,
      special_allowance: ssSpec || 0,
      conveyance: ssConv || 0,
      overtime_hourly_rate: ssOtRate || 0,
      working_days_per_month: 26,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid salary structure');
      return;
    }
    await saveSalaryStructure.mutateAsync(parsed.data);
    setSsBasic('');
    setSsHra('');
    setSsSpec('');
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = employeeBankSchema.safeParse({
      employee_id: bkEmpId,
      account_holder_name: bkHolder,
      bank_name: bkName,
      account_number: bkAcct,
      ifsc_code: bkIfsc,
      pan_last4: bkPan4,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid bank details');
      return;
    }
    await saveEmployeeBank.mutateAsync(parsed.data);
    setBkAcct('');
    setBkIfsc('');
    setBkPan4('');
  };

  const handleSaveStatutory = async (e: React.FormEvent) => {
    e.preventDefault();
    await upsertStatutorySettings.mutateAsync({
      effective_from: stEff,
      confirmed_by_accountant: stConfirmed,
      pf_enabled: stPfOn,
      pf_employee_pct: Number(stPfEmp) || 0,
      pf_employer_pct: Number(stPfEr) || 0,
      pf_wage_cap: Number(stPfCap) || 0,
      esi_enabled: stEsiOn,
      esi_employee_pct: Number(stEsiEmp) || 0,
      esi_employer_pct: Number(stEsiEr) || 0,
      esi_wage_limit: Number(stEsiLimit) || 0,
      pt_enabled: stPtOn,
      pt_flat_amount: Number(stPtAmt) || 0,
      tds_enabled: stTdsOn,
      tds_default_pct: Number(stTdsPct) || 0,
      lwf_enabled: stLwfOn,
      lwf_amount: Number(stLwfAmt) || 0,
    });
  };

  const handleCreateAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = advanceSchema.safeParse({
      employee_id: advEmpId,
      advance_date: new Date().toISOString().slice(0, 10),
      amount: advAmount,
      monthly_recovery: advRecovery || 0,
      reason: advReason,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid advance details');
      return;
    }
    await createAdvance.mutateAsync(parsed.data);
    setAdvAmount('');
    setAdvRecovery('');
    setAdvReason('');
  };

  const handleExportBankSheet = () => {
    if (!activeRun || lines.length === 0) return;
    downloadCsvFile(
      `crafted-notion-salary-bank-sheet-${activeRun.run_month}`,
      ['Employee Code', 'Employee Name', 'Account Holder', 'Bank', 'Account #', 'IFSC', 'Net Pay'],
      lines.map((l) => {
        const emp = employees.find((e) => e.id === l.employee_id);
        const bk = bankAccounts.find((b) => b.employee_id === l.employee_id);
        return [
          emp?.employee_code ?? '',
          emp?.full_name ?? '',
          bk?.account_holder_name ?? emp?.full_name ?? '',
          bk?.bank_name ?? 'Missing Bank Info',
          bk?.account_number ?? '',
          bk?.ifsc_code ?? '',
          l.net_pay.toFixed(2),
        ];
      })
    );
    toast.success('Bank salary transfer sheet exported');
  };

  const handleDownloadPayslip = async (line: PayrollLineRow) => {
    if (!activeRun) return;
    const emp = employees.find((e) => e.id === line.employee_id);
    const { downloadPayslipPdf } = await import('./PayslipPdfDocument');
    await downloadPayslipPdf({
      companyName,
      currency,
      run: activeRun,
      line,
      employeeName: emp?.full_name ?? 'Team Member',
      employeeCode: emp?.employee_code ?? 'EMP',
      department: emp?.department ?? 'Studio',
      designation: emp?.designation ?? 'Member',
    });
    toast.success('Payslip PDF downloaded');
  };

  return (
    <div className="space-y-6">
      {/* 1. Monthly Payroll Run Workbench */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Monthly Payroll Runs</CardTitle>
            <CardDescription>
              Draft &rarr; Reviewed &rarr; Approved &rarr; Locked. Posting clears accrued time-entry labour so cost is never counted twice.
            </CardDescription>
          </div>
          {canEditPayroll && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="month"
                className="w-40"
                value={newMonth}
                onChange={(e) => setNewMonth(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                disabled={createAndCalculateRun.isPending}
                onClick={async () => {
                  const created = await createAndCalculateRun.mutateAsync({ run_month: newMonth });
                  setSelectedRunId(created.id);
                }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Prepare Month
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {runs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                className="w-56"
                aria-label="Select payroll run"
                value={activeRun?.id ?? ''}
                onChange={(e) => setSelectedRunId(e.target.value)}
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.run_month} ({r.status}) — {formatCurrency(r.total_net, currency)}
                  </option>
                ))}
              </Select>
              {activeRun && (
                <Badge
                  variant={
                    activeRun.status === 'Locked' || activeRun.status === 'Approved'
                      ? 'success'
                      : activeRun.status === 'Reviewed'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {activeRun.status}
                </Badge>
              )}
              {activeRun?.status === 'Draft' && canEditPayroll && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => recalcRun.mutate(activeRun.id)}
                  >
                    <Calculator className="mr-1.5 h-3.5 w-3.5" /> Recalculate
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => transitionRun.mutate({ runId: activeRun.id, status: 'Reviewed' })}
                  >
                    Mark Reviewed
                  </Button>
                </>
              )}
              {activeRun?.status === 'Reviewed' && canApprovePayroll && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => transitionRun.mutate({ runId: activeRun.id, status: 'Approved' })}
                >
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Approve Run
                </Button>
              )}
              {(activeRun?.status === 'Approved' || activeRun?.status === 'Locked') && (
                <>
                  {!activeRun.voucher_id && canApprovePayroll && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        postPayrollVoucher.mutate({ runId: activeRun.id, eventType: 'payroll_run' })
                      }
                    >
                      <Landmark className="mr-1.5 h-3.5 w-3.5" /> Post Salary Journal
                    </Button>
                  )}
                  {canSeeBank && (
                    <Button type="button" size="sm" variant="outline" onClick={handleExportBankSheet}>
                      <Download className="mr-1.5 h-3.5 w-3.5" /> Bank Sheet CSV
                    </Button>
                  )}
                  {activeRun.voucher_id && !activeRun.payment_voucher_id && canApprovePayroll && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        postPayrollVoucher.mutate({
                          runId: activeRun.id,
                          eventType: 'payroll_payment',
                        })
                      }
                    >
                      Mark Salaries Paid
                    </Button>
                  )}
                  {activeRun.status === 'Approved' && canApprovePayroll && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => transitionRun.mutate({ runId: activeRun.id, status: 'Locked' })}
                    >
                      <Lock className="mr-1.5 h-3.5 w-3.5" /> Lock Month
                    </Button>
                  )}
                </>
              )}
            </div>
          )}

          {activeRun && (
            <div className="grid gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg border border-border p-3">
                <p className="text-muted-foreground">Gross Pay</p>
                <p className="text-base font-bold tabular-nums">{formatCurrency(activeRun.total_gross, currency)}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-muted-foreground">Deductions + Advances</p>
                <p className="text-base font-bold tabular-nums">{formatCurrency(activeRun.total_deductions, currency)}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-muted-foreground">Net Transferable</p>
                <p className="text-base font-bold tabular-nums">{formatCurrency(activeRun.total_net, currency)}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-muted-foreground">Project Labour Cleared</p>
                <p className="text-base font-bold tabular-nums">{formatCurrency(activeRun.total_labour_absorbed, currency)}</p>
              </div>
            </div>
          )}

          {/* Payslip Lines Table */}
          {lines.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                    <th className="p-2.5">Employee</th>
                    <th className="p-2.5 text-right">Paid / LOP</th>
                    <th className="p-2.5 text-right">Gross</th>
                    <th className="p-2.5 text-right">Statutory + Adv</th>
                    <th className="p-2.5 text-right">Labour Cleared</th>
                    <th className="p-2.5 text-right">Net Pay</th>
                    <th className="p-2.5 text-right">Payslip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lines.map((l) => {
                    const emp = employees.find((e) => e.id === l.employee_id);
                    return (
                      <tr key={l.id}>
                        <td className="p-2.5 font-medium">{emp?.full_name ?? 'Employee'}</td>
                        <td className="p-2.5 text-right">
                          {l.paid_days}d / {l.lop_days}d
                        </td>
                        <td className="p-2.5 text-right">{formatCurrency(l.gross_pay, currency)}</td>
                        <td className="p-2.5 text-right">{formatCurrency(l.total_deductions, currency)}</td>
                        <td className="p-2.5 text-right">{formatCurrency(l.project_labour_absorbed, currency)}</td>
                        <td className="p-2.5 text-right font-semibold">{formatCurrency(l.net_pay, currency)}</td>
                        <td className="p-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleDownloadPayslip(l)}
                          >
                            <FileDown className="mr-1 h-3.5 w-3.5" /> PDF
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Salary Structures & Protected Bank Details */}
      {(canSeeSalaries || canSeeBank) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {canSeeSalaries && (
            <Card>
              <CardHeader>
                <CardTitle>Salary Structures ({structures.length})</CardTitle>
                <CardDescription>Protected monthly salary components and working days.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canEditPayroll && (
                  <form onSubmit={(e) => void handleSaveStructure(e)} className="space-y-2.5 rounded-lg border border-border p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Select value={ssEmpId} onChange={(e) => setSsEmpId(e.target.value)}>
                        <option value="">Select employee...</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.full_name} ({emp.employee_code})
                          </option>
                        ))}
                      </Select>
                      <Input type="date" value={ssEff} onChange={(e) => setSsEff(e.target.value)} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input type="number" min="0" placeholder="Basic *" value={ssBasic} onChange={(e) => setSsBasic(e.target.value)} />
                      <Input type="number" min="0" placeholder="HRA" value={ssHra} onChange={(e) => setSsHra(e.target.value)} />
                      <Input type="number" min="0" placeholder="Special Allow." value={ssSpec} onChange={(e) => setSsSpec(e.target.value)} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input type="number" min="0" placeholder="Conveyance" value={ssConv} onChange={(e) => setSsConv(e.target.value)} />
                      <Input type="number" min="0" placeholder="OT / hr" value={ssOtRate} onChange={(e) => setSsOtRate(e.target.value)} />
                      <Button type="submit" size="sm" disabled={saveSalaryStructure.isPending}>
                        Save Structure
                      </Button>
                    </div>
                  </form>
                )}
                <div className="space-y-1.5 text-xs">
                  {structures.slice(0, 6).map((s) => {
                    const emp = employees.find((e) => e.id === s.employee_id);
                    const gross = s.basic_pay + s.hra + s.special_allowance + s.conveyance;
                    return (
                      <div key={s.id} className="flex justify-between rounded border border-border px-3 py-2 tabular-nums">
                        <span className="font-medium">{emp?.full_name ?? 'Staff'} ({s.effective_from})</span>
                        <span>{formatCurrency(gross, currency)} / mo</span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {canSeeBank && (
            <Card>
              <CardHeader>
                <CardTitle>Protected Bank Details ({bankAccounts.length})</CardTitle>
                <CardDescription>Restricted to Owner, HR &amp; Accountant only.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canEditPayroll && (
                  <form onSubmit={(e) => void handleSaveBank(e)} className="space-y-2.5 rounded-lg border border-border p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Select value={bkEmpId} onChange={(e) => setBkEmpId(e.target.value)}>
                        <option value="">Select employee...</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.full_name}
                          </option>
                        ))}
                      </Select>
                      <Input placeholder="Account holder name *" value={bkHolder} onChange={(e) => setBkHolder(e.target.value)} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input placeholder="Bank name *" value={bkName} onChange={(e) => setBkName(e.target.value)} />
                      <Input placeholder="Account number *" value={bkAcct} onChange={(e) => setBkAcct(e.target.value)} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input placeholder="IFSC *" value={bkIfsc} onChange={(e) => setBkIfsc(e.target.value)} />
                      <Input placeholder="PAN last 4" maxLength={4} value={bkPan4} onChange={(e) => setBkPan4(e.target.value)} />
                      <Button type="submit" size="sm" disabled={saveEmployeeBank.isPending}>
                        Save Bank
                      </Button>
                    </div>
                  </form>
                )}
                <div className="space-y-1.5 text-xs">
                  {bankAccounts.map((b) => {
                    const emp = employees.find((e) => e.id === b.employee_id);
                    return (
                      <div key={b.id} className="flex justify-between rounded border border-border px-3 py-2">
                        <span className="font-medium">{emp?.full_name ?? b.account_holder_name}</span>
                        <span className="text-muted-foreground">
                          {b.bank_name} · ****{b.account_number.slice(-4)} ({b.ifsc_code})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* 3. Effective-Dated Statutory Settings & Salary Advances */}
      <div className="grid gap-6 lg:grid-cols-2">
        {canEditPayroll && (
          <Card>
            <CardHeader>
              <CardTitle>Effective-Dated Statutory Rules</CardTitle>
              <CardDescription>
                No rates are fixed in code. Accountant must confirm switches and rates against current law before live payroll.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSaveStatutory(e)} className="space-y-3 text-xs">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="st-eff">Effective from</Label>
                    <Input id="st-eff" type="date" value={stEff} onChange={(e) => setStEff(e.target.value)} />
                  </div>
                  <label className="flex items-end gap-2 pb-2 font-medium">
                    <input
                      type="checkbox"
                      checked={stConfirmed}
                      onChange={(e) => setStConfirmed(e.target.checked)}
                    />
                    Confirmed by Studio Accountant
                  </label>
                </div>

                <div className="grid gap-2 sm:grid-cols-4 items-center rounded border border-border p-2">
                  <label className="flex items-center gap-1.5 font-medium">
                    <input type="checkbox" checked={stPfOn} onChange={(e) => setStPfOn(e.target.checked)} /> PF
                  </label>
                  <Input placeholder="Emp %" value={stPfEmp} onChange={(e) => setStPfEmp(e.target.value)} />
                  <Input placeholder="Er %" value={stPfEr} onChange={(e) => setStPfEr(e.target.value)} />
                  <Input placeholder="Wage Cap" value={stPfCap} onChange={(e) => setStPfCap(e.target.value)} />
                </div>

                <div className="grid gap-2 sm:grid-cols-4 items-center rounded border border-border p-2">
                  <label className="flex items-center gap-1.5 font-medium">
                    <input type="checkbox" checked={stEsiOn} onChange={(e) => setStEsiOn(e.target.checked)} /> ESI
                  </label>
                  <Input placeholder="Emp %" value={stEsiEmp} onChange={(e) => setStEsiEmp(e.target.value)} />
                  <Input placeholder="Er %" value={stEsiEr} onChange={(e) => setStEsiEr(e.target.value)} />
                  <Input placeholder="Limit" value={stEsiLimit} onChange={(e) => setStEsiLimit(e.target.value)} />
                </div>

                <div className="grid gap-2 sm:grid-cols-3 items-center">
                  <div className="flex items-center gap-1.5 rounded border border-border p-2">
                    <input type="checkbox" checked={stPtOn} onChange={(e) => setStPtOn(e.target.checked)} />
                    <span>PT</span>
                    <Input className="ml-auto w-20" value={stPtAmt} onChange={(e) => setStPtAmt(e.target.value)} />
                  </div>
                  <div className="flex items-center gap-1.5 rounded border border-border p-2">
                    <input type="checkbox" checked={stTdsOn} onChange={(e) => setStTdsOn(e.target.checked)} />
                    <span>TDS %</span>
                    <Input className="ml-auto w-20" value={stTdsPct} onChange={(e) => setStTdsPct(e.target.value)} />
                  </div>
                  <div className="flex items-center gap-1.5 rounded border border-border p-2">
                    <input type="checkbox" checked={stLwfOn} onChange={(e) => setStLwfOn(e.target.checked)} />
                    <span>LWF</span>
                    <Input className="ml-auto w-20" value={stLwfAmt} onChange={(e) => setStLwfAmt(e.target.value)} />
                  </div>
                </div>

                <Button type="submit" size="sm" disabled={upsertStatutorySettings.isPending}>
                  Save Effective Statutory Rules
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Staff Salary Advances ({advances.length})</CardTitle>
            <CardDescription>Approved advances post to 1150 and auto-recover in monthly payroll.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {canEditPayroll && (
              <form onSubmit={(e) => void handleCreateAdvance(e)} className="grid gap-2 sm:grid-cols-4">
                <Select value={advEmpId} onChange={(e) => setAdvEmpId(e.target.value)}>
                  <option value="">Employee...</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name}
                    </option>
                  ))}
                </Select>
                <Input type="number" min="1" placeholder="Amount" value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} />
                <Input type="number" min="0" placeholder="Monthly rec." value={advRecovery} onChange={(e) => setAdvRecovery(e.target.value)} />
                <Button type="submit" size="sm">
                  Request Advance
                </Button>
              </form>
            )}
            <div className="space-y-2 text-xs">
              {advances.map((a) => {
                const emp = employees.find((e) => e.id === a.employee_id);
                return (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2.5">
                    <div>
                      <span className="font-semibold">{emp?.full_name ?? 'Staff'}</span>
                      <span className="ml-2 text-muted-foreground tabular-nums">
                        {formatCurrency(a.amount, currency)} · Recovered {formatCurrency(a.recovered_amount, currency)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={a.status === 'Closed' ? 'success' : 'outline'}>{a.status}</Badge>
                      {a.status === 'Pending' && canApprovePayroll && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => disburseAdvance.mutate(a.id)}
                        >
                          Disburse &amp; Post
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
