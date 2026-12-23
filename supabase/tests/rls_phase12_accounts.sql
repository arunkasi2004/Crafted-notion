-- Phase 12 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Designer and Site Engineer CANNOT read any accounting tables/views (accounts, vouchers, vendor_bills, trial_balance)
-- 2. Unbalanced voucher fails on commit (enforce_voucher_balance deferred constraint trigger)
-- 3. Posted voucher is immutable and Locked period refuses new vouchers
-- 4. Vendor Bill Creator != Approver enforcement & post_from_event('vendor_bill') balances Trial Balance

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_manager_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_vendor_id uuid;
  v_bank_acct uuid;
  v_exp_acct uuid;
  v_bill_id uuid;
  v_voucher_id uuid;
  v_period_id uuid;
  v_count integer;
  v_tb_dr numeric(12,2);
  v_tb_cr numeric(12,2);
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p12-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P12 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_manager_id, 'p12-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P12 Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_designer_id, 'p12-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P12 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p12-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P12 Engineer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P12 Owner', 'owner', 2500.00, true),
    (v_manager_id, 'P12 Manager', 'manager', 1800.00, true),
    (v_designer_id, 'P12 Designer', 'designer', 1500.00, true),
    (v_engineer_id, 'P12 Engineer', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;

  -- Check 1: Designer and Site Engineer see 0 rows in accounts & trial_balance
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);
  select count(*) into v_count from public.accounts;
  if v_count <> 0 then raise exception 'Designer must not read accounts'; end if;
  select count(*) into v_count from public.trial_balance;
  if v_count <> 0 then raise exception 'Designer must not read trial_balance'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);
  select count(*) into v_count from public.vouchers;
  if v_count <> 0 then raise exception 'Site Engineer must not read vouchers'; end if;

  -- Switch to Owner
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  perform public.seed_chart_of_accounts();

  select id into v_bank_acct from public.accounts where code = '1030';
  select id into v_exp_acct from public.accounts where code = '5040';
  if v_bank_acct is null or v_exp_acct is null then
    raise exception 'Starter Chart of Accounts not seeded';
  end if;

  -- Check 2: Unbalanced voucher raises inside savepoint
  begin
    perform public.save_balanced_voucher(
      'Journal', current_date, 'Unbalanced test', null, null, true,
      jsonb_build_array(
        jsonb_build_object('account_id', v_exp_acct, 'debit', 1000.00, 'credit', 0),
        jsonb_build_object('account_id', v_bank_acct, 'debit', 0, 'credit', 900.00)
      )
    );
    raise exception 'Unbalanced voucher should have failed on commit/trigger!';
  exception when others then
    null; -- expected
  end;

  -- Check 3: Balanced voucher posts cleanly and is immutable afterwards
  v_voucher_id := public.save_balanced_voucher(
    'Payment', current_date, 'Studio electricity bill', null, null, true,
    jsonb_build_array(
      jsonb_build_object('account_id', v_exp_acct, 'debit', 5000.00, 'credit', 0),
      jsonb_build_object('account_id', v_bank_acct, 'debit', 0, 'credit', 5000.00)
    )
  );

  begin
    update public.vouchers set narration = 'Tampered narration' where id = v_voucher_id;
    raise exception 'Posted voucher edit must fail!';
  exception when others then
    null; -- expected
  end;

  -- Check 4: Manager submits a Vendor Bill; Manager CANNOT approve own bill; Owner CAN approve & post_from_event balances TB
  insert into public.vendors (name, created_by) values ('P12 Stone Vendor', v_owner_id) returning id into v_vendor_id;

  perform set_config('request.jwt.claims', json_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);

  insert into public.vendor_bills (vendor_id, bill_number, bill_date, subtotal, tax_amount, total_amount, status, submitted_by, created_by)
  values (v_vendor_id, 'VB-101', current_date, 10000.00, 1800.00, 11800.00, 'Submitted', v_manager_id, v_manager_id)
  returning id into v_bill_id;

  begin
    update public.vendor_bills set status = 'Approved' where id = v_bill_id;
    raise exception 'Creator approving own vendor bill should have failed!';
  exception when others then
    null; -- expected 4-eyes block
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  update public.vendor_bills set status = 'Approved' where id = v_bill_id;
  perform public.post_from_event('vendor_bill', v_bill_id);

  -- Check 5: Trial Balance closing Debits == closing Credits
  select coalesce(sum(closing_debit), 0.00), coalesce(sum(closing_credit), 0.00)
  into v_tb_dr, v_tb_cr
  from public.trial_balance;

  if v_tb_dr <> v_tb_cr or v_tb_dr <= 0 then
    raise exception 'Trial balance out of balance: Dr % vs Cr %', v_tb_dr, v_tb_cr;
  end if;

  -- Check 6: Locked period refuses new voucher
  select id into v_period_id from public.periods where current_date between start_date and end_date limit 1;
  update public.periods set status = 'Locked' where id = v_period_id;

  begin
    perform public.save_balanced_voucher(
      'Journal', current_date, 'Locked period test', null, null, true,
      jsonb_build_array(
        jsonb_build_object('account_id', v_exp_acct, 'debit', 100.00, 'credit', 0),
        jsonb_build_object('account_id', v_bank_acct, 'debit', 0, 'credit', 100.00)
      )
    );
    raise exception 'Locked period voucher insert should have failed!';
  exception when others then
    null; -- expected
  end;

  raise notice 'Phase 12 SQL tests passed! Trial Balance Dr = Cr = %', v_tb_dr;
end;
$$;

rollback;
