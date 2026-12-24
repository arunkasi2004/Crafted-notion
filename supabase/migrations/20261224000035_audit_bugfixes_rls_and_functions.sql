-- Migration 35: Audit Security, RLS, Accountant Parity, Storage & SQL Bug Fixes
-- Fixes verified issues from APPLICATION_FEATURE_INVENTORY.md without breaking any Phase 0-18 contract.

-- ============================================================================
-- 1. Fix has_permission_for_user() (replace nonexistent project_members & grant service_role)
-- ============================================================================
create or replace function public.has_permission_for_user(
  p_user_id uuid,
  p_area text,
  p_action text,
  p_owner_id uuid default null,
  p_project_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile_active boolean;
  v_profile_role text;
  v_allowed_scope text;
begin
  if p_user_id is null then
    return false;
  end if;

  select active, role into v_profile_active, v_profile_role
  from public.profiles
  where id = p_user_id and archived_at is null
  limit 1;

  if coalesce(v_profile_active, false) = false then
    return false;
  end if;

  -- Check non-expired active role assignments in user_roles (union of all roles held by the user)
  select max(
    case r.record_scope
      when 'all' then 3
      when 'assigned' then 2
      else 1
    end
  )::text
  into v_allowed_scope
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  join public.role_permissions rp on rp.role_id = r.id and rp.archived_at is null
  join public.permissions p on p.id = rp.permission_id and p.archived_at is null
  where ur.user_id = p_user_id
    and ur.archived_at is null
    and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
    and r.active = true
    and r.archived_at is null
    and rp.allowed = true
    and p.area = p_area
    and p.action = p_action;

  -- Seamless fallback to profiles.role template if user_roles has no row yet
  if v_allowed_scope is null and not exists (
    select 1 from public.user_roles ur2 where ur2.user_id = p_user_id and ur2.archived_at is null
  ) then
    select case r.record_scope
      when 'all' then '3'
      when 'assigned' then '2'
      else '1'
    end
    into v_allowed_scope
    from public.roles r
    join public.role_permissions rp on rp.role_id = r.id and rp.archived_at is null
    join public.permissions p on p.id = rp.permission_id and p.archived_at is null
    where r.slug = v_profile_role
      and r.active = true
      and r.archived_at is null
      and rp.allowed = true
      and p.area = p_area
      and p.action = p_action
    limit 1;
  end if;

  if v_allowed_scope is null then
    return false;
  end if;

  -- '3' = all studio records
  if v_allowed_scope = '3' then
    return true;
  end if;

  -- '2' = assigned project scope (uses projects.member_ids / owner_id / tasks / punch_items / snags / site_visits)
  if v_allowed_scope = '2' then
    if p_project_id is not null then
      return exists (
        select 1 from public.projects pr
        where pr.id = p_project_id
          and (
            pr.owner_id = p_user_id
            or pr.created_by = p_user_id
            or p_user_id = any(coalesce(pr.member_ids, '{}'))
            or exists (
              select 1 from public.tasks t
              left join public.contractors c on c.id = t.contractor_id and c.archived_at is null
              where t.project_id = p_project_id
                and t.archived_at is null
                and (t.assignee_profile_id = p_user_id or c.profile_id = p_user_id)
            )
            or exists (
              select 1 from public.punch_items pi
              left join public.contractors c on c.id = pi.contractor_id and c.archived_at is null
              where pi.project_id = p_project_id
                and pi.archived_at is null
                and (pi.assignee_profile_id = p_user_id or c.profile_id = p_user_id)
            )
            or exists (
              select 1 from public.snags sn
              left join public.contractors c on c.id = sn.contractor_id and c.archived_at is null
              where sn.project_id = p_project_id
                and sn.archived_at is null
                and (sn.assignee_profile_id = p_user_id or c.profile_id = p_user_id or sn.created_by = p_user_id)
            )
            or exists (
              select 1 from public.site_visits sv
              where sv.project_id = p_project_id
                and sv.archived_at is null
                and p_user_id = any(coalesce(sv.attendees, '{}'))
            )
          )
      );
    end if;
    if p_owner_id is not null then
      return p_owner_id = p_user_id;
    end if;
    return true;
  end if;

  -- '1' = own scope
  if p_owner_id is not null then
    return p_owner_id = p_user_id;
  end if;
  if p_project_id is not null then
    return exists (
      select 1 from public.projects pr
      where pr.id = p_project_id
        and (
          pr.owner_id = p_user_id
          or pr.created_by = p_user_id
          or p_user_id = any(coalesce(pr.member_ids, '{}'))
        )
    );
  end if;

  return true;
end;
$$;

revoke all on function public.has_permission_for_user(uuid, text, text, uuid, uuid) from public;
grant execute on function public.has_permission_for_user(uuid, text, text, uuid, uuid) to authenticated, service_role;

revoke all on function public.has_permission(text, text, uuid, uuid) from public;
grant execute on function public.has_permission(text, text, uuid, uuid) to authenticated, service_role;

-- ============================================================================
-- 2. Fix Privilege Escalation on public.advances + Protect Studio Payroll Totals
-- ============================================================================
create or replace function public.guard_advances_self_service()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- System/migration contexts (auth.uid() is null) or payroll editors bypass self-service restrictions
  if auth.uid() is null or public.has_permission('hr_payroll', 'edit') then
    return new;
  end if;

  if new.employee_id is distinct from public.my_employee_id() then
    raise exception 'You can only submit or edit your own salary advance requests.';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'Pending' then
      raise exception 'Employees can only submit salary advances with Pending status.';
    end if;
    if coalesce(new.recovered_amount, 0) <> 0 or new.approved_by is not null or new.voucher_id is not null then
      raise exception 'Employees cannot set approval, disbursement, or recovery fields on an advance.';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status <> 'Pending' then
      raise exception 'Only Pending salary advances can be modified by the employee.';
    end if;
    if new.employee_id is distinct from old.employee_id
      or new.status is distinct from old.status
      or new.amount is distinct from old.amount
      or new.monthly_recovery is distinct from old.monthly_recovery
      or new.recovered_amount is distinct from old.recovered_amount
      or new.approved_by is distinct from old.approved_by
      or new.voucher_id is distinct from old.voucher_id
      or new.advance_date is distinct from old.advance_date then
      raise exception 'Employees cannot self-approve advances or tamper with advance amounts or recovery.';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_advances_guard_self_service on public.advances;
create trigger trg_advances_guard_self_service
  before insert or update on public.advances
  for each row execute function public.guard_advances_self_service();

drop policy if exists "advances_write_perm" on public.advances;
drop policy if exists "advances_write_payroll" on public.advances;
drop policy if exists "advances_insert_self" on public.advances;
drop policy if exists "advances_update_self" on public.advances;

create policy "advances_write_payroll" on public.advances
  for all to authenticated
  using (public.has_permission('hr_payroll', 'edit'))
  with check (public.has_permission('hr_payroll', 'edit'));

create policy "advances_insert_self" on public.advances
  for insert to authenticated
  with check (
    employee_id = public.my_employee_id()
    and status = 'Pending'
    and coalesce(recovered_amount, 0.00) = 0.00
    and approved_by is null
    and voucher_id is null
  );

create policy "advances_update_self" on public.advances
  for update to authenticated
  using (employee_id = public.my_employee_id() and status = 'Pending')
  with check (
    employee_id = public.my_employee_id()
    and status = 'Pending'
    and coalesce(recovered_amount, 0.00) = 0.00
    and approved_by is null
    and voucher_id is null
  );

-- Restrict payroll_runs studio totals to salary-authorized / payroll roles;
-- provide zero-totals payroll_runs_safe view for employee self-service payslip selection.
drop policy if exists "payroll_runs_select_perm" on public.payroll_runs;
create policy "payroll_runs_select_perm" on public.payroll_runs
  for select to authenticated
  using (
    archived_at is null
    and (
      public.has_sensitive_hr_flag('salaries')
      or public.has_permission('hr_payroll', 'edit')
      or public.has_permission('hr_payroll', 'approve')
    )
  );

drop view if exists public.payroll_runs_safe;
create view public.payroll_runs_safe
with (security_invoker = false) as
select
  pr.id,
  pr.run_month,
  pr.period_start,
  pr.period_end,
  pr.status,
  pr.statutory_setting_id,
  pr.voucher_id,
  pr.payment_voucher_id,
  pr.approved_at,
  pr.locked_at,
  pr.created_at,
  pr.updated_at,
  pr.archived_at,
  case when public.has_sensitive_hr_flag('salaries') then pr.total_gross else 0.00 end::numeric(12,2) as total_gross,
  case when public.has_sensitive_hr_flag('salaries') then pr.total_deductions else 0.00 end::numeric(12,2) as total_deductions,
  case when public.has_sensitive_hr_flag('salaries') then pr.total_net else 0.00 end::numeric(12,2) as total_net,
  case when public.has_sensitive_hr_flag('salaries') then pr.total_employer_contrib else 0.00 end::numeric(12,2) as total_employer_contrib,
  case when public.has_sensitive_hr_flag('salaries') then pr.total_labour_absorbed else 0.00 end::numeric(12,2) as total_labour_absorbed
from public.payroll_runs pr
where pr.archived_at is null
  and (
    public.has_sensitive_hr_flag('salaries')
    or public.has_permission('hr_payroll', 'edit')
    or public.has_permission('hr_payroll', 'approve')
    or pr.status in ('Approved', 'Locked')
  );

grant select on public.payroll_runs_safe to authenticated;

-- ============================================================================
-- 3. Accountant Role Parity across Accounting Tables, Views, Invoices, POs & RPCs
--    (Strictly preserves Zero-Money denial for Designer and Site Engineer)
-- ============================================================================
drop policy if exists "fin_years_admin_only" on public.fin_years;
drop policy if exists "fin_years_accounts_select" on public.fin_years;
drop policy if exists "fin_years_accounts_write" on public.fin_years;
create policy "fin_years_accounts_select" on public.fin_years for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "fin_years_accounts_write" on public.fin_years for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "periods_admin_only" on public.periods;
drop policy if exists "periods_accounts_select" on public.periods;
drop policy if exists "periods_accounts_write" on public.periods;
create policy "periods_accounts_select" on public.periods for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "periods_accounts_write" on public.periods for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "parties_admin_only" on public.parties;
drop policy if exists "parties_accounts_select" on public.parties;
drop policy if exists "parties_accounts_write" on public.parties;
create policy "parties_accounts_select" on public.parties for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "parties_accounts_write" on public.parties for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "voucher_lines_admin_only" on public.voucher_lines;
drop policy if exists "voucher_lines_accounts_select" on public.voucher_lines;
drop policy if exists "voucher_lines_accounts_write" on public.voucher_lines;
create policy "voucher_lines_accounts_select" on public.voucher_lines for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "voucher_lines_accounts_write" on public.voucher_lines for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit'));

drop policy if exists "bank_statement_lines_admin_only" on public.bank_statement_lines;
drop policy if exists "bank_statement_lines_accounts_select" on public.bank_statement_lines;
drop policy if exists "bank_statement_lines_accounts_write" on public.bank_statement_lines;
create policy "bank_statement_lines_accounts_select" on public.bank_statement_lines for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "bank_statement_lines_accounts_write" on public.bank_statement_lines for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "vendor_bill_lines_admin_only" on public.vendor_bill_lines;
drop policy if exists "vendor_bill_lines_accounts_select" on public.vendor_bill_lines;
drop policy if exists "vendor_bill_lines_accounts_write" on public.vendor_bill_lines;
create policy "vendor_bill_lines_accounts_select" on public.vendor_bill_lines for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "vendor_bill_lines_accounts_write" on public.vendor_bill_lines for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit'));

drop policy if exists "bill_approvals_admin_only" on public.bill_approvals;
drop policy if exists "bill_approvals_accounts_select" on public.bill_approvals;
drop policy if exists "bill_approvals_accounts_write" on public.bill_approvals;
create policy "bill_approvals_accounts_select" on public.bill_approvals for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "bill_approvals_accounts_write" on public.bill_approvals for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'approve'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'approve'));

