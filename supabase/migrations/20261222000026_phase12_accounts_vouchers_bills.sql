-- Phase 12: Double-Entry Accounting Core, Chart of Accounts, Balanced Vouchers,
-- post_from_event(), Bank Reconciliation, 3-Way Match Vendor Bills & Petty Cash (PRD v2.1 Sections 13.4, 19)

-- ============================================================================
-- 0. Manager Bill Approval Ceiling on Settings
-- ============================================================================
alter table public.settings
  add column if not exists manager_bill_approval_limit numeric(12,2) not null default 200000.00
  check (manager_bill_approval_limit >= 0);

-- ============================================================================
-- 1. Financial Years & Accounting Periods (Open / Locked)
-- ============================================================================
create table if not exists public.fin_years (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (char_length(trim(label)) > 0),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  is_active boolean not null default true,
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.fin_years enable row level security;

drop policy if exists "fin_years_admin_only" on public.fin_years;
create policy "fin_years_admin_only"
  on public.fin_years for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_fin_years_set_updated_at on public.fin_years;
create trigger trg_fin_years_set_updated_at
  before update on public.fin_years for each row execute function public.set_updated_at();

create table if not exists public.periods (
  id uuid primary key default gen_random_uuid(),
  fin_year_id uuid not null references public.fin_years(id) on delete cascade,
  label text not null check (char_length(trim(label)) > 0),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  status text not null default 'Open' check (status in ('Open', 'Locked')),
  locked_at timestamptz,
  locked_by uuid references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (fin_year_id, start_date)
);

alter table public.periods enable row level security;

drop policy if exists "periods_admin_only" on public.periods;
create policy "periods_admin_only"
  on public.periods for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_periods_set_updated_at on public.periods;
create trigger trg_periods_set_updated_at
  before update on public.periods for each row execute function public.set_updated_at();

-- ============================================================================
-- 2. Chart of Accounts & Unified Party Sub-Ledger
-- ============================================================================
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(trim(code)) > 0),
  name text not null check (char_length(trim(name)) > 0),
  account_group text not null check (account_group in ('Asset', 'Liability', 'Equity', 'Income', 'Expense')),
  parent_id uuid references public.accounts(id) on delete set null,
  normal_balance text not null check (normal_balance in ('Debit', 'Credit')),
  is_system boolean not null default false,
  opening_balance numeric(12,2) not null default 0.00 check (opening_balance >= 0),
  opening_side text not null default 'Debit' check (opening_side in ('Debit', 'Credit')),
  gst_tag text check (gst_tag is null or gst_tag in ('InputGST', 'OutputCGST', 'OutputSGST', 'OutputIGST')),
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.accounts enable row level security;

drop policy if exists "accounts_admin_only" on public.accounts;
create policy "accounts_admin_only"
  on public.accounts for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_accounts_set_updated_at on public.accounts;
create trigger trg_accounts_set_updated_at
  before update on public.accounts for each row execute function public.set_updated_at();

create or replace function public.guard_system_account_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.is_system and (tg_op = 'DELETE' or new.archived_at is distinct from old.archived_at) then
    raise exception 'System control account % (%) cannot be archived or deleted.', old.code, old.name;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_accounts_guard_system on public.accounts;
create trigger trg_accounts_guard_system
  before update or delete on public.accounts
  for each row execute function public.guard_system_account_delete();

create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('Client', 'Vendor', 'Employee')),
  client_id uuid unique references public.clients(id) on delete set null,
  vendor_id uuid unique references public.vendors(id) on delete set null,
  profile_id uuid unique references public.profiles(id) on delete set null,
  name text not null check (char_length(trim(name)) > 0),
  gstin text,
  state text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.parties enable row level security;

drop policy if exists "parties_admin_only" on public.parties;
create policy "parties_admin_only"
  on public.parties for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_parties_set_updated_at on public.parties;
create trigger trg_parties_set_updated_at
  before update on public.parties for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. Vouchers & Voucher Lines (Strict Double-Entry + Period Lock)
