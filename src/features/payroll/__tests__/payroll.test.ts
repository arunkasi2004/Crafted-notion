import { describe, expect, it } from 'vitest';
import { advanceSchema, computePayslipNumbers, employeeBankSchema } from '../schemas';

describe('Phase 17 Payroll & Statutory Rules', () => {
  it('matches the hand-worked December payslip sheet with LOP, PF cap, PT, advance recovery, and absorbed project labour', () => {
    const result = computePayslipNumbers({
      basicPay: 26000,
      hra: 13000,
      specialAllowance: 13000,
      conveyance: 0,
      workingDays: 26,
      lopDays: 2,
      advanceRecovery: 2000,
      projectLabourLogged: 5000,
      statutory: {
        pf_enabled: true,
        pf_employee_pct: 12,
        pf_employer_pct: 12,
        pf_wage_cap: 15000,
        esi_enabled: false,
        esi_employee_pct: 0.75,
        esi_employer_pct: 3.25,
        esi_wage_limit: 21000,
        pt_enabled: true,
        pt_flat_amount: 200,
        tds_enabled: false,
        tds_default_pct: 0,
        lwf_enabled: false,
        lwf_amount: 0,
      },
    });

    expect(result.paidDays).toBe(24);
    expect(result.fullGross).toBe(52000);
    expect(result.lopDeduction).toBe(4000);
    expect(result.grossPay).toBe(48000);
    expect(result.pfEmployee).toBe(1800);
    expect(result.pfEmployer).toBe(1800);
    expect(result.ptAmount).toBe(200);
    expect(result.advanceRecovery).toBe(2000);
    expect(result.totalDeductions).toBe(4000);
    expect(result.netPay).toBe(44000);
    expect(result.projectLabourAbsorbed).toBe(5000);
    expect(result.unallocatedOverheadSalary).toBe(44800);
  });

  it('produces zero statutory deductions when toggles are off by default', () => {
    const result = computePayslipNumbers({
      basicPay: 30000,
      hra: 10000,
      specialAllowance: 0,
      conveyance: 0,
      workingDays: 26,
      lopDays: 0,
      statutory: {
        pf_enabled: false,
        pf_employee_pct: 0,
        pf_employer_pct: 0,
        pf_wage_cap: 0,
        esi_enabled: false,
        esi_employee_pct: 0,
        esi_employer_pct: 0,
        esi_wage_limit: 0,
        pt_enabled: false,
        pt_flat_amount: 0,
        tds_enabled: false,
        tds_default_pct: 0,
        lwf_enabled: false,
        lwf_amount: 0,
      },
    });

    expect(result.pfEmployee).toBe(0);
    expect(result.esiEmployee).toBe(0);
    expect(result.ptAmount).toBe(0);
    expect(result.tdsAmount).toBe(0);
    expect(result.lwfAmount).toBe(0);
    expect(result.netPay).toBe(40000);
  });

  it('rejects full 10-character PAN and only accepts last 4 alphanumeric characters on employee bank details', () => {
    const empId = '11111111-1111-4111-8111-111111111111';

    const invalid = employeeBankSchema.safeParse({
      employee_id: empId,
      account_holder_name: 'Ananya Rao',
      bank_name: 'HDFC Bank',
      account_number: '123456789012',
      ifsc_code: 'HDFC0001234',
      pan_last4: 'ABCDE1234F',
    });
    expect(invalid.success).toBe(false);

    const valid = employeeBankSchema.safeParse({
      employee_id: empId,
      account_holder_name: 'Ananya Rao',
      bank_name: 'HDFC Bank',
      account_number: '123456789012',
      ifsc_code: 'HDFC0001234',
      pan_last4: '234f',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.pan_last4).toBe('234F');
    }
  });

  it('validates positive salary advances and non-negative monthly recovery', () => {
    const empId = '11111111-1111-4111-8111-111111111111';

    expect(
      advanceSchema.safeParse({
        employee_id: empId,
        advance_date: '2026-12-01',
        amount: 0,
        monthly_recovery: 2000,
      }).success
    ).toBe(false);

    expect(
      advanceSchema.safeParse({
        employee_id: empId,
        advance_date: '2026-12-01',
        amount: 10000,
        monthly_recovery: 2000,
        reason: 'Medical emergency',
      }).success
    ).toBe(true);
  });
});
