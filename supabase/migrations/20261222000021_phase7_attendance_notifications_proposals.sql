-- Phase 7 Migration 21: Corrections C1-C4 (Attendance Check-in/Out, Project Stage/Member Audit,
-- Realtime & Deduplicated Notifications), Lead-First Proposals, and Daily Digest Role Alignment

-- ============================================================================
-- 1. C2: Attendance (Top-Bar Check-In / Check-Out + Site Visit Link)
-- ============================================================================
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  work_mode text not null default 'Office' check (work_mode in ('Office', 'Project site', 'Client meeting')),
  project_id uuid references public.projects(id) on delete set null,
  site_visit_id uuid references public.site_visits(id) on delete set null,
  check_in_at timestamptz not null default timezone('utc', now()),
  device_check_in_at timestamptz,
  check_out_at timestamptz,
  device_check_out_at timestamptz,
  latitude numeric(9,6),
  longitude numeric(9,6),
  duration_minutes integer generated always as (
    case
      when check_out_at is not null
        then greatest(0, floor(extract(epoch from (check_out_at - check_in_at)) / 60.0)::integer)
      else null
    end
  ) stored,
  auto_closed boolean not null default false,
  edited_by uuid references auth.users(id),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_attendance_user_checkin
  on public.attendance (user_id, check_in_at desc)
  where archived_at is null;

-- Prevent any person from having two simultaneous open check-ins
create unique index if not exists uniq_attendance_open_user
  on public.attendance (user_id)
  where check_out_at is null and archived_at is null;

alter table public.attendance enable row level security;

drop policy if exists "attendance_select_scoped" on public.attendance;
create policy "attendance_select_scoped"
  on public.attendance
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or user_id = auth.uid()
  );

drop policy if exists "attendance_insert_own" on public.attendance;
create policy "attendance_insert_own"
  on public.attendance
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (public.is_owner_or_manager() or public.is_designer() or public.is_site_engineer())
  );

drop policy if exists "attendance_update_scoped" on public.attendance;
create policy "attendance_update_scoped"
  on public.attendance
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (user_id = auth.uid() and check_out_at is null)
  )
  with check (
    public.is_owner_or_manager()
    or user_id = auth.uid()
  );

drop trigger if exists trg_attendance_set_updated_at on public.attendance;
create trigger trg_attendance_set_updated_at
  before update on public.attendance
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_attendance_audit on public.attendance;
create trigger trg_attendance_audit
  after insert or update or delete on public.attendance
  for each row
  execute function public.log_audit();

-- RPC: Atomic Top-Bar or Site Visit Check-In (prevents duplicate check-ins)
create or replace function public.check_in_attendance(
  p_work_mode text default 'Office',
  p_project_id uuid default null,
  p_site_visit_id uuid default null,
  p_device_time timestamptz default null,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_notes text default null
)
returns public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_open public.attendance%rowtype;
  v_row public.attendance%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_work_mode not in ('Office', 'Project site', 'Client meeting') then
    raise exception 'Invalid work location mode';
  end if;

  select * into v_open
  from public.attendance
  where user_id = v_uid
    and check_out_at is null
    and archived_at is null
  limit 1;

  if found then
    -- If invoked from a site visit while already checked in, reuse the active attendance row
    if p_site_visit_id is not null then
      update public.attendance
      set
        site_visit_id = p_site_visit_id,
        work_mode = case when work_mode = 'Office' then 'Client meeting' else work_mode end,
        project_id = coalesce(project_id, p_project_id)
      where id = v_open.id
      returning * into v_row;
      return v_row;
    end if;

    raise exception 'You are already checked in since %', v_open.check_in_at;
  end if;

  insert into public.attendance (
    user_id,
    work_mode,
    project_id,
    site_visit_id,
    check_in_at,
    device_check_in_at,
    latitude,
    longitude,
    notes,
    created_by
  )
  values (
    v_uid,
    p_work_mode,
    p_project_id,
    p_site_visit_id,
    v_now,
    p_device_time,
    p_latitude,
    p_longitude,
    nullif(trim(coalesce(p_notes, '')), ''),
    v_uid
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.check_in_attendance(text, uuid, uuid, timestamptz, numeric, numeric, text) from public;
grant execute on function public.check_in_attendance(text, uuid, uuid, timestamptz, numeric, numeric, text) to authenticated;

-- RPC: Check Out Open Attendance
create or replace function public.check_out_attendance(
  p_device_time timestamptz default null,
  p_notes text default null
)
returns public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.attendance%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.attendance
  set
    check_out_at = timezone('utc', now()),
    device_check_out_at = coalesce(p_device_time, device_check_out_at),
    notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), notes)
  where user_id = v_uid
    and check_out_at is null
    and archived_at is null
  returning * into v_row;

  if not found then
    raise exception 'No active check-in found';
  end if;

  return v_row;
