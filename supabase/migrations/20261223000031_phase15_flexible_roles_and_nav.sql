-- Phase 15: Flexible Roles, Permission Matrix, Approval Limits, View-As & Settings Feature Switches (PRD Section 26.5 & 26.8)
-- Additive-only schema: keeps profiles.role intact while syncing into user_roles.

-- 1. Feature Switches in Settings (all v2.2 additions off by default per Section 26.8)
alter table public.settings
  add column if not exists v22_features jsonb not null
  default '{"rbac_editor": false, "grouped_nav": false, "hr_module": false, "payroll_module": false, "tally_mode": false, "designer_workspace": false}'::jsonb;

drop view if exists public.studio_display_config;
create view public.studio_display_config as
select
  company_name,
  currency,
  timezone,
  date_format,
  default_lead_time_days,
  round_robin_enabled,
  size_thresholds,
  office_hours,
  measurement_unit,
  whatsapp_templates,
  v22_features
from public.settings
where archived_at is null
limit 1;

grant select on public.studio_display_config to authenticated;

-- Allow custom/template role slugs on profiles.role while syncing user_roles
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (char_length(trim(role)) > 0);

-- 2. Access & RBAC Tables
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(trim(name)) > 0),
  description text,
  is_system boolean not null default false,
  record_scope text not null default 'own' check (record_scope in ('own', 'assigned', 'all')),
  can_see_cost_margin boolean not null default false,
  can_see_salaries boolean not null default false,
  can_see_bank_details boolean not null default false,
  can_close_periods boolean not null default false,
  can_manage_users boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  area text not null,
  action text not null check (action in ('view', 'add', 'edit', 'approve', 'export')),
  description text not null,
  sort_order integer not null default 100,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (area, action)
);

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  allowed boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (role_id, permission_id)
);

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  expires_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (user_id, role_id)
);

