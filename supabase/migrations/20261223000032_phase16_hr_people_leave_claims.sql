-- Phase 16: People, Onboarding/Exit, Shifts, Leave, Holidays & Expense Claims (PRD Section 26.4, 26.6, 26.8)
-- Reuses profiles and top-bar attendance; enforces creator != approver; claims post through post_from_event().

-- 1. Shifts & Default Studio Shift
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  start_time time not null default '10:00:00',
  end_time time not null default '19:00:00',
  grace_minutes integer not null default 15 check (grace_minutes >= 0 and grace_minutes <= 180),
  work_days text[] not null default array['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  is_default boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

insert into public.shifts (name, start_time, end_time, grace_minutes, is_default)
select 'Studio Day Shift', '10:00:00', '19:00:00', 15, true
where not exists (select 1 from public.shifts where is_default = true and archived_at is null);

-- 2. Employees (links optionally to profiles; supports non-login studio/site staff)
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  employee_code text not null check (char_length(trim(employee_code)) > 0),
  full_name text not null check (char_length(trim(full_name)) > 0),
  email text,
  phone text,
  department text not null default 'Design',
  designation text not null default 'Team Member',
  manager_employee_id uuid references public.employees(id) on delete set null,
  shift_id uuid references public.shifts(id) on delete set null,
  joined_on date not null default current_date,
  exit_on date,
  employment_status text not null default 'Active' check (
    employment_status in ('Onboarding', 'Active', 'Notice', 'Exited')
  ),
  emergency_contact_name text,
  emergency_contact_phone text,
  issued_assets jsonb not null default '[]'::jsonb,
  onboarding_checklist jsonb not null default '[
    {"item": "Collect signed offer & ID (last 4 Aadhaar only)", "done": false},
    {"item": "Create studio CRM account & role assignment", "done": false},
    {"item": "Issue laptop / laser measure / safety kit", "done": false}
  ]'::jsonb,
  exit_checklist jsonb not null default '[
    {"item": "Return laptop, keys & site tools", "done": false},
    {"item": "Transfer open leads & active projects", "done": false},
    {"item": "Complete relieving letter & final settlement", "done": false}
  ]'::jsonb,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_employees_user on public.employees (user_id) where archived_at is null;
create index if not exists idx_employees_status on public.employees (employment_status) where archived_at is null;

-- Backfill employee rows for existing profiles cleanly
with def_shift as (
  select id from public.shifts where is_default = true and archived_at is null limit 1
),
numbered_profiles as (
  select
    pr.id,
    pr.full_name,
    pr.role,
    u.email,
    row_number() over (order by pr.created_at, pr.id) as rn
  from public.profiles pr
  left join auth.users u on u.id = pr.id
  where pr.archived_at is null
    and not exists (select 1 from public.employees e where e.user_id = pr.id and e.archived_at is null)
)
insert into public.employees (
  user_id, employee_code, full_name, email, department, designation, shift_id, employment_status
)
select
  np.id,
  'EMP-' || lpad(np.rn::text, 3, '0'),
  np.full_name,
  np.email,
  case np.role
    when 'site_engineer' then 'Site Execution'
    when 'accountant' then 'Finance'
    when 'hr' then 'People & HR'
    else 'Design'
  end,
  initcap(replace(np.role, '_', ' ')),
  (select id from def_shift),
  'Active'
from numbered_profiles np;

create or replace function public.sync_profile_to_employee()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift uuid;
  v_cnt integer;