end;
$$;

revoke all on function public.check_out_attendance(timestamptz, text) from public;
grant execute on function public.check_out_attendance(timestamptz, text) to authenticated;

-- RPC: Manager/Owner Edit Attendance Times (audited)
create or replace function public.edit_attendance_times(
  p_attendance_id uuid,
  p_check_in_at timestamptz,
  p_check_out_at timestamptz,
  p_work_mode text default null,
  p_notes text default null
)
returns public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.attendance%rowtype;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager may edit attendance timestamps';
  end if;

  if p_check_out_at is not null and p_check_out_at < p_check_in_at then
    raise exception 'Check-out time cannot be earlier than check-in time';
  end if;

  update public.attendance
  set
    check_in_at = p_check_in_at,
    check_out_at = p_check_out_at,
    work_mode = coalesce(p_work_mode, work_mode),
    auto_closed = false,
    edited_by = auth.uid(),
    notes = case when p_notes is not null then nullif(trim(p_notes), '') else notes end
  where id = p_attendance_id
  returning * into v_row;

  if not found then
    raise exception 'Attendance record not found';
  end if;

  return v_row;
end;
$$;

revoke all on function public.edit_attendance_times(uuid, timestamptz, timestamptz, text, text) from public;
grant execute on function public.edit_attendance_times(uuid, timestamptz, timestamptz, text, text) to authenticated;

-- Daily Auto-Close Forgotten Check-outs (runs inside daily-job after midnight or past office close)
create or replace function public.auto_close_forgotten_checkouts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_end_time time := time '19:00';
  v_local_today date;
  v_rec record;
  v_close_ts timestamptz;
  v_closed_count integer := 0;
begin
  select
    coalesce(timezone, 'Asia/Kolkata'),
    coalesce(nullif(office_hours ->> 'end', ''), '19:00')::time
  into v_tz, v_end_time
  from public.settings
  where archived_at is null
  limit 1;

  v_local_today := (timezone(v_tz, timezone('utc', now())))::date;

  for v_rec in
    select a.*
    from public.attendance a
    where a.check_out_at is null
      and a.archived_at is null
      and (timezone(v_tz, a.check_in_at))::date < v_local_today
  loop
    v_close_ts := (((timezone(v_tz, v_rec.check_in_at))::date + v_end_time) at time zone v_tz);
    if v_close_ts < v_rec.check_in_at then
      v_close_ts := v_rec.check_in_at + interval '1 minute';
    end if;

    update public.attendance
    set
      check_out_at = v_close_ts,
      auto_closed = true
    where id = v_rec.id;

    v_closed_count := v_closed_count + 1;
  end loop;

  return v_closed_count;
end;
$$;

revoke all on function public.auto_close_forgotten_checkouts() from public;
grant execute on function public.auto_close_forgotten_checkouts() to service_role;

-- ============================================================================
-- 2. C4: Notifications Deduplication + Realtime + Preferences
-- ============================================================================
alter table public.notifications
  add column if not exists dedupe_key text;

create unique index if not exists uniq_notifications_user_dedupe
  on public.notifications (user_id, dedupe_key)
  where dedupe_key is not null and archived_at is null;

drop policy if exists "notifications_insert_owner_or_self" on public.notifications;
create policy "notifications_insert_scoped"
  on public.notifications
  for insert
  to authenticated
  with check (user_id = auth.uid() or public.is_owner_or_manager());

