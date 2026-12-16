-- Migration 19: 4-Role Permissions Matrix (owner, manager, designer, site_engineer)
-- Enforces strict Zero-Money isolation for Designer & Site Engineer, Manager full operational/financial
-- access (excluding Owner-only Settings/Team/Audit/Export), and Site Engineer assigned-project scoping.

-- 1. Migrate legacy roles -> matrix roles and update profiles constraint
alter table public.profiles drop constraint if exists profiles_role_check;

update public.profiles
set role = case
  when role = 'procurement' then 'manager'
  when role = 'contractor' then 'site_engineer'
  else role
end
where role in ('procurement', 'contractor');

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('owner', 'manager', 'designer', 'site_engineer'));

-- 2. Role & Assignment Helper Functions (SECURITY DEFINER)
create or replace function public.is_owner_or_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('owner', 'manager'), false);
$$;

create or replace function public.is_designer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'designer', false);
$$;

create or replace function public.is_site_engineer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'site_engineer', false);
$$;

create or replace function public.is_studio_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('owner', 'manager', 'designer'), false);
$$;

-- Keep legacy helper aliases working smoothly with updated semantics
create or replace function public.is_owner_or_designer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('owner', 'manager', 'designer'), false);
$$;

create or replace function public.is_owner_or_procurement()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('owner', 'manager'), false);
$$;

create or replace function public.is_assigned_to_me(p_profile_id uuid, p_contractor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_profile_id = auth.uid()
    or (
      p_contractor_id is not null
      and exists (
        select 1 from public.contractors c
        where c.id = p_contractor_id
          and c.profile_id = auth.uid()
          and c.archived_at is null
      )
    );
$$;

create or replace function public.is_assigned_to_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner_or_manager()
    or exists (
      select 1 from public.projects pr
      where pr.id = p_project_id
        and (
          (
            public.is_designer()
            and (
              pr.owner_id = auth.uid()
              or auth.uid() = any(coalesce(pr.member_ids, '{}'))
              or pr.created_by = auth.uid()
            )
          )
          or (
            public.is_site_engineer()
            and (
              auth.uid() = any(coalesce(pr.member_ids, '{}'))
              or exists (
                select 1 from public.tasks t
                where t.project_id = p_project_id
                  and t.archived_at is null
                  and public.is_assigned_to_me(t.assignee_profile_id, t.contractor_id)
              )
              or exists (
                select 1 from public.punch_items pi
                where pi.project_id = p_project_id
                  and pi.archived_at is null
                  and public.is_assigned_to_me(pi.assignee_profile_id, pi.contractor_id)
              )
              or exists (
                select 1 from public.site_visits sv
                where sv.project_id = p_project_id
                  and sv.archived_at is null
                  and auth.uid() = any(coalesce(sv.attendees, '{}'))
              )
            )
          )
        )
    );
$$;

create or replace function public.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_assigned_to_project(p_project_id);
$$;

create or replace function public.can_access_lead(p_lead_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner_or_manager()
    or (
      public.is_designer()
      and exists (
        select 1 from public.leads l
        where l.id = p_lead_id
          and (l.owner_id = auth.uid() or l.created_by = auth.uid())
      )
    );
$$;

revoke all on function public.is_owner_or_manager() from public;
grant execute on function public.is_owner_or_manager() to authenticated;
revoke all on function public.is_designer() from public;
grant execute on function public.is_designer() to authenticated;
revoke all on function public.is_site_engineer() from public;
grant execute on function public.is_site_engineer() to authenticated;
revoke all on function public.is_studio_staff() from public;
grant execute on function public.is_studio_staff() to authenticated;
revoke all on function public.is_assigned_to_project(uuid) from public;
grant execute on function public.is_assigned_to_project(uuid) to authenticated;
revoke all on function public.can_access_lead(uuid) from public;
grant execute on function public.can_access_lead(uuid) to authenticated;

-- 3. Settings non-admin display config + strictly Owner-only settings access
drop policy if exists "settings_select_authenticated" on public.settings;
create policy "settings_select_owner_only"
  on public.settings
  for select
  to authenticated
  using (public.is_owner() and archived_at is null);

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
  whatsapp_templates
from public.settings
where archived_at is null
limit 1;

grant select on public.studio_display_config to authenticated;

-- 4. Leads: Full for Owner & Manager; zero rough_budget for Designer via designer_leads view & RPC; No for Site Engineer
drop policy if exists "leads_select_scoped" on public.leads;
drop policy if exists "leads_insert_scoped" on public.leads;
drop policy if exists "leads_update_scoped" on public.leads;

create policy "leads_select_owner_or_manager"
  on public.leads
  for select
  to authenticated
  using (public.is_owner_or_manager());

create policy "leads_insert_owner_manager_or_designer"
  on public.leads
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or (
      public.is_designer()
      and owner_id = auth.uid()
      and rough_budget is null
    )
  );

create policy "leads_update_owner_or_manager"
  on public.leads
  for update
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop view if exists public.designer_leads;
create view public.designer_leads as
select
  l.id,
  l.name,
  l.phone,
  l.email,
  l.source,
  l.project_type,
  l.city,
  l.owner_id,
  l.stage,
  l.stage_entered_at,
  l.next_follow_up,
  l.project_size,
  l.suggested_size,
  l.total_sq_ft,
  l.lost_reason,
  l.notes,
  l.client_id,
  l.project_id,
  l.created_at,
  l.updated_at,
  l.created_by,
  l.archived_at
from public.leads l
where l.archived_at is null
  and (
    public.is_owner_or_manager()
    or (public.is_designer() and (l.owner_id = auth.uid() or l.created_by = auth.uid()))
  );

grant select on public.designer_leads to authenticated;

create or replace function public.save_designer_lead(
  p_lead_id uuid default null,
  p_name text default null,
  p_phone text default null,
  p_email text default null,
  p_source text default null,
  p_project_type text default null,
  p_city text default null,
  p_next_follow_up timestamptz default null,
  p_stage text default null,
  p_project_size text default null,
  p_lost_reason text default null,
  p_notes text default null,
  p_archived_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_studio_staff() then
    raise exception 'Permission denied';
  end if;

  if p_lead_id is null then
    insert into public.leads (
      name, phone, email, source, project_type, city,
      owner_id, stage, next_follow_up, project_size, notes, created_by
    )
    values (
      trim(p_name),
      nullif(trim(p_phone), ''),
      nullif(trim(p_email), ''),
      coalesce(nullif(trim(p_source), ''), 'Other'),
      coalesce(nullif(trim(p_project_type), ''), 'Full Home Interior'),
      nullif(trim(p_city), ''),
      auth.uid(),
      coalesce(nullif(trim(p_stage), ''), 'New enquiry'),
      coalesce(p_next_follow_up, timezone('utc', now()) + interval '1 day'),
      nullif(trim(p_project_size), ''),
      nullif(trim(p_notes), ''),
      auth.uid()
    )
    returning id into v_id;
    return v_id;
  end if;

  if not public.can_access_lead(p_lead_id) then
    raise exception 'Permission denied for this lead';
  end if;

  update public.leads
  set
    name = coalesce(nullif(trim(p_name), ''), name),
    phone = case when p_phone is not null then nullif(trim(p_phone), '') else phone end,
    email = case when p_email is not null then nullif(trim(p_email), '') else email end,
    source = coalesce(nullif(trim(p_source), ''), source),
    project_type = coalesce(nullif(trim(p_project_type), ''), project_type),
    city = case when p_city is not null then nullif(trim(p_city), '') else city end,
    next_follow_up = coalesce(p_next_follow_up, next_follow_up),
    stage = coalesce(nullif(trim(p_stage), ''), stage),
    project_size = case when p_project_size is not null then nullif(trim(p_project_size), '') else project_size end,
    lost_reason = case when p_lost_reason is not null then nullif(trim(p_lost_reason), '') else lost_reason end,
    notes = case when p_notes is not null then nullif(trim(p_notes), '') else notes end,
    archived_at = p_archived_at
  where id = p_lead_id
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.save_designer_lead(uuid, text, text, text, text, text, text, timestamptz, text, text, text, text, timestamptz) from public;
grant execute on function public.save_designer_lead(uuid, text, text, text, text, text, text, timestamptz, text, text, text, text, timestamptz) to authenticated;

drop policy if exists "lead_stage_history_select_scoped" on public.lead_stage_history;
create policy "lead_stage_history_select_scoped"
  on public.lead_stage_history
  for select
  to authenticated
  using (public.can_access_lead(lead_id));

drop policy if exists "activities_select_scoped" on public.activities;
drop policy if exists "activities_insert_scoped" on public.activities;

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
        or (entity_type = 'client')
      )
    )
    or (
      public.is_site_engineer()
      and entity_type = 'project'
      and public.is_assigned_to_project(entity_id)
    )
  );

