-- Migration 36: Employee Task Management & Project Team Member Management
-- 1. Allows tasks (and non-billable task timers) to be assigned with or without a project,
--    with priority, assigner tracking, checklist items, completion notes, and automatic notifications.
-- 2. Lets project leads, managers, and owners cleanly add/remove project members via manage_project_members()
--    and grants task assignees scoped project & task visibility without leaking money.

-- ============================================================================
-- 1. Extend public.tasks & public.time_entries for Employee Task Management
-- ============================================================================
alter table public.tasks
  alter column project_id drop not null;

alter table public.tasks
  add column if not exists priority text not null default 'Medium',
  add column if not exists assigned_by uuid references auth.users(id),
  add column if not exists assigned_at timestamptz,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by uuid references auth.users(id),
  add column if not exists completion_notes text,
  add column if not exists checklist jsonb not null default '[]'::jsonb,
  add column if not exists assignee_employee_id uuid references public.employees(id) on delete set null;

do $$
begin
  alter table public.tasks
    add constraint tasks_priority_check check (priority in ('Low', 'Medium', 'High', 'Urgent'));
exception
  when duplicate_object then null;
end $$;

create index if not exists idx_tasks_assignee_emp
  on public.tasks (assignee_employee_id)
  where archived_at is null;

create index if not exists idx_tasks_status_due
  on public.tasks (status, due_at)
  where archived_at is null;

create index if not exists idx_tasks_priority
  on public.tasks (priority)
  where archived_at is null;

-- Backfill assignment & completion metadata for existing tasks
update public.tasks t
set
  assigned_by = coalesce(t.assigned_by, t.created_by),
  assigned_at = coalesce(t.assigned_at, t.created_at),
  assignee_employee_id = coalesce(
    t.assignee_employee_id,
    (
      select e.id
      from public.employees e
      where e.user_id = t.assignee_profile_id
        and e.archived_at is null
      limit 1
    )
  ),
  completed_at = case
    when t.status = 'Done' then coalesce(t.completed_at, t.updated_at)
    else t.completed_at
  end
where t.archived_at is null;

-- Allow time_entries on general (non-project) tasks while keeping project labour clearing strictly project-scoped
alter table public.time_entries
  alter column project_id drop not null;

create or replace function public.snapshot_time_entry_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rate numeric(12,2);
begin
  if new.project_id is null then
    new.hourly_rate := 0.00;
    return new;
  end if;

  select labour_rate_per_hour into v_rate
  from public.profiles
  where id = new.user_id;
  new.hourly_rate := coalesce(v_rate, 0.00);
  return new;
end;
$$;

drop policy if exists "time_entries_insert_own" on public.time_entries;
create policy "time_entries_insert_own"
  on public.time_entries
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.tasks t
      where t.id = task_id
        and t.archived_at is null
        and t.project_id is not distinct from time_entries.project_id
    )
  );