create table if not exists public.approval_limits (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  doc_kind text not null check (doc_kind in ('vendor_bill', 'purchase_order', 'discount', 'expense_claim')),
  max_amount numeric(12,2) check (max_amount is null or max_amount >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (role_id, doc_kind)
);

create index if not exists idx_user_roles_user on public.user_roles (user_id) where archived_at is null;
create index if not exists idx_role_permissions_role on public.role_permissions (role_id) where archived_at is null;

alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.approval_limits enable row level security;

-- updated_at + audit_log triggers on all RBAC tables
drop trigger if exists trg_roles_set_updated_at on public.roles;
create trigger trg_roles_set_updated_at before update on public.roles for each row execute function public.set_updated_at();
drop trigger if exists trg_roles_audit on public.roles;
create trigger trg_roles_audit after insert or update or delete on public.roles for each row execute function public.log_audit();

drop trigger if exists trg_permissions_set_updated_at on public.permissions;
create trigger trg_permissions_set_updated_at before update on public.permissions for each row execute function public.set_updated_at();

drop trigger if exists trg_role_permissions_set_updated_at on public.role_permissions;
create trigger trg_role_permissions_set_updated_at before update on public.role_permissions for each row execute function public.set_updated_at();
drop trigger if exists trg_role_permissions_audit on public.role_permissions;
create trigger trg_role_permissions_audit after insert or update or delete on public.role_permissions for each row execute function public.log_audit();

drop trigger if exists trg_user_roles_set_updated_at on public.user_roles;
create trigger trg_user_roles_set_updated_at before update on public.user_roles for each row execute function public.set_updated_at();
drop trigger if exists trg_user_roles_audit on public.user_roles;
create trigger trg_user_roles_audit after insert or update or delete on public.user_roles for each row execute function public.log_audit();

drop trigger if exists trg_approval_limits_set_updated_at on public.approval_limits;
create trigger trg_approval_limits_set_updated_at before update on public.approval_limits for each row execute function public.set_updated_at();
drop trigger if exists trg_approval_limits_audit on public.approval_limits;
create trigger trg_approval_limits_audit after insert or update or delete on public.approval_limits for each row execute function public.log_audit();

-- 3. Seed Role Templates, Permissions Grid, and Approval Limits
insert into public.roles (
  slug, name, description, is_system, record_scope,
  can_see_cost_margin, can_see_salaries, can_see_bank_details, can_close_periods, can_manage_users, active
) values
  ('owner', 'Owner (Admin)', 'Full access across CRM, site operations, accounts, HR, payroll, and studio settings.', true, 'all', true, true, true, true, true, true),
  ('manager', 'Manager', 'Studio-wide operations, sales, procurement, estimating, tenders, accounts, and team approvals (no settings/audit/period close).', true, 'all', true, false, false, false, false, true),
  ('designer', 'Designer', 'Own leads, clients, and projects, proposals (client pricing), mood boards, schedule, and takeoff/BOQ.', true, 'own', false, false, false, false, false, true),
  ('site_engineer', 'Site Engineer', 'Assigned projects only: rooms, measurements, deliveries, daily reports, snags, RFIs, checklists, and site stock quantities.', true, 'assigned', false, false, false, false, false, true),
  ('accountant', 'Accountant', 'Double-entry vouchers, vendor bills, bank reconciliation, GST, financial statements, and payroll posting.', true, 'all', true, true, true, false, false, true),
  ('hr', 'HR', 'Employee files, onboarding/exit, attendance, leave approvals, expense claims, and payroll preparation.', true, 'all', false, true, true, false, false, true)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  is_system = true;

with areas(area, descr, sort_base) as (
  values
    ('today', 'View Today workspace and personal/studio action items', 10),
    ('leads', 'Manage leads, pipeline board, follow-ups, and stage history', 20),
    ('clients', 'View and manage client records, 360 timeline, and health', 30),
    ('projects', 'View and manage interior design projects and team members', 40),
    ('site_visits', 'Book visits, check in/out, and record room measurements', 50),
    ('proposals', 'Build, send, and manage client proposals and contracts', 60),
    ('costs_margins', 'View trade costs, vendor costs, markups, and project margins', 70),
    ('boards', 'Create mood boards, product selections, and client approvals', 80),
    ('vendors_products', 'Manage vendors and retail product catalog', 90),
    ('purchase_orders', 'Create, send, and manage vendor purchase orders', 100),
    ('deliveries', 'Record goods deliveries, damage notes, and photos', 110),
    ('estimating_boq', 'Drawing takeoff, rate library, estimates, BOQ, and running bills', 120),
    ('tenders', 'Tenders register, vendor RFQs, and bid comparison', 130),
    ('schedule', 'WBS schedule, Gantt dependencies, baselines, tasks, and timers', 140),
    ('site_ops', 'Daily reports, snag pins, RFIs, submittals, checklists, and site stock', 150),
    ('invoices_budgets', 'Project budgets vs spent, change orders, invoices, and receipts', 160),
    ('accounts', 'Chart of accounts, vouchers, vendor bills, bank recon, and financial statements', 170),
    ('reports', 'Studio analytics, sales targets, weighted forecast, and CSV exports', 180),
    ('settings', 'Company profile, tax mode, templates, lookup lists, and feature switches', 190),
    ('team_roles', 'Team invites, roles matrix, approval limits, and View-As simulator', 200),
    ('audit_log', 'Read-only studio audit log and full database backups', 210),
    ('hr_employees', 'Employee files, documents, onboarding, and exit checklists', 220),
    ('hr_attendance_leave', 'Attendance shifts, leave balances, leave approvals, and holidays', 230),
    ('hr_payroll', 'Salary structures, statutory rules, monthly payroll runs, and payslips', 240),
    ('hr_claims', 'Staff expense claims and reimbursements', 250)
),
actions(action, label_suffix, action_ord) as (
  values
    ('view', 'View', 1),
    ('add', 'Create / Add', 2),
    ('edit', 'Edit / Update', 3),
    ('approve', 'Approve / Certify', 4),
    ('export', 'Export CSV / PDF', 5)
)
insert into public.permissions (area, action, description, sort_order)
select
  a.area,
  act.action,
  act.label_suffix || ': ' || a.descr,
  a.sort_base + act.action_ord
from areas a
cross join actions act
on conflict (area, action) do update set
  description = excluded.description,
  sort_order = excluded.sort_order;

-- Populate starter role_permissions matching PRD Sections 4, 13.4 & 26.5 exactly
with matrix as (
  -- owner: full on everything
  select r.id as role_id, p.id as perm_id, true as allowed
  from public.roles r
  cross join public.permissions p
  where r.slug = 'owner'

  union all
  -- manager: full operational & accounts except settings, team_roles, audit_log, hr_payroll
  select r.id, p.id,
    case
      when p.area in ('settings', 'team_roles', 'audit_log', 'hr_payroll') then false
      when p.area = 'hr_employees' and p.action in ('view', 'export') then true
      when p.area = 'hr_employees' then false
      when p.area = 'hr_attendance_leave' and p.action in ('view', 'approve', 'export') then true
      when p.area = 'hr_attendance_leave' then false
      when p.area = 'hr_claims' and p.action in ('view', 'approve', 'export') then true
      when p.area = 'hr_claims' then false
      else true
    end
  from public.roles r
  cross join public.permissions p
  where r.slug = 'manager'

  union all
  -- designer: own sales/projects/schedule/estimating_boq, retail catalog read, zero cost/accounts/settings
  select r.id, p.id,
    case
      when p.area in ('today', 'leads', 'clients', 'projects', 'site_visits', 'boards', 'schedule', 'estimating_boq')
        and p.action in ('view', 'add', 'edit', 'export') then true
      when p.area = 'proposals' and p.action in ('view', 'add', 'edit', 'export') then true
      when p.area = 'site_ops' and p.action in ('view', 'add', 'edit', 'approve', 'export') then true
      when p.area in ('vendors_products', 'purchase_orders', 'deliveries', 'invoices_budgets') and p.action = 'view' then true
      when p.area = 'reports' and p.action in ('view', 'export') then true
      when p.area in ('hr_employees', 'hr_payroll') and p.action = 'view' then true
      when p.area = 'hr_attendance_leave' and p.action in ('view', 'add') then true
      when p.area = 'hr_claims' and p.action in ('view', 'add', 'edit') then true
      else false
    end
  from public.roles r
  cross join public.permissions p
  where r.slug = 'designer'

  union all
  -- site_engineer: assigned projects only, zero money
  select r.id, p.id,
    case
      when p.area = 'today' and p.action in ('view', 'add', 'edit') then true
      when p.area in ('projects', 'boards', 'estimating_boq') and p.action = 'view' then true
      when p.area in ('site_visits', 'deliveries', 'schedule', 'site_ops') and p.action in ('view', 'add', 'edit') then true
      when p.area in ('hr_employees', 'hr_payroll') and p.action = 'view' then true
      when p.area = 'hr_attendance_leave' and p.action in ('view', 'add') then true
      when p.area = 'hr_claims' and p.action in ('view', 'add', 'edit') then true
      else false
    end
  from public.roles r
  cross join public.permissions p
  where r.slug = 'site_engineer'

  union all
  -- accountant: accounts & financial statements + payroll view/post + HR basic read
  select r.id, p.id,
    case
      when p.area in ('today', 'accounts', 'invoices_budgets', 'costs_margins', 'reports') then true
      when p.area in ('projects', 'vendors_products', 'purchase_orders', 'deliveries', 'estimating_boq', 'tenders') and p.action in ('view', 'export') then true
      when p.area in ('hr_employees', 'hr_attendance_leave') and p.action = 'view' then true
      when p.area in ('hr_payroll', 'hr_claims') and p.action in ('view', 'approve', 'export') then true
      else false
    end
  from public.roles r
  cross join public.permissions p
  where r.slug = 'accountant'

  union all
  -- hr: people, leave, claims, payroll prep, invite users
  select r.id, p.id,
    case
      when p.area in ('today', 'hr_employees', 'hr_attendance_leave') then true
      when p.area = 'hr_payroll' and p.action in ('view', 'add', 'edit', 'export') then true
      when p.area = 'hr_claims' and p.action in ('view', 'add', 'edit', 'export') then true
      when p.area = 'team_roles' and p.action in ('view', 'add') then true
      else false
    end
  from public.roles r
  cross join public.permissions p
  where r.slug = 'hr'
)
insert into public.role_permissions (role_id, permission_id, allowed)
select role_id, perm_id, allowed from matrix
on conflict (role_id, permission_id) do nothing;

-- Seed default approval limits
insert into public.approval_limits (role_id, doc_kind, max_amount)
select r.id, k.doc_kind,
  case
    when r.slug = 'owner' then null
    when r.slug = 'manager' and k.doc_kind in ('vendor_bill', 'purchase_order') then 200000.00
    when r.slug = 'manager' and k.doc_kind = 'discount' then 50000.00
    when r.slug = 'manager' and k.doc_kind = 'expense_claim' then 25000.00
    when r.slug = 'accountant' and k.doc_kind in ('vendor_bill', 'expense_claim') then 500000.00
    else 0.00
  end
from public.roles r
cross join (values ('vendor_bill'), ('purchase_order'), ('discount'), ('expense_claim')) as k(doc_kind)
on conflict (role_id, doc_kind) do nothing;

-- Backfill user_roles from existing profiles
insert into public.user_roles (user_id, role_id)
select pr.id, r.id
from public.profiles pr
join public.roles r on r.slug = pr.role
where pr.archived_at is null
on conflict (user_id, role_id) do nothing;

-- 4. Keep profiles.role <-> user_roles synchronized + Owner protection
create or replace function public.sync_profile_to_user_roles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_role_id uuid;
  v_old_role_id uuid;
begin
  select id into v_new_role_id from public.roles where slug = new.role and archived_at is null limit 1;
  if v_new_role_id is not null then
    insert into public.user_roles (user_id, role_id, archived_at, expires_at)
    values (new.id, v_new_role_id, null, null)
    on conflict (user_id, role_id) do update set archived_at = null, expires_at = null;
  end if;

  if tg_op = 'UPDATE' and old.role is distinct from new.role then
    select id into v_old_role_id from public.roles where slug = old.role limit 1;
    if v_old_role_id is not null then
      delete from public.user_roles where user_id = new.id and role_id = v_old_role_id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_sync_user_roles on public.profiles;
create trigger trg_profiles_sync_user_roles
  after insert or update of role on public.profiles
  for each row execute function public.sync_profile_to_user_roles();

create or replace function public.guard_at_least_one_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_role_id uuid;
  v_other_owners integer;
begin
  select id into v_owner_role_id from public.roles where slug = 'owner' limit 1;
  if v_owner_role_id is null then
    return coalesce(new, old);
  end if;

  if old.role_id = v_owner_role_id and (
    tg_op = 'DELETE'
    or new.archived_at is not null
    or (new.expires_at is not null and new.expires_at <= timezone('utc', now()))
    or new.role_id <> v_owner_role_id
  ) then
    select count(*) into v_other_owners
    from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id
    where ur.role_id = v_owner_role_id
      and ur.id <> old.id
      and ur.archived_at is null
      and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
      and pr.active = true
      and pr.archived_at is null;

    if v_other_owners < 1 then
      raise exception 'At least one active Owner must remain in the studio.';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_user_roles_guard_owner on public.user_roles;
create trigger trg_user_roles_guard_owner
  before update or delete on public.user_roles
  for each row execute function public.guard_at_least_one_owner();

-- 5. Core Server Permission Check: public.has_permission()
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

  -- '2' = assigned project scope
  if v_allowed_scope = '2' then
    if p_project_id is not null then
      return exists (
        select 1 from public.project_members pm
        where pm.project_id = p_project_id and pm.user_id = p_user_id and pm.archived_at is null
      ) or exists (
        select 1 from public.projects pr
        where pr.id = p_project_id and (pr.owner_id = p_user_id or pr.created_by = p_user_id)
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
      where pr.id = p_project_id and (pr.owner_id = p_user_id or pr.created_by = p_user_id)
    ) or exists (
      select 1 from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = p_user_id and pm.archived_at is null
    );
  end if;

  return true;
end;
$$;

create or replace function public.has_permission(
  p_area text,
  p_action text,
  p_owner_id uuid default null,
  p_project_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_permission_for_user(auth.uid(), p_area, p_action, p_owner_id, p_project_id);
$$;

revoke all on function public.has_permission_for_user(uuid, text, text, uuid, uuid) from public;
grant execute on function public.has_permission_for_user(uuid, text, text, uuid, uuid) to authenticated;

revoke all on function public.has_permission(text, text, uuid, uuid) from public;
grant execute on function public.has_permission(text, text, uuid, uuid) to authenticated;

-- Helper returning effective permissions + flags + approval limits for a user (used by UI and Owner View-As)
create or replace function public.get_effective_permissions(p_target_user_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := coalesce(p_target_user_id, auth.uid());
  v_profile public.profiles%rowtype;
  v_roles jsonb;
  v_flags jsonb;
  v_perms jsonb;
  v_limits jsonb;
begin
  if v_uid is null then
    return '{}'::jsonb;
  end if;

  if p_target_user_id is not null and p_target_user_id <> auth.uid() and not public.is_owner() then
    raise exception 'Only an Owner can preview another user''s permissions.';
  end if;

  select * into v_profile from public.profiles where id = v_uid and archived_at is null;
  if not found then
    return '{}'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'slug', r.slug, 'name', r.name, 'record_scope', r.record_scope, 'expires_at', ur.expires_at
  )), '[]'::jsonb)
  into v_roles
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = v_uid
    and ur.archived_at is null
    and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
    and r.active = true and r.archived_at is null;

  select jsonb_build_object(
    'can_see_cost_margin', coalesce(bool_or(r.can_see_cost_margin), false),
    'can_see_salaries', coalesce(bool_or(r.can_see_salaries), false),
    'can_see_bank_details', coalesce(bool_or(r.can_see_bank_details), false),
    'can_close_periods', coalesce(bool_or(r.can_close_periods), false),
    'can_manage_users', coalesce(bool_or(r.can_manage_users), false),
    'record_scope', coalesce(max(case r.record_scope when 'all' then '3-all' when 'assigned' then '2-assigned' else '1-own' end), '1-own')
  )
  into v_flags
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = v_uid
    and ur.archived_at is null
    and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
    and r.active = true and r.archived_at is null;

  select coalesce(jsonb_object_agg(k, true), '{}'::jsonb)
  into v_perms
  from (
    select distinct (p.area || '.' || p.action) as k
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = r.id and rp.archived_at is null and rp.allowed = true
    join public.permissions p on p.id = rp.permission_id and p.archived_at is null
    where ur.user_id = v_uid
      and ur.archived_at is null
      and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
      and r.active = true and r.archived_at is null
  ) sub;

  select coalesce(jsonb_object_agg(doc_kind, lim), '{}'::jsonb)
  into v_limits
  from (
    select al.doc_kind,
      case when bool_or(al.max_amount is null) then null else max(al.max_amount) end as lim
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.approval_limits al on al.role_id = r.id and al.archived_at is null
    where ur.user_id = v_uid
      and ur.archived_at is null
      and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
      and r.active = true and r.archived_at is null
    group by al.doc_kind
  ) lsub;

  return jsonb_build_object(
    'user_id', v_uid,
    'full_name', v_profile.full_name,
    'legacy_role', v_profile.role,
    'roles', v_roles,
    'flags', v_flags,
    'permissions', v_perms,
    'approval_limits', v_limits
  );
