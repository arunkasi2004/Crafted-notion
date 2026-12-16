-- Phase 0 Transactional SQL RLS Verification Suite
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_foundation.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_procurement_id uuid := gen_random_uuid();
  v_contractor_id uuid := gen_random_uuid();
  v_count integer;
  v_role text;
  v_company text;
  v_audit_count integer;
  v_blocked boolean;
begin
  -- Clear existing test rows if running on scratch DB; preserve rollback safety
  -- Simulate 4 auth.users inserts (first becomes owner if profiles empty, then set explicit roles as superuser for test)
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'owner-test@craftednotion.local', '{"full_name":"Test Owner"}'::jsonb),
    (v_designer_id, 'designer-test@craftednotion.local', '{"full_name":"Test Designer"}'::jsonb),
    (v_procurement_id, 'procurement-test@craftednotion.local', '{"full_name":"Test Procurement"}'::jsonb),
    (v_contractor_id, 'contractor-test@craftednotion.local', '{"full_name":"Test Contractor"}'::jsonb);

  -- Force deterministic roles for test matrix
  update public.profiles set role = 'owner' where id = v_owner_id;
  update public.profiles set role = 'designer' where id = v_designer_id;
  update public.profiles set role = 'procurement' where id = v_procurement_id;
  update public.profiles set role = 'contractor' where id = v_contractor_id;

  -- Ensure settings row exists
  insert into public.settings (singleton, company_name)
  values (true, 'Crafted Notion')
  on conflict (singleton) do nothing;

  -- 1. ANON MUST BE REFUSED ON ALL TABLES
  set local role anon;
  perform set_config('request.jwt.claims', '{}', true);

  v_blocked := false;
  begin
    select count(*) into v_count from public.profiles;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked and coalesce(v_count, 0) > 0 then
    raise exception 'FAIL: anon was able to read profiles';
  end if;

  v_blocked := false;
  begin
    select count(*) into v_count from public.settings;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked and coalesce(v_count, 0) > 0 then
    raise exception 'FAIL: anon was able to read settings';
  end if;

  v_blocked := false;
  begin
    select count(*) into v_count from public.audit_log;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked and coalesce(v_count, 0) > 0 then
    raise exception 'FAIL: anon was able to read audit_log';
  end if;

  -- 2. DESIGNER ROLE CHECKS
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  -- Can read settings
  select company_name into v_company from public.settings limit 1;
  if v_company is null then
    raise exception 'FAIL: authenticated designer could not read settings';
  end if;

  -- Cannot read audit_log
  select count(*) into v_audit_count from public.audit_log;
  if v_audit_count <> 0 then
    raise exception 'FAIL: designer read % audit_log rows (expected 0)', v_audit_count;
  end if;

  -- Cannot update settings
  update public.settings set company_name = 'Hacked Studio';
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'FAIL: designer updated settings';
  end if;

  -- Cannot self-escalate role
  v_blocked := false;
  begin
    update public.profiles set role = 'owner' where id = v_designer_id;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: designer was allowed to escalate role';
  end if;

  -- 3. PROCUREMENT & CONTRACTOR CANNOT READ AUDIT LOG OR UPDATE SETTINGS
  perform set_config('request.jwt.claims', json_build_object('sub', v_procurement_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_audit_count from public.audit_log;
  if v_audit_count <> 0 then
    raise exception 'FAIL: procurement read audit_log';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_contractor_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_audit_count from public.audit_log;
  if v_audit_count <> 0 then
    raise exception 'FAIL: contractor read audit_log';
  end if;

  -- 4. OWNER CHECKS: CAN UPDATE SETTINGS, READ AUDIT LOG, CANNOT DELETE AUDIT LOG
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  update public.settings set company_name = 'Crafted Notion Updated';
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'FAIL: owner could not update settings';
  end if;

  select count(*) into v_audit_count
  from public.audit_log
  where table_name = 'settings' and field_name = 'company_name' and new_value = 'Crafted Notion Updated';
  if v_audit_count <> 1 then
    raise exception 'FAIL: expected 1 audit_log entry for settings.company_name change, got %', v_audit_count;
  end if;

  v_blocked := false;
  begin
    delete from public.audit_log;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: owner was allowed to delete from audit_log';
  end if;

  raise notice 'ALL PHASE 0 RLS & AUDIT ASSERTIONS PASSED';
end;
$$;

rollback;