create or replace function public.emit_notification(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_link_path text default null,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    return;
  end if;
  if not public.is_notification_enabled(p_user_id, p_kind, 'in_app') then
    return;
  end if;

  if p_dedupe_key is not null then
    insert into public.notifications (user_id, kind, title, body, link_path, dedupe_key, created_by)
    values (p_user_id, p_kind, p_title, p_body, p_link_path, p_dedupe_key, coalesce(auth.uid(), p_user_id))
    on conflict (user_id, dedupe_key) where dedupe_key is not null and archived_at is null
    do nothing;
  else
    insert into public.notifications (user_id, kind, title, body, link_path, created_by)
    values (p_user_id, p_kind, p_title, p_body, p_link_path, coalesce(auth.uid(), p_user_id));
  end if;
end;
$$;

revoke all on function public.emit_notification(uuid, text, text, text, text, text) from public;
grant execute on function public.emit_notification(uuid, text, text, text, text, text) to authenticated, service_role;

-- ============================================================================
-- 3. Lead-First Proposals (proposals.project_id nullable when lead_id set)
-- ============================================================================
alter table public.proposals
  alter column project_id drop not null;

alter table public.proposals
  drop constraint if exists chk_proposals_owner_ref;
alter table public.proposals
  add constraint chk_proposals_owner_ref check (project_id is not null or lead_id is not null);

create index if not exists idx_proposals_lead on public.proposals (lead_id) where archived_at is null;

-- Update guard_proposal_send: enforce size set & automatically move Lead to 'Proposal sent'
create or replace function public.guard_proposal_send()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project_size text;
  v_lead_size text;
  v_lead_stage text;
begin
  if new.status = 'Sent' and old.status = 'Draft' then
    if new.project_id is not null then
      select size into v_project_size from public.projects where id = new.project_id;
    end if;
    if new.lead_id is not null then
      select project_size, stage into v_lead_size, v_lead_stage from public.leads where id = new.lead_id;
    end if;

    if coalesce(v_project_size, v_lead_size) is null then
      raise exception 'Project size must be set before sending a proposal';
    end if;

    new.sent_at := coalesce(new.sent_at, timezone('utc', now()));
    new.token_expires_at := coalesce(new.token_expires_at, timezone('utc', now()) + interval '30 days');

    if new.lead_id is not null and v_lead_stage is distinct from 'Won' then
      update public.leads
      set stage = 'Proposal sent'
      where id = new.lead_id;
    end if;
  end if;
  return new;
end;
$$;

-- Update accept_proposal: converts lead into Client + Project if proposal had no project_id yet
create or replace function public.accept_proposal(
  p_token text,
  p_signer_name text,
  p_decision text,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prop public.proposals%rowtype;
  v_proj public.projects%rowtype;
  v_project_id uuid;
  v_deposit_amount numeric(12,2);
  v_inv_number text;
  v_invoice_id uuid;
begin
  if p_decision not in ('accepted', 'declined') then
    raise exception 'Decision must be accepted or declined';
  end if;

  select *
  into v_prop
  from public.proposals
  where secret_token = trim(p_token)
    and archived_at is null
  limit 1;

  if not found then
    raise exception 'Proposal not found';
  end if;

  if v_prop.token_revoked_at is not null then
    raise exception 'This proposal link has been revoked';
  end if;

  if v_prop.token_expires_at is not null and v_prop.token_expires_at < timezone('utc', now()) then
    raise exception 'This proposal link has expired';
  end if;

  if v_prop.status <> 'Sent' then
    raise exception 'This proposal is no longer open for signing (status: %)', v_prop.status;
  end if;

  insert into public.signatures (entity_type, entity_id, signer_name, decision, ip_address, user_agent)
  values ('proposal', v_prop.id, trim(p_signer_name), p_decision, p_ip, p_user_agent);

  perform set_config('app.allow_proposal_lifecycle', 'on', true);
  update public.proposals
  set status = case when p_decision = 'accepted' then 'Accepted' else 'Declined' end
  where id = v_prop.id;
  perform set_config('app.allow_proposal_lifecycle', 'off', true);

  if p_decision = 'accepted' then
    v_project_id := v_prop.project_id;

    -- Lead-first proposal: create Client + Project atomically on acceptance
    if v_project_id is null and v_prop.lead_id is not null then
      v_project_id := public.convert_lead(v_prop.lead_id);
      perform set_config('app.allow_proposal_lifecycle', 'on', true);
      update public.proposals set project_id = v_project_id where id = v_prop.id;
      perform set_config('app.allow_proposal_lifecycle', 'off', true);
    end if;

    if v_project_id is not null then
      select * into v_proj from public.projects where id = v_project_id;

      update public.projects
      set
        stage = 'Procurement',
        base_budget = v_prop.total_amount
      where id = v_project_id;

      perform public.sync_project_budget(v_project_id);
    end if;

    if v_prop.lead_id is not null then
      update public.leads set stage = 'Won' where id = v_prop.lead_id;
    end if;

    if v_prop.deposit_type = 'percent' then
      v_deposit_amount := round(v_prop.total_amount * (v_prop.deposit_value / 100.0), 2);
    else
      v_deposit_amount := least(v_prop.total_amount, v_prop.deposit_value);
    end if;

    if v_deposit_amount > 0 and v_project_id is not null then
      v_inv_number := public.generate_invoice_number();

      insert into public.invoices (
        project_id, proposal_id, invoice_number, status, due_date,
        subtotal, tax_amount, total_amount, notes, created_by
      )
      values (
        v_project_id,
        v_prop.id,
        v_inv_number,
        'Sent',
        current_date + 7,
        v_deposit_amount,
        0.00,
        v_deposit_amount,
        'Booking deposit on acceptance of ' || v_prop.title || ' v' || v_prop.version,
        v_proj.owner_id
      )
      returning id into v_invoice_id;

      insert into public.invoice_items (invoice_id, description, quantity, unit_price, taxable, created_by)
      values (
        v_invoice_id,
        'Booking deposit (' || v_prop.title || ' v' || v_prop.version || ')',
        1,
        v_deposit_amount,
        false,
        v_proj.owner_id
      );
    end if;

    if v_proj.owner_id is not null then
      perform public.emit_notification(
        v_proj.owner_id,
        'proposal_decision',
        'Proposal accepted: ' || v_prop.title,
        trim(p_signer_name) || ' signed and accepted v' || v_prop.version || '.',
        case when v_project_id is not null then '/projects/' || v_project_id else null end,
        'proposal_decision_' || v_prop.id || '_accepted'
      );
    end if;
  end if;

  return jsonb_build_object(
    'proposal_id', v_prop.id,
    'project_id', coalesce(v_project_id, v_prop.project_id),
    'status', case when p_decision = 'accepted' then 'Accepted' else 'Declined' end,
    'invoice_id', v_invoice_id
  );
end;
$$;

-- Also update convert_lead so if lead-owned draft/sent proposals exist, they attach to the new project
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

  if auth.uid() is not null and not public.can_access_lead(v_lead.owner_id, v_lead.shared_with) then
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

-- Owner/Manager write access for proposal_templates (Settings Proposal Templates Editor)
drop policy if exists "proposal_templates_write_owner" on public.proposal_templates;
drop policy if exists "proposal_templates_write_owner_or_manager" on public.proposal_templates;
create policy "proposal_templates_write_owner_or_manager"
  on public.proposal_templates
  for all
  to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- ============================================================================
-- 4. Fix Daily Digest Roles (Owner, Manager, Designer, Site Engineer) + Auto-Close Attendance
-- ============================================================================
create or replace function public.generate_daily_studio_digest()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_local_today date;
  v_overdue_invoices integer := 0;
  v_budget_alerts integer := 0;
  v_digest_queued integer := 0;
  v_auto_closed integer := 0;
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

  -- 0) Auto-close forgotten attendance check-outs from prior day
  v_auto_closed := public.auto_close_forgotten_checkouts();

  -- 1) Transition past-due Sent invoices to Overdue
  v_overdue_invoices := public.mark_overdue_invoices();

  -- 2) Notify project owners when budget spend reaches >= 90%
  for v_proj in
    select
      p.id as project_id,
      p.name as project_name,
      p.owner_id,
      pf.budget_total,
      pf.spent_total
    from public.projects p
    join public.project_financials pf on pf.project_id = p.id
    where p.archived_at is null
      and p.stage <> 'Closed'
      and p.owner_id is not null
  loop
    if v_proj.budget_total > 0
      and (v_proj.spent_total / v_proj.budget_total) * 100.0 >= 90.0 then
      perform public.emit_notification(
        v_proj.owner_id,
        'budget_over_90',
        'Budget alert (90%+): ' || v_proj.project_name,
        'Spent ' || v_proj.spent_total || ' of ' || v_proj.budget_total || '.',
        '/projects/' || v_proj.project_id,
        'budget_over_90_' || v_proj.project_id || '_' || v_local_today::text
      );
      v_budget_alerts := v_budget_alerts + 1;
    end if;
  end loop;

  -- 3) Queue one daily digest email per active user matching current 4 roles
  for v_user in
    select pr.id, pr.full_name, pr.role, u.email
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.active = true
      and pr.archived_at is null
      and pr.role in ('owner', 'manager', 'designer', 'site_engineer')
      and u.email is not null
  loop
    v_followups_cnt := 0;
    if v_user.role in ('owner', 'manager', 'designer')
      and public.is_notification_enabled(v_user.id, 'follow_up_due', 'email') then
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
    if v_user.role in ('owner', 'manager')
      and public.is_notification_enabled(v_user.id, 'invoice_overdue', 'email') then
      select count(*) into v_overdue_inv_cnt
      from public.invoices i
      where i.archived_at is null
        and i.status = 'Overdue';
    end if;

    v_over_budget_cnt := 0;
    if v_user.role in ('owner', 'manager')
      and public.is_notification_enabled(v_user.id, 'budget_over_90', 'email') then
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
    'auto_closed_attendance', v_auto_closed,
    'overdue_invoices', v_overdue_invoices,
    'budget_alerts', v_budget_alerts,
    'digest_queued', v_digest_queued
  );
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.attendance;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$;