end;
$$;

revoke all on function public.get_effective_permissions(uuid) from public;
grant execute on function public.get_effective_permissions(uuid) to authenticated;

-- 6. Policies on RBAC Tables
drop policy if exists "roles_select_authenticated" on public.roles;
create policy "roles_select_authenticated" on public.roles for select to authenticated using (archived_at is null);

drop policy if exists "roles_write_admin" on public.roles;
create policy "roles_write_admin" on public.roles for all to authenticated
  using (public.is_owner() or public.has_permission('team_roles', 'edit'))
  with check (public.is_owner() or public.has_permission('team_roles', 'edit'));

drop policy if exists "permissions_select_authenticated" on public.permissions;
create policy "permissions_select_authenticated" on public.permissions for select to authenticated using (archived_at is null);

drop policy if exists "role_permissions_select_authenticated" on public.role_permissions;
create policy "role_permissions_select_authenticated" on public.role_permissions for select to authenticated using (archived_at is null);

drop policy if exists "role_permissions_write_admin" on public.role_permissions;
create policy "role_permissions_write_admin" on public.role_permissions for all to authenticated
  using (public.is_owner() or public.has_permission('team_roles', 'edit'))
  with check (public.is_owner() or public.has_permission('team_roles', 'edit'));

drop policy if exists "user_roles_select_scoped" on public.user_roles;
create policy "user_roles_select_scoped" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_owner() or public.has_permission('team_roles', 'view'));

