-- Phase 13: Period-End Adjustments, Fixed Assets & SLM/WDV Depreciation,
-- Stock Valuation, Financial Statements (P&L, Balance Sheet, Cash Flow) & Month/Year Close
-- (PRD v2.1 Sections 13.4, 19.4, 19.6-19.7)

-- ============================================================================
-- 0. Additional System Control Accounts + Allow Year-Close Hook in block_posted_edit()
-- ============================================================================
insert into public.accounts (code, name, account_group, normal_balance, is_system, gst_tag)
values
  ('1140', 'Unbilled Revenue / WIP Asset', 'Asset', 'Debit', true, null),
  ('1590', 'Accumulated Depreciation', 'Asset', 'Credit', true, null),
  ('2040', 'Accrued Expenses Payable', 'Liability', 'Credit', true, null),
  ('5050', 'Depreciation Expense', 'Expense', 'Debit', true, null)
on conflict (code) do nothing;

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
  v_year_close boolean := coalesce(current_setting('app.allow_year_close', true), '') = 'on';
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
    if not v_year_close then
      select label into v_locked_label
      from public.periods
      where v_date between start_date and end_date
        and status = 'Locked'
        and archived_at is null
      limit 1;
      if v_locked_label is not null then
        raise exception 'Period % is locked; vouchers cannot be saved or modified for %.', v_locked_label, v_date;
      end if;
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
    if not v_year_close then
      select label into v_locked_label
      from public.periods
      where v_parent.voucher_date between start_date and end_date
        and status = 'Locked'
        and archived_at is null
      limit 1;
      if v_locked_label is not null then
        raise exception 'Period % is locked; lines cannot be modified.', v_locked_label;
      end if;
    end if;
    return coalesce(new, old);
  end if;
end;
$$;