create policy "activities_insert_scoped"
  on public.activities
  for insert
  to authenticated
  with check (
    public.is_studio_staff()
    or (public.is_site_engineer() and entity_type = 'project' and public.is_assigned_to_project(entity_id))
  );

-- 5. Clients: Full Owner/Manager; Own projects' clients Designer; Name & Site Address only for Site Engineer
drop policy if exists "clients_select_owner_or_designer" on public.clients;
drop policy if exists "clients_insert_owner_or_designer" on public.clients;
drop policy if exists "clients_update_owner_or_designer" on public.clients;

create policy "clients_select_scoped"
  on public.clients
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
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
          where l.client_id = id and l.owner_id = auth.uid()
        )
      )
    )
  );

create policy "clients_insert_studio_staff"
  on public.clients
  for insert
  to authenticated
  with check (public.is_studio_staff());

create policy "clients_update_scoped"
  on public.clients
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (
      public.is_designer()
      and (
        created_by = auth.uid()
        or exists (
          select 1 from public.projects pr
          where pr.client_id = id
            and (pr.owner_id = auth.uid() or auth.uid() = any(coalesce(pr.member_ids, '{}')))
        )
      )
    )
  )
  with check (public.is_studio_staff());

drop view if exists public.site_engineer_project_clients;
create view public.site_engineer_project_clients as
select
  pr.id as project_id,
  pr.name as project_name,
  c.name as client_name,
  coalesce(pr.site_address, c.site_address) as site_address
from public.projects pr
left join public.clients c on c.id = pr.client_id
where pr.archived_at is null
  and public.is_assigned_to_project(pr.id);

grant select on public.site_engineer_project_clients to authenticated;

-- 6. Projects: Full Owner/Manager; Designer reads designer_projects (zero money); Site Engineer reads contractor_assigned_projects (zero money)
drop policy if exists "projects_select_scoped" on public.projects;
drop policy if exists "projects_insert_owner_or_designer" on public.projects;
drop policy if exists "projects_update_owner_or_designer" on public.projects;

create policy "projects_select_owner_or_manager"
  on public.projects
  for select
  to authenticated
  using (public.is_owner_or_manager());

create policy "projects_insert_owner_or_manager"
  on public.projects
  for insert
  to authenticated
  with check (public.is_owner_or_manager());

