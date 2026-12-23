-- Phase 17: Salary Structures, Protected Bank Details, Advances, Effective-Dated Statutory Config,
-- Monthly Payroll Runs (Draft -> Reviewed -> Approved -> Locked), Payslips & Accrued Labour Clearing.
-- Zero hardcoded statutory rates; payroll_module feature switch stays false until accountant confirms.

-- 1. Payroll Control Accounts
insert into public.accounts (code, name, account_group, normal_balance, is_system, gst_tag)
values
  ('1150', 'Staff Salary Advances', 'Asset', 'Debit', true, null),
  ('2060', 'Accrued Labour Clearing', 'Liability', 'Credit', true, null),
  ('2065', 'Net Salaries Payable', 'Liability', 'Credit', true, null),
  ('2140', 'Statutory Payroll Liabilities', 'Liability', 'Credit', true, null)
on conflict (code) do nothing;

-- Helper checking sensitive role flags (salaries / bank details) via user_roles
create or replace function public.has_sensitive_hr_flag(p_flag text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = auth.uid()
        and ur.archived_at is null
        and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
        and r.active = true and r.archived_at is null
        and (
          (p_flag = 'salaries' and r.can_see_salaries = true)
          or (p_flag = 'bank' and r.can_see_bank_details = true)
        )
    );
$$;

revoke all on function public.has_sensitive_hr_flag(text) from public;
grant execute on function public.has_sensitive_hr_flag(text) to authenticated;

create or replace function public.my_employee_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.employees where user_id = auth.uid() and archived_at is null limit 1;
$$;

revoke all on function public.my_employee_id() from public;
grant execute on function public.my_employee_id() to authenticated;