drop policy if exists "user_roles_write_admin" on public.user_roles;
create policy "user_roles_write_admin" on public.user_roles for all to authenticated
  using (public.is_owner() or public.has_permission('team_roles', 'edit'))
  with check (public.is_owner() or public.has_permission('team_roles', 'edit'));

drop policy if exists "approval_limits_select_authenticated" on public.approval_limits;
create policy "approval_limits_select_authenticated" on public.approval_limits for select to authenticated using (archived_at is null);

drop policy if exists "approval_limits_write_admin" on public.approval_limits;
create policy "approval_limits_write_admin" on public.approval_limits for all to authenticated
  using (public.is_owner() or public.has_permission('team_roles', 'edit'))
  with check (public.is_owner() or public.has_permission('team_roles', 'edit'));

-- 7. Incremental Atomic Policy Swaps onto has_permission() (Section 26.8: drop old + create new in same migration)
-- 7a. Audit log
drop policy if exists "audit_log_owner_select" on public.audit_log;
create policy "audit_log_permission_select"
  on public.audit_log for select to authenticated
  using (public.has_permission('audit_log', 'view'));

-- 7b. Settings
drop policy if exists "settings_insert_owner_only" on public.settings;
create policy "settings_permission_insert"
  on public.settings for insert to authenticated
  with check (public.has_permission('settings', 'add'));