create policy "projects_update_owner_or_manager"
  on public.projects
  for update
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop view if exists public.designer_projects;
create view public.designer_projects as
select
  pr.id,
  pr.name,
  pr.client_id,
  pr.site_address,
  pr.project_type,
  pr.stage,
  pr.stage_entered_at,
  pr.size,
  pr.start_date,
  pr.target_date,
  pr.owner_id,
  pr.member_ids,
  pr.lead_id,
  pr.notes,
  pr.created_at,
  pr.updated_at,
  pr.created_by,
  pr.archived_at
from public.projects pr
where pr.archived_at is null
  and (
    public.is_owner_or_manager()
    or (
      public.is_designer()
      and (
        pr.owner_id = auth.uid()
        or auth.uid() = any(coalesce(pr.member_ids, '{}'))
        or pr.created_by = auth.uid()
      )
    )
  );

grant select on public.designer_projects to authenticated;

drop view if exists public.contractor_assigned_projects;
create view public.contractor_assigned_projects as
select
  p.id,
  p.name,
  p.stage,
  p.site_address,
  c.name as client_name,
  p.updated_at
from public.projects p
left join public.clients c on c.id = p.client_id
where p.archived_at is null
  and public.is_assigned_to_project(p.id);

grant select on public.contractor_assigned_projects to authenticated;

create or replace function public.save_designer_project(
  p_project_id uuid default null,
  p_name text default null,
  p_client_id uuid default null,
  p_site_address text default null,
  p_project_type text default null,
  p_stage text default null,
  p_size text default null,
  p_start_date date default null,
  p_target_date date default null,
  p_notes text default null,
  p_archived_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_studio_staff() then
    raise exception 'Permission denied';
  end if;

  if p_project_id is null then
    insert into public.projects (
      name, client_id, site_address, project_type, size,
      start_date, target_date, notes, owner_id, budget, base_budget, created_by
    )
    values (
      trim(p_name),
      p_client_id,
      nullif(trim(p_site_address), ''),
      coalesce(nullif(trim(p_project_type), ''), 'Full Home Interior'),
      coalesce(nullif(trim(p_size), ''), 'Medium'),
      p_start_date,
      p_target_date,
      nullif(trim(p_notes), ''),
      auth.uid(),
      0.00,
      0.00,
      auth.uid()
    )
    returning id into v_id;
    return v_id;
  end if;

  if not public.is_assigned_to_project(p_project_id) then
    raise exception 'Permission denied for project';
  end if;

  update public.projects
  set
    name = coalesce(nullif(trim(p_name), ''), name),
    site_address = case when p_site_address is not null then nullif(trim(p_site_address), '') else site_address end,
    project_type = coalesce(nullif(trim(p_project_type), ''), project_type),
    stage = coalesce(nullif(trim(p_stage), ''), stage),
    size = coalesce(nullif(trim(p_size), ''), size),
    start_date = coalesce(p_start_date, start_date),
    target_date = coalesce(p_target_date, target_date),
    notes = case when p_notes is not null then nullif(trim(p_notes), '') else notes end,
    archived_at = p_archived_at
  where id = p_project_id
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.save_designer_project(uuid, text, uuid, text, text, text, text, date, date, text, timestamptz) from public;
grant execute on function public.save_designer_project(uuid, text, uuid, text, text, text, text, date, date, text, timestamptz) to authenticated;

drop policy if exists "project_stage_history_select_scoped" on public.project_stage_history;
create policy "project_stage_history_select_scoped"
  on public.project_stage_history
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

-- 7. Site Visits, Rooms & Attachments: Full Owner/Manager; Own Designer; Full on assigned projects for Site Engineer
drop policy if exists "site_visits_select_scoped" on public.site_visits;
drop policy if exists "site_visits_insert_owner_or_designer" on public.site_visits;
drop policy if exists "site_visits_update_scoped" on public.site_visits;

create policy "site_visits_select_scoped"
  on public.site_visits
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (lead_id is not null and public.can_access_lead(lead_id))
    or (project_id is not null and public.is_assigned_to_project(project_id))
  );

create policy "site_visits_insert_scoped"
  on public.site_visits
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and ((lead_id is not null and public.can_access_lead(lead_id)) or (project_id is not null and public.is_assigned_to_project(project_id))))
    or (public.is_site_engineer() and project_id is not null and public.is_assigned_to_project(project_id))
  );

create policy "site_visits_update_scoped"
  on public.site_visits
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and ((lead_id is not null and public.can_access_lead(lead_id)) or (project_id is not null and public.is_assigned_to_project(project_id))))
    or (public.is_site_engineer() and project_id is not null and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and ((lead_id is not null and public.can_access_lead(lead_id)) or (project_id is not null and public.is_assigned_to_project(project_id))))
    or (public.is_site_engineer() and project_id is not null and public.is_assigned_to_project(project_id))
  );

drop policy if exists "rooms_select_owner_or_designer" on public.rooms;
drop policy if exists "rooms_insert_owner_or_designer" on public.rooms;
drop policy if exists "rooms_update_owner_or_designer" on public.rooms;

create policy "rooms_select_scoped"
  on public.rooms
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (lead_id is not null and public.can_access_lead(lead_id))
    or (project_id is not null and public.is_assigned_to_project(project_id))
  );

create policy "rooms_insert_scoped"
  on public.rooms
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and ((lead_id is not null and public.can_access_lead(lead_id)) or (project_id is not null and public.is_assigned_to_project(project_id))))
    or (public.is_site_engineer() and project_id is not null and public.is_assigned_to_project(project_id))
  );

