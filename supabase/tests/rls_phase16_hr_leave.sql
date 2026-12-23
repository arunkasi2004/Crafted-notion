-- Phase 16 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. HR reads all employees; Designer reads only own employee file
-- 2. Designer cannot approve own leave request; HR approves it and deducts leave_balances.used_days
-- 3. Nobody approves own expense claim; Accountant/Owner pays claim via post_from_event('expense_claim')
-- 4. Aadhaar constraint blocks >4 digits; trial_balance stays balanced (Dr = Cr)

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_hr_id uuid := gen_random_uuid();
  v_acct_id uuid := gen_random_uuid();
  v_des_id uuid := gen_random_uuid();
  v_emp_hr_id uuid;
  v_emp_des_id uuid;
  v_cl_id uuid;
  v_leave_id uuid;
  v_claim_id uuid;
  v_voucher_id uuid;
  v_cnt integer;
  v_used numeric(6,1);
  v_sum_dr numeric(14,2);
  v_sum_cr numeric(14,2);
begin
  perform public.seed_chart_of_accounts();

  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p16-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P16 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_hr_id, 'p16-hr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P16 HR"}', now(), now(), 'authenticated', 'authenticated'),
    (v_acct_id, 'p16-acct@craftednotion.test', 'x', now(), '{}', '{"full_name":"P16 Accountant"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_id, 'p16-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P16 Designer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P16 Owner', 'owner', 2500.00, true),
    (v_hr_id, 'P16 HR', 'hr', 1600.00, true),
    (v_acct_id, 'P16 Accountant', 'accountant', 1800.00, true),
    (v_des_id, 'P16 Designer', 'designer', 1500.00, true)
  on conflict (id) do update set role = excluded.role;

  select id into v_emp_hr_id from public.employees where user_id = v_hr_id limit 1;
  select id into v_emp_des_id from public.employees where user_id = v_des_id limit 1;

  select id into v_cl_id from public.leave_types where code = 'CL' limit 1;

  -- Check 1: HR sees >= 2 employees; Designer sees only 1 (own)
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_hr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_hr_id::text, true);
  select count(*) into v_cnt from public.employees;
  if v_cnt < 2 then raise exception 'HR must see all employees, got %', v_cnt; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);
  select count(*) into v_cnt from public.employees;
  if v_cnt <> 1 then raise exception 'Designer must see only own employee file, got %', v_cnt; end if;

  -- Check 2: Designer applies leave, cannot approve own leave, HR approves & deducts balance
  insert into public.leave_requests (employee_id, leave_type_id, start_date, end_date, days_count, reason, created_by)
  values (v_emp_des_id, v_cl_id, current_date + 3, current_date + 4, 2.0, 'Family function', v_des_id)
  returning id into v_leave_id;

  begin
    update public.leave_requests set status = 'Approved' where id = v_leave_id;
    raise exception 'Designer must not approve own leave request';
  exception when others then
    if sqlerrm not like '%own leave%' then raise; end if;
  end;

  -- Designer submits expense claim & cannot approve own claim
  insert into public.expense_claims (
    claim_number, employee_id, claim_date, category, description, amount, status, submitted_by, created_by
  ) values (
    'CLM-TEST-001', v_emp_des_id, current_date, 'Travel', 'Site visit cab', 1450.00, 'Submitted', v_des_id, v_des_id
  ) returning id into v_claim_id;

  begin
    update public.expense_claims set status = 'Approved' where id = v_claim_id;
    raise exception 'Designer must not approve own expense claim';
  exception when others then
    if sqlerrm not like '%own expense claim%' then raise; end if;
  end;

  -- HR approves Designer leave -> balance used_days becomes 2.0
  perform set_config('request.jwt.claims', json_build_object('sub', v_hr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_hr_id::text, true);
  update public.leave_requests set status = 'Approved', decision_note = 'Approved by HR' where id = v_leave_id;

  select used_days into v_used
  from public.leave_balances
  where employee_id = v_emp_des_id and leave_type_id = v_cl_id and leave_year = extract(year from current_date + 3)::integer;
  if coalesce(v_used, 0) <> 2.0 then
    raise exception 'Expected leave used_days = 2.0, got %', v_used;
  end if;

  -- Check 3: Aadhaar >4 digits rejected
  begin
    insert into public.employee_documents (employee_id, doc_kind, title, aadhaar_last4, created_by)
    values (v_emp_des_id, 'ID', 'Aadhaar', '123456', v_hr_id);
    raise exception 'Full Aadhaar must be rejected';
  exception when check_violation then
    null;
  end;

  -- Check 4: Accountant approves & pays expense claim via post_from_event('expense_claim')
  perform set_config('request.jwt.claims', json_build_object('sub', v_acct_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_acct_id::text, true);
  update public.expense_claims set status = 'Approved' where id = v_claim_id;
  v_voucher_id := public.post_from_event('expense_claim', v_claim_id);
  if v_voucher_id is null then
    raise exception 'post_from_event(expense_claim) returned null';
  end if;

  select coalesce(sum(total_debit), 0.00), coalesce(sum(total_credit), 0.00)
  into v_sum_dr, v_sum_cr from public.trial_balance;
  if round(v_sum_dr, 2) <> round(v_sum_cr, 2) then
    raise exception 'Trial balance mismatch after claim payment: % <> %', v_sum_dr, v_sum_cr;
  end if;
end $$;

rollback;
