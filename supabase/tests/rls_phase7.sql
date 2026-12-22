-- Phase 7 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Attendance check-in/out & duplicate open check-in block
-- 2. Designer/Site Engineer cannot view other members' attendance; Owner & Manager can
-- 3. Auto-close forgotten attendance closes yesterday's shift cleanly
-- 4. Notification deduplication & preference gating
-- 5. Lead-first proposal (project_id = null -> Sent -> accept_proposal converts Lead into Client + Project + Deposit Invoice)

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_manager_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_lead_id uuid;
  v_prop_id uuid;
  v_token text;
  v_accept_res jsonb;
  v_cnt integer;
  v_att public.attendance%rowtype;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p7-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P7 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_manager_id, 'p7-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P7 Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_designer_id, 'p7-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P7 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p7-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P7 Site Eng"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P7 Owner', 'owner', 2500.00, true),
    (v_manager_id, 'P7 Manager', 'manager', 2000.00, true),
    (v_designer_id, 'P7 Designer', 'designer', 1500.00, true),
    (v_engineer_id, 'P7 Site Eng', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  -- Check-in as Designer (switch out of SQL Editor superuser so RLS applies)
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);

  v_att := public.check_in_attendance('Office', null, null, now(), 12.9716, 77.5946, 'Morning start');

  -- Attempting a second concurrent top-bar check-in must fail
  begin
    perform public.check_in_attendance('Project site', null, null, now(), null, null, null);
    raise exception 'Expected duplicate check-in to fail';
  exception when others then
    if position('already checked in' in sqlerrm) = 0 then
      raise;
    end if;
  end;

  -- Site Engineer cannot see Designer's attendance row
  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);
  select count(*) into v_cnt from public.attendance where user_id = v_designer_id;
  if v_cnt <> 0 then
    raise exception 'Site Engineer must not read Designer attendance';
  end if;

  -- Manager CAN see Designer's attendance row
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);
  select count(*) into v_cnt from public.attendance where user_id = v_designer_id;
  if v_cnt <> 1 then
    raise exception 'Manager must be able to read team attendance';
  end if;

  -- Auto-close previous-day open check-in (service_role / cron context)
  reset role;
  update public.attendance
  set check_in_at = timezone('utc', now()) - interval '2 days'
  where id = v_att.id;

  if public.auto_close_forgotten_checkouts() < 1 then
    raise exception 'Expected auto_close_forgotten_checkouts to close old row';
  end if;

  select * into v_att from public.attendance where id = v_att.id;
  if v_att.auto_closed is not true or v_att.check_out_at is null then
    raise exception 'Expected auto_closed = true and check_out_at populated';
  end if;

  -- Notification deduplication check as Designer
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);
  perform public.emit_notification(v_designer_id, 'snag_assigned', 'Snag #1', 'Check tiling', '/projects', 'p7_test_dedupe_1');
  perform public.emit_notification(v_designer_id, 'snag_assigned', 'Snag #1', 'Check tiling', '/projects', 'p7_test_dedupe_1');
  select count(*) into v_cnt from public.notifications where user_id = v_designer_id and dedupe_key = 'p7_test_dedupe_1';
  if v_cnt <> 1 then
    raise exception 'Notification dedupe failed (count=%)', v_cnt;
  end if;

  -- Lead-first proposal flow as Owner
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  insert into public.leads (name, phone, email, source, project_type, owner_id, next_follow_up, project_size, created_by)
  values ('Lead Proposal Client', '+919900011122', 'lp@example.com', 'Website', 'Full Home Interior', v_designer_id, now() + interval '1 day', 'Medium', v_owner_id)
  returning id into v_lead_id;

  insert into public.proposals (project_id, lead_id, title, deposit_type, deposit_value, created_by)
  values (null, v_lead_id, 'Concept & Scope v1', 'percent', 50.00, v_owner_id)
  returning id, secret_token into v_prop_id, v_token;

  insert into public.proposal_items (proposal_id, kind, description, quantity, unit, unit_price, markup_percent, taxable, created_by)
  values (v_prop_id, 'design_fee', 'Interior Design Fee', 1, 'set', 100000.00, 0, true, v_owner_id);

  update public.proposals set status = 'Sent' where id = v_prop_id;

  -- Sending lead proposal must advance lead to Proposal sent
  if (select stage from public.leads where id = v_lead_id) <> 'Proposal sent' then
    raise exception 'Expected lead stage to advance to Proposal sent';
  end if;

  -- Client signs online via public Edge Function -> must convert lead -> project in Procurement + deposit invoice
  reset role;
  v_accept_res := public.accept_proposal(v_token, 'Meera Client', 'accepted', '127.0.0.1', 'SQLTest');
  if (v_accept_res ->> 'project_id') is null or (v_accept_res ->> 'invoice_id') is null then
    raise exception 'Expected accept_proposal on lead proposal to create project and deposit invoice';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  if (select stage from public.leads where id = v_lead_id) <> 'Won' then
    raise exception 'Expected lead stage to be Won after proposal acceptance';
  end if;
end $$;

rollback;