drop policy if exists "petty_cash_entries_admin_only" on public.petty_cash_entries;
drop policy if exists "petty_cash_entries_accounts_select" on public.petty_cash_entries;
drop policy if exists "petty_cash_entries_accounts_write" on public.petty_cash_entries;
create policy "petty_cash_entries_accounts_select" on public.petty_cash_entries for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "petty_cash_entries_accounts_write" on public.petty_cash_entries for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit'));

drop policy if exists "fixed_assets_admin_only" on public.fixed_assets;
drop policy if exists "fixed_assets_accounts_select" on public.fixed_assets;
drop policy if exists "fixed_assets_accounts_write" on public.fixed_assets;
create policy "fixed_assets_accounts_select" on public.fixed_assets for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "fixed_assets_accounts_write" on public.fixed_assets for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "depreciation_runs_admin_only" on public.depreciation_runs;
drop policy if exists "depreciation_runs_accounts_select" on public.depreciation_runs;
drop policy if exists "depreciation_runs_accounts_write" on public.depreciation_runs;
create policy "depreciation_runs_accounts_select" on public.depreciation_runs for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "depreciation_runs_accounts_write" on public.depreciation_runs for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "period_adjustments_admin_only" on public.period_adjustments;
drop policy if exists "period_adjustments_accounts_select" on public.period_adjustments;
drop policy if exists "period_adjustments_accounts_write" on public.period_adjustments;
create policy "period_adjustments_accounts_select" on public.period_adjustments for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "period_adjustments_accounts_write" on public.period_adjustments for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "closing_runs_admin_only" on public.closing_runs;
drop policy if exists "closing_runs_accounts_select" on public.closing_runs;
drop policy if exists "closing_runs_accounts_write" on public.closing_runs;
create policy "closing_runs_accounts_select" on public.closing_runs for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "closing_runs_accounts_write" on public.closing_runs for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

