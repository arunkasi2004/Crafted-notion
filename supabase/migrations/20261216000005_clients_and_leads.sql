-- Phase 1 Migration 5: Clients and Leads with role-scoped RLS and follow-up/lost-reason guards

create or replace function public.is_owner_or_designer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('owner', 'designer'), false);
$$;

revoke all on function public.is_owner_or_designer() from public;
grant execute on function public.is_owner_or_designer() to authenticated;

-- Clients table
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  phone text,
  email text,
  billing_address text,
  site_address text,
  state text,
  style_notes text,
  palette text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_clients_name on public.clients (name);
create index idx_clients_phone on public.clients (phone) where phone is not null;
create index idx_clients_email on public.clients (email) where email is not null;
create index idx_clients_archived_at on public.clients (archived_at);

alter table public.clients enable row level security;

create policy "clients_select_owner_or_designer"
  on public.clients
  for select
  to authenticated
  using (public.is_owner_or_designer());

create policy "clients_insert_owner_or_designer"
  on public.clients
  for insert
  to authenticated
  with check (public.is_owner_or_designer());

create policy "clients_update_owner_or_designer"
  on public.clients
  for update
  to authenticated
  using (public.is_owner_or_designer())
  with check (public.is_owner_or_designer());

create trigger trg_clients_set_updated_at
  before update on public.clients
  for each row
  execute function public.set_updated_at();

create trigger trg_clients_audit
  after insert or update or delete on public.clients
  for each row
  execute function public.log_audit();

-- Leads table
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  phone text,
  email text,
  source text not null default 'Website',
  project_type text not null default 'Full Home Interior',
  rough_budget numeric(12,2) check (rough_budget is null or rough_budget >= 0),
  city text,
  owner_id uuid references public.profiles(id),
  shared_with uuid[] not null default '{}',
  stage text not null default 'New enquiry' check (
    stage in (
      'New enquiry',
      'Contacted',
      'Site visit booked',
      'Site visit done',
      'Proposal sent',
      'Won',
      'Lost'
    )
  ),
  stage_entered_at timestamptz not null default timezone('utc', now()),
  next_follow_up timestamptz,
  project_size text check (project_size is null or project_size in ('Small', 'Medium', 'Large')),
  total_sq_ft numeric(10,2) not null default 0.00 check (total_sq_ft >= 0),
  lost_reason text,
  notes text,
  client_id uuid references public.clients(id),
  project_id uuid,
  enquiry_form_id uuid,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  constraint leads_require_phone_or_email check (
    coalesce(nullif(trim(phone), ''), nullif(trim(email), '')) is not null
  )
);

create index idx_leads_owner_id on public.leads (owner_id);
create index idx_leads_stage on public.leads (stage);
create index idx_leads_next_follow_up on public.leads (next_follow_up) where archived_at is null;
create index idx_leads_phone on public.leads (phone) where phone is not null;
create index idx_leads_email on public.leads (lower(email)) where email is not null;
create index idx_leads_archived_at on public.leads (archived_at);

alter table public.leads enable row level security;

create or replace function public.can_access_lead(p_owner_id uuid, p_shared_with uuid[])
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
        p_owner_id = auth.uid()
        or auth.uid() = any(coalesce(p_shared_with, '{}'))
      )
    );
$$;

revoke all on function public.can_access_lead(uuid, uuid[]) from public;
grant execute on function public.can_access_lead(uuid, uuid[]) to authenticated;

create policy "leads_select_scoped"
  on public.leads
  for select
  to authenticated
  using (public.can_access_lead(owner_id, shared_with));

create policy "leads_insert_scoped"
  on public.leads
  for insert
  to authenticated
  with check (
    public.is_owner()
    or (
      public.current_user_role() = 'designer'
      and owner_id = auth.uid()
    )
  );

create policy "leads_update_scoped"
  on public.leads
  for update
  to authenticated
  using (public.can_access_lead(owner_id, shared_with))
  with check (public.can_access_lead(owner_id, shared_with));

-- Guard open leads (must have follow-up), Lost leads (must have lost_reason), stage_entered_at, and ownership changes
create or replace function public.guard_lead_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.archived_at is null
    and new.stage not in ('Won', 'Lost')
    and new.next_follow_up is null then
    raise exception 'Every open lead requires a next follow-up date';
  end if;

  if new.stage = 'Lost'
    and nullif(trim(coalesce(new.lost_reason, '')), '') is null then
    raise exception 'A lost reason is required when moving a lead to Lost';
  end if;

  if tg_op = 'UPDATE' then
    if new.stage is distinct from old.stage then
      new.stage_entered_at := timezone('utc', now());
    end if;

    if auth.uid() is not null and not public.is_owner() then
      if new.owner_id is distinct from old.owner_id
        or new.shared_with is distinct from old.shared_with then
        raise exception 'Only an owner may reassign or share leads';
      end if;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_leads_guard_rules
  before insert or update on public.leads
  for each row
  execute function public.guard_lead_rules();

create trigger trg_leads_set_updated_at
  before update on public.leads
  for each row
  execute function public.set_updated_at();

create trigger trg_leads_audit
  after insert or update or delete on public.leads
  for each row
  execute function public.log_audit();
