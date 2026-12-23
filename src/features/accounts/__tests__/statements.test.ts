import { describe, expect, it } from 'vitest';
import {
  computeBalanceSheetInvariant,
  computeProfitLossSummary,
  computeSlmMonthly,
  computeWdvMonthly,
} from '../statements';

describe('Phase 13 statements, depreciation & close maths', () => {
  it('computes monthly SLM depreciation and caps at salvage value', () => {
    expect(
      computeSlmMonthly({
        purchaseCost: 120000,
        salvageValue: 0,
        usefulLifeYears: 5,
        accumulatedDepreciation: 0,
      })
    ).toBe(2000);

    expect(
      computeSlmMonthly({
        purchaseCost: 120000,
        salvageValue: 10000,
        usefulLifeYears: 5,
        accumulatedDepreciation: 109500,
      })
    ).toBe(500);
  });

  it('computes monthly WDV depreciation from net book value', () => {
    expect(
      computeWdvMonthly({
        purchaseCost: 60000,
        salvageValue: 0,
        wdvRatePct: 20,
        accumulatedDepreciation: 0,
      })
    ).toBe(1000);

    expect(
      computeWdvMonthly({
        purchaseCost: 60000,
        salvageValue: 0,
        wdvRatePct: 20,
        accumulatedDepreciation: 12000,
      })
    ).toBe(800);
  });

  it('verifies Balance Sheet parity Assets == Liabilities + Equity and P&L net profit', () => {
    const pl = computeProfitLossSummary([
      { account_id: '1', code: '4010', name: 'Revenue', account_group: 'Income', amount: 250000 },
      { account_id: '2', code: '5010', name: 'Direct Costs', account_group: 'Expense', amount: 150000 },
      { account_id: '3', code: '5050', name: 'Depreciation', account_group: 'Expense', amount: 5000 },
    ]);
    expect(pl.netProfit).toBe(95000);

    const bs = computeBalanceSheetInvariant([
      { account_id: 'a1', code: '1030', name: 'Bank', account_group: 'Asset', amount: 195000 },
      { account_id: 'a2', code: '2010', name: 'Payables', account_group: 'Liability', amount: 50000 },
      { account_id: 'a3', code: '3010', name: 'Capital', account_group: 'Equity', amount: 50000 },
      { account_id: null, code: '3999', name: 'Current Profit', account_group: 'Equity', amount: 95000 },
    ]);
    expect(bs.totalAssets).toBe(195000);
    expect(bs.totalLiabAndEquity).toBe(195000);
    expect(bs.isBalanced).toBe(true);
  });
});