-- ============================================================================
create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  voucher_number text not null unique check (char_length(trim(voucher_number)) > 0),
  voucher_type text not null check (
    voucher_type in ('Sales', 'Purchase', 'Receipt', 'Payment', 'Contra', 'Journal', 'Credit Note', 'Debit Note')
  ),
  voucher_date date not null default current_date,
  period_id uuid references public.periods(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  party_id uuid references public.parties(id) on delete set null,
  status text not null default 'Draft' check (status in ('Draft', 'Posted', 'Reversed')),
  narration text,
  source_type text,
  source_id uuid,
  reversed_voucher_id uuid references public.vouchers(id) on delete set null,
  reversal_reason text,
  posted_by uuid references auth.users(id),
  posted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_vouchers_date_status on public.vouchers (voucher_date desc, status) where archived_at is null;
create unique index if not exists uniq_vouchers_source_active
  on public.vouchers (source_type, source_id)
  where source_type is not null and source_id is not null and status <> 'Reversed' and archived_at is null;

alter table public.vouchers enable row level security;

drop policy if exists "vouchers_admin_only" on public.vouchers;
create policy "vouchers_admin_only"
  on public.vouchers for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_vouchers_set_updated_at on public.vouchers;
create trigger trg_vouchers_set_updated_at
  before update on public.vouchers for each row execute function public.set_updated_at();

drop trigger if exists trg_vouchers_audit on public.vouchers;
create trigger trg_vouchers_audit
  after insert or update or delete on public.vouchers
  for each row execute function public.log_audit();

create table if not exists public.voucher_lines (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  account_id uuid not null references public.accounts(id),
  party_id uuid references public.parties(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  debit numeric(12,2) not null default 0.00 check (debit >= 0),
  credit numeric(12,2) not null default 0.00 check (credit >= 0),
  line_narration text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  check (not (debit > 0 and credit > 0)),
  check (debit > 0 or credit > 0)
);

create index if not exists idx_voucher_lines_voucher on public.voucher_lines (voucher_id) where archived_at is null;
create index if not exists idx_voucher_lines_account on public.voucher_lines (account_id) where archived_at is null;

alter table public.voucher_lines enable row level security;

drop policy if exists "voucher_lines_admin_only" on public.voucher_lines;
create policy "voucher_lines_admin_only"
  on public.voucher_lines for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_voucher_lines_set_updated_at on public.voucher_lines;
create trigger trg_voucher_lines_set_updated_at
  before update on public.voucher_lines for each row execute function public.set_updated_at();

-- Deferred Balance Trigger (enforces sum(debit) = sum(credit) on commit)
create or replace function public.enforce_voucher_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_voucher_id uuid;
  v_voucher public.vouchers%rowtype;
  v_line_count integer;
  v_debit numeric(12,2);
  v_credit numeric(12,2);
begin
  v_voucher_id := coalesce(
    case when tg_table_name = 'vouchers' then coalesce(new.id, old.id) else coalesce(new.voucher_id, old.voucher_id) end
  );
  if v_voucher_id is null then
    return null;
  end if;

  select * into v_voucher from public.vouchers where id = v_voucher_id and archived_at is null;
  if not found then
    return null;
  end if;

  select count(*), coalesce(sum(debit), 0.00), coalesce(sum(credit), 0.00)
  into v_line_count, v_debit, v_credit
  from public.voucher_lines
  where voucher_id = v_voucher_id and archived_at is null;

  if v_voucher.status = 'Posted' and v_line_count < 2 then
    raise exception 'Posted voucher % must have at least 2 lines.', v_voucher.voucher_number;
  end if;

  if v_line_count > 0 and round(v_debit, 2) <> round(v_credit, 2) then
    raise exception 'Voucher % is unbalanced: debits (%) <> credits (%).',
      v_voucher.voucher_number, v_debit, v_credit;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_vouchers_enforce_balance on public.vouchers;
create constraint trigger trg_vouchers_enforce_balance
  after insert or update on public.vouchers
  deferrable initially deferred
  for each row execute function public.enforce_voucher_balance();

drop trigger if exists trg_voucher_lines_enforce_balance on public.voucher_lines;
create constraint trigger trg_voucher_lines_enforce_balance
  after insert or update or delete on public.voucher_lines
  deferrable initially deferred
  for each row execute function public.enforce_voucher_balance();

-- Period-Lock & Immutability Guard for Posted/Reversed Vouchers
create or replace function public.block_posted_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parent public.vouchers%rowtype;
  v_locked_label text;
  v_date date;
begin
  if tg_table_name = 'vouchers' then
    if tg_op in ('UPDATE', 'DELETE') then
      if old.status in ('Posted', 'Reversed') then
        if tg_op = 'UPDATE'
          and coalesce(current_setting('app.allow_voucher_reversal', true), '') = 'on'
          and old.status = 'Posted'
          and new.status = 'Reversed' then
          return new;
        end if;
        raise exception 'Posted or reversed voucher % is immutable; use Reverse Voucher instead.', old.voucher_number;
      end if;
    end if;

    v_date := coalesce(new.voucher_date, old.voucher_date);
    select label into v_locked_label
    from public.periods
    where v_date between start_date and end_date
      and status = 'Locked'
      and archived_at is null
    limit 1;
    if v_locked_label is not null then
      raise exception 'Period % is locked; vouchers cannot be saved or modified for %.', v_locked_label, v_date;
    end if;

    if tg_op in ('INSERT', 'UPDATE') and new.period_id is null then
      select id into new.period_id
      from public.periods
      where new.voucher_date between start_date and end_date
        and archived_at is null
      limit 1;
    end if;

    if tg_op = 'UPDATE' and new.status = 'Posted' and old.status = 'Draft' then
      new.posted_at := coalesce(new.posted_at, timezone('utc', now()));
      new.posted_by := coalesce(new.posted_by, auth.uid());
    end if;
    return coalesce(new, old);
  else
    select * into v_parent from public.vouchers where id = coalesce(new.voucher_id, old.voucher_id);
    if v_parent.status in ('Posted', 'Reversed') then
      raise exception 'Cannot modify lines of posted/reversed voucher %.', v_parent.voucher_number;
    end if;
    select label into v_locked_label
    from public.periods
    where v_parent.voucher_date between start_date and end_date
      and status = 'Locked'
      and archived_at is null
    limit 1;
    if v_locked_label is not null then
      raise exception 'Period % is locked; lines cannot be modified.', v_locked_label;
    end if;
    return coalesce(new, old);
  end if;
end;
$$;

drop trigger if exists trg_vouchers_block_posted_edit on public.vouchers;
create trigger trg_vouchers_block_posted_edit
  before insert or update or delete on public.vouchers
  for each row execute function public.block_posted_edit();

drop trigger if exists trg_voucher_lines_block_posted_edit on public.voucher_lines;
create trigger trg_voucher_lines_block_posted_edit
  before insert or update or delete on public.voucher_lines
  for each row execute function public.block_posted_edit();

-- ============================================================================
-- 4. Bank Reconciliation, 3-Way Match Vendor Bills & Petty Cash
-- ============================================================================
create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id),
  bank_name text not null check (char_length(trim(bank_name)) > 0),
  account_last4 text,
  ifsc_code text,
  opening_balance numeric(12,2) not null default 0.00,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.bank_accounts enable row level security;

drop policy if exists "bank_accounts_admin_only" on public.bank_accounts;
create policy "bank_accounts_admin_only"
  on public.bank_accounts for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  bank_account_id uuid not null references public.bank_accounts(id) on delete cascade,
  txn_date date not null,
  description text not null check (char_length(trim(description)) > 0),
  reference text,
  debit numeric(12,2) not null default 0.00 check (debit >= 0),
  credit numeric(12,2) not null default 0.00 check (credit >= 0),
  matched_voucher_id uuid references public.vouchers(id) on delete set null,
  reconciled_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.bank_statement_lines enable row level security;

drop policy if exists "bank_statement_lines_admin_only" on public.bank_statement_lines;
create policy "bank_statement_lines_admin_only"
  on public.bank_statement_lines for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_bank_statement_lines_set_updated_at on public.bank_statement_lines;
create trigger trg_bank_statement_lines_set_updated_at
  before update on public.bank_statement_lines for each row execute function public.set_updated_at();

create table if not exists public.vendor_bills (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id),
  project_id uuid references public.projects(id) on delete set null,
  po_id uuid references public.purchase_orders(id) on delete set null,
  grn_id uuid references public.grn(id) on delete set null,
  bill_number text not null check (char_length(trim(bill_number)) > 0),
  bill_date date not null default current_date,
  due_date date,
  subtotal numeric(12,2) not null default 0.00 check (subtotal >= 0),
  tax_amount numeric(12,2) not null default 0.00 check (tax_amount >= 0),
  total_amount numeric(12,2) not null default 0.00 check (total_amount >= 0),
  paid_amount numeric(12,2) not null default 0.00 check (paid_amount >= 0),
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved', 'Paid', 'Rejected')),
  submitted_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  voucher_id uuid references public.vouchers(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.vendor_bills enable row level security;

drop policy if exists "vendor_bills_admin_only" on public.vendor_bills;
create policy "vendor_bills_admin_only"
  on public.vendor_bills for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_vendor_bills_set_updated_at on public.vendor_bills;
create trigger trg_vendor_bills_set_updated_at
  before update on public.vendor_bills for each row execute function public.set_updated_at();

create table if not exists public.vendor_bill_lines (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.vendor_bills(id) on delete cascade,
  po_line_id uuid references public.po_lines(id) on delete set null,
  grn_line_id uuid references public.grn_lines(id) on delete set null,
  description text not null check (char_length(trim(description)) > 0),
  ordered_qty numeric(12,3) not null default 0,
  received_qty numeric(12,3) not null default 0,
  billed_qty numeric(12,3) not null check (billed_qty >= 0),
  unit_rate numeric(12,2) not null check (unit_rate >= 0),
  tax_pct numeric(5,2) not null default 18.00 check (tax_pct >= 0),
  line_subtotal numeric(12,2) generated always as (round(billed_qty * unit_rate, 2)) stored,
  line_tax numeric(12,2) generated always as (round((billed_qty * unit_rate) * (tax_pct / 100.0), 2)) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.vendor_bill_lines enable row level security;

drop policy if exists "vendor_bill_lines_admin_only" on public.vendor_bill_lines;
create policy "vendor_bill_lines_admin_only"
  on public.vendor_bill_lines for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

create table if not exists public.bill_approvals (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.vendor_bills(id) on delete cascade,
  approver_id uuid references auth.users(id),
  decision text not null check (decision in ('Approved', 'Rejected')),
  notes text,
  decided_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.bill_approvals enable row level security;

drop policy if exists "bill_approvals_admin_only" on public.bill_approvals;
create policy "bill_approvals_admin_only"
  on public.bill_approvals for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

-- 4-Eyes Creator != Approver & Manager Limit Guard on Vendor Bill Approval
create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'manager', false);
$$;

revoke all on function public.is_manager() from public;
grant execute on function public.is_manager() to authenticated;

create or replace function public.guard_vendor_bill_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_limit numeric(12,2);
begin
  if new.status = 'Approved' and old.status is distinct from 'Approved' then
    v_creator := coalesce(old.submitted_by, old.created_by);
    if auth.uid() is not null and v_creator is not null and auth.uid() = v_creator then
      raise exception 'Creator cannot approve their own vendor bill (4-eyes separation required).';
    end if;

    if auth.uid() is not null and public.is_manager() then
      select coalesce(manager_bill_approval_limit, 200000.00)
      into v_limit
      from public.settings
      where archived_at is null
      limit 1;
      v_limit := coalesce(v_limit, 200000.00);
      if new.total_amount > v_limit then
        raise exception 'Bill total (%) exceeds Manager approval limit (%); Owner approval required.',
          new.total_amount, v_limit;
      end if;
    end if;

    new.approved_by := coalesce(new.approved_by, auth.uid());
    new.approved_at := coalesce(new.approved_at, timezone('utc', now()));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_vendor_bills_guard_approval on public.vendor_bills;
create trigger trg_vendor_bills_guard_approval
  before update on public.vendor_bills
  for each row execute function public.guard_vendor_bill_approval();

create table if not exists public.petty_cash_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  entry_date date not null default current_date,
  entry_type text not null check (entry_type in ('Top-up', 'Expense')),
  description text not null check (char_length(trim(description)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  receipt_path text,
  voucher_id uuid references public.vouchers(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.petty_cash_entries enable row level security;

drop policy if exists "petty_cash_entries_admin_only" on public.petty_cash_entries;
create policy "petty_cash_entries_admin_only"
  on public.petty_cash_entries for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_petty_cash_entries_set_updated_at on public.petty_cash_entries;
create trigger trg_petty_cash_entries_set_updated_at
  before update on public.petty_cash_entries for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. Seed Starter Indian Interior Chart of Accounts & Open Periods
-- ============================================================================
create or replace function public.seed_chart_of_accounts()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_yr integer := extract(year from current_date)::integer;
  v_mo integer := extract(month from current_date)::integer;
  v_fy_start date;
  v_fy_end date;
  v_fy_label text;
  v_fy_id uuid;
  v_m integer;
  v_p_start date;
  v_p_end date;
begin
  if auth.uid() is not null and not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can seed the Chart of Accounts.';
  end if;

  if v_mo >= 4 then
    v_fy_start := make_date(v_yr, 4, 1);
    v_fy_end := make_date(v_yr + 1, 3, 31);
    v_fy_label := 'FY ' || v_yr || '-' || lpad(((v_yr + 1) % 100)::text, 2, '0');
  else
    v_fy_start := make_date(v_yr - 1, 4, 1);
    v_fy_end := make_date(v_yr, 3, 31);
    v_fy_label := 'FY ' || (v_yr - 1) || '-' || lpad((v_yr % 100)::text, 2, '0');
  end if;

  insert into public.fin_years (label, start_date, end_date, is_active)
  values (v_fy_label, v_fy_start, v_fy_end, true)
  on conflict (label) do update set is_active = excluded.is_active
  returning id into v_fy_id;

  for v_m in 0..11 loop
    v_p_start := (v_fy_start + (v_m || ' months')::interval)::date;
    v_p_end := ((v_p_start + interval '1 month') - interval '1 day')::date;
    insert into public.periods (fin_year_id, label, start_date, end_date, status)
    values (v_fy_id, to_char(v_p_start, 'Mon YYYY'), v_p_start, v_p_end, 'Open')
    on conflict (fin_year_id, start_date) do nothing;
  end loop;

  insert into public.accounts (code, name, account_group, normal_balance, is_system, gst_tag)
  values
    ('1010', 'Cash in Hand', 'Asset', 'Debit', true, null),
    ('1020', 'Site Petty Cash', 'Asset', 'Debit', true, null),
    ('1030', 'Studio Bank Account', 'Asset', 'Debit', true, null),
    ('1110', 'Accounts Receivable — Clients', 'Asset', 'Debit', true, null),
    ('1120', 'Site Material Inventory', 'Asset', 'Debit', true, null),
    ('1130', 'Input GST Credit', 'Asset', 'Debit', true, 'InputGST'),
    ('1510', 'Furniture & Studio Equipment', 'Asset', 'Debit', false, null),
    ('2010', 'Accounts Payable — Vendors', 'Liability', 'Credit', true, null),
    ('2020', 'GRN Clearing Account', 'Liability', 'Credit', true, null),
    ('2030', 'Client Advances / Unearned Revenue', 'Liability', 'Credit', true, null),
    ('2110', 'Output CGST Payable', 'Liability', 'Credit', true, 'OutputCGST'),
    ('2120', 'Output SGST Payable', 'Liability', 'Credit', true, 'OutputSGST'),
    ('2130', 'Output IGST Payable', 'Liability', 'Credit', true, 'OutputIGST'),
    ('3010', 'Owner Capital', 'Equity', 'Credit', true, null),
    ('3020', 'Retained Earnings', 'Equity', 'Credit', true, null),
    ('4010', 'Interior Fit-Out & Project Revenue', 'Income', 'Credit', true, null),
    ('4020', 'Design & Consultancy Fees', 'Income', 'Credit', false, null),
    ('5010', 'Material Purchases & Direct Costs', 'Expense', 'Debit', true, null),
    ('5020', 'Subcontractor & Trade Labour', 'Expense', 'Debit', false, null),
    ('5030', 'Site Misc & Petty Cash Expenses', 'Expense', 'Debit', true, null),
    ('5040', 'Studio Overheads & Salaries', 'Expense', 'Debit', false, null)
  on conflict (code) do nothing;
end;
$$;

revoke all on function public.seed_chart_of_accounts() from public;
grant execute on function public.seed_chart_of_accounts() to authenticated;

select public.seed_chart_of_accounts();

-- ============================================================================
-- 6. Voucher Helpers: save_balanced_voucher, post_voucher, reverse_voucher, post_from_event
-- ============================================================================
create or replace function public.next_voucher_number(p_type text)
returns text
language sql
volatile
security definer
set search_path = public
as $$
  select upper(left(replace(p_type, ' ', ''), 3))
    || '-' || to_char(timezone('utc', now()), 'YYYYMMDD')
    || '-' || upper(substring(gen_random_uuid()::text, 1, 4));
$$;

create or replace function public.ensure_party_for_client(p_client_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_party_id uuid;
  v_name text;
  v_addr text;
begin
  if p_client_id is null then return null; end if;
  select id into v_party_id from public.parties where client_id = p_client_id limit 1;
  if v_party_id is not null then return v_party_id; end if;

  select name, billing_address into v_name, v_addr from public.clients where id = p_client_id;
  if v_name is null then return null; end if;

  insert into public.parties (kind, client_id, name, state)
  values ('Client', p_client_id, v_name, null)
  on conflict (client_id) do update set name = excluded.name
  returning id into v_party_id;
  return v_party_id;
end;
$$;

create or replace function public.ensure_party_for_vendor(p_vendor_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_party_id uuid;
  v_name text;
begin
  if p_vendor_id is null then return null; end if;
  select id into v_party_id from public.parties where vendor_id = p_vendor_id limit 1;
  if v_party_id is not null then return v_party_id; end if;

  select name into v_name from public.vendors where id = p_vendor_id;
  if v_name is null then return null; end if;

  insert into public.parties (kind, vendor_id, name)
  values ('Vendor', p_vendor_id, v_name)
  on conflict (vendor_id) do update set name = excluded.name
  returning id into v_party_id;
  return v_party_id;
end;
$$;

create or replace function public.save_balanced_voucher(
  p_voucher_type text,
  p_voucher_date date,
  p_narration text,
  p_project_id uuid,
  p_party_id uuid,
  p_post_now boolean,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_num text;
  v_line jsonb;
  v_dr numeric(12,2);
  v_cr numeric(12,2);
  v_cnt integer;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can create vouchers.';
  end if;

  v_num := public.next_voucher_number(p_voucher_type);

  insert into public.vouchers (
    voucher_number, voucher_type, voucher_date, project_id, party_id,
    status, narration, created_by
  ) values (
    v_num,
    p_voucher_type,
    coalesce(p_voucher_date, current_date),
    p_project_id,
    p_party_id,
    'Draft',
    p_narration,
    auth.uid()
  )
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    insert into public.voucher_lines (
      voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by
    ) values (
      v_id,
      (v_line->>'account_id')::uuid,
      coalesce(nullif(v_line->>'party_id', '')::uuid, p_party_id),
      coalesce(nullif(v_line->>'project_id', '')::uuid, p_project_id),
      coalesce((v_line->>'debit')::numeric, 0.00),
      coalesce((v_line->>'credit')::numeric, 0.00),
      nullif(v_line->>'line_narration', ''),
      auth.uid()
    );
  end loop;

  select count(*), coalesce(sum(debit), 0.00), coalesce(sum(credit), 0.00)
  into v_cnt, v_dr, v_cr
  from public.voucher_lines
  where voucher_id = v_id and archived_at is null;

  if p_post_now and v_cnt < 2 then
    raise exception 'Posted voucher % must have at least 2 lines.', v_num;
  end if;
  if v_cnt > 0 and round(v_dr, 2) <> round(v_cr, 2) then
    raise exception 'Voucher % is unbalanced: debits (%) <> credits (%).', v_num, v_dr, v_cr;
  end if;

  if p_post_now then
    update public.vouchers
    set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
    where id = v_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_balanced_voucher(text, date, text, uuid, uuid, boolean, jsonb) from public;
grant execute on function public.save_balanced_voucher(text, date, text, uuid, uuid, boolean, jsonb) to authenticated;

create or replace function public.post_voucher(p_voucher_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can post vouchers.';
  end if;
  update public.vouchers
  set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
  where id = p_voucher_id and status = 'Draft' and archived_at is null;
  return p_voucher_id;
end;
$$;

revoke all on function public.post_voucher(uuid) from public;
grant execute on function public.post_voucher(uuid) to authenticated;

create or replace function public.reverse_voucher(p_voucher_id uuid, p_reason text default 'Manual reversal')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orig public.vouchers%rowtype;
  v_rev_id uuid;
  v_rev_num text;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can reverse vouchers.';
  end if;

  select * into v_orig from public.vouchers where id = p_voucher_id and archived_at is null;
  if not found then raise exception 'Voucher not found'; end if;
  if v_orig.status <> 'Posted' then raise exception 'Only Posted vouchers can be reversed'; end if;

  v_rev_num := 'REV-' || v_orig.voucher_number;

  insert into public.vouchers (
    voucher_number, voucher_type, voucher_date, project_id, party_id, status,
    narration, reversed_voucher_id, reversal_reason, created_by
  ) values (
    v_rev_num,
    v_orig.voucher_type,
    current_date,
    v_orig.project_id,
    v_orig.party_id,
    'Draft',
    'Reversal of ' || v_orig.voucher_number || ': ' || coalesce(p_reason, ''),
    v_orig.id,
    p_reason,
    auth.uid()
  )
  returning id into v_rev_id;

  insert into public.voucher_lines (
    voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by
  )
  select
    v_rev_id, account_id, party_id, project_id, credit, debit,
    'Reversal: ' || coalesce(line_narration, ''), auth.uid()
  from public.voucher_lines
  where voucher_id = v_orig.id and archived_at is null;

  update public.vouchers
  set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
  where id = v_rev_id;

  perform set_config('app.allow_voucher_reversal', 'on', true);
  update public.vouchers
  set status = 'Reversed', reversed_voucher_id = v_rev_id, reversal_reason = p_reason
  where id = v_orig.id;

  return v_rev_id;
end;
$$;

revoke all on function public.reverse_voucher(uuid, text) from public;
grant execute on function public.reverse_voucher(uuid, text) to authenticated;

create or replace function public.post_from_event(p_source_type text, p_source_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_voucher_id uuid;
  v_ar uuid; v_ap uuid; v_bank uuid; v_cash uuid; v_petty uuid;
  v_rev uuid; v_cost uuid; v_inv_asset uuid; v_grn_clear uuid;
  v_in_gst uuid; v_cgst uuid; v_sgst uuid; v_igst uuid; v_site_exp uuid;
  v_inv public.invoices%rowtype;
  v_pay public.payments%rowtype;
  v_bill public.vendor_bills%rowtype;
  v_pc public.petty_cash_entries%rowtype;
  v_proj public.projects%rowtype;
  v_party_id uuid;
  v_net_rev numeric(12,2);
  v_other_tax numeric(12,2);
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can post events to accounting.';
  end if;

  select id into v_existing
  from public.vouchers
  where source_type = p_source_type and source_id = p_source_id and status <> 'Reversed' and archived_at is null
  limit 1;
  if v_existing is not null then
    return v_existing;
  end if;

  select id into v_ar from public.accounts where code = '1110';
  select id into v_ap from public.accounts where code = '2010';
  select id into v_bank from public.accounts where code = '1030';
  select id into v_cash from public.accounts where code = '1010';
  select id into v_petty from public.accounts where code = '1020';
  select id into v_rev from public.accounts where code = '4010';
  select id into v_cost from public.accounts where code = '5010';
  select id into v_inv_asset from public.accounts where code = '1120';
  select id into v_grn_clear from public.accounts where code = '2020';
  select id into v_in_gst from public.accounts where code = '1130';
  select id into v_cgst from public.accounts where code = '2110';
  select id into v_sgst from public.accounts where code = '2120';
  select id into v_igst from public.accounts where code = '2130';
  select id into v_site_exp from public.accounts where code = '5030';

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
    update public.vouchers
    set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
    where id = v_voucher_id;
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
    update public.vouchers
    set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
    where id = v_voucher_id;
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

    update public.vouchers
    set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
    where id = v_voucher_id;
    update public.vendor_bills set voucher_id = v_voucher_id where id = v_bill.id;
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

    update public.vouchers
    set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
    where id = v_voucher_id;
    update public.petty_cash_entries set voucher_id = v_voucher_id where id = v_pc.id;
    return v_voucher_id;
  end if;

  return null;
end;
$$;

revoke all on function public.post_from_event(text, uuid) from public;
grant execute on function public.post_from_event(text, uuid) to authenticated;

-- ============================================================================
-- 7. Reporting Views: Trial Balance, Account Ledger, Party Ageing & GST Summary
-- ============================================================================
create or replace view public.trial_balance
with (security_invoker = true) as
with movements as (
  select
    vl.account_id,
    coalesce(sum(vl.debit), 0.00)::numeric(12,2) as period_debit,
    coalesce(sum(vl.credit), 0.00)::numeric(12,2) as period_credit
  from public.voucher_lines vl
  join public.vouchers v on v.id = vl.voucher_id
  where v.status = 'Posted'
    and v.archived_at is null
    and vl.archived_at is null
  group by vl.account_id
),
combined as (
  select
    a.id as account_id,
    a.code,
    a.name,
    a.account_group,
    a.normal_balance,
    (case when a.opening_side = 'Debit' then a.opening_balance else 0.00 end + coalesce(m.period_debit, 0.00))::numeric(12,2) as total_debit,
    (case when a.opening_side = 'Credit' then a.opening_balance else 0.00 end + coalesce(m.period_credit, 0.00))::numeric(12,2) as total_credit
  from public.accounts a
  left join movements m on m.account_id = a.id
  where a.archived_at is null and a.active = true
)
select
  account_id,
  code,
  name,
  account_group,
  normal_balance,
  total_debit,
  total_credit,
  greatest(total_debit - total_credit, 0.00)::numeric(12,2) as closing_debit,
  greatest(total_credit - total_debit, 0.00)::numeric(12,2) as closing_credit
from combined
order by code;

grant select on public.trial_balance to authenticated;

create or replace view public.account_ledger
with (security_invoker = true) as
select
  vl.id as line_id,
  v.id as voucher_id,
  v.voucher_number,
  v.voucher_type,
  v.voucher_date,
  v.narration,
  v.project_id,
  vl.account_id,
  a.code as account_code,
  a.name as account_name,
  vl.party_id,
  p.name as party_name,
  vl.debit,
  vl.credit,
  vl.line_narration,
  v.source_type,
  v.source_id
from public.voucher_lines vl
join public.vouchers v on v.id = vl.voucher_id
join public.accounts a on a.id = vl.account_id
left join public.parties p on p.id = vl.party_id
where v.status = 'Posted'
  and v.archived_at is null
  and vl.archived_at is null
order by v.voucher_date desc, v.created_at desc;

grant select on public.account_ledger to authenticated;

create or replace view public.party_ageing
with (security_invoker = true) as
with ar_rows as (
  select
    p.id as party_id,
    p.name as party_name,
    'Receivable'::text as ledger_side,
    greatest(i.total_amount - coalesce((
      select sum(pay.amount) from public.payments pay where pay.invoice_id = i.id and pay.archived_at is null
    ), 0), 0)::numeric(12,2) as outstanding,
    greatest(current_date - i.due_date, 0) as days_overdue
  from public.invoices i
  join public.projects pr on pr.id = i.project_id
  join public.parties p on p.client_id = pr.client_id
  where i.archived_at is null and i.status <> 'Draft'
),
ap_rows as (
  select
    p.id as party_id,
    p.name as party_name,
    'Payable'::text as ledger_side,
    greatest(vb.total_amount - vb.paid_amount, 0)::numeric(12,2) as outstanding,
    greatest(current_date - coalesce(vb.due_date, vb.bill_date), 0) as days_overdue
  from public.vendor_bills vb
  join public.parties p on p.vendor_id = vb.vendor_id
  where vb.archived_at is null and vb.status in ('Approved', 'Paid')
),
unioned as (
  select * from ar_rows
  union all
  select * from ap_rows
)
select
  party_id,
  party_name,
  ledger_side,
  sum(case when days_overdue <= 30 then outstanding else 0.00 end)::numeric(12,2) as bucket_0_30,
  sum(case when days_overdue between 31 and 60 then outstanding else 0.00 end)::numeric(12,2) as bucket_31_60,
  sum(case when days_overdue between 61 and 90 then outstanding else 0.00 end)::numeric(12,2) as bucket_61_90,
  sum(case when days_overdue > 90 then outstanding else 0.00 end)::numeric(12,2) as bucket_90_plus,
  sum(outstanding)::numeric(12,2) as total_outstanding
from unioned
where outstanding > 0
group by party_id, party_name, ledger_side;

grant select on public.party_ageing to authenticated;

create or replace view public.gst_summary
with (security_invoker = true) as
select
  coalesce(sum(case when a.gst_tag = 'OutputCGST' then vl.credit - vl.debit else 0.00 end), 0.00)::numeric(12,2) as output_cgst,
  coalesce(sum(case when a.gst_tag = 'OutputSGST' then vl.credit - vl.debit else 0.00 end), 0.00)::numeric(12,2) as output_sgst,
  coalesce(sum(case when a.gst_tag = 'OutputIGST' then vl.credit - vl.debit else 0.00 end), 0.00)::numeric(12,2) as output_igst,
  coalesce(sum(case when a.gst_tag = 'InputGST' then vl.debit - vl.credit else 0.00 end), 0.00)::numeric(12,2) as input_gst_credit
from public.voucher_lines vl
join public.vouchers v on v.id = vl.voucher_id
join public.accounts a on a.id = vl.account_id
where v.status = 'Posted'
  and v.archived_at is null
  and vl.archived_at is null
  and a.gst_tag is not null;

grant select on public.gst_summary to authenticated;