create policy "rooms_update_scoped"
  on public.rooms
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and ((lead_id is not null and public.can_access_lead(lead_id)) or (project_id is not null and public.is_assigned_to_project(project_id))))
    or (public.is_site_engineer() and project_id is not null and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and ((lead_id is not null and public.can_access_lead(lead_id)) or (project_id is not null and public.is_assigned_to_project(project_id))))
    or (public.is_site_engineer() and project_id is not null and public.is_assigned_to_project(project_id))
  );

drop policy if exists "attachments_select_authenticated_staff" on public.attachments;
drop policy if exists "attachments_insert_authenticated_staff" on public.attachments;
drop policy if exists "attachments_update_owner_or_designer" on public.attachments;

create policy "attachments_select_scoped"
  on public.attachments
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or public.is_designer()
    or public.is_site_engineer()
  );

create policy "attachments_insert_scoped"
  on public.attachments
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or public.is_designer()
    or public.is_site_engineer()
  );

create policy "attachments_update_scoped"
  on public.attachments
  for update
  to authenticated
  using (public.is_owner_or_manager() or public.is_designer() or (public.is_site_engineer() and created_by = auth.uid()))
  with check (public.is_owner_or_manager() or public.is_designer() or public.is_site_engineer());

drop policy if exists "studio_files_update_owner_or_designer" on storage.objects;
create policy "studio_files_update_staff"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'studio-files' and (public.is_studio_staff() or public.is_site_engineer()));

-- 8. Proposals, Costs & Margins, Invoices & Payments, Project Financials: STRICTLY Owner & Manager ONLY (Zero money for Designer & Site Engineer)
drop policy if exists "proposals_select_owner_or_designer" on public.proposals;
drop policy if exists "proposals_insert_owner_or_designer" on public.proposals;
drop policy if exists "proposals_update_owner_or_designer" on public.proposals;

create policy "proposals_owner_or_manager_only"
  on public.proposals
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "proposal_items_select_owner_or_designer" on public.proposal_items;
drop policy if exists "proposal_items_write_owner_or_designer" on public.proposal_items;

create policy "proposal_items_owner_or_manager_only"
  on public.proposal_items
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "proposal_item_costs_owner_only" on public.proposal_item_costs;
create policy "proposal_item_costs_owner_or_manager"
  on public.proposal_item_costs
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "proposal_templates_select_owner_or_designer" on public.proposal_templates;
create policy "proposal_templates_select_owner_or_manager"
  on public.proposal_templates
  for select
  to authenticated
  using (public.is_owner_or_manager());

drop policy if exists "signatures_select_owner_or_designer" on public.signatures;
create policy "signatures_select_owner_or_manager"
  on public.signatures
  for select
  to authenticated
  using (public.is_owner_or_manager());

drop policy if exists "invoices_select_owner_or_designer" on public.invoices;
drop policy if exists "invoices_write_owner_or_designer" on public.invoices;
create policy "invoices_owner_or_manager_only"
  on public.invoices
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "invoice_items_select_owner_or_designer" on public.invoice_items;
drop policy if exists "invoice_items_write_owner_or_designer" on public.invoice_items;
create policy "invoice_items_owner_or_manager_only"
  on public.invoice_items
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "payments_select_owner_or_designer" on public.payments;
drop policy if exists "payments_write_owner_or_designer" on public.payments;
create policy "payments_owner_or_manager_only"
  on public.payments
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop view if exists public.project_financials;
create view public.project_financials as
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
  and public.is_owner_or_manager();

grant select on public.project_financials to authenticated;

-- 9. Boards & Selections: Full Owner/Manager; Own Designer; Read on assigned Site Engineer
drop policy if exists "boards_owner_or_designer" on public.boards;
drop policy if exists "selections_select_scoped" on public.selections;
drop policy if exists "selections_write_owner_or_designer" on public.selections;
drop policy if exists "selections_update_procurement_status" on public.selections;

create policy "boards_select_scoped"
  on public.boards
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

create policy "boards_write_studio_staff"
  on public.boards
  for all
  to authenticated
  using (public.is_studio_staff() and public.is_assigned_to_project(project_id))
  with check (public.is_studio_staff() and public.is_assigned_to_project(project_id));

create policy "selections_select_scoped"
  on public.selections
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

create policy "selections_write_studio_staff"
  on public.selections
  for all
  to authenticated
  using (public.is_studio_staff() and public.is_assigned_to_project(project_id))
  with check (public.is_studio_staff() and public.is_assigned_to_project(project_id));

-- 10. Vendors, Products (Specs vs Retail & Trade Prices), POs & Deliveries
drop policy if exists "vendors_select_staff" on public.vendors;
drop policy if exists "vendors_write_owner_or_procurement" on public.vendors;
create policy "vendors_select_studio_staff"
  on public.vendors
  for select
  to authenticated
  using (public.is_studio_staff());
create policy "vendors_write_owner_or_manager"
  on public.vendors
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "products_select_staff" on public.products;
drop policy if exists "products_write_owner_or_procurement" on public.products;
create policy "products_select_studio_staff"
  on public.products
  for select
  to authenticated
  using (public.is_studio_staff());
create policy "products_write_owner_or_manager"
  on public.products
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

-- BOTH trade and retail prices restricted strictly to Owner & Manager (Designer has zero money access)
drop policy if exists "product_trade_prices_owner_or_procurement_only" on public.product_trade_prices;
create policy "product_trade_prices_owner_or_manager"
  on public.product_trade_prices
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "product_retail_prices_owner_or_designer_only" on public.product_retail_prices;
create policy "product_retail_prices_owner_or_manager"
  on public.product_retail_prices
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "deliveries_select_scoped" on public.deliveries;
drop policy if exists "deliveries_write_owner_or_procurement" on public.deliveries;