drop policy if exists "settings_update_owner_only" on public.settings;
create policy "settings_permission_update"
  on public.settings for update to authenticated
  using (public.has_permission('settings', 'edit'))
  with check (public.has_permission('settings', 'edit'));

-- 7c. Accounts core tables (accounts, vouchers, bank_accounts, vendor_bills)
drop policy if exists "accounts_admin_only" on public.accounts;
create policy "accounts_permission_select" on public.accounts for select to authenticated
  using (public.has_permission('accounts', 'view'));
create policy "accounts_permission_insert" on public.accounts for insert to authenticated
  with check (public.has_permission('accounts', 'add'));
create policy "accounts_permission_update" on public.accounts for update to authenticated
  using (public.has_permission('accounts', 'edit'))
  with check (public.has_permission('accounts', 'edit'));

drop policy if exists "vouchers_admin_only" on public.vouchers;
create policy "vouchers_permission_select" on public.vouchers for select to authenticated
  using (public.has_permission('accounts', 'view', created_by, project_id));
create policy "vouchers_permission_insert" on public.vouchers for insert to authenticated
  with check (public.has_permission('accounts', 'add', created_by, project_id));
create policy "vouchers_permission_update" on public.vouchers for update to authenticated
  using (public.has_permission('accounts', 'edit', created_by, project_id))
  with check (public.has_permission('accounts', 'edit', created_by, project_id));

