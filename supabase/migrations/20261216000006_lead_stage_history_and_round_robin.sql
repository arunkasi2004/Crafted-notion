-- Phase 1 Migration 6: Stage history, activities, round-robin assignment, and pipeline views

-- Track last assignment timestamp on profiles for deterministic round-robin tie-breaking
alter table public.profiles
  add column if not exists last_assigned_at timestamptz;

-- Activities timeline (calls, emails, WhatsApp, notes, stage changes, system events)
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('lead', 'client', 'project')),
  entity_id uuid not null,
  kind text not null check (kind in ('call', 'email', 'whatsapp', 'note', 'stage_change', 'system')),
  body text not null check (char_length(trim(body)) > 0),
  actor_id uuid references auth.users(id),
  occurred_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_activities_entity on public.activities (entity_type, entity_id, occurred_at desc);

alter table public.activities enable row level security;

create or replace function public.can_access_activity(p_entity_type text, p_entity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or (
      public.current_user_role() = 'designer'
      and (
        (p_entity_type = 'client' and exists (
          select 1 from public.clients c where c.id = p_entity_id
        ))
        or (p_entity_type = 'lead' and exists (
          select 1 from public.leads l
          where l.id = p_entity_id
            and public.can_access_lead(l.owner_id, l.shared_with)
        ))
      )
    );
$$;

revoke all on function public.can_access_activity(text, uuid) from public;
grant execute on function public.can_access_activity(text, uuid) to authenticated;

create policy "activities_select_scoped"
  on public.activities
  for select
  to authenticated
  using (public.can_access_activity(entity_type, entity_id));

create policy "activities_insert_scoped"
  on public.activities
  for insert
  to authenticated
  with check (public.can_access_activity(entity_type, entity_id));

create trigger trg_activities_set_updated_at
  before update on public.activities
  for each row
  execute function public.set_updated_at();

-- Lead stage history (entered_at, left_at, computed duration_seconds)
create table public.lead_stage_history (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  entered_at timestamptz not null default timezone('utc', now()),
  left_at timestamptz,
  changed_by uuid references auth.users(id),
  duration_seconds integer generated always as (
    case
      when left_at is not null
        then greatest(0, extract(epoch from (left_at - entered_at))::integer)
      else null
    end
  ) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_lead_stage_history_lead on public.lead_stage_history (lead_id, entered_at desc);

alter table public.lead_stage_history enable row level security;

revoke insert, update, delete on public.lead_stage_history from anon, authenticated;

create policy "lead_stage_history_select_scoped"
  on public.lead_stage_history
  for select
  to authenticated
  using (
    exists (
      select 1 from public.leads l
      where l.id = lead_id
        and public.can_access_lead(l.owner_id, l.shared_with)
    )
  );

create trigger trg_lead_stage_history_set_updated_at
  before update on public.lead_stage_history
  for each row
  execute function public.set_updated_at();

-- Trigger maintaining lead_stage_history + activity entry on lead creation or stage transition
create or replace function public.log_lead_stage_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
begin
  v_actor := coalesce(auth.uid(), new.created_by);

  if tg_op = 'INSERT' then
    insert into public.lead_stage_history (lead_id, from_stage, to_stage, entered_at, changed_by, created_by)
    values (new.id, null, new.stage, new.stage_entered_at, v_actor, v_actor);

    insert into public.activities (entity_type, entity_id, kind, body, actor_id, occurred_at, created_by)
    values ('lead', new.id, 'system', 'Enquiry entered at stage: ' || new.stage, v_actor, new.stage_entered_at, v_actor);
    return new;
  elsif tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    update public.lead_stage_history
    set left_at = new.stage_entered_at
    where lead_id = new.id
      and left_at is null;

    insert into public.lead_stage_history (lead_id, from_stage, to_stage, entered_at, changed_by, created_by)
    values (new.id, old.stage, new.stage, new.stage_entered_at, v_actor, v_actor);

    insert into public.activities (entity_type, entity_id, kind, body, actor_id, occurred_at, created_by)
    values (
      'lead',
      new.id,
      'stage_change',
      'Stage changed from ' || old.stage || ' to ' || new.stage,
      v_actor,
      new.stage_entered_at,
      v_actor
    );
    return new;
  end if;

  return new;
end;
$$;

create trigger trg_leads_stage_history
  after insert or update of stage on public.leads
  for each row
  execute function public.log_lead_stage_change();

-- Round-robin assignee selector: active designer with fewest open leads, ties broken by least recent assignment.
-- Falls back to active owner if no active designer exists yet.
create or replace function public.assign_round_robin()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assignee uuid;
begin
  perform pg_advisory_xact_lock(hashtext('crafted_notion_round_robin_lock'));

  select p.id
  into v_assignee
  from public.profiles p
  left join public.leads l
    on l.owner_id = p.id
    and l.archived_at is null
    and l.stage not in ('Won', 'Lost')
  where p.active = true
    and p.archived_at is null
    and p.role = 'designer'
  group by p.id, p.last_assigned_at, p.created_at
  order by count(l.id) asc, coalesce(p.last_assigned_at, '-infinity'::timestamptz) asc, p.created_at asc
  limit 1;

  if v_assignee is null then
    select p.id
    into v_assignee
    from public.profiles p
    where p.active = true
      and p.archived_at is null
      and p.role = 'owner'
    order by coalesce(p.last_assigned_at, '-infinity'::timestamptz) asc, p.created_at asc
    limit 1;
  end if;

  if v_assignee is not null then
    update public.profiles
    set last_assigned_at = timezone('utc', now())
    where id = v_assignee;
  end if;

  return v_assignee;
end;
$$;

revoke all on function public.assign_round_robin() from public;
grant execute on function public.assign_round_robin() to authenticated, service_role;

-- SQL Views (security_invoker = true so caller's RLS applies)
create or replace view public.pipeline_by_stage
with (security_invoker = true) as
select
  stage,
  count(*)::integer as lead_count,
  coalesce(sum(rough_budget), 0)::numeric(12,2) as total_rough_budget
from public.leads
where archived_at is null
group by stage;

create or replace view public.lead_response_times
with (security_invoker = true) as
select
  l.id as lead_id,
  l.owner_id,
  l.project_size,
  l.source,
  min(case when h.to_stage = 'New enquiry' then h.entered_at end) as enquiry_at,
  min(case when h.to_stage = 'Contacted' then h.entered_at end) as contacted_at,
  extract(
    epoch from (
      min(case when h.to_stage = 'Contacted' then h.entered_at end)
      - min(case when h.to_stage = 'New enquiry' then h.entered_at end)
    )
  )::integer as response_seconds
from public.leads l
join public.lead_stage_history h on h.lead_id = l.id
where l.archived_at is null
group by l.id, l.owner_id, l.project_size, l.source;