-- Allow Accountant (via accounts.view / current_user_role() = 'accountant') to read invoices, POs, vendors, products, clients, projects
-- while strictly preserving Designer & Site Engineer zero-money isolation verified in rls_permissions_matrix.sql
drop policy if exists "invoices_owner_or_manager_only" on public.invoices;
drop policy if exists "invoices_accounts_or_admin" on public.invoices;
create policy "invoices_accounts_or_admin" on public.invoices for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "invoice_items_owner_or_manager_only" on public.invoice_items;
drop policy if exists "invoice_items_accounts_or_admin" on public.invoice_items;
create policy "invoice_items_accounts_or_admin" on public.invoice_items for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "payments_owner_or_manager_only" on public.payments;
drop policy if exists "payments_accounts_or_admin" on public.payments;
create policy "payments_accounts_or_admin" on public.payments for all to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'))
  with check (public.is_owner_or_manager() or public.has_permission('accounts', 'edit'));

drop policy if exists "purchase_orders_select_admin" on public.purchase_orders;
drop policy if exists "purchase_orders_owner_or_procurement" on public.purchase_orders;
drop policy if exists "purchase_orders_select_accounts_or_admin" on public.purchase_orders;
drop policy if exists "purchase_orders_write_admin" on public.purchase_orders;
create policy "purchase_orders_select_accounts_or_admin" on public.purchase_orders for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));
create policy "purchase_orders_write_admin" on public.purchase_orders for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "vendors_select_studio_staff" on public.vendors;
create policy "vendors_select_studio_staff" on public.vendors for select to authenticated
  using (public.is_studio_staff() or public.has_permission('vendors_products', 'view') or public.has_permission('accounts', 'view'));

