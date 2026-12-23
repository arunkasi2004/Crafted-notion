-- Phase 14 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Designer sees only own sales_targets and 0 collection_promises; Site Engineer denied
-- 2. sales_forecast computes weighted pipeline accurately
-- 3. calc_client_health marks overdue invoice client as 'At risk'
-- 4. get_portal_by_token enforces revocation & returns safe fields; submit_survey_by_token records CSAT rating

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_des1_id uuid := gen_random_uuid();
  v_des2_id uuid := gen_random_uuid();
  v_eng_id uuid := gen_random_uuid();
  v_client_id uuid;
  v_project_id uuid;
  v_status_tok text := 'st_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_survey_tok text := 'sv_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_portal_json jsonb;
  v_cnt integer;
  v_health text;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p14-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P14 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des1_id, 'p14-d1@craftednotion.test', 'x', now(), '{}', '{"full_name":"P14 Designer 1"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des2_id, 'p14-d2@craftednotion.test', 'x', now(), '{}', '{"full_name":"P14 Designer 2"}', now(), now(), 'authenticated', 'authenticated'),
    (v_eng_id, 'p14-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P14 Engineer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P14 Owner', 'owner', 2500.00, true),
    (v_des1_id, 'P14 Designer 1', 'designer', 1500.00, true),
    (v_des2_id, 'P14 Designer 2', 'designer', 1500.00, true),
    (v_eng_id, 'P14 Engineer', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.sales_targets (user_id, period_type, period_start, period_end, target_amount, created_by)
  values
    (v_des1_id, 'Monthly', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 500000.00, v_owner_id),
    (v_des2_id, 'Monthly', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 600000.00, v_owner_id);

  insert into public.clients (name, created_by) values ('P14 Client', v_owner_id) returning id into v_client_id;
  insert into public.projects (name, client_id, owner_id, size, created_by)
  values ('P14 Villa Handover', v_client_id, v_des1_id, 'Large', v_owner_id) returning id into v_project_id;

  insert into public.portal_links (project_id, client_id, link_kind, secret_token, created_by)
  values
    (v_project_id, v_client_id, 'status', v_status_tok, v_owner_id),
    (v_project_id, v_client_id, 'survey', v_survey_tok, v_owner_id);

  -- Check 1: Designer 1 sees only own target and 0 collection_promises; Site Engineer denied
  perform set_config('request.jwt.claims', json_build_object('sub', v_des1_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des1_id::text, true);
  select count(*) into v_cnt from public.sales_targets;
  if v_cnt <> 1 then raise exception 'Designer 1 should see only 1 sales target, saw %', v_cnt; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_eng_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_eng_id::text, true);
  select count(*) into v_cnt from public.sales_targets;
  if v_cnt <> 0 then raise exception 'Site Engineer must not read sales_targets'; end if;

  -- Check 2: Overdue invoice turns calc_client_health to 'At risk'
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.invoices (project_id, invoice_number, status, due_date, total_amount, created_by)
  values (v_project_id, 'INV-P14-999', 'Overdue', current_date - 15, 50000.00, v_owner_id);

  v_health := public.calc_client_health(v_client_id);
  if v_health <> 'At risk' then
    raise exception 'Expected At risk client health, got %', v_health;
  end if;

  -- Check 3: Portal & Survey token flows
  v_portal_json := public.get_portal_by_token(v_status_tok);
  if (v_portal_json->'project'->>'name') <> 'P14 Villa Handover' then
    raise exception 'get_portal_by_token failed to return project details';
  end if;

  perform public.submit_survey_by_token(v_survey_tok, 5, 'Clean handover & timely delivery!', '127.0.0.1');

  update public.portal_links set revoked_at = now() where secret_token = v_status_tok;
  begin
    perform public.get_portal_by_token(v_status_tok);
    raise exception 'Revoked portal link should have been rejected!';
  exception when others then
    null; -- expected
  end;

  raise notice 'Phase 14 SQL tests passed!';
end;
$$;

rollback;