begin
  select id into v_shift from public.shifts where is_default = true and archived_at is null limit 1;
  select count(*) + 1 into v_cnt from public.employees;
  insert into public.employees (
    user_id, employee_code, full_name, department, designation, shift_id, employment_status, created_by
  ) values (
    new.id,
    'EMP-' || lpad(v_cnt::text, 3, '0'),
    new.full_name,
    case new.role
      when 'site_engineer' then 'Site Execution'
      when 'accountant' then 'Finance'
      when 'hr' then 'People & HR'
      else 'Design'
    end,
    initcap(replace(new.role, '_', ' ')),
    v_shift,
    case when new.active then 'Active' else 'Exited' end,
    new.created_by
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_profiles_sync_employee on public.profiles;
create trigger trg_profiles_sync_employee
  after insert on public.profiles
  for each row execute function public.sync_profile_to_employee();

-- 3. Employee Documents (Storage path only + Aadhaar last 4 digits max)
create table if not exists public.employee_documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  doc_kind text not null default 'ID' check (
    doc_kind in ('ID', 'Offer', 'Relieving', 'Certificate', 'Asset', 'Other')
  ),
  title text not null check (char_length(trim(title)) > 0),
  storage_path text,
  aadhaar_last4 text check (aadhaar_last4 is null or aadhaar_last4 ~ '^\d{4}$'),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

-- 4. Holidays, Leave Types, Balances & Requests
create table if not exists public.holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null,
  name text not null check (char_length(trim(name)) > 0),
  optional_flag boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create table if not exists public.leave_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_]{2,12}$'),
  name text not null check (char_length(trim(name)) > 0),
  annual_quota numeric(5,1) not null default 12.0 check (annual_quota >= 0),
  carry_forward boolean not null default false,
  is_paid boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

insert into public.leave_types (code, name, annual_quota, carry_forward, is_paid) values
  ('CL', 'Casual Leave', 12.0, false, true),
  ('SL', 'Sick Leave', 8.0, false, true),
  ('EL', 'Earned Leave', 15.0, true, true),
  ('LOP', 'Loss of Pay', 0.0, false, false)
on conflict (code) do nothing;

create table if not exists public.leave_balances (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  leave_type_id uuid not null references public.leave_types(id) on delete cascade,
  leave_year integer not null default extract(year from current_date)::integer,
  allocated_days numeric(6,1) not null default 0.0 check (allocated_days >= 0),
  used_days numeric(6,1) not null default 0.0 check (used_days >= 0),
  available_days numeric(6,1) generated always as (round(allocated_days - used_days, 1)) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (employee_id, leave_type_id, leave_year)
);

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  leave_type_id uuid not null references public.leave_types(id),
  start_date date not null,
  end_date date not null,
  days_count numeric(5,1) not null check (days_count > 0),
  reason text not null check (char_length(trim(reason)) > 0),
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  decision_note text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  check (end_date >= start_date)
);