drop policy if exists "products_select_studio_staff" on public.products;
create policy "products_select_studio_staff" on public.products for select to authenticated
  using (public.is_studio_staff() or public.has_permission('vendors_products', 'view') or public.has_permission('accounts', 'view'));

drop policy if exists "projects_select_scoped" on public.projects;
drop policy if exists "projects_select_owner_or_manager" on public.projects;
create policy "projects_select_owner_or_manager" on public.projects for select to authenticated
  using (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));

create or replace view public.project_financials as
select
  p.id as project_id,
  p.name as project_name,
  p.stage as project_stage,
  p.owner_id,
  coalesce(prop.approved_proposal_total, p.base_budget, 0.00)::numeric(12,2) as approved_proposal_total,
  coalesce(co_app.approved_co_total, 0.00)::numeric(12,2) as approved_change_orders_total,
  coalesce(co_pend.pending_co_total, 0.00)::numeric(12,2) as pending_change_orders_total,
  round(
    greatest(
      0.00,
      coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
    ),
    2
  )::numeric(12,2) as budget_total,
  coalesce(po_paid.paid_po_total, 0.00)::numeric(12,2) as paid_po_total,
  coalesce(labour.labour_cost_total, 0.00)::numeric(12,2) as labour_cost_total,
  round(coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00), 2)::numeric(12,2) as spent_total,
  round(
    greatest(
      0.00,
      coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
    ) - (coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00)),
    2
  )::numeric(12,2) as remaining_amount,
  case
    when round(
      greatest(
        0.00,
        coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
      ),
      2
    ) > 0 then
      round(
        ((coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00))
          / round(
              greatest(
                0.00,
                coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
              ),
              2
            )
        ) * 100.0,
        2
      )::numeric(7,2)
    else 0.00::numeric(7,2)
  end as percent_used,
  (
    round(
      greatest(
        0.00,
        coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
      ),
      2
    ) > 0
    and (
      (coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00))
      / round(
          greatest(
            0.00,
            coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
          ),
          2
        )
    ) * 100.0 >= 90.0
  ) as over_90_percent
