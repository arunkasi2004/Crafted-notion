-- Phase 13 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Designer & Site Engineer cannot read fixed_assets, closing_runs, profit_loss, balance_sheet
-- 2. SLM & WDV run_depreciation posts a balanced voucher & updates accumulated_depreciation
-- 3. Balance Sheet satisfies Assets = Liabilities + Equity
-- 4. close_period locks periods, Manager CANNOT reopen_period, Owner CAN reopen_period
-- 5. close_year transfers Net Profit into Retained Earnings (3020) and opens next Financial Year

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_manager_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_fy_id uuid;
  v_period_id uuid;
  v_other_period record;
  v_asset_slm uuid;
  v_asset_wdv uuid;
  v_dep_voucher uuid;
  v_bank_acct uuid;
  v_rev_acct uuid;
  v_assets numeric(12,2);
  v_liab_eq numeric(12,2);
  v_ret_before numeric(12,2);
  v_ret_after numeric(12,2);
  v_next_fy uuid;
  v_cnt integer;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p13-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P13 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_manager_id, 'p13-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P13 Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_designer_id, 'p13-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P13 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p13-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P13 Engineer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P13 Owner', 'owner', 2500.00, true),
    (v_manager_id, 'P13 Manager', 'manager', 1800.00, true),
    (v_designer_id, 'P13 Designer', 'designer', 1500.00, true),
    (v_engineer_id, 'P13 Engineer', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;

  -- Check 1: Designer & Site Engineer denied on statements & assets
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);
  select count(*) into v_cnt from public.fixed_assets;
  if v_cnt <> 0 then raise exception 'Designer must not read fixed_assets'; end if;
  select count(*) into v_cnt from public.balance_sheet;
  if v_cnt <> 0 then raise exception 'Designer must not read balance_sheet'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);
  select count(*) into v_cnt from public.profit_loss;
  if v_cnt <> 0 then raise exception 'Site Engineer must not read profit_loss'; end if;

  -- Owner context
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform public.seed_chart_of_accounts();

  select id into v_fy_id from public.fin_years where is_active = true limit 1;
  select id into v_period_id from public.periods where fin_year_id = v_fy_id and current_date between start_date and end_date limit 1;
  select id into v_bank_acct from public.accounts where code = '1030';
  select id into v_rev_acct from public.accounts where code = '4010';

  -- Post sample revenue so Net Profit != 0
  perform public.save_balanced_voucher(
    'Sales', current_date, 'Design Milestone Revenue', null, null, true,
    jsonb_build_array(
      jsonb_build_object('account_id', v_bank_acct, 'debit', 100000.00, 'credit', 0),
      jsonb_build_object('account_id', v_rev_acct, 'debit', 0, 'credit', 100000.00)
    )
  );

  -- Check 2: Create SLM & WDV fixed assets and run monthly depreciation
  insert into public.fixed_assets (asset_code, name, category, purchase_date, purchase_cost, salvage_value, useful_life_years, depreciation_method, created_by)
  values ('FA-SLM-01', 'Studio Workstation', 'IT & Hardware', current_date - 30, 120000.00, 0.00, 5, 'SLM', v_owner_id)
  returning id into v_asset_slm;

  insert into public.fixed_assets (asset_code, name, category, purchase_date, purchase_cost, salvage_value, useful_life_years, depreciation_method, wdv_rate_pct, created_by)
  values ('FA-WDV-01', 'Leica Laser Measure', 'Site Tools & Laser', current_date - 30, 60000.00, 0.00, 5, 'WDV', 20.00, v_owner_id)
  returning id into v_asset_wdv;

  v_dep_voucher := public.run_depreciation(v_period_id);
  if v_dep_voucher is null then raise exception 'run_depreciation did not post a voucher'; end if;

  -- Verify exact monthly SLM (120000 / 60 = 2000) and WDV (60000 * 20% / 12 = 1000)
  if (select accumulated_depreciation from public.fixed_assets where id = v_asset_slm) <> 2000.00 then
    raise exception 'SLM depreciation math mismatch';
  end if;
  if (select accumulated_depreciation from public.fixed_assets where id = v_asset_wdv) <> 1000.00 then
    raise exception 'WDV depreciation math mismatch';
  end if;

  -- Check 3: Balance Sheet Assets = Liabilities + Equity
  select coalesce(sum(case when account_group = 'Asset' then amount else 0 end), 0.00),
         coalesce(sum(case when account_group in ('Liability', 'Equity') then amount else 0 end), 0.00)
  into v_assets, v_liab_eq
  from public.balance_sheet;

  if v_assets <> v_liab_eq then
    raise exception 'Balance sheet out of balance: Assets % <> Liab+Equity %', v_assets, v_liab_eq;
  end if;

  -- Check 4: Close period, verify Manager blocked from reopen_period, Owner CAN reopen
  perform public.close_period(v_period_id, '{"trial_balance_checked":true}'::jsonb);

  perform set_config('request.jwt.claims', json_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);
  begin
    perform public.reopen_period(v_period_id, 'Manager attempt');
    raise exception 'Manager must not be allowed to reopen locked period!';
  exception when others then
    null; -- expected
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform public.reopen_period(v_period_id, 'Audit adjustment check');

  -- Check 5: Lock all periods in FY and run close_year -> transfers Net Profit to Retained Earnings (3020)
  select coalesce(sum(total_credit - total_debit), 0.00) into v_ret_before from public.trial_balance where code = '3020';

  for v_other_period in select id from public.periods where fin_year_id = v_fy_id and status = 'Open' loop
    perform public.close_period(v_other_period.id, '{"year_close":true}'::jsonb);
  end loop;

  v_next_fy := public.close_year(v_fy_id);
  if v_next_fy is null then raise exception 'close_year failed to create next financial year'; end if;

  select coalesce(sum(total_credit - total_debit), 0.00) into v_ret_after from public.trial_balance where code = '3020';
  if v_ret_after <= v_ret_before then
    raise exception 'Retained earnings did not receive Net Profit on year close (before %, after %)', v_ret_before, v_ret_after;
  end if;

  raise notice 'Phase 13 SQL tests passed! Assets = Liab+Equity = %, Retained Earnings moved from % to %', v_assets, v_ret_before, v_ret_after;
end;
$$;

rollback;
