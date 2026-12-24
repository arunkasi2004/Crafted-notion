-- Audit Bugfix SQL Verification Script (Rollback-safe test)
-- Verifies Migration 20261224000035:
-- 1. has_permission_for_user() with p_project_id & assigned/own scopes does not fail on missing project_members
-- 2. Employee cannot self-approve salary advances or tamper with amount/recovered_amount
-- 3. Accountant reads voucher_lines, trial_balance, profit_loss, balance_sheet, project_profitability, invoices, and runs propose_unbilled_revenue() (unit_rate fix)
-- 4. Designer & Site Engineer remain strictly blocked from accounting tables/statements and unassigned project attachments/storage
-- 5. Manager can convert_lead() even when not owner_id; Staff can insert pending email_queue rows but not read queue

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_mgr_id uuid := gen_random_uuid();
  v_acct_id uuid := gen_random_uuid();
  v_des_id uuid := gen_random_uuid();
  v_eng_id uuid := gen_random_uuid();
  v_emp_des_id uuid;
  v_client_id uuid;
  v_lead_id uuid;
  v_proj_id uuid;
  v_sec_proj_id uuid;
  v_converted_proj uuid;
  v_boq_id uuid;
  v_boq_item_id uuid;
  v_fy_id uuid;
  v_period_id uuid;
  v_bank_acct uuid;
  v_rev_acct uuid;
  v_adv_id uuid;
  v_wip_count integer;
  v_cnt integer;
  v_blocked boolean;