from public.projects p
left join lateral (
  select pr.total_amount as approved_proposal_total
  from public.proposals pr
  where pr.project_id = p.id
    and pr.status = 'Accepted'
    and pr.archived_at is null
  order by pr.version desc, pr.updated_at desc
  limit 1
) prop on true
left join lateral (
  select coalesce(sum(co.cost_impact), 0.00) as approved_co_total
  from public.change_orders co
  where co.project_id = p.id
    and co.status = 'Approved'
    and co.archived_at is null
) co_app on true
left join lateral (
  select coalesce(sum(co.cost_impact), 0.00) as pending_co_total
  from public.change_orders co
  where co.project_id = p.id
    and co.status in ('Draft', 'Sent')
    and co.archived_at is null
) co_pend on true
left join lateral (
  select coalesce(sum(po.total_cost), 0.00) as paid_po_total
  from public.purchase_orders po
  where po.project_id = p.id
    and po.payment_status = 'Paid'
    and po.archived_at is null
) po_paid on true
left join lateral (
  select coalesce(sum(te.labour_cost), 0.00) as labour_cost_total
  from public.time_entries te
  join public.tasks t on t.id = te.task_id
  where t.project_id = p.id
    and t.archived_at is null
    and te.archived_at is null
) labour on true
where p.archived_at is null
  and (public.is_owner_or_manager() or public.has_permission('accounts', 'view'));

grant select on public.project_financials to authenticated;

drop policy if exists "clients_select_scoped" on public.clients;
create policy "clients_select_scoped" on public.clients for select to authenticated
  using (
    public.is_owner_or_manager()
    or public.has_permission('accounts', 'view')
    or (
      public.is_designer()
      and (
        created_by = auth.uid()
        or exists (
          select 1 from public.projects pr
          where pr.client_id = id
            and (pr.owner_id = auth.uid() or auth.uid() = any(coalesce(pr.member_ids, '{}')) or pr.created_by = auth.uid())
        )
        or exists (
          select 1 from public.leads l
          where l.client_id = id
            and (l.owner_id = auth.uid() or l.created_by = auth.uid())
        )
      )
    )
  );

-- Update project_profitability view so Accountant can read project profitability
create or replace view public.project_profitability
with (security_invoker = true) as
with ledger_stats as (
  select
    vl.project_id,
    coalesce(sum(case when a.account_group = 'Income' then vl.credit - vl.debit else 0.00 end), 0.00)::numeric(12,2) as ledger_revenue,
    coalesce(sum(case when a.account_group = 'Expense' then vl.debit - vl.credit else 0.00 end), 0.00)::numeric(12,2) as ledger_cost
  from public.voucher_lines vl
  join public.vouchers v on v.id = vl.voucher_id
  join public.accounts a on a.id = vl.account_id
  where v.status = 'Posted'
    and v.archived_at is null
    and vl.archived_at is null
    and vl.project_id is not null
  group by vl.project_id
)
select
  pf.project_id,
  pf.project_name,
  pf.project_stage,
  pf.budget_total,
  pf.spent_total as operational_spent,
  coalesce(ls.ledger_revenue, 0.00)::numeric(12,2) as ledger_revenue,
  coalesce(ls.ledger_cost, 0.00)::numeric(12,2) as ledger_cost,
  case
    when coalesce(ls.ledger_revenue, 0) > 0 or coalesce(ls.ledger_cost, 0) > 0 then 'Accounts Ledger'
    else 'Operations Estimate'
  end as cost_source,
  case
    when coalesce(ls.ledger_revenue, 0) > 0 or coalesce(ls.ledger_cost, 0) > 0
      then round(coalesce(ls.ledger_revenue, 0) - coalesce(ls.ledger_cost, 0), 2)
    else round(pf.budget_total - pf.spent_total, 2)
  end::numeric(12,2) as gross_profit,
  case
    when coalesce(ls.ledger_revenue, 0) > 0
      then round(((ls.ledger_revenue - coalesce(ls.ledger_cost, 0)) / ls.ledger_revenue) * 100.0, 1)
    when pf.budget_total > 0
      then round(((pf.budget_total - pf.spent_total) / pf.budget_total) * 100.0, 1)
    else 0.0
  end::numeric(6,1) as margin_pct