create or replace function public.can_access_delivery(p_po_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner_or_manager()
    or exists (
      select 1 from public.purchase_orders po
      where po.id = p_po_id
        and po.project_id is not null
        and public.is_assigned_to_project(po.project_id)
    );
$$;

revoke all on function public.can_access_delivery(uuid) from public;
grant execute on function public.can_access_delivery(uuid) to authenticated;

create policy "deliveries_select_scoped"
  on public.deliveries
  for select
  to authenticated
  using (public.can_access_delivery(po_id));

create policy "deliveries_insert_owner_or_manager"
  on public.deliveries
  for insert
  to authenticated
  with check (public.is_owner_or_manager());

create policy "deliveries_update_scoped"
  on public.deliveries
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.can_access_delivery(po_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.can_access_delivery(po_id))
  );

create or replace function public.guard_site_engineer_delivery_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_site_engineer() then
    if new.po_id is distinct from old.po_id
      or new.expected_date is distinct from old.expected_date
      or new.archived_at is distinct from old.archived_at then
      raise exception 'Site engineers may only record actual arrival, receiver, and damage notes';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_deliveries_guard_site_engineer on public.deliveries;
create trigger trg_deliveries_guard_site_engineer
  before update on public.deliveries
  for each row
  execute function public.guard_site_engineer_delivery_update();

-- 11. Tasks, Time Entries (zero hourly_rate/labour_cost for Designer & Site Engineer) & Punch List
drop policy if exists "tasks_select_scoped" on public.tasks;
drop policy if exists "tasks_insert_owner_or_designer" on public.tasks;
drop policy if exists "tasks_update_scoped" on public.tasks;

create policy "tasks_select_scoped"
  on public.tasks
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

create policy "tasks_insert_scoped"
  on public.tasks
  for insert
  to authenticated
  with check (public.is_assigned_to_project(project_id));

create policy "tasks_update_scoped"
  on public.tasks
  for update
  to authenticated
  using (public.is_assigned_to_project(project_id))
  with check (public.is_assigned_to_project(project_id));

-- Site engineer can now create & assign tasks freely on assigned projects, so remove restrictive trigger
drop trigger if exists trg_tasks_guard_contractor on public.tasks;

drop policy if exists "time_entries_select_scoped" on public.time_entries;
create policy "time_entries_select_owner_or_manager"
  on public.time_entries
  for select
  to authenticated
  using (public.is_owner_or_manager());

drop view if exists public.time_entries_safe;
create view public.time_entries_safe as
select
  te.id,
  te.task_id,
  te.project_id,
  te.user_id,
  te.started_at,
  te.stopped_at,
  te.duration_seconds,
  te.notes,
  te.created_at,
  te.updated_at,
  te.created_by,
  te.archived_at
from public.time_entries te
where te.archived_at is null
  and (
    public.is_owner_or_manager()
    or te.user_id = auth.uid()
    or public.is_assigned_to_project(te.project_id)
  );

grant select on public.time_entries_safe to authenticated;

drop policy if exists "punch_items_select_scoped" on public.punch_items;
drop policy if exists "punch_items_insert_owner_or_designer" on public.punch_items;
drop policy if exists "punch_items_update_scoped" on public.punch_items;

create policy "punch_items_select_scoped"
  on public.punch_items
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

create policy "punch_items_insert_scoped"
  on public.punch_items
  for insert
  to authenticated
  with check (public.is_assigned_to_project(project_id));

create policy "punch_items_update_scoped"
  on public.punch_items
  for update
  to authenticated
  using (public.is_assigned_to_project(project_id))
  with check (public.is_assigned_to_project(project_id));

-- Site engineer has Full punch list rights on assigned projects
drop trigger if exists trg_punch_items_guard_contractor on public.punch_items;

-- 12. Change Orders: Owner & Manager Full; Designer & Site Engineer raise pricing-free scope requests via safe view & RPC
drop policy if exists "change_orders_select_owner_or_designer" on public.change_orders;
drop policy if exists "change_orders_write_owner_or_designer" on public.change_orders;

create policy "change_orders_owner_or_manager_only"
  on public.change_orders
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop view if exists public.change_requests_safe;
create view public.change_requests_safe as
select
  co.id,
  co.project_id,
  co.co_number,
  co.title,
  co.description,
  co.reason,
  co.time_impact_days,
  co.status,
  co.sent_at,
  co.approved_at,
  co.created_at,
  co.updated_at,
  co.created_by
from public.change_orders co
where co.archived_at is null
  and public.is_assigned_to_project(co.project_id);

grant select on public.change_requests_safe to authenticated;