-- 5. Staff Expense Claims
create table if not exists public.expense_claims (
  id uuid primary key default gen_random_uuid(),
  claim_number text not null unique,
  employee_id uuid not null references public.employees(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  claim_date date not null default current_date,
  category text not null default 'Site Misc' check (
    category in ('Travel', 'Material', 'Meals', 'Printing', 'Site Misc', 'Other')
  ),
  description text not null check (char_length(trim(description)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  receipt_path text,
  status text not null default 'Submitted' check (
    status in ('Draft', 'Submitted', 'Approved', 'Paid', 'Rejected')
  ),
  payment_method text not null default 'Bank' check (payment_method in ('Bank', 'Cash')),
  submitted_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  decision_note text,
  voucher_id uuid references public.vouchers(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_leave_requests_emp on public.leave_requests (employee_id, created_at desc) where archived_at is null;
create index if not exists idx_expense_claims_emp on public.expense_claims (employee_id, created_at desc) where archived_at is null;
create index if not exists idx_expense_claims_status on public.expense_claims (status) where archived_at is null;

-- Enable RLS & attach updated_at + audit_log triggers
alter table public.shifts enable row level security;
alter table public.employees enable row level security;
alter table public.employee_documents enable row level security;
alter table public.holidays enable row level security;
alter table public.leave_types enable row level security;
alter table public.leave_balances enable row level security;
alter table public.leave_requests enable row level security;
alter table public.expense_claims enable row level security;

drop trigger if exists trg_shifts_set_updated_at on public.shifts;
create trigger trg_shifts_set_updated_at before update on public.shifts for each row execute function public.set_updated_at();

drop trigger if exists trg_employees_set_updated_at on public.employees;
create trigger trg_employees_set_updated_at before update on public.employees for each row execute function public.set_updated_at();
drop trigger if exists trg_employees_audit on public.employees;
create trigger trg_employees_audit after insert or update or delete on public.employees for each row execute function public.log_audit();

drop trigger if exists trg_employee_documents_set_updated_at on public.employee_documents;
create trigger trg_employee_documents_set_updated_at before update on public.employee_documents for each row execute function public.set_updated_at();
drop trigger if exists trg_employee_documents_audit on public.employee_documents;
create trigger trg_employee_documents_audit after insert or update or delete on public.employee_documents for each row execute function public.log_audit();

drop trigger if exists trg_holidays_set_updated_at on public.holidays;
create trigger trg_holidays_set_updated_at before update on public.holidays for each row execute function public.set_updated_at();
drop trigger if exists trg_leave_types_set_updated_at on public.leave_types;
create trigger trg_leave_types_set_updated_at before update on public.leave_types for each row execute function public.set_updated_at();
drop trigger if exists trg_leave_balances_set_updated_at on public.leave_balances;
create trigger trg_leave_balances_set_updated_at before update on public.leave_balances for each row execute function public.set_updated_at();

drop trigger if exists trg_leave_requests_set_updated_at on public.leave_requests;
create trigger trg_leave_requests_set_updated_at before update on public.leave_requests for each row execute function public.set_updated_at();
drop trigger if exists trg_leave_requests_audit on public.leave_requests;
create trigger trg_leave_requests_audit after insert or update or delete on public.leave_requests for each row execute function public.log_audit();

drop trigger if exists trg_expense_claims_set_updated_at on public.expense_claims;
create trigger trg_expense_claims_set_updated_at before update on public.expense_claims for each row execute function public.set_updated_at();
drop trigger if exists trg_expense_claims_audit on public.expense_claims;
create trigger trg_expense_claims_audit after insert or update or delete on public.expense_claims for each row execute function public.log_audit();

-- 6. Self-Approval & Balance Deduction Triggers ("Nobody approves their own request")
create or replace function public.guard_leave_self_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_user uuid;
  v_emp_name text;
  v_quota numeric(5,1);
  v_year integer;
begin
  if new.status in ('Approved', 'Rejected') and old.status is distinct from new.status then
    select user_id, full_name into v_emp_user, v_emp_name
    from public.employees where id = new.employee_id;

    if auth.uid() is not null and (auth.uid() = v_emp_user or auth.uid() = old.created_by) then
      raise exception 'Nobody may approve or reject their own leave request.';
    end if;

    if auth.uid() is not null and not public.has_permission('hr_attendance_leave', 'approve') then
      raise exception 'You do not have permission to approve leave requests.';
    end if;

    new.approved_by := coalesce(new.approved_by, auth.uid());
    new.approved_at := coalesce(new.approved_at, timezone('utc', now()));

    if new.status = 'Approved' and old.status <> 'Approved' then
      v_year := extract(year from new.start_date)::integer;
      select annual_quota into v_quota from public.leave_types where id = new.leave_type_id;

      insert into public.leave_balances (employee_id, leave_type_id, leave_year, allocated_days, used_days, created_by)
      values (new.employee_id, new.leave_type_id, v_year, coalesce(v_quota, 0.0), new.days_count, auth.uid())
      on conflict (employee_id, leave_type_id, leave_year) do update
        set used_days = public.leave_balances.used_days + excluded.used_days;
    end if;

    if v_emp_user is not null then
      perform public.emit_notification(
        v_emp_user,
        'leave_decision',
        'Leave ' || new.status || ' (' || new.days_count || 'd)',
        coalesce(new.decision_note, new.start_date::text || ' to ' || new.end_date::text),
        '/hr',
        'leave_decision_' || new.id || '_' || new.status
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_leave_requests_guard_approval on public.leave_requests;
create trigger trg_leave_requests_guard_approval
  before update on public.leave_requests
  for each row execute function public.guard_leave_self_approval();

create or replace function public.guard_claim_self_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_user uuid;
  v_limit numeric(12,2);
  v_has_unlimited boolean := false;
begin
  if old.status = 'Paid' and new.status is distinct from 'Paid' then
    raise exception 'Paid expense claim % is locked.', old.claim_number;
  end if;

  if new.status in ('Approved', 'Rejected') and old.status is distinct from new.status then
    select user_id into v_emp_user from public.employees where id = new.employee_id;

    if auth.uid() is not null and (
      auth.uid() = v_emp_user
      or auth.uid() = old.submitted_by
      or auth.uid() = old.created_by
    ) then
      raise exception 'Nobody may approve or reject their own expense claim.';
    end if;

    if auth.uid() is not null and not public.has_permission('hr_claims', 'approve') then
      raise exception 'You do not have permission to approve expense claims.';
    end if;

    if auth.uid() is not null and new.status = 'Approved' and not public.is_owner() then
      select coalesce(bool_or(al.max_amount is null), false), max(al.max_amount)
      into v_has_unlimited, v_limit
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.approval_limits al on al.role_id = r.id and al.archived_at is null
      where ur.user_id = auth.uid()
        and ur.archived_at is null
        and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
        and r.active = true and r.archived_at is null
        and al.doc_kind = 'expense_claim';

      if not v_has_unlimited and v_limit is not null and new.amount > v_limit then
        raise exception 'Expense claim (%) exceeds your role approval limit (%); Owner approval required.',
          new.amount, v_limit;
      end if;
    end if;

    new.approved_by := coalesce(new.approved_by, auth.uid());
    new.approved_at := coalesce(new.approved_at, timezone('utc', now()));

    if v_emp_user is not null then
      perform public.emit_notification(
        v_emp_user,
        'claim_decision',
        'Claim ' || new.claim_number || ' ' || new.status,
        new.category || ' · ' || new.amount::text,
        '/hr',
        'claim_decision_' || new.id || '_' || new.status
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_expense_claims_guard_approval on public.expense_claims;
create trigger trg_expense_claims_guard_approval
  before update on public.expense_claims
  for each row execute function public.guard_claim_self_approval();

-- 7. Extend post_from_event() with 'expense_claim' & reuse attendance via hr_attendance_register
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
  v_inv public.invoices%rowtype;
  v_rb public.running_bills%rowtype;
  v_pay public.payments%rowtype;
  v_bill public.vendor_bills%rowtype;
  v_pc public.petty_cash_entries%rowtype;
  v_grn public.grn%rowtype;
  v_sm public.stock_movements%rowtype;
  v_claim public.expense_claims%rowtype;
  v_proj public.projects%rowtype;
  v_party_id uuid;
  v_net_rev numeric(12,2);
  v_other_tax numeric(12,2);
  v_grn_value numeric(12,2);
  v_issue_cost numeric(12,2);
  v_net_ar numeric(12,2);
begin
  if auth.uid() is not null and not (
    public.is_owner_or_manager()
    or public.has_permission('accounts', 'edit')
    or (p_source_type = 'expense_claim' and public.has_permission('hr_claims', 'approve'))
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
  select id into v_ap from public.accounts where code = '2010';
  select id into v_bank from public.accounts where code = '1030';
  select id into v_cash from public.accounts where code = '1010';
  select id into v_petty from public.accounts where code = '1020';
  select id into v_rev from public.accounts where code = '4010';
  select id into v_cost from public.accounts where code = '5010';
  select id into v_inv_asset from public.accounts where code = '1120';
  select id into v_accrued from public.accounts where code = '2040';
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
      public.next_voucher_number('Sales'),
      'Sales',
      coalesce(v_inv.created_at::date, current_date),
      v_inv.project_id,
      v_party_id,
      'Draft',
      'Client Invoice ' || v_inv.invoice_number,
      'invoice',
      v_inv.id,
      auth.uid()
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
      public.next_voucher_number('Sales'),
      'Sales',
      coalesce(v_rb.created_at::date, current_date),
      v_rb.project_id,
      v_party_id,
      'Draft',
      'Running Bill ' || v_rb.bill_number || ' (with Retention)',
      'running_bill',
      v_rb.id,
      auth.uid()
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
      public.next_voucher_number('Receipt'),
      'Receipt',
      v_pay.paid_at,
      v_inv.project_id,
      v_party_id,
      'Draft',
      'Payment for ' || coalesce(v_inv.invoice_number, 'Invoice') || ' (' || v_pay.method || ')',
      'payment',
      v_pay.id,
      auth.uid()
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
      public.next_voucher_number('Purchase'),
      'Purchase',
      v_bill.bill_date,
      v_bill.project_id,
      v_party_id,
      'Draft',
      'Vendor Bill ' || v_bill.bill_number,
      'vendor_bill',
      v_bill.id,
      auth.uid()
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
      public.next_voucher_number('Payment'),
      'Payment',
      current_date,
      v_bill.project_id,
      v_party_id,
      'Draft',
      'Vendor Payment — ' || v_bill.bill_number,
      'vendor_payment',
      v_bill.id,
      auth.uid()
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
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'),
      'Journal',
      v_grn.received_date,
      v_grn.project_id,
      'Draft',
      'GRN Goods Receipt Accrual — ' || v_grn.grn_number,
      'grn',
      v_grn.id,
      auth.uid()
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
    select coalesce(avg(nullif(pol.unit_cost, 0)), 0.00)
    into v_issue_cost
    from public.po_lines pol
    where pol.product_id is not distinct from v_sm.product_id and pol.archived_at is null;
    v_issue_cost := round(v_sm.quantity * v_issue_cost, 2);
    if v_issue_cost <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'),
      'Journal',
      v_sm.created_at::date,
      v_sm.project_id,
      'Draft',
      'Site Stock Issued — ' || v_sm.item_name,
      'stock_issue',
      v_sm.id,
      auth.uid()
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
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number(case when v_pc.entry_type = 'Top-up' then 'Contra' else 'Payment' end),
      case when v_pc.entry_type = 'Top-up' then 'Contra' else 'Payment' end,
      v_pc.entry_date,
      v_pc.project_id,
      'Draft',
      'Petty Cash ' || v_pc.entry_type || ': ' || v_pc.description,
      'petty_cash',
      v_pc.id,
      auth.uid()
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
    if not found or v_claim.status not in ('Approved', 'Paid') or coalesce(v_claim.amount, 0) <= 0 then
      return null;
    end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Payment'),
      'Payment',
      current_date,
      v_claim.project_id,
      'Draft',
      'Expense Claim ' || v_claim.claim_number || ': ' || v_claim.description,
      'expense_claim',
      v_claim.id,
      auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
    values
      (
        v_voucher_id,
        case when v_claim.project_id is not null then v_site_exp else v_overhead end,
        v_claim.project_id,
        v_claim.amount,
        0,
        v_claim.category || ' reimbursement',
        auth.uid()
      ),
      (
        v_voucher_id,
        case when v_claim.payment_method = 'Cash' then v_cash else v_bank end,
        v_claim.project_id,
        0,
        v_claim.amount,
        'Claim paid via ' || v_claim.payment_method,
        auth.uid()
      );

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.expense_claims set status = 'Paid', voucher_id = v_voucher_id where id = v_claim.id;
    return v_voucher_id;
  end if;

  return null;
end;
$$;

-- Reuse attendance table for HR shift & late-mark register
drop view if exists public.hr_attendance_register;
create or replace view public.hr_attendance_register
with (security_invoker = true) as
select
  a.id,
  a.user_id,
  e.id as employee_id,
  coalesce(e.full_name, pr.full_name) as full_name,
  coalesce(e.department, 'Studio') as department,
  a.work_mode,
  a.project_id,
  a.check_in_at,
  a.check_out_at,
  a.duration_minutes,
  a.auto_closed,
  s.name as shift_name,
  s.start_time as shift_start,
  s.grace_minutes,
  (
    (timezone(coalesce((select timezone from public.settings where archived_at is null limit 1), 'Asia/Kolkata'), a.check_in_at))::time
    > (coalesce(s.start_time, '10:00:00'::time) + make_interval(mins => coalesce(s.grace_minutes, 15)))
  ) as is_late
from public.attendance a
left join public.profiles pr on pr.id = a.user_id
left join public.employees e on e.user_id = a.user_id and e.archived_at is null
left join public.shifts s on s.id = coalesce(e.shift_id, (select id from public.shifts where is_default = true and archived_at is null limit 1))
where a.archived_at is null;

grant select on public.hr_attendance_register to authenticated;

-- 8. RLS Policies Protected by has_permission()
-- Attendance select policy upgrade (keep own + Owner/Manager + HR/Accountant via hr_attendance_leave.view)
drop policy if exists "attendance_select_scoped" on public.attendance;
create policy "attendance_select_scoped"
  on public.attendance for select to authenticated
  using (
    user_id = auth.uid()
    or public.has_permission('hr_attendance_leave', 'view', user_id, project_id)
  );

-- Shifts & Holidays & Leave Types
drop policy if exists "shifts_select_auth" on public.shifts;
create policy "shifts_select_auth" on public.shifts for select to authenticated using (archived_at is null);
drop policy if exists "shifts_write_hr" on public.shifts;
create policy "shifts_write_hr" on public.shifts for all to authenticated
  using (public.has_permission('hr_attendance_leave', 'edit'))
  with check (public.has_permission('hr_attendance_leave', 'edit'));

drop policy if exists "holidays_select_auth" on public.holidays;
create policy "holidays_select_auth" on public.holidays for select to authenticated using (archived_at is null);
drop policy if exists "holidays_write_hr" on public.holidays;
create policy "holidays_write_hr" on public.holidays for all to authenticated
  using (public.has_permission('hr_attendance_leave', 'edit'))
  with check (public.has_permission('hr_attendance_leave', 'edit'));

drop policy if exists "leave_types_select_auth" on public.leave_types;
create policy "leave_types_select_auth" on public.leave_types for select to authenticated using (archived_at is null);
drop policy if exists "leave_types_write_hr" on public.leave_types;
create policy "leave_types_write_hr" on public.leave_types for all to authenticated
  using (public.has_permission('hr_attendance_leave', 'edit'))
  with check (public.has_permission('hr_attendance_leave', 'edit'));

-- Employees (Owner/HR/Manager/Accountant see all; staff see only own linked row)
drop policy if exists "employees_select_perm" on public.employees;
create policy "employees_select_perm" on public.employees for select to authenticated
  using (
    archived_at is null
    and public.has_permission('hr_employees', 'view', coalesce(user_id, created_by, '00000000-0000-0000-0000-000000000000'::uuid), null)
  );
drop policy if exists "employees_write_perm" on public.employees;
create policy "employees_write_perm" on public.employees for all to authenticated
  using (public.has_permission('hr_employees', 'edit', coalesce(user_id, created_by, '00000000-0000-0000-0000-000000000000'::uuid), null))
  with check (public.has_permission('hr_employees', 'add', coalesce(user_id, created_by, '00000000-0000-0000-0000-000000000000'::uuid), null));

-- Employee Documents
drop policy if exists "employee_documents_select_perm" on public.employee_documents;
create policy "employee_documents_select_perm" on public.employee_documents for select to authenticated
  using (
    archived_at is null
    and exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and public.has_permission('hr_employees', 'view', coalesce(e.user_id, e.created_by, '00000000-0000-0000-0000-000000000000'::uuid), null)
    )
  );
drop policy if exists "employee_documents_write_perm" on public.employee_documents;
create policy "employee_documents_write_perm" on public.employee_documents for all to authenticated
  using (public.has_permission('hr_employees', 'edit'))
  with check (public.has_permission('hr_employees', 'add'));

-- Leave Balances
drop policy if exists "leave_balances_select_perm" on public.leave_balances;
create policy "leave_balances_select_perm" on public.leave_balances for select to authenticated
  using (
    archived_at is null
    and exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and public.has_permission('hr_attendance_leave', 'view', coalesce(e.user_id, e.created_by, '00000000-0000-0000-0000-000000000000'::uuid), null)
    )
  );
drop policy if exists "leave_balances_write_perm" on public.leave_balances;
create policy "leave_balances_write_perm" on public.leave_balances for all to authenticated
  using (public.has_permission('hr_attendance_leave', 'edit'))
  with check (public.has_permission('hr_attendance_leave', 'edit'));

-- Leave Requests
drop policy if exists "leave_requests_select_perm" on public.leave_requests;
create policy "leave_requests_select_perm" on public.leave_requests for select to authenticated
  using (
    archived_at is null
    and exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and public.has_permission('hr_attendance_leave', 'view', coalesce(e.user_id, e.created_by, '00000000-0000-0000-0000-000000000000'::uuid), null)
    )
  );
drop policy if exists "leave_requests_insert_perm" on public.leave_requests;
create policy "leave_requests_insert_perm" on public.leave_requests for insert to authenticated
  with check (
    exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and public.has_permission('hr_attendance_leave', 'add', coalesce(e.user_id, auth.uid()), null)
    )
  );
drop policy if exists "leave_requests_update_perm" on public.leave_requests;
create policy "leave_requests_update_perm" on public.leave_requests for update to authenticated
  using (
    exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and (
          e.user_id = auth.uid()
          or public.has_permission('hr_attendance_leave', 'approve', coalesce(e.user_id, e.created_by), null)
        )
    )
  )
  with check (
    exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and (
          e.user_id = auth.uid()
          or public.has_permission('hr_attendance_leave', 'approve', coalesce(e.user_id, e.created_by), null)
        )
    )
  );

-- Expense Claims
drop policy if exists "expense_claims_select_perm" on public.expense_claims;
create policy "expense_claims_select_perm" on public.expense_claims for select to authenticated
  using (
    archived_at is null
    and exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and public.has_permission('hr_claims', 'view', coalesce(e.user_id, e.created_by, '00000000-0000-0000-0000-000000000000'::uuid), project_id)
    )
  );
drop policy if exists "expense_claims_insert_perm" on public.expense_claims;
create policy "expense_claims_insert_perm" on public.expense_claims for insert to authenticated
  with check (
    exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and public.has_permission('hr_claims', 'add', coalesce(e.user_id, auth.uid()), project_id)
    )
  );
drop policy if exists "expense_claims_update_perm" on public.expense_claims;
create policy "expense_claims_update_perm" on public.expense_claims for update to authenticated
  using (
    exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and (
          (e.user_id = auth.uid() and status in ('Draft', 'Submitted'))
          or public.has_permission('hr_claims', 'approve', coalesce(e.user_id, e.created_by), project_id)
        )
    )
  )
  with check (
    exists (
      select 1 from public.employees e
      where e.id = employee_id
        and e.archived_at is null
        and (
          e.user_id = auth.uid()
          or public.has_permission('hr_claims', 'approve', coalesce(e.user_id, e.created_by), project_id)
        )
    )
  );
