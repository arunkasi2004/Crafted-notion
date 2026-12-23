-- Phase 14: Sales Targets, Weighted Pipeline Forecast, Account-Driven Project Profitability,
-- Client 360 Health/Touchpoints/Promises, Public Status Portal (/s/:token),
-- Handover Survey (/f/:token) & Expanded Daily Digest (PRD v2.1 Sections 20, 22.3-24)

-- ============================================================================
-- 1. Sales Targets & Stage Win Probabilities
-- ============================================================================
create table if not exists public.sales_targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_type text not null default 'Monthly' check (period_type in ('Monthly', 'Quarterly')),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  target_amount numeric(12,2) not null check (target_amount >= 0),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (user_id, period_start)
);

alter table public.sales_targets enable row level security;

drop policy if exists "sales_targets_select_scoped" on public.sales_targets;
create policy "sales_targets_select_scoped"
  on public.sales_targets for select to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and user_id = auth.uid())
  );

drop policy if exists "sales_targets_write_admin" on public.sales_targets;
create policy "sales_targets_write_admin"
  on public.sales_targets for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_sales_targets_set_updated_at on public.sales_targets;
create trigger trg_sales_targets_set_updated_at
  before update on public.sales_targets for each row execute function public.set_updated_at();

create table if not exists public.stage_probabilities (
  stage text primary key,
  probability_pct integer not null check (probability_pct >= 0 and probability_pct <= 100),
  sort_order integer not null default 0,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.stage_probabilities enable row level security;

drop policy if exists "stage_probabilities_select_design" on public.stage_probabilities;
create policy "stage_probabilities_select_design"
  on public.stage_probabilities for select to authenticated
  using (public.is_owner_or_designer());

drop policy if exists "stage_probabilities_write_admin" on public.stage_probabilities;
create policy "stage_probabilities_write_admin"
  on public.stage_probabilities for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

insert into public.stage_probabilities (stage, probability_pct, sort_order) values
  ('New enquiry', 10, 10),
  ('Contacted', 20, 20),
  ('Site visit booked', 35, 30),
  ('Site visit done', 55, 40),
  ('Proposal sent', 75, 50),
  ('Won', 100, 60),
  ('Lost', 0, 70)
on conflict (stage) do nothing;

-- ============================================================================
-- 2. Sales Forecast & Account-Driven Project Profitability Views
-- ============================================================================
create or replace view public.sales_forecast
with (security_invoker = true) as
select
  l.id as lead_id,
  l.name as lead_name,
  l.stage,
  l.owner_id,
  pr.full_name as owner_name,
  coalesce(l.rough_budget, 0.00)::numeric(12,2) as pipeline_value,
  coalesce(sp.probability_pct, 10) as probability_pct,
  round(coalesce(l.rough_budget, 0.00) * (coalesce(sp.probability_pct, 10) / 100.0), 2)::numeric(12,2) as weighted_value,
  l.next_follow_up
from public.leads l
left join public.stage_probabilities sp on sp.stage = l.stage
left join public.profiles pr on pr.id = l.owner_id
where l.archived_at is null
  and l.stage <> 'Lost';

grant select on public.sales_forecast to authenticated;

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
where public.is_owner_or_manager();

grant select on public.project_profitability to authenticated;

-- ============================================================================
-- 3. Client 360 Touchpoints, Collection Promises, Portal Links & Surveys
-- ============================================================================
create table if not exists public.client_touchpoints (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  kind text not null default 'Call' check (kind in ('Call', 'Email', 'WhatsApp', 'Meeting', 'Site Walk', 'Note')),
  summary text not null check (char_length(trim(summary)) > 0),
  touched_at timestamptz not null default timezone('utc', now()),
  logged_by uuid references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.client_touchpoints enable row level security;

drop policy if exists "client_touchpoints_design_team" on public.client_touchpoints;
create policy "client_touchpoints_design_team"
  on public.client_touchpoints for all to authenticated
  using (
    public.is_owner_or_manager()
    or (
      public.is_designer()
      and (
        created_by = auth.uid()
        or exists (
          select 1 from public.projects p
          where p.client_id = client_touchpoints.client_id
            and (p.owner_id = auth.uid() or auth.uid() = any(p.member_ids))
        )
      )
    )
  )
  with check (
    public.is_owner_or_manager()
    or public.is_designer()
  );

drop trigger if exists trg_client_touchpoints_set_updated_at on public.client_touchpoints;
create trigger trg_client_touchpoints_set_updated_at
  before update on public.client_touchpoints for each row execute function public.set_updated_at();

create table if not exists public.collection_promises (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  promised_date date not null,
  promised_amount numeric(12,2) not null check (promised_amount > 0),
  status text not null default 'Open' check (status in ('Open', 'Kept', 'Broken')),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.collection_promises enable row level security;

drop policy if exists "collection_promises_admin_only" on public.collection_promises;
create policy "collection_promises_admin_only"
  on public.collection_promises for all to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_collection_promises_set_updated_at on public.collection_promises;
create trigger trg_collection_promises_set_updated_at
  before update on public.collection_promises for each row execute function public.set_updated_at();

create table if not exists public.portal_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  link_kind text not null check (link_kind in ('status', 'survey')),
  secret_token text not null unique check (char_length(secret_token) >= 32),
  expires_at timestamptz not null default (timezone('utc', now()) + interval '90 days'),
  revoked_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.portal_links enable row level security;

drop policy if exists "portal_links_design_team" on public.portal_links;
create policy "portal_links_design_team"
  on public.portal_links for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_portal_links_set_updated_at on public.portal_links;
create trigger trg_portal_links_set_updated_at
  before update on public.portal_links for each row execute function public.set_updated_at();

create table if not exists public.handover_surveys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  portal_link_id uuid unique references public.portal_links(id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  comment text,
  ip_address text,
  submitted_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.handover_surveys enable row level security;

drop policy if exists "handover_surveys_select_design" on public.handover_surveys;
create policy "handover_surveys_select_design"
  on public.handover_surveys for select to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

-- ============================================================================
-- 4. Client Health Function & Public Portal / Survey RPCs
-- ============================================================================
create or replace function public.calc_client_health(p_client_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_overdue_invoices integer;
  v_broken_promises integer;
  v_last_touch timestamptz;
  v_active_projects integer;
begin
  select count(*) into v_overdue_invoices
  from public.invoices i
  join public.projects p on p.id = i.project_id
  where p.client_id = p_client_id
    and i.archived_at is null
    and i.status = 'Overdue'
    and (current_date - i.due_date) > 7;

  select count(*) into v_broken_promises
  from public.collection_promises cp
  where cp.client_id = p_client_id
    and cp.archived_at is null
    and (cp.status = 'Broken' or (cp.status = 'Open' and cp.promised_date < current_date));

  if v_overdue_invoices > 0 or v_broken_promises > 0 then
    return 'At risk';
  end if;

  select count(*) into v_active_projects
  from public.projects
  where client_id = p_client_id and archived_at is null and stage <> 'Closed';

  select max(touched_at) into v_last_touch
  from public.client_touchpoints
  where client_id = p_client_id and archived_at is null;

  if v_active_projects > 0 and (v_last_touch is null or v_last_touch < timezone('utc', now()) - interval '30 days') then
    return 'Watch';
  end if;

  return 'Good';
end;
$$;

revoke all on function public.calc_client_health(uuid) from public;
grant execute on function public.calc_client_health(uuid) to authenticated;

create or replace function public.get_portal_by_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link public.portal_links%rowtype;
  v_project public.projects%rowtype;
  v_client public.clients%rowtype;
  v_settings jsonb;
  v_milestones jsonb;
  v_invoices jsonb;
  v_pending_approvals integer;
begin
  select * into v_link
  from public.portal_links
  where secret_token = p_token and archived_at is null
  limit 1;

  if not found then raise exception 'Portal link not found'; end if;
  if v_link.revoked_at is not null then raise exception 'Portal link has been revoked'; end if;
  if v_link.expires_at < timezone('utc', now()) then raise exception 'Portal link has expired'; end if;

  select * into v_project from public.projects where id = v_link.project_id;
  select * into v_client from public.clients where id = v_link.client_id;

  select jsonb_build_object(
    'company_name', company_name,
    'currency', currency,
    'timezone', timezone,
    'phone', phone,
    'email', email
  ) into v_settings
  from public.settings where archived_at is null limit 1;

  if v_link.link_kind = 'survey' then
    return jsonb_build_object(
      'kind', 'survey',
      'settings', coalesce(v_settings, '{}'::jsonb),
      'project', jsonb_build_object('id', v_project.id, 'name', v_project.name, 'stage', v_project.stage),
      'client', jsonb_build_object('id', v_client.id, 'name', v_client.name),
      'already_submitted', exists (select 1 from public.handover_surveys where portal_link_id = v_link.id and archived_at is null)
    );
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'name', sa.name,
    'start_date', sa.early_start,
    'finish_date', sa.early_finish,
    'percent_complete', sa.percent_complete
  ) order by sa.early_start asc), '[]'::jsonb)
  into v_milestones
  from (
    select name, early_start, early_finish, percent_complete
    from public.schedule_activities
    where project_id = v_project.id and archived_at is null and percent_complete < 100
    order by early_start asc
    limit 6
  ) sa;

  select count(*) into v_pending_approvals
  from public.change_orders
  where project_id = v_project.id and status = 'Sent' and archived_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'invoice_number', i.invoice_number,
    'status', i.status,
    'due_date', i.due_date,
    'total_amount', i.total_amount,
    'paid_amount', coalesce((select sum(p.amount) from public.payments p where p.invoice_id = i.id and p.archived_at is null), 0.00)
  ) order by i.due_date desc), '[]'::jsonb)
  into v_invoices
  from public.invoices i
  where i.project_id = v_project.id and i.status <> 'Draft' and i.archived_at is null;

  return jsonb_build_object(
    'kind', 'status',
    'settings', coalesce(v_settings, '{}'::jsonb),
    'client', jsonb_build_object('name', v_client.name),
    'project', jsonb_build_object(
      'name', v_project.name,
      'stage', v_project.stage,
      'start_date', v_project.start_date,
      'target_date', v_project.target_date
    ),
    'milestones', v_milestones,
    'pending_change_orders', v_pending_approvals,
    'invoices', v_invoices
  );
