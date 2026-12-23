import { lazy, Suspense, useMemo, useState } from 'react';
import {
  Award,
  Briefcase,
  CalendarDays,
  Check,
  Clock,
  Download,
  FileText,
  Landmark,
  Plus,
  Receipt,
  Settings as SettingsIcon,
  ShieldAlert,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency } from '@/lib/format';
import { getCachedSignedUrl } from '@/lib/signedUrlCache';
import { useHrData, useHrMutations } from './hooks';
import {
  CLAIM_CATEGORIES,
  DOC_KINDS,
  EMPLOYMENT_STATUSES,
  aadhaarLast4Schema,
  computeInclusiveLeaveDays,
  employeeCreateSchema,
  expenseClaimSchema,
  leaveRequestSchema,
  nextClaimNumber,
  type ClaimCategory,
  type EmployeeDocKind,
  type EmploymentStatus,
} from './schemas';

const PayrollPanel = lazy(() =>
  import('@/features/payroll/PayrollPanel').then((m) => ({ default: m.PayrollPanel }))
);
const ReviewsAndHiringPanel = lazy(() =>
  import('./ReviewsAndHiringPanel').then((m) => ({ default: m.ReviewsAndHiringPanel }))
);

const HR_TABS = [
  { id: 'people', label: 'People & Checklists', icon: Users },
  { id: 'attendance', label: 'Attendance & Shifts', icon: Clock },
  { id: 'leave', label: 'Leave & Holidays', icon: CalendarDays },
  { id: 'claims', label: 'Expense Claims', icon: Receipt },
  { id: 'payroll', label: 'Payroll', icon: Wallet },
  { id: 'reviews', label: 'Reviews', icon: Award },
  { id: 'hiring', label: 'Hiring', icon: Briefcase },
] as const;

type HrTab = (typeof HR_TABS)[number]['id'];