drop policy if exists "bank_accounts_admin_only" on public.bank_accounts;
create policy "bank_accounts_permission_select" on public.bank_accounts for select to authenticated
  using (public.has_permission('accounts', 'view'));
create policy "bank_accounts_permission_write" on public.bank_accounts for all to authenticated
  using (public.has_permission('accounts', 'edit'))
  with check (public.has_permission('accounts', 'edit'));

drop policy if exists "vendor_bills_admin_only" on public.vendor_bills;
create policy "vendor_bills_permission_select" on public.vendor_bills for select to authenticated
  using (public.has_permission('accounts', 'view', created_by, project_id));
create policy "vendor_bills_permission_insert" on public.vendor_bills for insert to authenticated
  with check (public.has_permission('accounts', 'add', created_by, project_id));
create policy "vendor_bills_permission_update" on public.vendor_bills for update to authenticated
  using (public.has_permission('accounts', 'edit', created_by, project_id))
  with check (public.has_permission('accounts', 'edit', created_by, project_id));

-- 7d. Sales targets (reports area: Manager/Owner all, Designer own, Site Engineer none)
drop policy if exists "sales_targets_select_scoped" on public.sales_targets;
drop policy if exists "sales_targets_write_admin" on public.sales_targets;
create policy "sales_targets_permission_select"
  on public.sales_targets for select to authenticated
  using (public.has_permission('reports', 'view', user_id, null));