-- ============================================================================
-- 1. Fixed Assets, Depreciation Runs, Period Adjustments & Closing Runs
-- ============================================================================
create table if not exists public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  asset_code text not null unique check (char_length(trim(asset_code)) > 0),
  name text not null check (char_length(trim(name)) > 0),
  category text not null default 'Studio Furniture' check (
    category in ('IT & Hardware', 'Studio Furniture', 'Site Tools & Laser', 'Vehicle', 'Other')
  ),
  purchase_date date not null default current_date,
  purchase_cost numeric(12,2) not null check (purchase_cost > 0),
  salvage_value numeric(12,2) not null default 0.00 check (salvage_value >= 0),
  useful_life_years integer not null default 5 check (useful_life_years >= 1),
  depreciation_method text not null default 'SLM' check (depreciation_method in ('SLM', 'WDV')),
  wdv_rate_pct numeric(5,2) not null default 15.00 check (wdv_rate_pct >= 0 and wdv_rate_pct <= 100),
  accumulated_depreciation numeric(12,2) not null default 0.00 check (accumulated_depreciation >= 0),
  status text not null default 'Active' check (status in ('Active', 'Disposed')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.fixed_assets enable row level security;

drop policy if exists "fixed_assets_admin_only" on public.fixed_assets;
create policy "fixed_assets_admin_only"
  on public.fixed_assets for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_fixed_assets_set_updated_at on public.fixed_assets;
create trigger trg_fixed_assets_set_updated_at
  before update on public.fixed_assets for each row execute function public.set_updated_at();

create table if not exists public.depreciation_runs (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.periods(id) on delete cascade,
  run_date date not null default current_date,
  total_amount numeric(12,2) not null default 0.00 check (total_amount >= 0),
  voucher_id uuid references public.vouchers(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (period_id)
);

alter table public.depreciation_runs enable row level security;

drop policy if exists "depreciation_runs_admin_only" on public.depreciation_runs;
create policy "depreciation_runs_admin_only"
  on public.depreciation_runs for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

create table if not exists public.period_adjustments (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.periods(id) on delete cascade,
  kind text not null check (kind in ('Accrual', 'Prepayment', 'UnbilledRevenue', 'AdvanceOffset')),
  project_id uuid references public.projects(id) on delete set null,
  description text not null check (char_length(trim(description)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'Proposed' check (status in ('Proposed', 'Posted', 'Reversed')),
  voucher_id uuid references public.vouchers(id) on delete set null,
  reversal_voucher_id uuid references public.vouchers(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.period_adjustments enable row level security;

drop policy if exists "period_adjustments_admin_only" on public.period_adjustments;
create policy "period_adjustments_admin_only"
  on public.period_adjustments for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_period_adjustments_set_updated_at on public.period_adjustments;
create trigger trg_period_adjustments_set_updated_at
  before update on public.period_adjustments for each row execute function public.set_updated_at();

create table if not exists public.closing_runs (
  id uuid primary key default gen_random_uuid(),
  period_id uuid references public.periods(id) on delete set null,
  fin_year_id uuid not null references public.fin_years(id) on delete cascade,
  run_type text not null check (run_type in ('MonthEnd', 'YearEnd', 'Reopen')),
  checklist_json jsonb not null default '{}'::jsonb,
  net_profit numeric(12,2) not null default 0.00,
  closing_voucher_id uuid references public.vouchers(id) on delete set null,
  reason text,
  performed_by uuid references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.closing_runs enable row level security;

drop policy if exists "closing_runs_admin_only" on public.closing_runs;
create policy "closing_runs_admin_only"
  on public.closing_runs for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

-- ============================================================================
-- 2. Period-End Functions: Accruals, Depreciation, Unbilled WIP, Stock Valuation
-- ============================================================================
create or replace function public.run_depreciation(p_period_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.periods%rowtype;
  v_existing_voucher uuid;
  v_dep_exp_acct uuid;
  v_acc_dep_acct uuid;
  v_asset record;
  v_monthly numeric(12,2);
  v_remaining_depreciable numeric(12,2);
  v_total numeric(12,2) := 0.00;
  v_voucher_id uuid;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can run depreciation.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;
  if v_period.status = 'Locked' then raise exception 'Period % is locked.', v_period.label; end if;

  select voucher_id into v_existing_voucher from public.depreciation_runs where period_id = p_period_id;
  if v_existing_voucher is not null then
    return v_existing_voucher;
  end if;

  select id into v_dep_exp_acct from public.accounts where code = '5050';
  select id into v_acc_dep_acct from public.accounts where code = '1590';
  if v_dep_exp_acct is null or v_acc_dep_acct is null then
    raise exception 'Depreciation accounts (5050/1590) missing.';
  end if;

  for v_asset in
    select * from public.fixed_assets
    where status = 'Active'
      and archived_at is null
      and purchase_date <= v_period.end_date
  loop
    v_remaining_depreciable := greatest((v_asset.purchase_cost - v_asset.salvage_value) - v_asset.accumulated_depreciation, 0.00);
    if v_remaining_depreciable <= 0 then
      continue;
    end if;

    if v_asset.depreciation_method = 'SLM' then
      v_monthly := round((v_asset.purchase_cost - v_asset.salvage_value) / (v_asset.useful_life_years * 12.0), 2);
    else
      v_monthly := round(((v_asset.purchase_cost - v_asset.accumulated_depreciation) * (v_asset.wdv_rate_pct / 100.0)) / 12.0, 2);
    end if;

    v_monthly := least(v_monthly, v_remaining_depreciable);
    if v_monthly > 0 then
      update public.fixed_assets
      set accumulated_depreciation = accumulated_depreciation + v_monthly
      where id = v_asset.id;
      v_total := v_total + v_monthly;
    end if;
  end loop;

  if v_total <= 0 then
    return null;
  end if;

  insert into public.vouchers (
    voucher_number, voucher_type, voucher_date, period_id, status, narration, created_by
  ) values (
    public.next_voucher_number('Journal'),
    'Journal',
    v_period.end_date,
    v_period.id,
    'Draft',
    'Monthly Depreciation Run — ' || v_period.label,
    auth.uid()
  ) returning id into v_voucher_id;

  insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
  values
    (v_voucher_id, v_dep_exp_acct, v_total, 0, 'Monthly SLM/WDV depreciation expense', auth.uid()),
    (v_voucher_id, v_acc_dep_acct, 0, v_total, 'Accumulated depreciation provision', auth.uid());

  update public.vouchers
  set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
  where id = v_voucher_id;

  insert into public.depreciation_runs (period_id, run_date, total_amount, voucher_id, notes, created_by)
  values (v_period.id, v_period.end_date, v_total, v_voucher_id, 'Automated SLM/WDV run', auth.uid())
  on conflict (period_id) do update set total_amount = excluded.total_amount, voucher_id = excluded.voucher_id;

  return v_voucher_id;
end;
$$;

revoke all on function public.run_depreciation(uuid) from public;
grant execute on function public.run_depreciation(uuid) to authenticated;

create or replace function public.propose_accruals(p_period_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.periods%rowtype;
  v_po record;
  v_count integer := 0;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can propose accruals.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;

  -- Delivered POs without an approved/paid vendor bill yet
  for v_po in
    select po.id, po.po_number, po.project_id, po.total_cost
    from public.purchase_orders po
    where po.archived_at is null
      and po.status in ('Delivered', 'Closed')
      and po.total_cost > 0
      and coalesce(po.expected_delivery_date, po.created_at::date) <= v_period.end_date
      and not exists (
        select 1 from public.vendor_bills vb
        where vb.po_id = po.id and vb.status in ('Approved', 'Paid') and vb.archived_at is null
      )
      and not exists (
        select 1 from public.period_adjustments pa
        where pa.period_id = p_period_id and pa.kind = 'Accrual' and pa.description like '%' || po.po_number || '%' and pa.archived_at is null
      )
  loop
    insert into public.period_adjustments (
      period_id, kind, project_id, description, amount, status, created_by
    ) values (
      p_period_id,
      'Accrual',
      v_po.project_id,
      'Unbilled delivered PO accrual — ' || v_po.po_number,
      v_po.total_cost,
      'Proposed',
      auth.uid()
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.propose_accruals(uuid) from public;
grant execute on function public.propose_accruals(uuid) to authenticated;

create or replace function public.propose_unbilled_revenue(p_period_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.periods%rowtype;
  v_row record;
  v_count integer := 0;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can propose unbilled WIP revenue.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;

  for v_row in
    select
      bp.project_id,
      p.name as project_name,
      round(sum(bp.certified_qty * bi.rate), 2) as wip_value
    from public.boq_progress bp
    join public.boq_items bi on bi.id = bp.boq_item_id
    join public.projects p on p.id = bp.project_id
    where bp.archived_at is null
      and bp.status = 'Certified'
      and bp.running_bill_id is null
      and bp.period_date <= v_period.end_date
    group by bp.project_id, p.name
    having sum(bp.certified_qty * bi.rate) > 0
  loop
    if not exists (
      select 1 from public.period_adjustments pa
      where pa.period_id = p_period_id
        and pa.kind = 'UnbilledRevenue'
        and pa.project_id = v_row.project_id
        and pa.archived_at is null
    ) then
      insert into public.period_adjustments (
        period_id, kind, project_id, description, amount, status, created_by
      ) values (
        p_period_id,
        'UnbilledRevenue',
        v_row.project_id,
        'Certified unbilled BOQ WIP — ' || v_row.project_name,
        v_row.wip_value,
        'Proposed',
        auth.uid()
      );
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.propose_unbilled_revenue(uuid) from public;
grant execute on function public.propose_unbilled_revenue(uuid) to authenticated;

create or replace function public.post_period_adjustment(p_adj_id uuid, p_auto_reverse boolean default true)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_adj public.period_adjustments%rowtype;
  v_period public.periods%rowtype;
  v_next_period public.periods%rowtype;
  v_dr_acct uuid;
  v_cr_acct uuid;
  v_voucher_id uuid;
  v_rev_id uuid;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can post period adjustments.';
  end if;

  select * into v_adj from public.period_adjustments where id = p_adj_id and archived_at is null;
  if not found then raise exception 'Adjustment not found.'; end if;
  if v_adj.voucher_id is not null then return v_adj.voucher_id; end if;

  select * into v_period from public.periods where id = v_adj.period_id;
  if v_period.status = 'Locked' then raise exception 'Period % is locked.', v_period.label; end if;

  if v_adj.kind = 'Accrual' then
    select id into v_dr_acct from public.accounts where code = '5010';
    select id into v_cr_acct from public.accounts where code = '2040';
  elsif v_adj.kind = 'UnbilledRevenue' then
    select id into v_dr_acct from public.accounts where code = '1140';
    select id into v_cr_acct from public.accounts where code = '4010';
  else
    select id into v_dr_acct from public.accounts where code = '2030';
    select id into v_cr_acct from public.accounts where code = '1110';
  end if;

  insert into public.vouchers (
    voucher_number, voucher_type, voucher_date, period_id, project_id, status, narration, created_by
  ) values (
    public.next_voucher_number('Journal'),
    'Journal',
    v_period.end_date,
    v_period.id,
    v_adj.project_id,
    'Draft',
    v_adj.kind || ': ' || v_adj.description,
    auth.uid()
  ) returning id into v_voucher_id;

  insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
  values
    (v_voucher_id, v_dr_acct, v_adj.project_id, v_adj.amount, 0, v_adj.description, auth.uid()),
    (v_voucher_id, v_cr_acct, v_adj.project_id, 0, v_adj.amount, v_adj.description, auth.uid());

  update public.vouchers
  set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
  where id = v_voucher_id;

  if p_auto_reverse and v_adj.kind in ('Accrual', 'UnbilledRevenue') then
    select * into v_next_period
    from public.periods
    where start_date > v_period.end_date and status = 'Open' and archived_at is null
    order by start_date asc limit 1;

    if found then
      insert into public.vouchers (
        voucher_number, voucher_type, voucher_date, period_id, project_id, status, narration, created_by
      ) values (
        public.next_voucher_number('Journal'),
        'Journal',
        v_next_period.start_date,
        v_next_period.id,
        v_adj.project_id,
        'Draft',
        'Auto-Reversal (' || v_period.label || '): ' || v_adj.description,
        auth.uid()
      ) returning id into v_rev_id;

      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values
        (v_rev_id, v_cr_acct, v_adj.project_id, v_adj.amount, 0, 'Auto-reversal', auth.uid()),
        (v_rev_id, v_dr_acct, v_adj.project_id, 0, v_adj.amount, 'Auto-reversal', auth.uid());

      update public.vouchers
      set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
      where id = v_rev_id;
    end if;
  end if;

  update public.period_adjustments
  set status = 'Posted', voucher_id = v_voucher_id, reversal_voucher_id = v_rev_id
  where id = v_adj.id;

  return v_voucher_id;
end;
$$;

revoke all on function public.post_period_adjustment(uuid, boolean) from public;
grant execute on function public.post_period_adjustment(uuid, boolean) to authenticated;

-- Weighted-Average Site Stock Valuation + 90-Day Slow-Moving Detector
create or replace function public.value_stock(p_as_of date default current_date)
returns table (
  project_id uuid,
  item_name text,
  unit text,
  on_hand_qty numeric(12,3),
  weighted_unit_cost numeric(12,2),
  stock_value numeric(12,2),
  last_movement_date date,
  is_slow_moving boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with priced_grn as (
    select
      gl.project_id,
      lower(trim(gl.item_name)) as item_key,
      max(gl.item_name) as item_name,
      max(gl.unit) as unit,
      coalesce(avg(nullif(pol.unit_cost, 0)), 0.00)::numeric(12,2) as avg_unit_cost
    from public.grn_lines gl
    join public.grn g on g.id = gl.grn_id
    left join public.po_lines pol on pol.po_id = g.po_id and pol.product_id is not distinct from gl.product_id
    where gl.archived_at is null
    group by gl.project_id, lower(trim(gl.item_name))
  ),
  stock_qty as (
    select
      sm.project_id,
      lower(trim(sm.item_name)) as item_key,
      max(sm.item_name) as item_name,
      max(sm.unit) as unit,
      coalesce(sum(case
        when sm.movement_type in ('receipt', 'return', 'adjustment') then sm.quantity
        when sm.movement_type = 'issue' then -sm.quantity
        else 0
      end), 0)::numeric(12,3) as on_hand_qty,
      max(sm.created_at::date) as last_movement_date
    from public.stock_movements sm
    where sm.archived_at is null
      and sm.created_at::date <= p_as_of
    group by sm.project_id, lower(trim(sm.item_name))
  )
  select
    sq.project_id,
    sq.item_name,
    sq.unit,
    sq.on_hand_qty,
    coalesce(pg.avg_unit_cost, 0.00)::numeric(12,2) as weighted_unit_cost,
    round(sq.on_hand_qty * coalesce(pg.avg_unit_cost, 0.00), 2)::numeric(12,2) as stock_value,
    sq.last_movement_date,
    (p_as_of - sq.last_movement_date >= 90 and sq.on_hand_qty > 0) as is_slow_moving
  from stock_qty sq
  left join priced_grn pg on pg.project_id = sq.project_id and pg.item_key = sq.item_key
  where public.is_owner_or_manager()
    and sq.on_hand_qty > 0
  order by stock_value desc, sq.item_name asc;
$$;

revoke all on function public.value_stock(date) from public;
grant execute on function public.value_stock(date) to authenticated;

-- ============================================================================
-- 3. Month-End Close, Owner-Only Period Reopen, and Year-End Close
-- ============================================================================
create or replace function public.close_period(p_period_id uuid, p_checklist jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.periods%rowtype;
  v_dr numeric(12,2);
  v_cr numeric(12,2);
  v_run_id uuid;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can close a period.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;
  if v_period.status = 'Locked' then
    raise exception 'Period % is already locked.', v_period.label;
  end if;

  select coalesce(sum(closing_debit), 0.00), coalesce(sum(closing_credit), 0.00)
  into v_dr, v_cr
  from public.trial_balance;

  if round(v_dr, 2) <> round(v_cr, 2) then
    raise exception 'Cannot close period %: Trial Balance is out of balance (Dr % <> Cr %).', v_period.label, v_dr, v_cr;
  end if;

  update public.periods
  set status = 'Locked', locked_at = timezone('utc', now()), locked_by = auth.uid()
  where id = v_period.id;

  insert into public.closing_runs (
    period_id, fin_year_id, run_type, checklist_json, performed_by, created_by
  ) values (
    v_period.id, v_period.fin_year_id, 'MonthEnd', coalesce(p_checklist, '{}'::jsonb), auth.uid(), auth.uid()
  ) returning id into v_run_id;

  return v_run_id;
end;
$$;

revoke all on function public.close_period(uuid, jsonb) from public;
grant execute on function public.close_period(uuid, jsonb) to authenticated;

create or replace function public.reopen_period(p_period_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.periods%rowtype;
  v_run_id uuid;
begin
  if not public.is_owner() then
    raise exception 'Only the Studio Owner can reopen a locked accounting period.';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'A written reason is required to reopen a locked period.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;

  update public.periods
  set status = 'Open', locked_at = null, locked_by = null
  where id = v_period.id;

  insert into public.closing_runs (
    period_id, fin_year_id, run_type, reason, performed_by, created_by
  ) values (
    v_period.id, v_period.fin_year_id, 'Reopen', trim(p_reason), auth.uid(), auth.uid()
  ) returning id into v_run_id;

  return v_run_id;
end;
$$;

revoke all on function public.reopen_period(uuid, text) from public;
grant execute on function public.reopen_period(uuid, text) to authenticated;

create or replace function public.close_year(p_fin_year_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fy public.fin_years%rowtype;
  v_open_count integer;
  v_ret_acct uuid;
  v_pl_row record;
  v_net_profit numeric(12,2) := 0.00;
  v_voucher_id uuid;
  v_next_start date;
  v_next_end date;
  v_next_label text;
  v_next_fy_id uuid;
  v_m integer;
  v_p_start date;
  v_p_end date;
begin
  if not public.is_owner() then
    raise exception 'Only the Studio Owner can run Year-End Close.';
  end if;

  select * into v_fy from public.fin_years where id = p_fin_year_id and archived_at is null;
  if not found then raise exception 'Financial year not found.'; end if;
  if v_fy.closed_at is not null then raise exception 'Financial year % is already closed.', v_fy.label; end if;

  select count(*) into v_open_count
  from public.periods
  where fin_year_id = v_fy.id and status <> 'Locked' and archived_at is null;
  if v_open_count > 0 then
    raise exception 'Lock all % open period(s) in % before closing the financial year.', v_open_count, v_fy.label;
  end if;

  select id into v_ret_acct from public.accounts where code = '3020';
  if v_ret_acct is null then raise exception 'Retained Earnings account (3020) missing.'; end if;

  perform set_config('app.allow_year_close', 'on', true);

  -- Compute Income & Expense net movements for this FY
  for v_pl_row in
    select
      a.id as account_id,
      a.account_group,
      coalesce(sum(vl.debit), 0.00) as sum_dr,
      coalesce(sum(vl.credit), 0.00) as sum_cr
    from public.accounts a
    join public.voucher_lines vl on vl.account_id = a.id and vl.archived_at is null
    join public.vouchers v on v.id = vl.voucher_id
    where v.status = 'Posted'
      and v.archived_at is null
      and v.voucher_date between v_fy.start_date and v_fy.end_date
      and a.account_group in ('Income', 'Expense')
    group by a.id, a.account_group
    having coalesce(sum(vl.debit), 0.00) <> coalesce(sum(vl.credit), 0.00)
  loop
    if v_voucher_id is null then
      insert into public.vouchers (
        voucher_number, voucher_type, voucher_date, status, narration, created_by
      ) values (
        public.next_voucher_number('Journal'),
        'Journal',
        v_fy.end_date,
        'Draft',
        'Year-End P&L Transfer to Retained Earnings — ' || v_fy.label,
        auth.uid()
      ) returning id into v_voucher_id;
    end if;

    -- Close each Income/Expense account to zero and accumulate net profit
    if v_pl_row.sum_cr > v_pl_row.sum_dr then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_pl_row.account_id, round(v_pl_row.sum_cr - v_pl_row.sum_dr, 2), 0, 'Close P&L account', auth.uid());
      v_net_profit := v_net_profit + round(v_pl_row.sum_cr - v_pl_row.sum_dr, 2);
    else
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_pl_row.account_id, 0, round(v_pl_row.sum_dr - v_pl_row.sum_cr, 2), 'Close P&L account', auth.uid());
      v_net_profit := v_net_profit - round(v_pl_row.sum_dr - v_pl_row.sum_cr, 2);
    end if;
  end loop;

  if v_voucher_id is not null then
    if v_net_profit > 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_ret_acct, 0, v_net_profit, 'Transfer Net Profit to Retained Earnings', auth.uid());
    elsif v_net_profit < 0 then
      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_ret_acct, abs(v_net_profit), 0, 'Transfer Net Loss to Retained Earnings', auth.uid());
    end if;

    update public.vouchers
    set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
    where id = v_voucher_id;
  end if;

  update public.fin_years
  set is_active = false, closed_at = timezone('utc', now()), closed_by = auth.uid()
  where id = v_fy.id;

  -- Open Next Financial Year + 12 Open Periods
  v_next_start := (v_fy.end_date + interval '1 day')::date;
  v_next_end := ((v_next_start + interval '1 year') - interval '1 day')::date;
  v_next_label := 'FY ' || extract(year from v_next_start)::integer || '-' || lpad((extract(year from v_next_end)::integer % 100)::text, 2, '0');

  insert into public.fin_years (label, start_date, end_date, is_active, created_by)
  values (v_next_label, v_next_start, v_next_end, true, auth.uid())
  on conflict (label) do update set is_active = true
  returning id into v_next_fy_id;

  for v_m in 0..11 loop
    v_p_start := (v_next_start + (v_m || ' months')::interval)::date;
    v_p_end := ((v_p_start + interval '1 month') - interval '1 day')::date;
    insert into public.periods (fin_year_id, label, start_date, end_date, status)
    values (v_next_fy_id, to_char(v_p_start, 'Mon YYYY'), v_p_start, v_p_end, 'Open')
    on conflict (fin_year_id, start_date) do nothing;
  end loop;

  insert into public.closing_runs (
    fin_year_id, run_type, net_profit, closing_voucher_id, performed_by, created_by
  ) values (
    v_fy.id, 'YearEnd', v_net_profit, v_voucher_id, auth.uid(), auth.uid()
  );

  return v_next_fy_id;
end;
$$;

revoke all on function public.close_year(uuid) from public;
grant execute on function public.close_year(uuid) to authenticated;

-- ============================================================================
-- 4. Financial Statement Views: Profit & Loss, Balance Sheet, Cash Flow
-- ============================================================================
create or replace view public.profit_loss
with (security_invoker = true) as
select
  tb.account_id,
  tb.code,
  tb.name,
  tb.account_group,
  case
    when tb.account_group = 'Income' then round(tb.total_credit - tb.total_debit, 2)
    else round(tb.total_debit - tb.total_credit, 2)
  end::numeric(12,2) as amount
from public.trial_balance tb
where tb.account_group in ('Income', 'Expense')
order by tb.account_group desc, tb.code asc;

grant select on public.profit_loss to authenticated;

create or replace view public.balance_sheet
with (security_invoker = true) as
with base_accounts as (
  select
    tb.account_id,
    tb.code,
    tb.name,
    tb.account_group,
    case
      when tb.account_group = 'Asset' then round(tb.total_debit - tb.total_credit, 2)
      else round(tb.total_credit - tb.total_debit, 2)
    end::numeric(12,2) as amount
  from public.trial_balance tb
  where tb.account_group in ('Asset', 'Liability', 'Equity')
),
current_earnings as (
  select
    null::uuid as account_id,
    '3999'::text as code,
    'Current Year Net Profit / (Loss)'::text as name,
    'Equity'::text as account_group,
    coalesce(sum(case when pl.account_group = 'Income' then pl.amount else -pl.amount end), 0.00)::numeric(12,2) as amount
  from public.profit_loss pl
)
select * from base_accounts
union all
select * from current_earnings
where amount <> 0.00
order by account_group, code;

grant select on public.balance_sheet to authenticated;

create or replace view public.cash_flow
with (security_invoker = true) as
with net_income as (
  select
    'Operating'::text as section,
    'Net Profit / (Loss)'::text as label,
    coalesce(sum(case when pl.account_group = 'Income' then pl.amount else -pl.amount end), 0.00)::numeric(12,2) as amount
  from public.profit_loss pl
),
non_cash_dep as (
  select
    'Operating'::text as section,
    'Add back: Depreciation (non-cash)'::text as label,
    coalesce(sum(amount), 0.00)::numeric(12,2) as amount
  from public.profit_loss
  where code = '5050'
),
working_cap as (
  select
    'Operating'::text as section,
    case
      when code = '1110' then 'Change in Accounts Receivable'
      when code = '1120' then 'Change in Site Material Inventory'
      when code = '2010' then 'Change in Accounts Payable'
      when code = '2030' then 'Change in Client Advances'
      else name
    end as label,
    case
      when account_group = 'Asset' then round(total_credit - total_debit, 2)
      else round(total_credit - total_debit, 2)
    end::numeric(12,2) as amount
  from public.trial_balance
  where code in ('1110', '1120', '2010', '2030')
),
investing_capex as (
  select
    'Investing'::text as section,
    'Fixed Assets / Studio Equipment Additions'::text as label,
    coalesce(sum(round(total_credit - total_debit, 2)), 0.00)::numeric(12,2) as amount
  from public.trial_balance
  where code = '1510'
),
financing_cap as (
  select
    'Financing'::text as section,
    'Owner Capital Movements'::text as label,
    coalesce(sum(round(total_credit - total_debit, 2)), 0.00)::numeric(12,2) as amount
  from public.trial_balance
  where code = '3010'
)
select * from net_income
union all
select * from non_cash_dep
union all
select * from working_cap
union all
select * from investing_capex
union all
select * from financing_cap;

grant select on public.cash_flow to authenticated;