-- 2. Salary Structures & Protected Employee Bank Details
create table if not exists public.salary_structures (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  effective_from date not null default current_date,
  basic_pay numeric(12,2) not null default 0.00 check (basic_pay >= 0),
  hra numeric(12,2) not null default 0.00 check (hra >= 0),
  special_allowance numeric(12,2) not null default 0.00 check (special_allowance >= 0),
  conveyance numeric(12,2) not null default 0.00 check (conveyance >= 0),
  overtime_hourly_rate numeric(12,2) not null default 0.00 check (overtime_hourly_rate >= 0),
  working_days_per_month numeric(4,1) not null default 26.0 check (working_days_per_month > 0 and working_days_per_month <= 31),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create table if not exists public.employee_bank (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null unique references public.employees(id) on delete cascade,
  account_holder_name text not null check (char_length(trim(account_holder_name)) > 0),
  bank_name text not null check (char_length(trim(bank_name)) > 0),
  account_number text not null check (char_length(trim(account_number)) >= 4),
  ifsc_code text not null check (char_length(trim(ifsc_code)) >= 4),
  upi_id text,
  pan_last4 text check (pan_last4 is null or pan_last4 ~ '^[A-Z0-9]{4}$'),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

-- 3. Effective-Dated Statutory Settings (all configurable by accountant, zero hardcoded law percentages)
create table if not exists public.statutory_settings (
  id uuid primary key default gen_random_uuid(),
  effective_from date not null unique,
  confirmed_by_accountant boolean not null default false,
  pf_enabled boolean not null default false,
  pf_employee_pct numeric(5,2) not null default 0.00 check (pf_employee_pct >= 0 and pf_employee_pct <= 50),
  pf_employer_pct numeric(5,2) not null default 0.00 check (pf_employer_pct >= 0 and pf_employer_pct <= 50),
  pf_wage_cap numeric(12,2) not null default 0.00 check (pf_wage_cap >= 0),
  esi_enabled boolean not null default false,
  esi_employee_pct numeric(5,2) not null default 0.00 check (esi_employee_pct >= 0 and esi_employee_pct <= 25),
  esi_employer_pct numeric(5,2) not null default 0.00 check (esi_employer_pct >= 0 and esi_employer_pct <= 25),
  esi_wage_limit numeric(12,2) not null default 0.00 check (esi_wage_limit >= 0),
  pt_enabled boolean not null default false,
  pt_flat_amount numeric(12,2) not null default 0.00 check (pt_flat_amount >= 0),
  tds_enabled boolean not null default false,
  tds_default_pct numeric(5,2) not null default 0.00 check (tds_default_pct >= 0 and tds_default_pct <= 50),
  lwf_enabled boolean not null default false,
  lwf_amount numeric(12,2) not null default 0.00 check (lwf_amount >= 0),
  lwf_month integer check (lwf_month is null or (lwf_month >= 1 and lwf_month <= 12)),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

insert into public.statutory_settings (effective_from, confirmed_by_accountant, notes)
values ('2026-04-01', false, 'Starter template — accountant must enter and confirm active statutory rules before first live payroll.')
on conflict (effective_from) do nothing;

-- 4. Staff Salary Advances
create table if not exists public.advances (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  advance_date date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  monthly_recovery numeric(12,2) not null check (monthly_recovery >= 0),
  recovered_amount numeric(12,2) not null default 0.00 check (recovered_amount >= 0),
  reason text,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Disbursed', 'Closed', 'Rejected')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  voucher_id uuid references public.vouchers(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

-- 5. Monthly Payroll Runs & Lines
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  run_month text not null check (run_month ~ '^\d{4}-\d{2}$'),
  period_start date not null,
  period_end date not null,
  status text not null default 'Draft' check (status in ('Draft', 'Reviewed', 'Approved', 'Locked')),
  statutory_setting_id uuid references public.statutory_settings(id) on delete set null,
  total_gross numeric(12,2) not null default 0.00,
  total_employer_contrib numeric(12,2) not null default 0.00,
  total_deductions numeric(12,2) not null default 0.00,
  total_net numeric(12,2) not null default 0.00,
  total_labour_absorbed numeric(12,2) not null default 0.00,
  prepared_by uuid references auth.users(id),
  reviewed_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  locked_at timestamptz,
  voucher_id uuid references public.vouchers(id) on delete set null,
  payment_voucher_id uuid references public.vouchers(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  check (period_end >= period_start)
);

create unique index if not exists uniq_payroll_run_month_active
  on public.payroll_runs (run_month) where archived_at is null;

create table if not exists public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  salary_structure_id uuid references public.salary_structures(id) on delete set null,
  paid_days numeric(5,1) not null default 0.0,
  lop_days numeric(5,1) not null default 0.0,
  overtime_hours numeric(6,2) not null default 0.00,
  basic_amount numeric(12,2) not null default 0.00,
  hra_amount numeric(12,2) not null default 0.00,
  allowance_amount numeric(12,2) not null default 0.00,
  overtime_amount numeric(12,2) not null default 0.00,
  lop_deduction numeric(12,2) not null default 0.00,
  gross_pay numeric(12,2) not null default 0.00,
  pf_employee numeric(12,2) not null default 0.00,
  pf_employer numeric(12,2) not null default 0.00,
  esi_employee numeric(12,2) not null default 0.00,
  esi_employer numeric(12,2) not null default 0.00,
  pt_amount numeric(12,2) not null default 0.00,
  tds_amount numeric(12,2) not null default 0.00,
  lwf_amount numeric(12,2) not null default 0.00,
  advance_recovery numeric(12,2) not null default 0.00,
  total_deductions numeric(12,2) not null default 0.00,
  net_pay numeric(12,2) not null default 0.00,
  project_labour_absorbed numeric(12,2) not null default 0.00,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (payroll_run_id, employee_id)
);

-- RLS & triggers
alter table public.salary_structures enable row level security;
alter table public.employee_bank enable row level security;
alter table public.statutory_settings enable row level security;
alter table public.advances enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_lines enable row level security;

drop trigger if exists trg_salary_structures_set_updated_at on public.salary_structures;
create trigger trg_salary_structures_set_updated_at before update on public.salary_structures for each row execute function public.set_updated_at();
drop trigger if exists trg_salary_structures_audit on public.salary_structures;
create trigger trg_salary_structures_audit after insert or update or delete on public.salary_structures for each row execute function public.log_audit();

drop trigger if exists trg_employee_bank_set_updated_at on public.employee_bank;
create trigger trg_employee_bank_set_updated_at before update on public.employee_bank for each row execute function public.set_updated_at();
drop trigger if exists trg_employee_bank_audit on public.employee_bank;
create trigger trg_employee_bank_audit after insert or update or delete on public.employee_bank for each row execute function public.log_audit();

drop trigger if exists trg_statutory_settings_set_updated_at on public.statutory_settings;
create trigger trg_statutory_settings_set_updated_at before update on public.statutory_settings for each row execute function public.set_updated_at();
drop trigger if exists trg_statutory_settings_audit on public.statutory_settings;
create trigger trg_statutory_settings_audit after insert or update or delete on public.statutory_settings for each row execute function public.log_audit();

drop trigger if exists trg_advances_set_updated_at on public.advances;
create trigger trg_advances_set_updated_at before update on public.advances for each row execute function public.set_updated_at();
drop trigger if exists trg_advances_audit on public.advances;
create trigger trg_advances_audit after insert or update or delete on public.advances for each row execute function public.log_audit();

drop trigger if exists trg_payroll_runs_set_updated_at on public.payroll_runs;
create trigger trg_payroll_runs_set_updated_at before update on public.payroll_runs for each row execute function public.set_updated_at();
drop trigger if exists trg_payroll_runs_audit on public.payroll_runs;
create trigger trg_payroll_runs_audit after insert or update or delete on public.payroll_runs for each row execute function public.log_audit();

drop trigger if exists trg_payroll_lines_set_updated_at on public.payroll_lines;
create trigger trg_payroll_lines_set_updated_at before update on public.payroll_lines for each row execute function public.set_updated_at();

-- 6. Lifecycle Locks & Calculation Engine
create or replace function public.guard_payroll_run_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'Locked' then
    raise exception 'Payroll run % is Locked; post corrections in the next month.', old.run_month;
  end if;

  if new.status is distinct from old.status then
    if old.status = 'Draft' and new.status not in ('Reviewed') then
      raise exception 'Payroll run must move from Draft to Reviewed first.';
    elsif old.status = 'Reviewed' and new.status not in ('Approved', 'Draft') then
      raise exception 'Reviewed payroll run can only move to Approved or back to Draft.';
    elsif old.status = 'Approved' and new.status <> 'Locked' then
      raise exception 'Approved payroll run can only move to Locked.';
    end if;

    if new.status = 'Reviewed' then
      new.reviewed_by := coalesce(new.reviewed_by, auth.uid());
    elsif new.status = 'Approved' then
      if auth.uid() is not null and (auth.uid() = old.prepared_by or auth.uid() = old.created_by) then
        if not public.is_owner() then
          raise exception 'Preparer cannot approve their own payroll run.';
        end if;
      end if;
      new.approved_by := coalesce(new.approved_by, auth.uid());
      new.approved_at := coalesce(new.approved_at, timezone('utc', now()));
    elsif new.status = 'Locked' then
      new.locked_at := coalesce(new.locked_at, timezone('utc', now()));
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_payroll_runs_lifecycle on public.payroll_runs;
create trigger trg_payroll_runs_lifecycle
  before update on public.payroll_runs
  for each row execute function public.guard_payroll_run_lifecycle();

create or replace function public.guard_payroll_line_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status
  from public.payroll_runs
  where id = coalesce(new.payroll_run_id, old.payroll_run_id);

  if v_status in ('Approved', 'Locked') then
    raise exception 'Cannot modify payslip lines once payroll run is %.', v_status;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_payroll_lines_lock on public.payroll_lines;
create trigger trg_payroll_lines_lock
  before insert or update or delete on public.payroll_lines
  for each row execute function public.guard_payroll_line_lock();

create or replace function public.calculate_payroll_run(p_run_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.payroll_runs%rowtype;
  v_stat public.statutory_settings%rowtype;
  v_emp public.employees%rowtype;
  v_ss public.salary_structures%rowtype;
  v_lop numeric(5,1);
  v_paid_days numeric(5,1);
  v_ot_hours numeric(6,2);
  v_ot_amt numeric(12,2);
  v_full_gross numeric(12,2);
  v_lop_ded numeric(12,2);
  v_gross numeric(12,2);
  v_basic_earned numeric(12,2);
  v_pf_emp numeric(12,2);
  v_pf_er numeric(12,2);
  v_esi_emp numeric(12,2);
  v_esi_er numeric(12,2);
  v_pt numeric(12,2);
  v_tds numeric(12,2);
  v_lwf numeric(12,2);
  v_adv_rec numeric(12,2);
  v_tot_ded numeric(12,2);
  v_net numeric(12,2);
  v_absorbed numeric(12,2);
  v_count integer := 0;
begin
  if auth.uid() is not null and not public.has_permission('hr_payroll', 'edit') then
    raise exception 'You do not have permission to calculate payroll.';
  end if;

  select * into v_run from public.payroll_runs where id = p_run_id and archived_at is null;
  if not found then raise exception 'Payroll run not found.'; end if;
  if v_run.status <> 'Draft' then
    raise exception 'Only Draft payroll runs can be recalculated.';
  end if;

  if v_run.statutory_setting_id is not null then
    select * into v_stat from public.statutory_settings where id = v_run.statutory_setting_id;
  else
    select * into v_stat from public.statutory_settings
    where archived_at is null and effective_from <= v_run.period_end
    order by effective_from desc limit 1;
  end if;

  delete from public.payroll_lines where payroll_run_id = p_run_id;

  for v_emp in
    select * from public.employees
    where archived_at is null and employment_status in ('Active', 'Notice')
    order by employee_code asc
  loop
    select * into v_ss from public.salary_structures
    where employee_id = v_emp.id
      and is_active = true
      and archived_at is null
      and effective_from <= v_run.period_end
    order by effective_from desc, created_at desc
    limit 1;
    if not found then continue; end if;

    -- Approved Loss-of-Pay (LOP) leave days in period
    select coalesce(sum(
      greatest(0, (least(lr.end_date, v_run.period_end) - greatest(lr.start_date, v_run.period_start) + 1))
    ), 0.0)
    into v_lop
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id
    where lr.employee_id = v_emp.id
      and lr.status = 'Approved'
      and lr.archived_at is null
      and lt.is_paid = false
      and lr.start_date <= v_run.period_end
      and lr.end_date >= v_run.period_start;

    v_paid_days := greatest(0.0, v_ss.working_days_per_month - v_lop);

    -- Overtime hours beyond 9h/day on attendance (if employee has login)
    v_ot_hours := 0.00;
    if v_emp.user_id is not null and v_ss.overtime_hourly_rate > 0 then
      select coalesce(sum(greatest(0, (coalesce(a.duration_minutes, 0) - 540)) / 60.0), 0.00)
      into v_ot_hours
      from public.attendance a
      where a.user_id = v_emp.user_id
        and a.archived_at is null
        and a.check_in_at::date between v_run.period_start and v_run.period_end;
    end if;
    v_ot_hours := round(v_ot_hours, 2);
    v_ot_amt := round(v_ot_hours * v_ss.overtime_hourly_rate, 2);

    v_full_gross := round(v_ss.basic_pay + v_ss.hra + v_ss.special_allowance + v_ss.conveyance, 2);
    v_lop_ded := round((v_full_gross / v_ss.working_days_per_month) * v_lop, 2);
    v_gross := greatest(0.00, round(v_full_gross - v_lop_ded + v_ot_amt, 2));
    v_basic_earned := greatest(0.00, round(v_ss.basic_pay * (v_paid_days / v_ss.working_days_per_month), 2));

    -- Statutory deductions strictly driven by effective-dated statutory_settings
    v_pf_emp := 0.00; v_pf_er := 0.00; v_esi_emp := 0.00; v_esi_er := 0.00;
    v_pt := 0.00; v_tds := 0.00; v_lwf := 0.00;

    if v_stat.id is not null then
      if v_stat.pf_enabled then
        v_pf_emp := round(least(v_basic_earned, coalesce(nullif(v_stat.pf_wage_cap, 0), v_basic_earned)) * (v_stat.pf_employee_pct / 100.0), 2);
        v_pf_er := round(least(v_basic_earned, coalesce(nullif(v_stat.pf_wage_cap, 0), v_basic_earned)) * (v_stat.pf_employer_pct / 100.0), 2);
      end if;
      if v_stat.esi_enabled and (v_stat.esi_wage_limit = 0 or v_gross <= v_stat.esi_wage_limit) then
        v_esi_emp := round(v_gross * (v_stat.esi_employee_pct / 100.0), 2);
        v_esi_er := round(v_gross * (v_stat.esi_employer_pct / 100.0), 2);
      end if;
      if v_stat.pt_enabled and v_gross > 0 then
        v_pt := round(v_stat.pt_flat_amount, 2);
      end if;
      if v_stat.tds_enabled then
        v_tds := round(v_gross * (v_stat.tds_default_pct / 100.0), 2);
      end if;
      if v_stat.lwf_enabled and (v_stat.lwf_month is null or extract(month from v_run.period_start)::integer = v_stat.lwf_month) then
        v_lwf := round(v_stat.lwf_amount, 2);
      end if;
    end if;

    -- Advance recovery
    select coalesce(sum(least(adv.monthly_recovery, greatest(adv.amount - adv.recovered_amount, 0.00))), 0.00)
    into v_adv_rec
    from public.advances adv
    where adv.employee_id = v_emp.id
      and adv.status = 'Disbursed'
      and adv.archived_at is null
      and adv.amount > adv.recovered_amount;

    -- Project labour cost already booked on projects via time_entries in this month
    v_absorbed := 0.00;
    if v_emp.user_id is not null then
      select coalesce(sum(te.labour_cost), 0.00)
      into v_absorbed
      from public.time_entries te
      where te.user_id = v_emp.user_id
        and te.stopped_at is not null
        and te.archived_at is null
        and te.started_at::date between v_run.period_start and v_run.period_end;
    end if;
    v_absorbed := least(v_gross, round(v_absorbed, 2));

    v_tot_ded := round(v_pf_emp + v_esi_emp + v_pt + v_tds + v_lwf + v_adv_rec, 2);
    v_net := greatest(0.00, round(v_gross - v_tot_ded, 2));

    insert into public.payroll_lines (
      payroll_run_id, employee_id, salary_structure_id, paid_days, lop_days, overtime_hours,
      basic_amount, hra_amount, allowance_amount, overtime_amount, lop_deduction, gross_pay,
      pf_employee, pf_employer, esi_employee, esi_employer, pt_amount, tds_amount, lwf_amount,
      advance_recovery, total_deductions, net_pay, project_labour_absorbed, created_by
    ) values (
      p_run_id, v_emp.id, v_ss.id, v_paid_days, v_lop, v_ot_hours,
      v_ss.basic_pay, v_ss.hra, round(v_ss.special_allowance + v_ss.conveyance, 2), v_ot_amt, v_lop_ded, v_gross,
      v_pf_emp, v_pf_er, v_esi_emp, v_esi_er, v_pt, v_tds, v_lwf,
      v_adv_rec, v_tot_ded, v_net, v_absorbed, auth.uid()
    );
    v_count := v_count + 1;
  end loop;

  update public.payroll_runs
  set statutory_setting_id = v_stat.id,
      total_gross = coalesce((select sum(gross_pay) from public.payroll_lines where payroll_run_id = p_run_id), 0.00),
      total_employer_contrib = coalesce((select sum(pf_employer + esi_employer) from public.payroll_lines where payroll_run_id = p_run_id), 0.00),
      total_deductions = coalesce((select sum(total_deductions) from public.payroll_lines where payroll_run_id = p_run_id), 0.00),
      total_net = coalesce((select sum(net_pay) from public.payroll_lines where payroll_run_id = p_run_id), 0.00),
      total_labour_absorbed = coalesce((select sum(project_labour_absorbed) from public.payroll_lines where payroll_run_id = p_run_id), 0.00)
  where id = p_run_id;

  return v_count;
end;
$$;

revoke all on function public.calculate_payroll_run(uuid) from public;
grant execute on function public.calculate_payroll_run(uuid) to authenticated;

-- 7. Extend post_from_event() with 'salary_advance', 'payroll_run', 'payroll_payment'
create or replace function public.post_from_event(p_source_type text, p_source_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_voucher_id uuid;
  v_ar uuid; v_ret_rec uuid; v_ap uuid; v_bank uuid; v_cash uuid; v_petty uuid;
  v_rev uuid; v_cost uuid; v_inv_asset uuid; v_accrued uuid;
  v_in_gst uuid; v_cgst uuid; v_sgst uuid; v_igst uuid; v_site_exp uuid; v_overhead uuid;
  v_adv_staff uuid; v_accrued_labour uuid; v_sal_payable uuid; v_stat_payable uuid;
  v_inv public.invoices%rowtype;
  v_rb public.running_bills%rowtype;
  v_pay public.payments%rowtype;
  v_bill public.vendor_bills%rowtype;
  v_pc public.petty_cash_entries%rowtype;
  v_grn public.grn%rowtype;
  v_sm public.stock_movements%rowtype;
  v_claim public.expense_claims%rowtype;
  v_adv public.advances%rowtype;
  v_prun public.payroll_runs%rowtype;
  v_proj public.projects%rowtype;
  v_party_id uuid;
  v_net_rev numeric(12,2);
  v_other_tax numeric(12,2);
  v_grn_value numeric(12,2);
  v_issue_cost numeric(12,2);
  v_net_ar numeric(12,2);
  v_stat_total numeric(12,2);
  v_adv_rec_total numeric(12,2);
  v_overhead_sal numeric(12,2);
begin
  if auth.uid() is not null and not (
    public.is_owner_or_manager()
    or public.has_permission('accounts', 'edit')
    or (p_source_type = 'expense_claim' and public.has_permission('hr_claims', 'approve'))
    or (p_source_type in ('payroll_run', 'payroll_payment', 'salary_advance') and public.has_permission('hr_payroll', 'approve'))
  ) then
    raise exception 'Only authorized Accounts/Admin users can post events to accounting.';
  end if;

  select id into v_existing
  from public.vouchers
  where source_type = p_source_type and source_id = p_source_id and status <> 'Reversed' and archived_at is null
  limit 1;
  if v_existing is not null then
    return v_existing;
  end if;

  select id into v_ar from public.accounts where code = '1110';
  select id into v_ret_rec from public.accounts where code = '1115';
  select id into v_adv_staff from public.accounts where code = '1150';
  select id into v_ap from public.accounts where code = '2010';
  select id into v_bank from public.accounts where code = '1030';
  select id into v_cash from public.accounts where code = '1010';
  select id into v_petty from public.accounts where code = '1020';
  select id into v_rev from public.accounts where code = '4010';
  select id into v_cost from public.accounts where code = '5010';
  select id into v_inv_asset from public.accounts where code = '1120';
  select id into v_accrued from public.accounts where code = '2040';
  select id into v_accrued_labour from public.accounts where code = '2060';
  select id into v_sal_payable from public.accounts where code = '2065';
  select id into v_stat_payable from public.accounts where code = '2140';
  select id into v_in_gst from public.accounts where code = '1130';
  select id into v_cgst from public.accounts where code = '2110';
  select id into v_sgst from public.accounts where code = '2120';
  select id into v_igst from public.accounts where code = '2130';
  select id into v_site_exp from public.accounts where code = '5030';
  select id into v_overhead from public.accounts where code = '5040';

  if p_source_type = 'invoice' then
    select * into v_inv from public.invoices where id = p_source_id and archived_at is null;
    if not found or coalesce(v_inv.total_amount, 0) <= 0 then return null; end if;
    select * into v_proj from public.projects where id = v_inv.project_id;
    v_party_id := public.ensure_party_for_client(v_proj.client_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Sales'), 'Sales', coalesce(v_inv.created_at::date, current_date),
      v_inv.project_id, v_party_id, 'Draft', 'Client Invoice ' || v_inv.invoice_number, 'invoice', v_inv.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values (v_voucher_id, v_ar, v_party_id, v_inv.project_id, v_inv.total_amount, 0, 'Invoice receivable', auth.uid());

    v_other_tax := greatest(coalesce(v_inv.tax_amount, 0) - coalesce(v_inv.cgst_amount, 0) - coalesce(v_inv.sgst_amount, 0) - coalesce(v_inv.igst_amount, 0), 0);
    v_net_rev := round(v_inv.total_amount - coalesce(v_inv.cgst_amount, 0) - coalesce(v_inv.sgst_amount, 0) - coalesce(v_inv.igst_amount, 0) - v_other_tax, 2);

    if v_net_rev > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_rev, v_party_id, v_inv.project_id, 0, v_net_rev, 'Project revenue', auth.uid());
    end if;
    if coalesce(v_inv.cgst_amount, 0) > 0 then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_cgst, v_inv.project_id, 0, v_inv.cgst_amount, 'Output CGST', auth.uid());
    end if;
    if coalesce(v_inv.sgst_amount, 0) > 0 then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_sgst, v_inv.project_id, 0, v_inv.sgst_amount, 'Output SGST', auth.uid());
    end if;
    if coalesce(v_inv.igst_amount, 0) + v_other_tax > 0 then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_igst, v_inv.project_id, 0, round(coalesce(v_inv.igst_amount, 0) + v_other_tax, 2), 'Output IGST / Tax', auth.uid());
    end if;
    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'running_bill' then
    select * into v_rb from public.running_bills where id = p_source_id and archived_at is null;
    if not found or coalesce(v_rb.this_bill_amount, 0) <= 0 then return null; end if;
    select * into v_proj from public.projects where id = v_rb.project_id;
    v_party_id := public.ensure_party_for_client(v_proj.client_id);
    v_net_ar := round(greatest(v_rb.this_bill_amount - coalesce(v_rb.retention_amount, 0), 0), 2);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Sales'), 'Sales', coalesce(v_rb.created_at::date, current_date),
      v_rb.project_id, v_party_id, 'Draft', 'Running Bill ' || v_rb.bill_number || ' (with Retention)', 'running_bill', v_rb.id, auth.uid()
    ) returning id into v_voucher_id;

    if v_net_ar > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_ar, v_party_id, v_rb.project_id, v_net_ar, 0, 'Running bill receivable', auth.uid());
    end if;
    if coalesce(v_rb.retention_amount, 0) > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_ret_rec, v_party_id, v_rb.project_id, v_rb.retention_amount, 0, 'Retention receivable', auth.uid());
    end if;
    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values (v_voucher_id, v_rev, v_party_id, v_rb.project_id, 0, v_rb.this_bill_amount, 'Certified BOQ progress revenue', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'payment' then
    select * into v_pay from public.payments where id = p_source_id and archived_at is null;
    if not found then return null; end if;
    select * into v_inv from public.invoices where id = v_pay.invoice_id;
    select * into v_proj from public.projects where id = v_inv.project_id;
    v_party_id := public.ensure_party_for_client(v_proj.client_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Receipt'), 'Receipt', v_pay.paid_at, v_inv.project_id, v_party_id,
      'Draft', 'Payment for ' || coalesce(v_inv.invoice_number, 'Invoice') || ' (' || v_pay.method || ')', 'payment', v_pay.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, case when v_pay.method = 'Cash' then v_cash else v_bank end, v_party_id, v_inv.project_id, v_pay.amount, 0, 'Client collection', auth.uid()),
      (v_voucher_id, v_ar, v_party_id, v_inv.project_id, 0, v_pay.amount, 'Settlement vs receivable', auth.uid());
    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'vendor_bill' then
    select * into v_bill from public.vendor_bills where id = p_source_id and archived_at is null;
    if not found or v_bill.status not in ('Approved', 'Paid') or v_bill.total_amount <= 0 then return null; end if;
    v_party_id := public.ensure_party_for_vendor(v_bill.vendor_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Purchase'), 'Purchase', v_bill.bill_date, v_bill.project_id, v_party_id,
      'Draft', 'Vendor Bill ' || v_bill.bill_number, 'vendor_bill', v_bill.id, auth.uid()
    ) returning id into v_voucher_id;

    if v_bill.subtotal > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_cost, v_party_id, v_bill.project_id, v_bill.subtotal, 0, 'Direct materials / vendor cost', auth.uid());
    end if;
    if v_bill.tax_amount > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_in_gst, v_party_id, v_bill.project_id, v_bill.tax_amount, 0, 'Input GST credit', auth.uid());
    end if;
    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values (v_voucher_id, v_ap, v_party_id, v_bill.project_id, 0, v_bill.total_amount, 'Vendor payable', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.vendor_bills set voucher_id = v_voucher_id where id = v_bill.id;
    return v_voucher_id;

  elsif p_source_type = 'vendor_payment' then
    select * into v_bill from public.vendor_bills where id = p_source_id and archived_at is null;
    if not found or v_bill.status not in ('Approved', 'Paid') or v_bill.total_amount <= 0 then return null; end if;
    v_party_id := public.ensure_party_for_vendor(v_bill.vendor_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Payment'), 'Payment', current_date, v_bill.project_id, v_party_id,
      'Draft', 'Vendor Payment — ' || v_bill.bill_number, 'vendor_payment', v_bill.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_ap, v_party_id, v_bill.project_id, v_bill.total_amount, 0, 'Settle vendor payable', auth.uid()),
      (v_voucher_id, v_bank, v_party_id, v_bill.project_id, 0, v_bill.total_amount, 'Bank transfer to vendor', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.vendor_bills set paid_amount = v_bill.total_amount, status = 'Paid' where id = v_bill.id;
    return v_voucher_id;

  elsif p_source_type = 'grn' then
    select * into v_grn from public.grn where id = p_source_id and archived_at is null;
    if not found or v_grn.po_id is null then return null; end if;
    select coalesce(sum(round(gl.accepted_qty * coalesce(pol.unit_cost, 0), 2)), 0.00)
    into v_grn_value
    from public.grn_lines gl
    left join public.po_lines pol on pol.po_id = v_grn.po_id and pol.product_id is not distinct from gl.product_id
    where gl.grn_id = v_grn.id and gl.archived_at is null;
    if v_grn_value <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'), 'Journal', v_grn.received_date, v_grn.project_id,
      'Draft', 'GRN Goods Receipt Accrual — ' || v_grn.grn_number, 'grn', v_grn.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_inv_asset, v_grn.project_id, v_grn_value, 0, 'Site material inventory received', auth.uid()),
      (v_voucher_id, v_accrued, v_grn.project_id, 0, v_grn_value, 'Accrued unbilled GRN receipt', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'stock_issue' then
    select * into v_sm from public.stock_movements where id = p_source_id and movement_type = 'issue' and archived_at is null;
    if not found then return null; end if;
    select coalesce(avg(nullif(pol.unit_cost, 0)), 0.00) into v_issue_cost
    from public.po_lines pol where pol.product_id is not distinct from v_sm.product_id and pol.archived_at is null;
    v_issue_cost := round(v_sm.quantity * v_issue_cost, 2);
    if v_issue_cost <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'), 'Journal', v_sm.created_at::date, v_sm.project_id,
      'Draft', 'Site Stock Issued — ' || v_sm.item_name, 'stock_issue', v_sm.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_cost, v_sm.project_id, v_issue_cost, 0, 'Material consumed on site', auth.uid()),
      (v_voucher_id, v_inv_asset, v_sm.project_id, 0, v_issue_cost, 'Reduce site material inventory', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'petty_cash' then
    select * into v_pc from public.petty_cash_entries where id = p_source_id and archived_at is null;
    if not found then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number(case when v_pc.entry_type = 'Top-up' then 'Contra' else 'Payment' end),
      case when v_pc.entry_type = 'Top-up' then 'Contra' else 'Payment' end,
      v_pc.entry_date, v_pc.project_id, 'Draft', 'Petty Cash ' || v_pc.entry_type || ': ' || v_pc.description, 'petty_cash', v_pc.id, auth.uid()
    ) returning id into v_voucher_id;

    if v_pc.entry_type = 'Top-up' then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values
        (v_voucher_id, v_petty, v_pc.project_id, v_pc.amount, 0, 'Petty cash imprest top-up', auth.uid()),
        (v_voucher_id, v_bank, v_pc.project_id, 0, v_pc.amount, 'Bank withdrawal for petty cash', auth.uid());
    else
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values
        (v_voucher_id, v_site_exp, v_pc.project_id, v_pc.amount, 0, v_pc.description, auth.uid()),
        (v_voucher_id, v_petty, v_pc.project_id, 0, v_pc.amount, 'Paid from site petty cash', auth.uid());
    end if;

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.petty_cash_entries set voucher_id = v_voucher_id where id = v_pc.id;
    return v_voucher_id;

  elsif p_source_type = 'expense_claim' then
    select * into v_claim from public.expense_claims where id = p_source_id and archived_at is null;
    if not found or v_claim.status not in ('Approved', 'Paid') or coalesce(v_claim.amount, 0) <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Payment'), 'Payment', current_date, v_claim.project_id,
      'Draft', 'Expense Claim ' || v_claim.claim_number || ': ' || v_claim.description, 'expense_claim', v_claim.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, case when v_claim.project_id is not null then v_site_exp else v_overhead end, v_claim.project_id, v_claim.amount, 0, v_claim.category || ' reimbursement', auth.uid()),
      (v_voucher_id, case when v_claim.payment_method = 'Cash' then v_cash else v_bank end, v_claim.project_id, 0, v_claim.amount, 'Claim paid via ' || v_claim.payment_method, auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.expense_claims set status = 'Paid', voucher_id = v_voucher_id where id = v_claim.id;
    return v_voucher_id;

  elsif p_source_type = 'salary_advance' then
    select * into v_adv from public.advances where id = p_source_id and archived_at is null;
    if not found or v_adv.status not in ('Approved', 'Disbursed') or v_adv.amount <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Payment'), 'Payment', v_adv.advance_date,
      'Draft', 'Staff Salary Advance (' || coalesce(v_adv.reason, 'Employee advance') || ')', 'salary_advance', v_adv.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_adv_staff, v_adv.amount, 0, 'Recoverable staff salary advance', auth.uid()),
      (v_voucher_id, v_bank, 0, v_adv.amount, 'Advance disbursed via bank', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.advances set status = 'Disbursed', voucher_id = v_voucher_id where id = v_adv.id;
    return v_voucher_id;

  elsif p_source_type = 'payroll_run' then
    select * into v_prun from public.payroll_runs where id = p_source_id and archived_at is null;
    if not found or v_prun.status not in ('Approved', 'Locked') or v_prun.total_gross <= 0 then return null; end if;

    select
      coalesce(sum(pf_employee + pf_employer + esi_employee + esi_employer + pt_amount + tds_amount + lwf_amount), 0.00),
      coalesce(sum(advance_recovery), 0.00)
    into v_stat_total, v_adv_rec_total
    from public.payroll_lines where payroll_run_id = v_prun.id and archived_at is null;

    v_overhead_sal := greatest(0.00, round(v_prun.total_gross + v_prun.total_employer_contrib - v_prun.total_labour_absorbed, 2));

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'), 'Journal', v_prun.period_end,
      'Draft', 'Monthly Payroll Journal — ' || v_prun.run_month, 'payroll_run', v_prun.id, auth.uid()
    ) returning id into v_voucher_id;

    -- Clear absorbed project time_entries labour first so salary is never double-counted
    if v_prun.total_labour_absorbed > 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_accrued_labour, v_prun.total_labour_absorbed, 0, 'Clear project labour absorbed from time entries', auth.uid());
    end if;
    if v_overhead_sal > 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_overhead, v_overhead_sal, 0, 'Unallocated studio salaries & employer contributions', auth.uid());
    end if;
    if v_stat_total > 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_stat_payable, 0, v_stat_total, 'PF / ESI / PT / TDS / LWF payable', auth.uid());
    end if;
    if v_adv_rec_total > 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_adv_staff, 0, v_adv_rec_total, 'Monthly staff advance recovery', auth.uid());
    end if;
    if v_prun.total_net > 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_sal_payable, 0, v_prun.total_net, 'Net salaries payable', auth.uid());
    end if;

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.payroll_runs set voucher_id = v_voucher_id where id = v_prun.id;

    -- Apply advance recoveries atomically
    if v_adv_rec_total > 0 then
      update public.advances adv
      set recovered_amount = least(adv.amount, adv.recovered_amount + adv.monthly_recovery),
          status = case when adv.recovered_amount + adv.monthly_recovery >= adv.amount then 'Closed' else adv.status end
      where adv.status = 'Disbursed'
        and adv.archived_at is null
        and exists (
          select 1 from public.payroll_lines pl
          where pl.payroll_run_id = v_prun.id and pl.employee_id = adv.employee_id and pl.advance_recovery > 0
        );
    end if;
    return v_voucher_id;

  elsif p_source_type = 'payroll_payment' then
    select * into v_prun from public.payroll_runs where id = p_source_id and archived_at is null;
    if not found or v_prun.status not in ('Approved', 'Locked') or v_prun.total_net <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Payment'), 'Payment', current_date,
      'Draft', 'Salary Bank Payout — ' || v_prun.run_month, 'payroll_payment', v_prun.id, auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_sal_payable, v_prun.total_net, 0, 'Settle net salaries payable', auth.uid()),
      (v_voucher_id, v_bank, 0, v_prun.total_net, 'Bank salary transfer sheet', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.payroll_runs set payment_voucher_id = v_voucher_id where id = v_prun.id;
    return v_voucher_id;
  end if;

  return null;
end;
$$;

-- 8. Protected RLS Policies
drop policy if exists "salary_structures_select_perm" on public.salary_structures;
create policy "salary_structures_select_perm" on public.salary_structures for select to authenticated
  using (archived_at is null and public.has_sensitive_hr_flag('salaries'));

drop policy if exists "salary_structures_write_perm" on public.salary_structures;
create policy "salary_structures_write_perm" on public.salary_structures for all to authenticated
  using (public.has_sensitive_hr_flag('salaries') and public.has_permission('hr_payroll', 'edit'))
  with check (public.has_sensitive_hr_flag('salaries') and public.has_permission('hr_payroll', 'edit'));

drop policy if exists "employee_bank_select_perm" on public.employee_bank;
create policy "employee_bank_select_perm" on public.employee_bank for select to authenticated
  using (archived_at is null and public.has_sensitive_hr_flag('bank'));

drop policy if exists "employee_bank_write_perm" on public.employee_bank;
create policy "employee_bank_write_perm" on public.employee_bank for all to authenticated
  using (public.has_sensitive_hr_flag('bank') and public.has_permission('hr_employees', 'edit'))
  with check (public.has_sensitive_hr_flag('bank') and public.has_permission('hr_employees', 'edit'));

drop policy if exists "statutory_settings_select_perm" on public.statutory_settings;
create policy "statutory_settings_select_perm" on public.statutory_settings for select to authenticated
  using (archived_at is null and (public.has_sensitive_hr_flag('salaries') or public.has_permission('hr_payroll', 'edit')));

drop policy if exists "statutory_settings_write_perm" on public.statutory_settings;
create policy "statutory_settings_write_perm" on public.statutory_settings for all to authenticated
  using (public.has_permission('hr_payroll', 'edit'))
  with check (public.has_permission('hr_payroll', 'edit'));

drop policy if exists "advances_select_perm" on public.advances;
create policy "advances_select_perm" on public.advances for select to authenticated
  using (
    archived_at is null
    and (
      employee_id = public.my_employee_id()
      or public.has_sensitive_hr_flag('salaries')
    )
  );

drop policy if exists "advances_write_perm" on public.advances;
create policy "advances_write_perm" on public.advances for all to authenticated
  using (public.has_permission('hr_payroll', 'edit') or employee_id = public.my_employee_id())
  with check (public.has_permission('hr_payroll', 'edit') or employee_id = public.my_employee_id());

drop policy if exists "payroll_runs_select_perm" on public.payroll_runs;
create policy "payroll_runs_select_perm" on public.payroll_runs for select to authenticated
  using (
    archived_at is null
    and (
      public.has_sensitive_hr_flag('salaries')
      or status in ('Approved', 'Locked')
    )
  );

drop policy if exists "payroll_runs_write_perm" on public.payroll_runs;
create policy "payroll_runs_write_perm" on public.payroll_runs for all to authenticated
  using (public.has_permission('hr_payroll', 'edit') or public.has_permission('hr_payroll', 'approve'))
  with check (public.has_permission('hr_payroll', 'edit') or public.has_permission('hr_payroll', 'approve'));

drop policy if exists "payroll_lines_select_perm" on public.payroll_lines;
create policy "payroll_lines_select_perm" on public.payroll_lines for select to authenticated
  using (
    archived_at is null
    and (
      public.has_sensitive_hr_flag('salaries')
      or (
        employee_id = public.my_employee_id()
        and exists (
          select 1 from public.payroll_runs pr
          where pr.id = payroll_run_id and pr.status in ('Approved', 'Locked')
        )
      )
    )
  );

drop policy if exists "payroll_lines_write_perm" on public.payroll_lines;
create policy "payroll_lines_write_perm" on public.payroll_lines for all to authenticated
  using (public.has_permission('hr_payroll', 'edit'))
  with check (public.has_permission('hr_payroll', 'edit'));