-- ============================================================================
-- 2. Lifecycle, Self-Service Guard & Notification Triggers on public.tasks
-- ============================================================================
create or replace function public.sync_task_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_manager_or_creator boolean := false;
begin
  -- Sync profile <-> employee links cleanly
  if new.assignee_profile_id is null and new.assignee_employee_id is not null then
    select e.user_id into new.assignee_profile_id
    from public.employees e
    where e.id = new.assignee_employee_id
      and e.archived_at is null
    limit 1;
  elsif new.assignee_profile_id is not null and new.assignee_employee_id is null then
    select e.id into new.assignee_employee_id
    from public.employees e
    where e.user_id = new.assignee_profile_id
      and e.archived_at is null
    limit 1;
  end if;

  if tg_op = 'INSERT' then
    if new.assignee_profile_id is not null
       or new.assignee_employee_id is not null
       or new.contractor_id is not null then
      new.assigned_by := coalesce(new.assigned_by, auth.uid(), new.created_by);
      new.assigned_at := coalesce(new.assigned_at, timezone('utc', now()));
    end if;
    if new.status = 'Doing' then
      new.started_at := coalesce(new.started_at, timezone('utc', now()));
    elsif new.status = 'Done' then
      new.started_at := coalesce(new.started_at, timezone('utc', now()));
      new.completed_at := coalesce(new.completed_at, timezone('utc', now()));
      new.completed_by := coalesce(new.completed_by, auth.uid(), new.created_by);
    end if;
    return new;
  end if;

  -- Reassignment metadata
  if new.assignee_profile_id is distinct from old.assignee_profile_id
     or new.assignee_employee_id is distinct from old.assignee_employee_id
     or new.contractor_id is distinct from old.contractor_id then
    if new.assignee_profile_id is not null
       or new.assignee_employee_id is not null
       or new.contractor_id is not null then
      new.assigned_by := coalesce(auth.uid(), new.assigned_by, old.assigned_by);
      new.assigned_at := timezone('utc', now());
    else
      new.assigned_by := null;
      new.assigned_at := null;
    end if;
  end if;

  -- Status timestamps
  if new.status = 'Doing' and old.status = 'To do' then
    new.started_at := coalesce(old.started_at, timezone('utc', now()));
  end if;
  if new.status = 'Done' and old.status is distinct from 'Done' then
    new.started_at := coalesce(old.started_at, timezone('utc', now()));
    new.completed_at := coalesce(new.completed_at, timezone('utc', now()));
    new.completed_by := coalesce(auth.uid(), new.completed_by);
  elsif new.status <> 'Done' and old.status = 'Done' then
    new.completed_at := null;
    new.completed_by := null;
  end if;

  -- Assigned employees who are not task owners/managers can update progress & completion only
  if auth.uid() is not null then
    v_is_manager_or_creator :=
      public.is_owner_or_manager()
      or public.has_permission('schedule', 'edit', old.created_by, old.project_id)
      or old.created_by = auth.uid()
      or old.assigned_by = auth.uid()
      or (
        old.project_id is not null
        and exists (
          select 1 from public.projects pr
          where pr.id = old.project_id
            and (
              pr.owner_id = auth.uid()
              or pr.created_by = auth.uid()
              or (
                public.current_user_role() <> 'site_engineer'
                and auth.uid() = any(coalesce(pr.member_ids, '{}'))
              )
            )
        )
      );

    if not v_is_manager_or_creator then
      if new.project_id is distinct from old.project_id
        or new.title is distinct from old.title
        or new.assignee_profile_id is distinct from old.assignee_profile_id
        or new.assignee_employee_id is distinct from old.assignee_employee_id
        or new.contractor_id is distinct from old.contractor_id
        or new.archived_at is distinct from old.archived_at then
        raise exception 'Assigned employees may only update task status, checklist, and completion notes';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_sync_lifecycle on public.tasks;
create trigger trg_tasks_sync_lifecycle
  before insert or update on public.tasks
  for each row
  execute function public.sync_task_lifecycle();

create or replace function public.notify_task_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_notify_target uuid;
begin
  if new.archived_at is not null then
    return new;
  end if;

  if new.assignee_profile_id is not null
     and new.assignee_profile_id is distinct from auth.uid()
     and (tg_op = 'INSERT' or old.assignee_profile_id is distinct from new.assignee_profile_id) then
    perform public.emit_notification(
      new.assignee_profile_id,
      'task_assigned',
      'Task assigned: ' || new.title,
      coalesce(nullif(trim(new.description), ''), 'Priority: ' || new.priority || ' · Status: ' || new.status),
      '/tasks?task=' || new.id,
      'task_assigned_' || new.id || '_' || new.assignee_profile_id
    );
  end if;

  if tg_op = 'UPDATE' and new.status = 'Done' and old.status is distinct from 'Done' then
    v_notify_target := coalesce(new.assigned_by, new.created_by);
    if v_notify_target is not null and v_notify_target is distinct from auth.uid() then
      perform public.emit_notification(
        v_notify_target,
        'task_completed',
        'Task completed: ' || new.title,
        coalesce(nullif(trim(new.completion_notes), ''), 'Marked Done'),
        '/tasks?task=' || new.id,
        'task_completed_' || new.id || '_' || extract(epoch from timezone('utc', now()))::bigint
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_notify_events on public.tasks;
create trigger trg_tasks_notify_events
  after insert or update of assignee_profile_id, status on public.tasks
  for each row
  execute function public.notify_task_events();

-- ============================================================================
-- 3. Scoped Project Access (including Task Assignees) & Tasks RLS Policies
-- ============================================================================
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
          pr.owner_id = auth.uid()
          or pr.created_by = auth.uid()
          or auth.uid() = any(coalesce(pr.member_ids, '{}'))
          or exists (
            select 1 from public.tasks t
            where t.project_id = p_project_id
              and t.archived_at is null
              and (
                t.assignee_profile_id = auth.uid()
                or public.is_assigned_to_me(t.assignee_profile_id, t.contractor_id)
              )
          )
          or exists (
            select 1 from public.punch_items pi
            where pi.project_id = p_project_id
              and pi.archived_at is null
              and public.is_assigned_to_me(pi.assignee_profile_id, pi.contractor_id)
          )
          or exists (
            select 1 from public.snags sn
            where sn.project_id = p_project_id
              and sn.archived_at is null
              and (
                sn.assignee_profile_id = auth.uid()
                or sn.created_by = auth.uid()
                or public.is_assigned_to_me(sn.assignee_profile_id, sn.contractor_id)
              )
          )
          or exists (
            select 1 from public.site_visits sv
            where sv.project_id = p_project_id
              and sv.archived_at is null
              and auth.uid() = any(coalesce(sv.attendees, '{}'))
          )
        )
    );
