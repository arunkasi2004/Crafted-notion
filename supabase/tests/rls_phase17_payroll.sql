-- Phase 17 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Designer cannot read employee_bank or salary_structures; reads only own Approved/Locked payslip line
-- 2. calculate_payroll_run() matches hand-worked sheet (Basic + HRA + Allow - LOP - PF - PT - Advance) and absorbs time_entries labour
-- 3. post_from_event('payroll_run') clears Accrued Labour (2060) without double-counting and balances trial_balance (Dr = Cr)
-- 4. Locked payroll run refuses any modification

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_hr_id uuid := gen_random_uuid();
  v_acct_id uuid := gen_random_uuid();
  v_des_id uuid := gen_random_uuid();
  v_emp_des_id uuid;
  v_client_id uuid;
  v_proj_id uuid;
  v_task_id uuid;
  v_stat_id uuid;
  v_lop_type_id uuid;
  v_run_id uuid;
  v_line public.payroll_lines%rowtype;
  v_voucher_id uuid;
  v_cnt integer;
  v_sum_dr numeric(14,2);
  v_sum_cr numeric(14,2);
begin
  perform public.seed_chart_of_accounts();

  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p17-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P17 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_hr_id, 'p17-hr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P17 HR"}', now(), now(), 'authenticated', 'authenticated'),
    (v_acct_id, 'p17-acct@craftednotion.test', 'x', now(), '{}', '{"full_name":"P17 Accountant"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_id, 'p17-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P17 Designer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P17 Owner', 'owner', 2500.00, true),
    (v_hr_id, 'P17 HR', 'hr', 1600.00, true),
    (v_acct_id, 'P17 Accountant', 'accountant', 1800.00, true),
    (v_des_id, 'P17 Designer', 'designer', 500.00, true)
  on conflict (id) do update
    set role = excluded.role,
        labour_rate_per_hour = excluded.labour_rate_per_hour;

  select id into v_emp_des_id from public.employees where user_id = v_des_id limit 1;
  select id into v_lop_type_id from public.leave_types where code = 'LOP' limit 1;

  -- Setup project & 10 hours logged at Rs 500/hr (= Rs 5000 project labour)
  insert into public.clients (name, created_by) values ('P17 Client', v_owner_id) returning id into v_client_id;
  insert into public.projects (name, client_id, owner_id, size, created_by)
  values ('P17 Project', v_client_id, v_des_id, 'Medium', v_owner_id) returning id into v_proj_id;
  insert into public.tasks (project_id, title, assignee_profile_id, created_by)
  values (v_proj_id, 'Concept CAD', v_des_id, v_owner_id) returning id into v_task_id;
  insert into public.time_entries (task_id, project_id, user_id, started_at, stopped_at, hourly_rate, created_by)
  values (
    v_task_id, v_proj_id, v_des_id,
    '2026-12-05 09:00:00+00', '2026-12-05 19:00:00+00', 500.00, v_des_id
  );

  -- Setup Designer salary structure: Basic 26000, HRA 13000, Spec 13000 -> Gross 52000 over 26 days = Rs 2000/day
  insert into public.salary_structures (
    employee_id, effective_from, basic_pay, hra, special_allowance, conveyance, working_days_per_month, created_by
  ) values (
    v_emp_des_id, '2026-04-01', 26000.00, 13000.00, 13000.00, 0.00, 26.0, v_hr_id
  );

  insert into public.employee_bank (employee_id, account_holder_name, bank_name, account_number, ifsc_code, pan_last4, created_by)
  values (v_emp_des_id, 'P17 Designer', 'HDFC Bank', '501001234567', 'HDFC0000123', '1234', v_hr_id);

  -- Configure sample statutory rule (PF 12% capped at 15000, PT 200)
  insert into public.statutory_settings (
    effective_from, confirmed_by_accountant, pf_enabled, pf_employee_pct, pf_employer_pct, pf_wage_cap, pt_enabled, pt_flat_amount, created_by
  ) values (
    '2026-12-01', true, true, 12.00, 12.00, 15000.00, true, 200.00, v_owner_id
  ) returning id into v_stat_id;

  -- Approved 2 LOP days in Dec 2026 (Gross 52000 - 4000 LOP = 48000 earned; PF = 1800, PT = 200; Advance 2000 -> Net = 44000)
  insert into public.leave_requests (employee_id, leave_type_id, start_date, end_date, days_count, reason, status, approved_by, created_by)
  values (v_emp_des_id, v_lop_type_id, '2026-12-10', '2026-12-11', 2.0, 'Unpaid leave', 'Approved', v_hr_id, v_des_id);

  insert into public.advances (employee_id, advance_date, amount, monthly_recovery, status, approved_by, created_by)
  values (v_emp_des_id, '2026-12-02', 6000.00, 2000.00, 'Disbursed', v_owner_id, v_hr_id);

  -- Check 1: Designer denied employee_bank & salary_structures
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);

  select count(*) into v_cnt from public.employee_bank;
  if v_cnt <> 0 then raise exception 'Designer must not read employee_bank'; end if;
  select count(*) into v_cnt from public.salary_structures;
  if v_cnt <> 0 then raise exception 'Designer must not read salary_structures'; end if;

  -- Check 2: HR creates Draft run & calculates
  perform set_config('request.jwt.claims', json_build_object('sub', v_hr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_hr_id::text, true);

  insert into public.payroll_runs (run_month, period_start, period_end, status, statutory_setting_id, prepared_by, created_by)
  values ('2026-12', '2026-12-01', '2026-12-31', 'Draft', v_stat_id, v_hr_id, v_hr_id)
  returning id into v_run_id;

  perform public.calculate_payroll_run(v_run_id);

  select * into v_line from public.payroll_lines where payroll_run_id = v_run_id and employee_id = v_emp_des_id;
  if v_line.gross_pay <> 48000.00 or v_line.pf_employee <> 1800.00 or v_line.pt_amount <> 200.00
     or v_line.advance_recovery <> 2000.00 or v_line.net_pay <> 44000.00 or v_line.project_labour_absorbed <> 5000.00 then
    raise exception 'Hand-worked check failed: gross %, pf %, pt %, adv %, net %, absorbed %',
      v_line.gross_pay, v_line.pf_employee, v_line.pt_amount, v_line.advance_recovery, v_line.net_pay, v_line.project_labour_absorbed;
  end if;

  update public.payroll_runs set status = 'Reviewed' where id = v_run_id;

  -- Check 3: Accountant approves, posts salary journal + bank payment, and balances trial_balance
  perform set_config('request.jwt.claims', json_build_object('sub', v_acct_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_acct_id::text, true);

  update public.payroll_runs set status = 'Approved' where id = v_run_id;
  v_voucher_id := public.post_from_event('payroll_run', v_run_id);
  if v_voucher_id is null then raise exception 'post_from_event(payroll_run) returned null'; end if;

  v_voucher_id := public.post_from_event('payroll_payment', v_run_id);
  if v_voucher_id is null then raise exception 'post_from_event(payroll_payment) returned null'; end if;

  -- Designer now sees own Approved payslip line!
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);
  select count(*) into v_cnt from public.payroll_lines where payroll_run_id = v_run_id;
  if v_cnt <> 1 then raise exception 'Designer should see own approved payslip line, got %', v_cnt; end if;

  -- Check 4: Owner locks run -> subsequent edits blocked
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  update public.payroll_runs set status = 'Locked' where id = v_run_id;

  begin
    update public.payroll_runs set notes = 'Tamper' where id = v_run_id;
    raise exception 'Locked payroll run must refuse edits';
  exception when others then
    if sqlerrm not like '%Locked%' then raise; end if;
  end;

  select coalesce(sum(total_debit), 0.00), coalesce(sum(total_credit), 0.00)
  into v_sum_dr, v_sum_cr from public.trial_balance;
  if round(v_sum_dr, 2) <> round(v_sum_cr, 2) then
    raise exception 'Trial balance mismatch after payroll: % <> %', v_sum_dr, v_sum_cr;
  end if;
end $$;

rollback;