from public.project_financials pf
left join ledger_stats ls on ls.project_id = pf.project_id
where public.is_owner_or_manager() or public.has_permission('accounts', 'view');

grant select on public.project_profitability to authenticated;

-- Update accounting RPCs to allow Accountant (has_permission('accounts', ...))
-- AND fix propose_unbilled_revenue() nonexistent bi.rate -> bi.unit_rate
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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can seed the Chart of Accounts.';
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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'add') or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can create vouchers.';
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

create or replace function public.post_voucher(p_voucher_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can post vouchers.';
  end if;
  update public.vouchers
  set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now())
  where id = p_voucher_id and status = 'Draft' and archived_at is null;
  return p_voucher_id;
end;
$$;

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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can reverse vouchers.';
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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can run depreciation.';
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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can propose accruals.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;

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

-- Fix bi.rate -> bi.unit_rate bug in propose_unbilled_revenue()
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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can propose unbilled WIP revenue.';
  end if;

  select * into v_period from public.periods where id = p_period_id and archived_at is null;
  if not found then raise exception 'Accounting period not found.'; end if;

  for v_row in
    select
      bp.project_id,
      p.name as project_name,
      round(sum(bp.certified_qty * bi.unit_rate), 2) as wip_value
    from public.boq_progress bp
    join public.boq_items bi on bi.id = bp.boq_item_id
    join public.projects p on p.id = bp.project_id
    where bp.archived_at is null
      and bp.status = 'Certified'
      and bp.running_bill_id is null
      and bp.period_date <= v_period.end_date
    group by bp.project_id, p.name
    having sum(bp.certified_qty * bi.unit_rate) > 0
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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can post period adjustments.';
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
  where (public.is_owner_or_manager() or public.has_permission('accounts', 'view'))
    and sq.on_hand_qty > 0
  order by stock_value desc, sq.item_name asc;
$$;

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
  if auth.uid() is not null and not (public.is_owner_or_manager() or public.has_permission('accounts', 'edit')) then
    raise exception 'Only authorized Accounts/Admin users can close a period.';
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
  )
  returning id into v_run_id;

  return v_run_id;
end;
$$;

