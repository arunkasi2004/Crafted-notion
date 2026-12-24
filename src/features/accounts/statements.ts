import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContext';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';

export interface FixedAssetRow {
  id: string;
  asset_code: string;
  name: string;
  category: 'IT & Hardware' | 'Studio Furniture' | 'Site Tools & Laser' | 'Vehicle' | 'Other';
  purchase_date: string;
  purchase_cost: number;
  salvage_value: number;
  useful_life_years: number;
  depreciation_method: 'SLM' | 'WDV';
  wdv_rate_pct: number;
  accumulated_depreciation: number;
  status: 'Active' | 'Disposed';
}

export interface PeriodAdjustmentRow {
  id: string;
  period_id: string;
  kind: 'Accrual' | 'Prepayment' | 'UnbilledRevenue' | 'AdvanceOffset';
  project_id: string | null;
  description: string;
  amount: number;
  status: 'Proposed' | 'Posted' | 'Reversed';
  voucher_id: string | null;
  reversal_voucher_id: string | null;
}

export interface ClosingRunRow {
  id: string;
  period_id: string | null;
  fin_year_id: string;
  run_type: 'MonthEnd' | 'YearEnd' | 'Reopen';
  net_profit: number;
  reason: string | null;
  created_at: string;
}

export interface StockValuationRow {
  project_id: string;
  item_name: string;
  unit: string;
  on_hand_qty: number;
  weighted_unit_cost: number;
  stock_value: number;
  last_movement_date: string;
  is_slow_moving: boolean;
}

export interface ProfitLossRow {
  account_id: string;
  code: string;
  name: string;
  account_group: 'Income' | 'Expense';
  amount: number;
}

export interface BalanceSheetRow {
  account_id: string | null;
  code: string;
  name: string;
  account_group: 'Asset' | 'Liability' | 'Equity';
  amount: number;
}

export interface CashFlowRow {
  section: 'Operating' | 'Investing' | 'Financing';
  label: string;
  amount: number;
}

export interface FinYearRow {
  id: string;
  label: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  closed_at: string | null;
}

/** Calculate monthly Straight-Line Depreciation capped at depreciable value. */
export function computeSlmMonthly(params: {
  purchaseCost: number;
  salvageValue: number;
  usefulLifeYears: number;
  accumulatedDepreciation: number;
}): number {
  const remaining = Math.max(0, params.purchaseCost - params.salvageValue - params.accumulatedDepreciation);
  if (remaining <= 0 || params.usefulLifeYears <= 0) return 0;
  const monthly = Number(
    ((params.purchaseCost - params.salvageValue) / (params.usefulLifeYears * 12)).toFixed(2)
  );
  return Math.min(monthly, Number(remaining.toFixed(2)));
}

/** Calculate monthly Written-Down Value (WDV) Depreciation capped at depreciable value. */
export function computeWdvMonthly(params: {
  purchaseCost: number;
  salvageValue: number;
  wdvRatePct: number;
  accumulatedDepreciation: number;
}): number {
  const remaining = Math.max(0, params.purchaseCost - params.salvageValue - params.accumulatedDepreciation);
  if (remaining <= 0 || params.wdvRatePct <= 0) return 0;
  const wdvBase = Math.max(0, params.purchaseCost - params.accumulatedDepreciation);
  const monthly = Number(((wdvBase * (params.wdvRatePct / 100)) / 12).toFixed(2));
  return Math.min(monthly, Number(remaining.toFixed(2)));
}

/** Check Balance Sheet identity: Total Assets == Total Liabilities + Equity. */
export function computeBalanceSheetInvariant(rows: BalanceSheetRow[]) {
  const totalAssets = Number(
    rows
      .filter((r) => r.account_group === 'Asset')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
      .toFixed(2)
  );
  const totalLiabilities = Number(
    rows
      .filter((r) => r.account_group === 'Liability')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
      .toFixed(2)
  );
  const totalEquity = Number(
    rows
      .filter((r) => r.account_group === 'Equity')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
      .toFixed(2)
  );
  const totalLiabAndEquity = Number((totalLiabilities + totalEquity).toFixed(2));
  return {
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabAndEquity) < 0.005,
  };
}

/** Compute Income, Expense, and Net Profit from Profit & Loss rows. */
export function computeProfitLossSummary(rows: ProfitLossRow[]) {
  const totalIncome = Number(
    rows
      .filter((r) => r.account_group === 'Income')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
      .toFixed(2)
  );
  const totalExpense = Number(
    rows
      .filter((r) => r.account_group === 'Expense')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
      .toFixed(2)
  );
  return {
    totalIncome,
    totalExpense,
    netProfit: Number((totalIncome - totalExpense).toFixed(2)),
  };
}

export function usePhase13StatementsData() {
  const { profile } = useAuth();
  const { can } = useRbac();
  const isAdmin =
    profile?.role === 'owner' ||
    profile?.role === 'manager' ||
    profile?.role === 'accountant' ||
    can('accounts', 'view');

  const finYearsQuery = useQuery({
    queryKey: ['fin_years'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fin_years')
        .select('*')
        .is('archived_at', null)
        .order('start_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as FinYearRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const fixedAssetsQuery = useQuery({
    queryKey: ['fixed_assets'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fixed_assets')
        .select('*')
        .is('archived_at', null)
        .order('purchase_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as FixedAssetRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['period_adjustments'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('period_adjustments')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PeriodAdjustmentRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const closingRunsQuery = useQuery({
    queryKey: ['closing_runs'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('closing_runs')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as ClosingRunRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const profitLossQuery = useQuery({
    queryKey: ['profit_loss'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profit_loss').select('*');
      if (error) throw error;
      return (data ?? []) as ProfitLossRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const balanceSheetQuery = useQuery({
    queryKey: ['balance_sheet'],
    queryFn: async () => {
      const { data, error } = await supabase.from('balance_sheet').select('*');
      if (error) throw error;
      return (data ?? []) as BalanceSheetRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const cashFlowQuery = useQuery({
    queryKey: ['cash_flow'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cash_flow').select('*');
      if (error) throw error;
      return (data ?? []) as CashFlowRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  const stockValuationQuery = useQuery({
    queryKey: ['stock_valuation'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('value_stock', {});
      if (error) throw error;
      return (data ?? []) as StockValuationRow[];
    },
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });

  return {
    finYearsQuery,
    fixedAssetsQuery,
    adjustmentsQuery,
    closingRunsQuery,
    profitLossQuery,
    balanceSheetQuery,
    cashFlowQuery,
    stockValuationQuery,
  };
}