$$;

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
  and public.is_assigned_to_project(pr.id);

grant select on public.designer_projects to authenticated;

drop view if exists public.contractor_assigned_projects;
create view public.contractor_assigned_projects as
select
  p.id,
  p.name,
  p.stage,
  p.site_address,
  c.name as client_name,
  p.owner_id,
  p.member_ids,
  p.updated_at
from public.projects p
left join public.clients c on c.id = p.client_id
where p.archived_at is null
  and public.is_assigned_to_project(p.id);

grant select on public.contractor_assigned_projects to authenticated;

drop policy if exists "tasks_select_scoped" on public.tasks;
drop policy if exists "tasks_insert_scoped" on public.tasks;
drop policy if exists "tasks_update_scoped" on public.tasks;

create policy "tasks_select_scoped"
  on public.tasks
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or public.has_permission('schedule', 'view', created_by, project_id)
    or assignee_profile_id = auth.uid()
    or created_by = auth.uid()
    or assigned_by = auth.uid()
    or public.is_assigned_to_me(assignee_profile_id, contractor_id)
    or (project_id is not null and public.is_assigned_to_project(project_id))
  );

create policy "tasks_insert_scoped"
  on public.tasks
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or public.has_permission('schedule', 'add', auth.uid(), project_id)
    or (project_id is null and public.is_studio_staff())
    or (project_id is not null and public.is_assigned_to_project(project_id))
  );

create policy "tasks_update_scoped"
  on public.tasks
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or public.has_permission('schedule', 'edit', created_by, project_id)
    or assignee_profile_id = auth.uid()
    or created_by = auth.uid()
    or assigned_by = auth.uid()
    or public.is_assigned_to_me(assignee_profile_id, contractor_id)
    or (project_id is not null and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or public.has_permission('schedule', 'edit', created_by, project_id)
    or assignee_profile_id = auth.uid()
    or created_by = auth.uid()
    or assigned_by = auth.uid()
    or public.is_assigned_to_me(assignee_profile_id, contractor_id)
    or (project_id is not null and public.is_assigned_to_project(project_id))
  );

-- ============================================================================
-- 4. RPC: manage_project_members() for clean Add/Remove Project Members
-- ============================================================================
create or replace function public.manage_project_members(
  p_project_id uuid,
  p_member_ids uuid[] default '{}'::uuid[],
  p_owner_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_proj public.projects%rowtype;
  v_can_manage boolean := false;
  v_next_owner uuid;
  v_clean_members uuid[] := '{}'::uuid[];
  v_added_id uuid;
begin
  select * into v_proj
  from public.projects
  where id = p_project_id and archived_at is null;

  if v_proj.id is null then
    raise exception 'Project not found';
  end if;

  v_can_manage :=
    public.is_owner_or_manager()
    or public.has_permission('projects', 'edit', v_proj.owner_id, p_project_id)
    or (
      public.current_user_role() <> 'site_engineer'
      and (v_proj.owner_id = auth.uid() or v_proj.created_by = auth.uid())
    );

  if not v_can_manage then
    raise exception 'Permission denied to manage project members';
  end if;

  if p_owner_id is not null then
    if not exists (
      select 1 from public.profiles pr
      where pr.id = p_owner_id and pr.active = true and pr.archived_at is null
    ) then
      raise exception 'Selected project lead must be an active studio member';
    end if;
    v_next_owner := p_owner_id;
  else
    v_next_owner := v_proj.owner_id;
  end if;

  select coalesce(array_agg(distinct m_id), '{}'::uuid[])
  into v_clean_members
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as m_id
  join public.profiles pr on pr.id = m_id and pr.active = true and pr.archived_at is null
  where m_id is distinct from v_next_owner;

  update public.projects
  set
    owner_id = v_next_owner,
    member_ids = v_clean_members
  where id = p_project_id;

  -- Notify newly added project members
  foreach v_added_id in array v_clean_members loop
    if not (v_added_id = any(coalesce(v_proj.member_ids, '{}')))
       and v_added_id is distinct from auth.uid() then
      perform public.emit_notification(
        v_added_id,
        'project_member_added',
        'Added to project: ' || v_proj.name,
        'You now have access to the project workspace and tasks.',
        '/projects/' || p_project_id,
        'project_member_' || p_project_id || '_' || v_added_id
      );
    end if;
  end loop;

  return jsonb_build_object(
    'project_id', p_project_id,
    'owner_id', v_next_owner,
    'member_ids', to_jsonb(v_clean_members)
  );
end;
$$;

revoke all on function public.manage_project_members(uuid, uuid[], uuid) from public;
grant execute on function public.manage_project_members(uuid, uuid[], uuid) to authenticated;