-- ============================================================================
-- 4. Fix convert_lead() Manager Access + RBAC Compatibility
-- ============================================================================
create or replace function public.convert_lead(p_lead_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.leads%rowtype;
  v_client_id uuid;
  v_project_id uuid;
  v_actor uuid := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
begin
  select * into v_lead from public.leads where id = p_lead_id;
  if not found then
    raise exception 'Lead not found';
  end if;

  if auth.uid() is not null and not (
    public.can_access_lead(v_lead.id)
    or public.has_permission('leads', 'edit', v_lead.owner_id, null)
  ) then
    raise exception 'Access denied to lead';
  end if;

  if v_lead.project_id is not null then
    return v_lead.project_id;
  end if;

  if v_actor = '00000000-0000-0000-0000-000000000000'::uuid then
    v_actor := v_lead.owner_id;
  end if;

  if v_lead.client_id is not null then
    v_client_id := v_lead.client_id;
  else
    insert into public.clients (name, phone, email, site_address, notes, created_by)
    values (v_lead.name, v_lead.phone, v_lead.email, v_lead.city, v_lead.notes, v_actor)
    returning id into v_client_id;
  end if;

  insert into public.projects (
    name,
    client_id,
    site_address,
    project_type,
    stage,
    size,
    budget,
    base_budget,
    owner_id,
    lead_id,
    notes,
    created_by
  )
  values (
    v_lead.name || ' — ' || v_lead.project_type,
    v_client_id,
    v_lead.city,
    v_lead.project_type,
    'Design',
    v_lead.project_size,
    coalesce(v_lead.rough_budget, 0.00),
    coalesce(v_lead.rough_budget, 0.00),
    coalesce(v_lead.owner_id, v_actor),
    v_lead.id,
    v_lead.notes,
    v_actor
  )
  returning id into v_project_id;

  update public.rooms
  set project_id = v_project_id
  where lead_id = v_lead.id
    and project_id is null;

  update public.site_visits
  set project_id = v_project_id
  where lead_id = v_lead.id
    and project_id is null;

  perform set_config('app.allow_proposal_lifecycle', 'on', true);
  update public.proposals
  set project_id = v_project_id
  where lead_id = v_lead.id
    and project_id is null;
  perform set_config('app.allow_proposal_lifecycle', 'off', true);

  update public.attachments
  set entity_type = 'project', entity_id = v_project_id
  where entity_type = 'lead'
    and entity_id = v_lead.id;

  update public.leads
  set
    client_id = v_client_id,
    project_id = v_project_id,
    stage = 'Won'
  where id = v_lead.id;

  insert into public.activities (entity_type, entity_id, kind, body, actor_id, created_by)
  values ('project', v_project_id, 'system', 'Project created from lead ' || v_lead.name, v_actor, v_actor);

  return v_project_id;
end;
$$;

-- ============================================================================
-- 5. Fix email_queue Browser INSERT RLS & Contractors Role Scope
-- ============================================================================
drop policy if exists "email_queue_staff_insert" on public.email_queue;
create policy "email_queue_staff_insert"
  on public.email_queue
  for insert
  to authenticated
  with check (
    public.current_user_role() is not null
    and status = 'pending'
    and coalesce(attempts, 0) = 0
    and sent_at is null
    and (created_by is null or created_by = auth.uid())
  );

drop policy if exists "contractors_select_scoped" on public.contractors;
create policy "contractors_select_scoped"
  on public.contractors
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or public.is_designer()
    or public.is_site_engineer()
    or public.has_permission('schedule', 'view')
    or profile_id = auth.uid()
  );

drop policy if exists "contractors_write_owner_or_designer" on public.contractors;
create policy "contractors_write_owner_or_designer"
  on public.contractors
  for all
  to authenticated
  using (public.is_owner_or_manager() or public.is_designer() or public.has_permission('schedule', 'edit'))
  with check (public.is_owner_or_manager() or public.is_designer() or public.has_permission('schedule', 'edit'));

-- ============================================================================
-- 6. Tighten Cross-Project Attachments, Storage Objects & Client Activities
-- ============================================================================
drop policy if exists "activities_select_scoped" on public.activities;
create policy "activities_select_scoped"
  on public.activities
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (
      public.is_designer()
      and (
        (entity_type = 'lead' and public.can_access_lead(entity_id))
        or (entity_type = 'project' and public.is_assigned_to_project(entity_id))
        or (
          entity_type = 'client'
          and exists (
            select 1 from public.clients c
            where c.id = entity_id and c.archived_at is null
          )
        )
      )
    )
    or (
      public.is_site_engineer()
      and entity_type = 'project'
      and public.is_assigned_to_project(entity_id)
    )
  );