create or replace function public.raise_change_request(
  p_project_id uuid,
  p_title text,
  p_description text,
  p_reason text default null,
  p_time_impact_days integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_assigned_to_project(p_project_id) then
    raise exception 'Permission denied to raise change request for this project';
  end if;

  insert into public.change_orders (
    project_id, co_number, title, description, reason,
    cost_impact, time_impact_days, status, created_by
  )
  values (
    p_project_id,
    '',
    trim(p_title),
    trim(p_description),
    nullif(trim(p_reason), ''),
    0.00,
    coalesce(p_time_impact_days, 0),
    'Draft',
    auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.raise_change_request(uuid, text, text, text, integer) from public;
grant execute on function public.raise_change_request(uuid, text, text, text, integer) to authenticated;

-- 13. Reports Views: Null out rough_budget for non-Owner/Manager; Site Engineer blocked
drop view if exists public.lead_response_times;
create view public.lead_response_times as
select
  l.id as lead_id,
  l.name as lead_name,
  l.source,
  l.project_type,
  l.stage,
  coalesce(l.project_size, 'Unset') as project_size,
  l.owner_id,
  coalesce(p.full_name, 'Unassigned') as owner_name,
  case
    when public.is_owner_or_manager() then coalesce(l.rough_budget, 0.00)::numeric(12,2)
    else null::numeric(12,2)
  end as rough_budget,
  l.created_at as enquiry_at,
  fc.first_contact_at,
  sv.visit_booked_at,
  pr.proposal_sent_at,
  won.won_at,
  case
    when fc.first_contact_at is not null
      then greatest(0, extract(epoch from (fc.first_contact_at - l.created_at))::bigint)
    else null
  end as enquiry_to_contact_seconds,
  case
    when sv.visit_booked_at is not null
      then greatest(0, extract(epoch from (sv.visit_booked_at - l.created_at))::bigint)
    else null
  end as enquiry_to_visit_seconds,
  case
    when pr.proposal_sent_at is not null
      then greatest(0, extract(epoch from (pr.proposal_sent_at - l.created_at))::bigint)
    else null
  end as enquiry_to_proposal_seconds,
  case
    when won.won_at is not null
      then round(greatest(0, extract(epoch from (won.won_at - l.created_at)) / 86400.0)::numeric, 2)
    else null
  end as lead_to_won_days
from public.leads l
left join public.profiles p on p.id = l.owner_id
left join lateral (
  select min(h.entered_at) as first_contact_at
  from public.lead_stage_history h
  where h.lead_id = l.id
    and h.to_stage in ('Contacted', 'Site visit booked', 'Site visit done', 'Proposal sent', 'Won')
) fc on true
left join lateral (
  select min(h.entered_at) as visit_booked_at
  from public.lead_stage_history h
  where h.lead_id = l.id
    and h.to_stage in ('Site visit booked', 'Site visit done', 'Proposal sent', 'Won')
) sv on true
left join lateral (
  select min(h.entered_at) as proposal_sent_at
  from public.lead_stage_history h
  where h.lead_id = l.id
    and h.to_stage in ('Proposal sent', 'Won')
) pr on true
left join lateral (
  select min(h.entered_at) as won_at
  from public.lead_stage_history h
  where h.lead_id = l.id
    and h.to_stage = 'Won'
) won on true
where l.archived_at is null
  and public.is_studio_staff()
  and (public.is_owner_or_manager() or l.owner_id = auth.uid());

grant select on public.lead_response_times to authenticated;

drop view if exists public.pipeline_by_stage;
create view public.pipeline_by_stage as
select
  l.stage,
  count(*)::integer as lead_count,
  case
    when public.is_owner_or_manager() then coalesce(sum(l.rough_budget), 0.00)::numeric(12,2)
    else 0.00::numeric(12,2)
  end as total_rough_budget
from public.leads l
where l.archived_at is null
  and public.is_studio_staff()
  and (public.is_owner_or_manager() or l.owner_id = auth.uid())
group by l.stage;

grant select on public.pipeline_by_stage to authenticated;

-- 14. Update generate_daily_studio_digest() to use owner + manager + designer roles
create or replace function public.generate_daily_studio_digest()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text;
  v_local_today date;
  v_overdue_invoices integer := 0;
  v_budget_alerts integer := 0;
  v_digest_queued integer := 0;
  v_proj record;
  v_user record;
  v_followups_cnt integer;
  v_deliveries_cnt integer;
  v_overdue_inv_cnt integer;
  v_over_budget_cnt integer;
  v_body text;
begin
  select coalesce(timezone, 'Asia/Kolkata')
  into v_tz
  from public.settings
  where archived_at is null
  limit 1;

  v_local_today := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;
  v_overdue_invoices := public.mark_overdue_invoices();

  for v_proj in
    select
      p.id as project_id,
      p.name as project_name,
      p.owner_id,
      round(
        greatest(
          0.00,
          coalesce(
            (select pr.total_amount from public.proposals pr where pr.project_id = p.id and pr.status = 'Accepted' and pr.archived_at is null order by pr.version desc, pr.updated_at desc limit 1),
            p.base_budget,
            0.00
          )
          + coalesce((select sum(co.cost_impact) from public.change_orders co where co.project_id = p.id and co.status = 'Approved' and co.archived_at is null), 0.00)
        ),
        2
      ) as budget_total,
      round(
        coalesce((select sum(po.total_cost) from public.purchase_orders po where po.project_id = p.id and po.payment_status = 'Paid' and po.archived_at is null), 0.00)
        + coalesce((select sum(te.labour_cost) from public.time_entries te join public.tasks t on t.id = te.task_id where t.project_id = p.id and t.archived_at is null and te.archived_at is null), 0.00),
        2
      ) as spent_total
    from public.projects p
    where p.archived_at is null
      and p.stage <> 'Closed'
      and p.owner_id is not null
  loop
    if v_proj.budget_total > 0
      and (v_proj.spent_total / v_proj.budget_total) * 100.0 >= 90.0
      and public.is_notification_enabled(v_proj.owner_id, 'budget_over_90', 'in_app') then
      if not exists (
        select 1 from public.notifications n
        where n.user_id = v_proj.owner_id
          and n.kind = 'budget_over_90'
          and n.link_path = '/projects/' || v_proj.project_id
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today
      ) then
        insert into public.notifications (user_id, kind, title, body, link_path, created_by)
        values (
          v_proj.owner_id,
          'budget_over_90',
          'Budget alert (90%+): ' || v_proj.project_name,
          'Spent ' || v_proj.spent_total || ' of ' || v_proj.budget_total || '.',
          '/projects/' || v_proj.project_id,
          v_proj.owner_id
        );
        v_budget_alerts := v_budget_alerts + 1;
      end if;
    end if;
  end loop;

  for v_user in
    select pr.id, pr.full_name, pr.role, u.email
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.active = true
      and pr.archived_at is null
      and pr.role in ('owner', 'manager', 'designer')
      and u.email is not null
  loop
    v_followups_cnt := 0;
    if public.is_notification_enabled(v_user.id, 'follow_up_due', 'email') then
      select count(*) into v_followups_cnt
      from public.leads l
      where l.archived_at is null
        and l.stage not in ('Won', 'Lost')
        and (v_user.role in ('owner', 'manager') or l.owner_id = v_user.id)
        and l.next_follow_up is not null
        and (timezone(coalesce(v_tz, 'Asia/Kolkata'), l.next_follow_up))::date <= v_local_today;
    end if;

    v_deliveries_cnt := 0;
    if public.is_notification_enabled(v_user.id, 'delivery_alert', 'email') then
      select count(*) into v_deliveries_cnt
      from public.deliveries d
      where d.archived_at is null
        and d.actual_date is null
        and d.expected_date between v_local_today and (v_local_today + 2);
    end if;

    v_overdue_inv_cnt := 0;
    if v_user.role in ('owner', 'manager') and public.is_notification_enabled(v_user.id, 'invoice_overdue', 'email') then
      select count(*) into v_overdue_inv_cnt
      from public.invoices i
      where i.archived_at is null
        and i.status = 'Overdue';
    end if;

    v_over_budget_cnt := 0;
    if v_user.role in ('owner', 'manager') and public.is_notification_enabled(v_user.id, 'budget_over_90', 'email') then
      select count(*) into v_over_budget_cnt
      from public.notifications n
      where n.user_id = v_user.id
        and n.kind = 'budget_over_90'
        and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today;
    end if;

    if (v_followups_cnt + v_deliveries_cnt + v_overdue_inv_cnt + v_over_budget_cnt) > 0
      and not exists (
        select 1 from public.email_queue eq
        where eq.recipient_email = v_user.email
          and eq.subject like 'Crafted Notion Daily Digest%'
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), eq.created_at))::date = v_local_today
      ) then
      v_body := 'Hello ' || coalesce(v_user.full_name, 'Team') || E',\n\n'
        || 'Your daily studio summary (' || v_local_today::text || E'):\n'
        || '- Follow-ups due or overdue: ' || v_followups_cnt || E'\n'
        || '- Deliveries due within 2 days: ' || v_deliveries_cnt || E'\n'
        || '- Overdue invoices: ' || v_overdue_inv_cnt || E'\n'
        || '- Projects at 90%+ budget: ' || v_over_budget_cnt || E'\n';

      insert into public.email_queue (recipient_email, recipient_user_id, subject, body_html, body_text, status)
      values (
        v_user.email,
        v_user.id,
        'Crafted Notion Daily Digest — ' || v_local_today::text,
        '<pre style="font-family:sans-serif;font-size:15px;">' || v_body || '</pre>',
        v_body,
        'pending'
      );
      v_digest_queued := v_digest_queued + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'overdue_invoices', v_overdue_invoices,
    'budget_alerts', v_budget_alerts,
    'digest_queued', v_digest_queued
  );