export function HrPage() {
  const { user, profile } = useAuth();
  const { can } = useRbac();
  const { data: settings, isLoading: settingsLoading } = useSettings();
  const { data: projects = [] } = useProjects('');
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const hrEnabled = Boolean(
    settings?.v22_features?.hr_module || settings?.v22_features?.payroll_module
  );

  const {
    shiftsQuery,
    employeesQuery,
    documentsQuery,
    attendanceRegisterQuery,
    holidaysQuery,
    leaveTypesQuery,
    leaveBalancesQuery,
    leaveRequestsQuery,
    claimsQuery,
  } = useHrData();
  const {
    createEmployee,
    updateEmployee,
    addEmployeeDocument,
    addHoliday,
    applyLeave,
    decideLeave,
    submitClaim,
    decideClaim,
    payAndPostClaim,
  } = useHrMutations();

  const [tab, setTab] = useState<HrTab>('people');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');

  // New employee form
  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empDept, setEmpDept] = useState('Design');
  const [empDesig, setEmpDesig] = useState('Designer');
  const [empPhone, setEmpPhone] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empJoined, setEmpJoined] = useState(new Date().toISOString().slice(0, 10));

  // Document form
  const [docKind, setDocKind] = useState<EmployeeDocKind>('ID');
  const [docTitle, setDocTitle] = useState('');
  const [docAadhaar4, setDocAadhaar4] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  // Asset input
  const [assetInput, setAssetInput] = useState('');

  // Leave form
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [leaveStart, setLeaveStart] = useState(new Date().toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState('');

  // Holiday form
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');

  // Expense claim form
  const [claimProjectId, setClaimProjectId] = useState('');
  const [claimDate, setClaimDate] = useState(new Date().toISOString().slice(0, 10));
  const [claimCat, setClaimCat] = useState<ClaimCategory>('Travel');
  const [claimDesc, setClaimDesc] = useState('');
  const [claimAmt, setClaimAmt] = useState('');
  const [claimMethod, setClaimMethod] = useState<'Bank' | 'Cash'>('Bank');
  const [claimFile, setClaimFile] = useState<File | null>(null);

  const shifts = useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data]);
  const employees = useMemo(() => employeesQuery.data ?? [], [employeesQuery.data]);
  const documents = useMemo(() => documentsQuery.data ?? [], [documentsQuery.data]);
  const attendanceRows = useMemo(
    () => attendanceRegisterQuery.data ?? [],
    [attendanceRegisterQuery.data]
  );
  const holidays = useMemo(() => holidaysQuery.data ?? [], [holidaysQuery.data]);
  const leaveTypes = useMemo(() => leaveTypesQuery.data ?? [], [leaveTypesQuery.data]);
  const leaveBalances = useMemo(() => leaveBalancesQuery.data ?? [], [leaveBalancesQuery.data]);
  const leaveRequests = useMemo(() => leaveRequestsQuery.data ?? [], [leaveRequestsQuery.data]);
  const claims = useMemo(() => claimsQuery.data ?? [], [claimsQuery.data]);

  const myEmployee = useMemo(
    () => employees.find((e) => e.user_id === user?.id) ?? employees[0] ?? null,
    [employees, user?.id]
  );
  const activeEmployee =
    employees.find((e) => e.id === selectedEmployeeId) ?? myEmployee ?? employees[0] ?? null;

  const canManagePeople = can('hr_employees', 'edit');
  const canEditHolidays = can('hr_attendance_leave', 'edit');
  const canApproveLeave = can('hr_attendance_leave', 'approve');
  const canApproveClaims = can('hr_claims', 'approve');
  const canPayClaims = can('accounts', 'edit') || profile?.role === 'owner' || profile?.role === 'accountant';

  if (settingsLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!hrEnabled) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            PRD v2.2 · Phase 16
          </p>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">HR &amp; People</h1>
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-primary" />
              <span>HR Module Currently Switched Off</span>
            </CardTitle>
            <CardDescription>
              Per upgrade rules, HR &amp; People features start switched off in Settings until enabled by the Studio Owner.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Employee files, onboarding/exit checklists, shifts, leave balances, and expense claims are ready once activated.
            </p>
            {profile?.role === 'owner' && (
              <Link to="/settings">
                <Button>
                  <SettingsIcon className="mr-1.5 h-4 w-4" /> Enable in Settings
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = employeeCreateSchema.safeParse({
      full_name: empName,
      employee_code: empCode,
      email: empEmail,
      phone: empPhone,
      department: empDept,
      designation: empDesig,
      joined_on: empJoined,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid employee fields');
      return;
    }
    const created = await createEmployee.mutateAsync({
      ...parsed.data,
      shift_id: shifts[0]?.id ?? null,
    });
    setSelectedEmployeeId(created.id);
    setEmpCode('');
    setEmpName('');
    setEmpPhone('');
    setEmpEmail('');
  };

  const handleAddDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmployee || !docTitle.trim()) {
      toast.error('Select an employee and document title');
      return;
    }
    const aadCheck = aadhaarLast4Schema.safeParse(docAadhaar4);
    if (!aadCheck.success) {
      toast.error(aadCheck.error.issues[0]?.message ?? 'Invalid Aadhaar last 4 digits');
      return;
    }
    await addEmployeeDocument.mutateAsync({
      employeeId: activeEmployee.id,
      docKind,
      title: docTitle.trim(),
      aadhaarLast4: docAadhaar4.trim() || undefined,
      file: docFile,
    });
    setDocTitle('');
    setDocAadhaar4('');
    setDocFile(null);
  };

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = myEmployee ?? activeEmployee;
    if (!emp) {
      toast.error('No linked employee record found for your profile');
      return;
    }
    const parsed = leaveRequestSchema.safeParse({
      leave_type_id: leaveTypeId || leaveTypes[0]?.id,
      start_date: leaveStart,
      end_date: leaveEnd,
      reason: leaveReason,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Check leave dates and reason');
      return;
    }
    const days = computeInclusiveLeaveDays(parsed.data.start_date, parsed.data.end_date);
    await applyLeave.mutateAsync({
      employee_id: emp.id,
      leave_type_id: parsed.data.leave_type_id,
      start_date: parsed.data.start_date,
      end_date: parsed.data.end_date,
      days_count: days,
      reason: parsed.data.reason,
    });
    setLeaveReason('');
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holidayDate || !holidayName.trim()) {
      toast.error('Date and holiday name are required');
      return;
    }
    await addHoliday.mutateAsync({ holiday_date: holidayDate, name: holidayName.trim() });
    setHolidayDate('');
    setHolidayName('');
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = myEmployee ?? activeEmployee;
    if (!emp) {
      toast.error('No employee file linked to your account');
      return;
    }
    const parsed = expenseClaimSchema.safeParse({
      project_id: claimProjectId || null,
      claim_date: claimDate,
      category: claimCat,
      description: claimDesc,
      amount: claimAmt,
      payment_method: claimMethod,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Check expense claim fields');
      return;
    }
    await submitClaim.mutateAsync({
      claim_number: nextClaimNumber(),
      employee_id: emp.id,
      project_id: parsed.data.project_id || null,
      claim_date: parsed.data.claim_date,
      category: parsed.data.category,
      description: parsed.data.description,
      amount: parsed.data.amount,
      payment_method: parsed.data.payment_method,
      receiptFile: claimFile,
    });
    setClaimDesc('');
    setClaimAmt('');
    setClaimFile(null);
  };

  const handleExportAttendanceCsv = () => {
    downloadCsvFile(
      `crafted-notion-hr-attendance-${new Date().toISOString().slice(0, 10)}`,
      ['Employee', 'Department', 'Mode', 'Check In', 'Check Out', 'Minutes', 'Late', 'Auto Closed'],
      attendanceRows.map((a) => [
        a.full_name ?? '',
        a.department ?? '',
        a.work_mode,
        a.check_in_at,
        a.check_out_at ?? '',
        a.duration_minutes ?? '',
        a.is_late ? 'Late' : 'On time',
        a.auto_closed ? 'Yes' : 'No',
      ])
    );
    toast.success('Attendance CSV exported');
  };

  const handleOpenStorageFile = async (path: string) => {
    const url = await getCachedSignedUrl(path);
    if (!url) {
      toast.error('Unable to resolve signed file link');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const activeEmpDocs = documents.filter((d) => d.employee_id === activeEmployee?.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">HR &amp; People</h1>
          <p className="text-sm text-muted-foreground">
            Employee files, shift attendance, leave approvals, and reimbursed expense claims.
          </p>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {HR_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors ${
                tab === id
                  ? 'bg-[#D9232A] text-white'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: PEOPLE, ONBOARDING / EXIT CHECKLISTS & DOCUMENTS */}
      {tab === 'people' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Studio Team ({employees.length})</CardTitle>
                <CardDescription>Select a record to view onboarding, assets, and documents.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {employees.map((emp) => (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => setSelectedEmployeeId(emp.id)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      activeEmployee?.id === emp.id
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-secondary/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">{emp.full_name}</span>
                      <Badge variant={emp.employment_status === 'Active' ? 'success' : 'outline'}>
                        {emp.employment_status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {emp.employee_code} · {emp.designation} · {emp.department}
                    </p>
                  </button>
                ))}
              </CardContent>
            </Card>

            {canManagePeople && (
              <Card>
                <CardHeader>
                  <CardTitle>Add Staff Member</CardTitle>
                  <CardDescription>Works for non-login site staff too.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={(e) => void handleCreateEmployee(e)} className="space-y-2.5">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        placeholder="Code (EMP-012)"
                        value={empCode}
                        onChange={(e) => setEmpCode(e.target.value)}
                      />
                      <Input
                        placeholder="Full name *"
                        value={empName}
                        onChange={(e) => setEmpName(e.target.value)}
                      />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        placeholder="Department"
                        value={empDept}
                        onChange={(e) => setEmpDept(e.target.value)}
                      />
                      <Input
                        placeholder="Designation"
                        value={empDesig}
                        onChange={(e) => setEmpDesig(e.target.value)}
                      />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        type="tel"
                        inputMode="tel"
                        placeholder="Phone"
                        value={empPhone}
                        onChange={(e) => setEmpPhone(e.target.value)}
                      />
                      <Input
                        type="date"
                        value={empJoined}
                        onChange={(e) => setEmpJoined(e.target.value)}
                      />
                    </div>
                    <Input
                      type="email"
                      inputMode="email"
                      placeholder="Work email (optional)"
                      value={empEmail}
                      onChange={(e) => setEmpEmail(e.target.value)}
                    />
                    <Button type="submit" size="sm" disabled={createEmployee.isPending} className="w-full">
                      <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Employee
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}
          </div>

          <div className="space-y-6 lg:col-span-2">
            {activeEmployee && (
              <>
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>{activeEmployee.full_name}</CardTitle>
                      <CardDescription>
                        {activeEmployee.employee_code} · Joined {activeEmployee.joined_on} · {activeEmployee.department}
                      </CardDescription>
                    </div>
                    {canManagePeople && (
                      <Select
                        aria-label="Employment status"
                        className="w-40"
                        value={activeEmployee.employment_status}
                        onChange={(e) =>
                          updateEmployee.mutate({
                            id: activeEmployee.id,
                            employment_status: e.target.value as EmploymentStatus,
                          })
                        }
                      >
                        {EMPLOYMENT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </Select>
                    )}
                  </CardHeader>
                  <CardContent className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2 rounded-lg border border-border p-3">
                      <p className="text-sm font-semibold">Onboarding Checklist</p>
                      {(activeEmployee.onboarding_checklist ?? []).map((item, idx) => (
                        <label key={item.item} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            disabled={!canManagePeople}
                            checked={item.done}
                            onChange={(e) => {
                              const next = activeEmployee.onboarding_checklist.map((it, i) =>
                                i === idx ? { ...it, done: e.target.checked } : it
                              );
                              updateEmployee.mutate({
                                id: activeEmployee.id,
                                onboarding_checklist: next,
                              });
                            }}
                          />
                          <span className={item.done ? 'line-through text-muted-foreground' : ''}>
                            {item.item}
                          </span>
                        </label>
                      ))}
                    </div>

                    <div className="space-y-2 rounded-lg border border-border p-3">
                      <p className="text-sm font-semibold">Exit &amp; Handover Checklist</p>
                      {(activeEmployee.exit_checklist ?? []).map((item, idx) => (
                        <label key={item.item} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            disabled={!canManagePeople}
                            checked={item.done}
                            onChange={(e) => {
                              const next = activeEmployee.exit_checklist.map((it, i) =>
                                i === idx ? { ...it, done: e.target.checked } : it
                              );
                              updateEmployee.mutate({
                                id: activeEmployee.id,
                                exit_checklist: next,
                              });
                            }}
                          />
                          <span className={item.done ? 'line-through text-muted-foreground' : ''}>
                            {item.item}
                          </span>
                        </label>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Issued Assets &amp; Employee Documents</CardTitle>
                    <CardDescription>
                      Only the last 4 digits of Aadhaar may be stored; document files save to private studio storage.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {(activeEmployee.issued_assets ?? []).map((a, idx) => (
                        <Badge key={`${a.name}-${idx}`} variant="outline">
                          {a.name}
                        </Badge>
                      ))}
                      {canManagePeople && (
                        <form
                          className="flex gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!assetInput.trim()) return;
                            updateEmployee.mutate({
                              id: activeEmployee.id,
                              issued_assets: [
                                ...(activeEmployee.issued_assets ?? []),
                                { name: assetInput.trim(), issued_on: new Date().toISOString().slice(0, 10) },
                              ],
                            });
                            setAssetInput('');
                          }}
                        >
                          <Input
                            className="h-9 w-48"
                            placeholder="Add issued asset..."
                            value={assetInput}
                            onChange={(e) => setAssetInput(e.target.value)}
                          />
                          <Button type="submit" size="sm" variant="outline">
                            Add Asset
                          </Button>
                        </form>
                      )}
                    </div>

                    {canManagePeople && (
                      <form onSubmit={(e) => void handleAddDoc(e)} className="grid gap-2 sm:grid-cols-4 rounded-lg border border-border p-3">
                        <Select
                          value={docKind}
                          onChange={(e) => setDocKind(e.target.value as EmployeeDocKind)}
                        >
                          {DOC_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </Select>
                        <Input
                          placeholder="Document title"
                          value={docTitle}
                          onChange={(e) => setDocTitle(e.target.value)}
                        />
                        <Input
                          placeholder="Aadhaar last 4 (e.g. 4812)"
                          maxLength={4}
                          inputMode="numeric"
                          value={docAadhaar4}
                          onChange={(e) => setDocAadhaar4(e.target.value)}
                        />
                        <div className="flex gap-1.5">
                          <Input
                            type="file"
                            onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                          />
                          <Button type="submit" size="sm" disabled={addEmployeeDocument.isPending}>
                            Save
                          </Button>
                        </div>
                      </form>
                    )}

                    <div className="space-y-2">
                      {activeEmpDocs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No employee documents stored yet.</p>
                      ) : (
                        activeEmpDocs.map((d) => (
                          <div
                            key={d.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                          >
                            <div>
                              <span className="font-semibold">{d.title}</span>
                              <span className="ml-2 text-muted-foreground">
                                {d.doc_kind}
                                {d.aadhaar_last4 ? ` · Aadhaar ****${d.aadhaar_last4}` : ''}
                              </span>
                            </div>
                            {d.storage_path && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleOpenStorageFile(d.storage_path!)}
                              >
                                <FileText className="mr-1 h-3.5 w-3.5" /> Open
                              </Button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ATTENDANCE & SHIFTS */}
      {tab === 'attendance' && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Attendance &amp; Shift Register ({attendanceRows.length})</CardTitle>
              <CardDescription>
                Reads directly from the top-bar check-in/out attendance log against assigned shifts.
              </CardDescription>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleExportAttendanceCsv}>
              <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {attendanceRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No attendance check-ins logged yet.</p>
            ) : (
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3">Member</th>
                    <th className="py-2 pr-3">Shift</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3">Check In</th>
                    <th className="py-2 pr-3">Duration</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {attendanceRows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 font-medium">{row.full_name ?? 'Member'}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{row.shift_name ?? 'Day Shift'}</td>
                      <td className="py-2 pr-3">{row.work_mode}</td>
                      <td className="py-2 pr-3">{new Date(row.check_in_at).toLocaleString()}</td>
                      <td className="py-2 pr-3">
                        {row.duration_minutes != null ? `${Math.floor(row.duration_minutes / 60)}h ${row.duration_minutes % 60}m` : 'Open'}
                      </td>
                      <td className="py-2">
                        <div className="flex gap-1">
                          <Badge variant={row.is_late ? 'warning' : 'success'}>
                            {row.is_late ? 'Late' : 'On time'}
                          </Badge>
                          {row.auto_closed && <Badge variant="neutral">Auto-closed</Badge>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: LEAVE & HOLIDAYS */}
      {tab === 'leave' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Apply for Leave</CardTitle>
                <CardDescription>
                  Requests go to HR/Manager for approval; nobody can approve their own leave.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {leaveTypes.map((lt) => {
                    const bal = leaveBalances.find(
                      (b) => b.employee_id === (myEmployee?.id ?? activeEmployee?.id) && b.leave_type_id === lt.id
                    );
                    const avail = bal ? bal.available_days : lt.annual_quota;
                    return (
                      <div key={lt.id} className="rounded-lg border border-border p-2.5 text-xs">
                        <p className="font-semibold">{lt.code}</p>
                        <p className="text-muted-foreground">{avail}d left</p>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={(e) => void handleApplyLeave(e)} className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Select
                      aria-label="Leave type"
                      value={leaveTypeId || leaveTypes[0]?.id || ''}
                      onChange={(e) => setLeaveTypeId(e.target.value)}
                    >
                      {leaveTypes.map((lt) => (
                        <option key={lt.id} value={lt.id}>
                          {lt.name} ({lt.code})
                        </option>
                      ))}
                    </Select>
                    <Input type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} />
                    <Input type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} />
                  </div>
                  <Input
                    placeholder="Reason for leave *"
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                  />
                  <Button type="submit" disabled={applyLeave.isPending}>
                    Submit Leave ({computeInclusiveLeaveDays(leaveStart, leaveEnd)} day(s))
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Studio Holidays ({holidays.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {canEditHolidays && (
                  <form onSubmit={(e) => void handleAddHoliday(e)} className="flex flex-wrap gap-2">
                    <Input
                      type="date"
                      className="w-40"
                      value={holidayDate}
                      onChange={(e) => setHolidayDate(e.target.value)}
                    />
                    <Input
                      className="flex-1 min-w-[160px]"
                      placeholder="Holiday name"
                      value={holidayName}
                      onChange={(e) => setHolidayName(e.target.value)}
                    />
                    <Button type="submit" size="sm">
                      Add Holiday
                    </Button>
                  </form>
                )}
                <div className="space-y-1.5">
                  {holidays.map((h) => (
                    <div key={h.id} className="flex justify-between rounded border border-border px-3 py-2 text-xs">
                      <span className="font-medium">{h.name}</span>
                      <span className="text-muted-foreground tabular-nums">{h.holiday_date}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Leave Requests ({leaveRequests.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {leaveRequests.length === 0 ? (
                <p className="text-sm text-muted-foreground">No leave requests yet.</p>
              ) : (
                leaveRequests.map((lr) => {
                  const emp = employees.find((e) => e.id === lr.employee_id);
                  const lt = leaveTypes.find((t) => t.id === lr.leave_type_id);
                  const isOwn = emp?.user_id === user?.id || lr.created_by === user?.id;
                  return (
                    <div key={lr.id} className="rounded-lg border border-border p-3 space-y-2 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">{emp?.full_name ?? 'Member'}</span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {lt?.code ?? 'Leave'} · {lr.days_count}d ({lr.start_date} – {lr.end_date})
                          </span>
                        </div>
                        <Badge
                          variant={
                            lr.status === 'Approved'
                              ? 'success'
                              : lr.status === 'Rejected'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {lr.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{lr.reason}</p>
                      {lr.status === 'Pending' && canApproveLeave && !isOwn && (
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => decideLeave.mutate({ id: lr.id, status: 'Approved' })}
                          >
                            <Check className="mr-1 h-3.5 w-3.5" /> Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => decideLeave.mutate({ id: lr.id, status: 'Rejected' })}
                          >
                            <X className="mr-1 h-3.5 w-3.5" /> Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: EXPENSE CLAIMS */}
      {tab === 'claims' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Submit Expense Claim</CardTitle>
              <CardDescription>
                Attach compressed receipt photo. Approved claims post to Accounts via post_from_event().
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSubmitClaim(e)} className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select
                    aria-label="Claim category"
                    value={claimCat}
                    onChange={(e) => setClaimCat(e.target.value as ClaimCategory)}
                  >
                    {CLAIM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Claim project cost centre"
                    value={claimProjectId}
                    onChange={(e) => setClaimProjectId(e.target.value)}
                  >
                    <option value="">Studio Overhead</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input
                    type="date"
                    value={claimDate}
                    onChange={(e) => setClaimDate(e.target.value)}
                  />
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Amount *"
                    value={claimAmt}
                    onChange={(e) => setClaimAmt(e.target.value)}
                  />
                  <Select
                    aria-label="Reimbursement method"
                    value={claimMethod}
                    onChange={(e) => setClaimMethod(e.target.value as 'Bank' | 'Cash')}
                  >
                    <option value="Bank">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                  </Select>
                </div>
                <Input
                  placeholder="Expense description *"
                  value={claimDesc}
                  onChange={(e) => setClaimDesc(e.target.value)}
                />
                <div className="space-y-1">
                  <Label htmlFor="claim-receipt">Receipt photo (compressed to WebP)</Label>
                  <Input
                    id="claim-receipt"
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setClaimFile(e.target.files?.[0] ?? null)}
                  />
                </div>
                <Button type="submit" disabled={submitClaim.isPending} className="w-full">
                  Submit Expense Claim
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Expense Claims Register ({claims.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {claims.length === 0 ? (
                <p className="text-sm text-muted-foreground">No expense claims submitted yet.</p>
              ) : (
                claims.map((c) => {
                  const emp = employees.find((e) => e.id === c.employee_id);
                  const isOwn =
                    emp?.user_id === user?.id ||
                    c.submitted_by === user?.id ||
                    c.created_by === user?.id;
                  return (
                    <div key={c.id} className="rounded-lg border border-border p-3 space-y-2 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">{c.claim_number}</span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {emp?.full_name ?? 'Staff'} · {c.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold tabular-nums">
                            {formatCurrency(c.amount, currency)}
                          </span>
                          <Badge
                            variant={
                              c.status === 'Paid' || c.status === 'Approved'
                                ? 'success'
                                : c.status === 'Submitted'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {c.status}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">{c.description}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {c.receipt_path && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleOpenStorageFile(c.receipt_path!)}
                          >
                            <FileText className="mr-1 h-3.5 w-3.5" /> Receipt
                          </Button>
                        )}
                        {c.status === 'Submitted' && canApproveClaims && !isOwn && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => decideClaim.mutate({ id: c.id, status: 'Approved' })}
                            >
                              <Check className="mr-1 h-3.5 w-3.5" /> Approve
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => decideClaim.mutate({ id: c.id, status: 'Rejected' })}
                            >
                              <X className="mr-1 h-3.5 w-3.5" /> Reject
                            </Button>
                          </>
                        )}
                        {c.status === 'Approved' && canPayClaims && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={payAndPostClaim.isPending}
                            onClick={() => void payAndPostClaim.mutate(c.id)}
                          >
                            <Landmark className="mr-1 h-3.5 w-3.5" /> Pay &amp; Post Voucher
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 5: PAYROLL (FEATURE-FLAGGED) */}
      {tab === 'payroll' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
          <PayrollPanel
            employees={employees}
            currency={currency}
            companyName={settings?.company_name ?? DEFAULT_SETTINGS.company_name}
          />
        </Suspense>
      )}

      {/* TAB 6 & 7: REVIEWS & HIRING */}
      {(tab === 'reviews' || tab === 'hiring') && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
          <ReviewsAndHiringPanel mode={tab} employees={employees} currency={currency} />
        </Suspense>
      )}
    </div>
  );
}