create or replace function public.can_access_attachment_target(p_entity_type text, p_entity_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return false;
  end if;

  if public.is_owner_or_manager() then
    return true;
  end if;

  if p_entity_type = 'lead' then
    return public.can_access_lead(p_entity_id);
  elsif p_entity_type in ('project', 'projects') then
    return public.is_assigned_to_project(p_entity_id);
  elsif p_entity_type = 'site_visit' then
    return exists (
      select 1 from public.site_visits sv
      where sv.id = p_entity_id
        and (
          (sv.lead_id is not null and public.can_access_lead(sv.lead_id))
          or (sv.project_id is not null and public.is_assigned_to_project(sv.project_id))
          or sv.created_by = auth.uid()
        )
    );
  elsif p_entity_type = 'room' then
    return exists (
      select 1 from public.rooms r
      where r.id = p_entity_id
        and (
          (r.lead_id is not null and public.can_access_lead(r.lead_id))
          or (r.project_id is not null and public.is_assigned_to_project(r.project_id))
        )
    );
  elsif p_entity_type = 'board' then
    return exists (
      select 1 from public.boards b
      where b.id = p_entity_id and public.is_assigned_to_project(b.project_id)
    );
  elsif p_entity_type = 'punch_item' then
    return exists (
      select 1 from public.punch_items pi
      where pi.id = p_entity_id and public.is_assigned_to_project(pi.project_id)
    );
  elsif p_entity_type = 'delivery' then
    return exists (
      select 1 from public.deliveries d
      where d.id = p_entity_id and public.can_access_delivery(d.po_id)
    );
  elsif p_entity_type = 'daily_report' then
    return exists (
      select 1 from public.daily_reports dr
      where dr.id = p_entity_id and public.is_assigned_to_project(dr.project_id)
    );
  elsif p_entity_type = 'snag' then
    return exists (
      select 1 from public.snags sn
      where sn.id = p_entity_id and public.is_assigned_to_project(sn.project_id)
    );
  end if;

  return false;
end;
$$;

revoke all on function public.can_access_attachment_target(text, uuid) from public;
grant execute on function public.can_access_attachment_target(text, uuid) to authenticated;

drop policy if exists "attachments_select_scoped" on public.attachments;
create policy "attachments_select_scoped"
  on public.attachments
  for select
  to authenticated
  using (public.can_access_attachment_target(entity_type, entity_id));

drop policy if exists "attachments_insert_scoped" on public.attachments;
create policy "attachments_insert_scoped"
  on public.attachments
  for insert
  to authenticated
  with check (public.can_access_attachment_target(entity_type, entity_id));

drop policy if exists "attachments_update_scoped" on public.attachments;
create policy "attachments_update_scoped"
  on public.attachments
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (
      public.can_access_attachment_target(entity_type, entity_id)
      and (public.is_designer() or created_by = auth.uid())
    )
  )
  with check (public.can_access_attachment_target(entity_type, entity_id));

create or replace function public.can_access_storage_object(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_parts text[];
  v_prefix text;
  v_target uuid;
begin
  if auth.uid() is null then
    return false;
  end if;

  if public.is_owner_or_manager() then
    return true;
  end if;

  v_parts := string_to_array(coalesce(p_name, ''), '/');
  v_prefix := coalesce(v_parts[1], '');

  if v_prefix = 'products' then
    return public.is_studio_staff()
      or public.has_permission('vendors_products', 'view')
      or public.has_permission('accounts', 'view');
  end if;

  if array_length(v_parts, 1) >= 2 and v_parts[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_target := v_parts[2]::uuid;
  else
    return false;
  end if;

  if v_prefix = 'hr-docs' then
    return public.has_permission('hr_employees', 'view') or v_target = public.my_employee_id();
  elsif v_prefix = 'hr-claims' then
    return public.has_permission('hr_claims', 'approve')
      or public.has_permission('accounts', 'view')
      or v_target = public.my_employee_id();
  elsif v_prefix in ('lead', 'project', 'projects', 'site_visit', 'room', 'board', 'punch_item', 'delivery') then
    return public.can_access_attachment_target(v_prefix, v_target);
  end if;

  return false;
end;
$$;

revoke all on function public.can_access_storage_object(text) from public;
grant execute on function public.can_access_storage_object(text) to authenticated;

drop policy if exists "studio_files_select_authenticated" on storage.objects;
create policy "studio_files_select_authenticated"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'studio-files' and public.can_access_storage_object(name));

drop policy if exists "studio_files_insert_authenticated" on storage.objects;
create policy "studio_files_insert_authenticated"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'studio-files' and public.can_access_storage_object(name));

drop policy if exists "studio_files_update_staff" on storage.objects;
create policy "studio_files_update_staff"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'studio-files' and public.can_access_storage_object(name))
  with check (bucket_id = 'studio-files' and public.can_access_storage_object(name));