end;
$$;

revoke all on function public.generate_daily_studio_digest() from public;
grant execute on function public.generate_daily_studio_digest() to service_role;

revoke all on function public.generate_daily_studio_digest() from public;
grant execute on function public.generate_daily_studio_digest() to service_role;

-- 15. Tighten RPCs (estimate_material, guard_proposal_send, create_proposal_version, create_milestone_invoice)
-- so Designer & Site Engineer never receive money or mutate proposals/invoices
create or replace function public.estimate_material(
  p_room_id uuid,
  p_product_id uuid,
  p_area_kind text default 'floor',
  p_waste_override numeric default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := public.current_user_role();
  v_room public.rooms%rowtype;
  v_prod public.products%rowtype;
  v_area numeric(10,2);
  v_waste numeric(6,2);
  v_units integer;
  v_trade_unit numeric(12,2);
  v_retail_unit numeric(12,2);
  v_trade_total numeric(12,2);
  v_retail_total numeric(12,2);
  v_markup numeric(8,2);
begin
  if v_role is null then
    raise exception 'Authentication required';
  end if;

  if v_role = 'site_engineer' then
    raise exception 'Site engineers do not access material estimator';
  end if;

  select * into v_room from public.rooms where id = p_room_id and archived_at is null;
  if not found then
    raise exception 'Room not found';
  end if;

  select * into v_prod from public.products where id = p_product_id and archived_at is null;
  if not found then
    raise exception 'Product not found';
  end if;

  v_area := case when p_area_kind = 'wall' then v_room.wall_sq_ft else v_room.floor_sq_ft end;
  v_waste := coalesce(p_waste_override, v_prod.waste_percent, 10.00);
  v_units := ceil((v_area * (1.0 + (v_waste / 100.0))) / v_prod.coverage_per_unit)::integer;

  if v_role in ('owner', 'manager') then
    select unit_cost into v_trade_unit
    from public.product_trade_prices
    where product_id = v_prod.id
      and archived_at is null
      and effective_from <= timezone('utc', now())
    order by effective_from desc, created_at desc
    limit 1;

    if v_trade_unit is not null then
      v_trade_total := round(v_units * v_trade_unit, 2);
    end if;

    select unit_price into v_retail_unit
    from public.product_retail_prices
    where product_id = v_prod.id
      and archived_at is null
      and effective_from <= timezone('utc', now())
    order by effective_from desc, created_at desc
    limit 1;

    if v_retail_unit is not null then
      v_retail_total := round(v_units * v_retail_unit, 2);
    end if;

    if coalesce(v_trade_unit, 0) > 0 and v_retail_unit is not null then
      v_markup := round(((v_retail_unit - v_trade_unit) / v_trade_unit) * 100.0, 2);
    end if;
  end if;

  return jsonb_build_object(
    'room_id', v_room.id,
    'room_name', v_room.name,
    'product_id', v_prod.id,
    'product_name', v_prod.name,
    'sku', v_prod.sku,
    'area_kind', p_area_kind,
    'area_sq_ft', v_area,
    'waste_percent', v_waste,
    'coverage_per_unit', v_prod.coverage_per_unit,
    'price_unit', v_prod.price_unit,
    'units_needed', v_units,
    'trade_unit_cost', v_trade_unit,
    'trade_total', v_trade_total,
    'retail_unit_price', v_retail_unit,
    'retail_total', v_retail_total,
    'markup_percent', v_markup
  );
end;
$$;

create or replace function public.guard_proposal_send()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project_size text;
  v_lead_size text;
begin
  if new.status = 'Sent' and old.status = 'Draft' then
    if auth.uid() is not null and not public.is_owner_or_manager() then
      raise exception 'Only Owner or Manager may approve and send proposals';
    end if;

    select size into v_project_size from public.projects where id = new.project_id;
    if new.lead_id is not null then
      select project_size into v_lead_size from public.leads where id = new.lead_id;
    end if;

    if coalesce(v_project_size, v_lead_size) is null then
      raise exception 'Project size must be set before sending a proposal';
    end if;

    new.sent_at := coalesce(new.sent_at, timezone('utc', now()));
    new.token_expires_at := coalesce(new.token_expires_at, timezone('utc', now()) + interval '30 days');
  end if;
  return new;
end;
$$;

create or replace function public.create_proposal_version(p_proposal_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.proposals%rowtype;
  v_new_id uuid;
  v_item record;
  v_new_item_id uuid;
  v_cost numeric(12,2);
  v_actor uuid := auth.uid();
begin
  select * into v_old from public.proposals where id = p_proposal_id;
  if not found then
    raise exception 'Proposal not found';
  end if;

  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can create proposal versions';
  end if;

  if v_old.status = 'Sent' then
    perform set_config('app.allow_proposal_lifecycle', 'on', true);
    update public.proposals set status = 'Superseded' where id = v_old.id;
    perform set_config('app.allow_proposal_lifecycle', 'off', true);
  end if;

  insert into public.proposals (
    project_id, lead_id, version, parent_proposal_id, status, template_id,
    title, deposit_type, deposit_value, payment_schedule, terms, created_by
  )
  values (
    v_old.project_id,
    v_old.lead_id,
    v_old.version + 1,
    v_old.id,
    'Draft',
    v_old.template_id,
    v_old.title,
    v_old.deposit_type,
    v_old.deposit_value,
    v_old.payment_schedule,
    v_old.terms,
    v_actor
  )
  returning id into v_new_id;

  for v_item in
    select * from public.proposal_items
    where proposal_id = v_old.id and archived_at is null
    order by sort_order asc
  loop
    insert into public.proposal_items (
      proposal_id, kind, room_id, product_id, description, quantity, unit,
      unit_price, markup_percent, taxable, sort_order, created_by
    )
    values (
      v_new_id, v_item.kind, v_item.room_id, v_item.product_id, v_item.description,
      v_item.quantity, v_item.unit, v_item.unit_price, v_item.markup_percent,
      v_item.taxable, v_item.sort_order, v_actor
    )
    returning id into v_new_item_id;

    select unit_cost into v_cost
    from public.proposal_item_costs
    where proposal_item_id = v_item.id;

    if v_cost is not null then
      insert into public.proposal_item_costs (proposal_item_id, unit_cost, created_by)
      values (v_new_item_id, v_cost, v_actor);
    end if;
  end loop;

  perform public.recalculate_proposal_totals(v_new_id);
  return v_new_id;
end;
$$;

create or replace function public.create_milestone_invoice(
  p_project_id uuid,
  p_proposal_id uuid,
  p_label text,
  p_amount numeric,
  p_due_date date default (current_date + 7),
  p_taxable boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv_id uuid;
  v_inv_num text;
begin
  if auth.uid() is not null and not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager may create milestone invoices';
  end if;

  if p_amount <= 0 then
    raise exception 'Invoice milestone amount must be positive';
  end if;

  v_inv_num := public.generate_invoice_number();

  insert into public.invoices (
    project_id, proposal_id, invoice_number, status, due_date, notes, created_by
  )
  values (
    p_project_id,
    p_proposal_id,
    v_inv_num,
    'Draft',
    coalesce(p_due_date, current_date + 7),
    'Milestone: ' || trim(p_label),
    auth.uid()
  )
  returning id into v_inv_id;

  insert into public.invoice_items (
    invoice_id, description, quantity, unit_price, taxable, created_by
  )
  values (
    v_inv_id,
    trim(p_label),
    1,
    round(p_amount, 2),
    coalesce(p_taxable, true),
    auth.uid()
  );

  return v_inv_id;
end;
$$;
