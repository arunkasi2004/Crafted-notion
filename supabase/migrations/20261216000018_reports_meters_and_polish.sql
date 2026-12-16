-- Phase 6 Migration 18: Reports Views (lead_response_times, pipeline_by_stage),
-- Owner-Only DB & Storage Free-Tier Meters RPC, and notification_prefs Digest Respect

-- 1. Notification preference check helper (defaults to true when no user override row exists)
create or replace function public.is_notification_enabled(
  p_user_id uuid,
  p_event_type text,
  p_channel text default 'in_app'
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select case when p_channel = 'email' then np.email else np.in_app end
      from public.notification_prefs np
      where np.user_id = p_user_id
        and np.event_type = p_event_type
        and np.archived_at is null
      limit 1
    ),
    true
  );
$$;

revoke all on function public.is_notification_enabled(uuid, text, text) from public;
grant execute on function public.is_notification_enabled(uuid, text, text) to authenticated, service_role;

-- 2. Authoritative SQL View: lead_response_times
-- Computes enquiry -> Contacted, Site visit booked, Proposal sent (seconds) and enquiry -> Won (days)
-- split by project_size, source, and owner.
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
  coalesce(l.rough_budget, 0.00)::numeric(12,2) as rough_budget,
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
  and public.is_owner_or_designer()
  and (public.is_owner() or l.owner_id = auth.uid());

grant select on public.lead_response_times to authenticated;

-- 3. Authoritative SQL View: pipeline_by_stage
drop view if exists public.pipeline_by_stage;
create view public.pipeline_by_stage as
select
  l.stage,
  count(*)::integer as lead_count,
  coalesce(sum(l.rough_budget), 0.00)::numeric(12,2) as total_rough_budget
from public.leads l
where l.archived_at is null
  and public.is_owner_or_designer()
  and (public.is_owner() or l.owner_id = auth.uid())
group by l.stage;

grant select on public.pipeline_by_stage to authenticated;

-- 4. Owner-Only Database (500 MB cap) & Storage (1 GB cap) Free-Tier Meters RPC
create or replace function public.get_studio_storage_and_db_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_db_bytes bigint := 0;
  v_storage_obj_bytes bigint := 0;
  v_attachment_bytes bigint := 0;
  v_storage_bytes bigint := 0;
  v_db_limit bigint := 524288000;      -- 500 MB
  v_storage_limit bigint := 1073741824; -- 1 GB
  v_db_percent numeric(6,2);
  v_storage_percent numeric(6,2);
begin
  if auth.uid() is not null and not public.is_owner() then
    raise exception 'Only studio owners may inspect database and storage meters';
  end if;

  select pg_database_size(current_database()) into v_db_bytes;

  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)
  into v_storage_obj_bytes
  from storage.objects o
  where o.bucket_id = 'studio-files';

  select coalesce(sum(coalesce(a.file_size_bytes, 0)), 0)
  into v_attachment_bytes
  from public.attachments a
  where a.archived_at is null;

  v_storage_bytes := greatest(v_storage_obj_bytes, v_attachment_bytes);
  v_db_percent := round((v_db_bytes::numeric / v_db_limit::numeric) * 100.0, 2);
  v_storage_percent := round((v_storage_bytes::numeric / v_storage_limit::numeric) * 100.0, 2);

  return jsonb_build_object(
    'db_bytes', v_db_bytes,
    'db_limit_bytes', v_db_limit,
    'db_percent', v_db_percent,
    'storage_bytes', v_storage_bytes,
    'storage_limit_bytes', v_storage_limit,
    'storage_percent', v_storage_percent,
    'warning_80_percent', (v_db_percent >= 80.0 or v_storage_percent >= 80.0)
  );
end;
$$;

revoke all on function public.get_studio_storage_and_db_metrics() from public;
grant execute on function public.get_studio_storage_and_db_metrics() to authenticated, service_role;

-- 5. Update generate_daily_studio_digest() to respect per-user notification_prefs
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

  -- 1) Transition past-due Sent invoices to Overdue
  v_overdue_invoices := public.mark_overdue_invoices();

  -- 2) Notify project owners when budget spend reaches >= 90% (if in_app enabled)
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

  -- 3) Queue one daily digest email per active user respecting notification_prefs
  for v_user in
    select pr.id, pr.full_name, pr.role, u.email
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.active = true
      and pr.archived_at is null
      and pr.role in ('owner', 'designer', 'procurement')
      and u.email is not null
  loop
    v_followups_cnt := 0;
    if public.is_notification_enabled(v_user.id, 'follow_up_due', 'email') then
      select count(*) into v_followups_cnt
      from public.leads l
      where l.archived_at is null
        and l.stage not in ('Won', 'Lost')
        and (v_user.role = 'owner' or l.owner_id = v_user.id)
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
    if public.is_notification_enabled(v_user.id, 'invoice_overdue', 'email') then
      select count(*) into v_overdue_inv_cnt
      from public.invoices i
      join public.projects p on p.id = i.project_id
      where i.archived_at is null
        and i.status = 'Overdue'
        and (v_user.role = 'owner' or p.owner_id = v_user.id);
    end if;

    v_over_budget_cnt := 0;
    if public.is_notification_enabled(v_user.id, 'budget_over_90', 'email') then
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