end;
$$;

revoke all on function public.get_portal_by_token(text) from public;
grant execute on function public.get_portal_by_token(text) to service_role;

create or replace function public.submit_survey_by_token(
  p_token text,
  p_rating integer,
  p_comment text default null,
  p_ip text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link public.portal_links%rowtype;
  v_project public.projects%rowtype;
  v_survey_id uuid;
begin
  if p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5.';
  end if;

  select * into v_link
  from public.portal_links
  where secret_token = p_token and link_kind = 'survey' and archived_at is null
  limit 1;

  if not found then raise exception 'Survey link not found'; end if;
  if v_link.revoked_at is not null then raise exception 'Survey link has been revoked'; end if;
  if v_link.expires_at < timezone('utc', now()) then raise exception 'Survey link has expired'; end if;

  if exists (select 1 from public.handover_surveys where portal_link_id = v_link.id and archived_at is null) then
    raise exception 'Feedback has already been submitted for this handover.';
  end if;

  insert into public.handover_surveys (
    project_id, client_id, portal_link_id, rating, comment, ip_address
  ) values (
    v_link.project_id, v_link.client_id, v_link.id, p_rating, nullif(trim(coalesce(p_comment, '')), ''), p_ip
  ) returning id into v_survey_id;

  select * into v_project from public.projects where id = v_link.project_id;
  if v_project.owner_id is not null then
    perform public.emit_notification(
      v_project.owner_id,
      'handover_survey',
      'Handover feedback received: ' || p_rating || '/5 — ' || v_project.name,
      coalesce(nullif(trim(p_comment), ''), 'Client submitted their handover rating.'),
      '/clients/' || v_link.client_id,
      'survey_' || v_survey_id::text
    );
  end if;

  return v_survey_id;
end;
$$;

revoke all on function public.submit_survey_by_token(text, integer, text, text) from public;
grant execute on function public.submit_survey_by_token(text, integer, text, text) to service_role;

-- ============================================================================
-- 5. Upgraded Daily Studio Digest (includes v2.1 Snags, Bills Due, Promises, Month-End)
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
  v_overdue_snags_cnt integer;
  v_bills_due_cnt integer;
  v_promises_due_cnt integer;
  v_month_end_note text := '';
  v_body text;
begin
  select coalesce(timezone, 'Asia/Kolkata')
  into v_tz
  from public.settings
  where archived_at is null
  limit 1;

  v_local_today := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;
  v_auto_closed := public.auto_close_forgotten_checkouts();
  v_overdue_invoices := public.mark_overdue_invoices();

  for v_proj in
    select p.id as project_id, p.name as project_name, p.owner_id, pf.budget_total, pf.spent_total
    from public.projects p
    join public.project_financials pf on pf.project_id = p.id
    where p.archived_at is null and p.stage <> 'Closed' and p.owner_id is not null
  loop
    if v_proj.budget_total > 0 and (v_proj.spent_total / v_proj.budget_total) * 100.0 >= 90.0 then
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

  if extract(day from v_local_today) = 3 then
    v_month_end_note := E'- Reminder: Day 3 month-end close & period lock checklist due.\n';
  end if;

  for v_user in
    select pr.id, pr.full_name, pr.role, u.email
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.active = true and pr.archived_at is null
      and pr.role in ('owner', 'manager', 'designer', 'site_engineer')
      and u.email is not null
  loop
    v_followups_cnt := 0;
    if v_user.role in ('owner', 'manager', 'designer')
      and public.is_notification_enabled(v_user.id, 'follow_up_due', 'email') then
      select count(*) into v_followups_cnt
      from public.leads l
      where l.archived_at is null and l.stage not in ('Won', 'Lost')
        and (v_user.role in ('owner', 'manager') or l.owner_id = v_user.id)
        and l.next_follow_up is not null
        and (timezone(coalesce(v_tz, 'Asia/Kolkata'), l.next_follow_up))::date <= v_local_today;
    end if;

    v_deliveries_cnt := 0;
    if public.is_notification_enabled(v_user.id, 'delivery_alert', 'email') then
      select count(*) into v_deliveries_cnt
      from public.deliveries d
      where d.archived_at is null and d.actual_date is null
        and d.expected_date between v_local_today and (v_local_today + 2);
    end if;

    select count(*) into v_overdue_snags_cnt
    from public.snags s
    where s.archived_at is null and s.status = 'Open'
      and s.created_at < timezone('utc', now()) - interval '7 days';

    v_overdue_inv_cnt := 0;
    v_bills_due_cnt := 0;
    v_promises_due_cnt := 0;
    v_over_budget_cnt := 0;
    if v_user.role in ('owner', 'manager') then
      if public.is_notification_enabled(v_user.id, 'invoice_overdue', 'email') then
        select count(*) into v_overdue_inv_cnt from public.invoices where archived_at is null and status = 'Overdue';
      end if;
      select count(*) into v_bills_due_cnt
      from public.vendor_bills
      where archived_at is null and status = 'Approved' and due_date is not null
        and due_date between v_local_today and (v_local_today + 3);
      select count(*) into v_promises_due_cnt
      from public.collection_promises
      where archived_at is null and status = 'Open' and promised_date <= v_local_today;
      if public.is_notification_enabled(v_user.id, 'budget_over_90', 'email') then
        select count(*) into v_over_budget_cnt
        from public.notifications n
        where n.user_id = v_user.id and n.kind = 'budget_over_90'
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today;
      end if;
    end if;

    if (v_followups_cnt + v_deliveries_cnt + v_overdue_inv_cnt + v_over_budget_cnt + v_overdue_snags_cnt + v_bills_due_cnt + v_promises_due_cnt) > 0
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
        || '- Overdue snags (>7d): ' || v_overdue_snags_cnt || E'\n'
        || '- Overdue client invoices: ' || v_overdue_inv_cnt || E'\n'
        || '- Vendor bills due within 3 days: ' || v_bills_due_cnt || E'\n'
        || '- Collection promises due: ' || v_promises_due_cnt || E'\n'
        || '- Projects at 90%+ budget: ' || v_over_budget_cnt || E'\n'
        || v_month_end_note;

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