create policy "sales_targets_permission_write"
  on public.sales_targets for all to authenticated
  using (public.has_permission('reports', 'edit', user_id, null))
  with check (public.has_permission('reports', 'edit', user_id, null));

-- 8. Dynamic Approval Limit Check on Vendor Bills (honors approval_limits table)
create or replace function public.guard_vendor_bill_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_limit numeric(12,2);
  v_has_unlimited boolean := false;
begin
  if new.status = 'Approved' and old.status is distinct from 'Approved' then
    v_creator := coalesce(old.submitted_by, old.created_by);
    if auth.uid() is not null and v_creator is not null and auth.uid() = v_creator then
      raise exception 'Creator cannot approve their own vendor bill (4-eyes separation required).';
    end if;

    if auth.uid() is not null and not public.is_owner() then
      select coalesce(bool_or(al.max_amount is null), false), max(al.max_amount)
      into v_has_unlimited, v_limit
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.approval_limits al on al.role_id = r.id and al.archived_at is null
      where ur.user_id = auth.uid()
        and ur.archived_at is null
        and (ur.expires_at is null or ur.expires_at > timezone('utc', now()))
        and r.active = true and r.archived_at is null
        and al.doc_kind = 'vendor_bill';

      if not v_has_unlimited then
        if v_limit is null and public.is_manager() then
          select coalesce(manager_bill_approval_limit, 200000.00)
          into v_limit
          from public.settings
          where archived_at is null
          limit 1;
          v_limit := coalesce(v_limit, 200000.00);
        end if;
        if v_limit is not null and new.total_amount > v_limit then
          raise exception 'Bill total (%) exceeds your role approval limit (%); higher approval required.',
            new.total_amount, v_limit;
        end if;
      end if;
    end if;

    new.approved_by := coalesce(new.approved_by, auth.uid());
    new.approved_at := coalesce(new.approved_at, timezone('utc', now()));
  end if;
  return new;
end;
$$;