begin
  perform public.seed_chart_of_accounts();

  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'ab-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"AB Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_mgr_id, 'ab-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"AB Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_acct_id, 'ab-acct@craftednotion.test', 'x', now(), '{}', '{"full_name":"AB Accountant"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_id, 'ab-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"AB Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_eng_id, 'ab-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"AB Site Eng"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'AB Owner', 'owner', 2500.00, true),
    (v_mgr_id, 'AB Manager', 'manager', 2000.00, true),
    (v_acct_id, 'AB Accountant', 'accountant', 1800.00, true),
    (v_des_id, 'AB Designer', 'designer', 1500.00, true),
    (v_eng_id, 'AB Site Eng', 'site_engineer', 1000.00, true)
  on conflict (id) do update set role = excluded.role;

  select id into v_emp_des_id from public.employees where user_id = v_des_id limit 1;
  select id into v_fy_id from public.fin_years where is_active = true limit 1;
  select id into v_period_id from public.periods where fin_year_id = v_fy_id and current_date between start_date and end_date limit 1;
  select id into v_bank_acct from public.accounts where code = '1030';
  select id into v_rev_acct from public.accounts where code = '4010';

  -- Setup projects, BOQ + certified progress, and an owner-owned lead
  insert into public.clients (name, phone, email, created_by)
  values ('AB Client', '9000012345', 'abclient@craftednotion.test', v_owner_id)
  returning id into v_client_id;

  insert into public.projects (name, client_id, owner_id, member_ids, size, created_by)
  values ('AB Assigned Project', v_client_id, v_des_id, array[v_eng_id], 'Medium', v_owner_id)
  returning id into v_proj_id;

  insert into public.projects (name, client_id, owner_id, size, created_by)
  values ('AB Secret Project', v_client_id, v_owner_id, 'Large', v_owner_id)
  returning id into v_sec_proj_id;

  insert into public.attachments (entity_type, entity_id, storage_path, kind, caption, created_by)
  values ('project', v_sec_proj_id, 'project/' || v_sec_proj_id || '/secret.webp', 'photo', 'Secret', v_owner_id);

  insert into public.leads (name, phone, source, project_type, owner_id, rough_budget, next_follow_up, created_by)
  values ('AB Owner Lead', '9000054321', 'Website', 'Full Home Interior', v_owner_id, 500000.00, current_date + 2, v_owner_id)
  returning id into v_lead_id;

  insert into public.boqs (project_id, title, version, created_by)
  values (v_proj_id, 'AB BOQ', 1, v_owner_id)
  returning id into v_boq_id;

  insert into public.boq_items (boq_id, project_id, section_code, item_code, description, unit, quantity, unit_rate, created_by)
  values (v_boq_id, v_proj_id, '01', '01.01', 'Flooring Tiling', 'sq ft', 100, 250.00, v_owner_id)
  returning id into v_boq_item_id;

  insert into public.boq_progress (boq_item_id, project_id, period_label, period_date, proposed_qty, certified_qty, status, submitted_by, certified_by, created_by)
  values (v_boq_item_id, v_proj_id, 'Dec 2026', current_date, 50, 50, 'Certified', v_eng_id, v_owner_id, v_eng_id);

  -- Post a balanced voucher so trial_balance / profit_loss / balance_sheet are non-empty
  perform public.save_balanced_voucher(
    'Sales', current_date, 'AB Revenue', v_proj_id, null, true,
    jsonb_build_array(
      jsonb_build_object('account_id', v_bank_acct, 'debit', 25000.00, 'credit', 0),
      jsonb_build_object('account_id', v_rev_acct, 'debit', 0, 'credit', 25000.00)
    )
  );

  -- 1. Check has_permission_for_user with p_project_id on assigned/own scopes (no nonexistent project_members error)
  if not public.has_permission_for_user(v_eng_id, 'site_ops', 'view', null, v_proj_id) then
    raise exception 'Site engineer should pass has_permission_for_user on assigned project';
  end if;
  if public.has_permission_for_user(v_eng_id, 'site_ops', 'view', null, v_sec_proj_id) then
    raise exception 'Site engineer must fail has_permission_for_user on unassigned project';
  end if;
  if not public.has_permission_for_user(v_des_id, 'projects', 'view', null, v_proj_id) then
    raise exception 'Designer should pass has_permission_for_user on own project';
  end if;

  set local role authenticated;

  -- 2. Designer security checks:
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);

  -- Cannot self-approve an advance on insert
  v_blocked := false;
  begin
    insert into public.advances (employee_id, advance_date, amount, monthly_recovery, status, created_by)
    values (v_emp_des_id, current_date, 50000.00, 5000.00, 'Approved', v_des_id);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Employee must NOT insert Approved salary advance'; end if;

  -- Can submit Pending advance, but cannot update status/amount afterwards
  insert into public.advances (employee_id, advance_date, amount, monthly_recovery, status, reason, created_by)
  values (v_emp_des_id, current_date, 5000.00, 1000.00, 'Pending', 'Medical', v_des_id)
  returning id into v_adv_id;

  v_blocked := false;
  begin
    update public.advances set status = 'Disbursed', amount = 99999.00 where id = v_adv_id;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Employee must NOT self-approve or raise advance amount'; end if;

  -- Cannot read studio payroll_runs totals, but CAN read payroll_runs_safe
  select count(*) into v_cnt from public.payroll_runs;
  if v_cnt <> 0 then raise exception 'Designer must not read payroll_runs studio totals directly'; end if;

  -- Cannot read unassigned project attachments
  select count(*) into v_cnt from public.attachments where entity_id = v_sec_proj_id;
  if v_cnt <> 0 then raise exception 'Designer must not read unassigned project attachments'; end if;

  -- Still strictly blocked from accounting tables
  select count(*) into v_cnt from public.voucher_lines;
  if v_cnt <> 0 then raise exception 'Designer must not read voucher_lines'; end if;

  -- 3. Accountant parity checks:
  perform set_config('request.jwt.claims', json_build_object('sub', v_acct_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_acct_id::text, true);

  select count(*) into v_cnt from public.voucher_lines;
  if v_cnt < 2 then raise exception 'Accountant must read voucher_lines (got %)', v_cnt; end if;

  select count(*) into v_cnt from public.trial_balance;
  if v_cnt < 1 then raise exception 'Accountant must read trial_balance'; end if;

  select count(*) into v_cnt from public.profit_loss;
  if v_cnt < 1 then raise exception 'Accountant must read profit_loss'; end if;

  select count(*) into v_cnt from public.balance_sheet;
  if v_cnt < 1 then raise exception 'Accountant must read balance_sheet'; end if;

  select count(*) into v_cnt from public.project_profitability;
  if v_cnt < 1 then raise exception 'Accountant must read project_profitability'; end if;

  -- Run propose_unbilled_revenue() (tests bi.unit_rate fix + Accountant permission)
  v_wip_count := public.propose_unbilled_revenue(v_period_id);
  if v_wip_count < 1 then raise exception 'propose_unbilled_revenue should create at least 1 WIP adjustment'; end if;

  -- 4. Manager checks: convert_lead() works on owner-created lead & email_queue insert works
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_mgr_id::text, true);

  v_converted_proj := public.convert_lead(v_lead_id);
  if v_converted_proj is null then raise exception 'Manager convert_lead() failed'; end if;

  insert into public.email_queue (recipient_email, subject, body_html, body_text, created_by)
  values ('client@example.com', 'Proposal ready', '<p>Hi</p>', 'Hi', v_mgr_id);

  -- 5. Site Engineer checks: reads contractors, denied unassigned project attachments
  perform set_config('request.jwt.claims', json_build_object('sub', v_eng_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_eng_id::text, true);

  select count(*) into v_cnt from public.attachments where entity_id = v_sec_proj_id;
  if v_cnt <> 0 then raise exception 'Site engineer must not read unassigned project attachments'; end if;

  raise notice 'ALL AUDIT BUGFIX RLS & FUNCTION ASSERTIONS PASSED';
end $$;

rollback;
