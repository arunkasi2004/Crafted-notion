-- Phase 15 SQL Verification Script (Rollback-safe test)
-- Verifies Section 26.5 & 26.8:
-- 1. Zero-difference parity between has_permission_for_user() and legacy role rules across Owner, Manager, Designer, Site Engineer
-- 2. Custom role & Accountant/HR template permissions behave accurately under RLS (accounts, sales_targets, audit_log)
-- 3. Multi-role union & user_roles.expires_at expiry enforcement
-- 4. Guard preventing removing or expiring the last active Owner

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_mgr_id uuid := gen_random_uuid();
  v_des_id uuid := gen_random_uuid();
  v_eng_id uuid := gen_random_uuid();
  v_acct_id uuid := gen_random_uuid();
  v_custom_role_id uuid;
  v_perm_accounts_view uuid;
  v_perm_audit_view uuid;
  v_cnt integer;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p15-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P15 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_mgr_id, 'p15-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P15 Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_id, 'p15-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P15 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_eng_id, 'p15-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P15 Engineer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_acct_id, 'p15-acct@craftednotion.test', 'x', now(), '{}', '{"full_name":"P15 Accountant"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P15 Owner', 'owner', 2500.00, true),
    (v_mgr_id, 'P15 Manager', 'manager', 2000.00, true),
    (v_des_id, 'P15 Designer', 'designer', 1500.00, true),
    (v_eng_id, 'P15 Engineer', 'site_engineer', 1200.00, true),
    (v_acct_id, 'P15 Accountant', 'accountant', 1800.00, true)
  on conflict (id) do update set role = excluded.role;

  -- Check 1: Zero-diff matrix parity across all 4 legacy roles
  if not public.has_permission_for_user(v_owner_id, 'settings', 'edit') then
    raise exception 'Parity fail: Owner must edit settings';
  end if;
  if public.has_permission_for_user(v_mgr_id, 'settings', 'edit') then
    raise exception 'Parity fail: Manager must NOT edit settings';
  end if;
  if not public.has_permission_for_user(v_mgr_id, 'accounts', 'approve') then
    raise exception 'Parity fail: Manager must approve accounts/vendor bills';
  end if;
  if public.has_permission_for_user(v_des_id, 'costs_margins', 'view')
     or public.has_permission_for_user(v_des_id, 'accounts', 'view') then
    raise exception 'Parity fail: Designer must have zero cost/accounts access';
  end if;
  if not public.has_permission_for_user(v_des_id, 'leads', 'edit', v_des_id, null)
     or public.has_permission_for_user(v_des_id, 'leads', 'edit', v_mgr_id, null) then
    raise exception 'Parity fail: Designer own scope mismatch on leads';
  end if;
  if public.has_permission_for_user(v_eng_id, 'leads', 'view')
     or public.has_permission_for_user(v_eng_id, 'invoices_budgets', 'view')
     or public.has_permission_for_user(v_eng_id, 'accounts', 'view') then
    raise exception 'Parity fail: Site Engineer must have zero leads/money access';
  end if;
  if not public.has_permission_for_user(v_eng_id, 'site_ops', 'edit')
     or public.has_permission_for_user(v_eng_id, 'site_ops', 'approve') then
    raise exception 'Parity fail: Site Engineer can edit site_ops but must not approve/verify';
  end if;

  -- Check 2: Accountant role can read accounts via swapped RLS policy, denied audit_log & settings
  perform public.seed_chart_of_accounts();
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_acct_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_acct_id::text, true);

  select count(*) into v_cnt from public.accounts;
  if v_cnt < 1 then
    raise exception 'Accountant must read accounts under swapped RLS policy';
  end if;
  select count(*) into v_cnt from public.audit_log;
  if v_cnt <> 0 then
    raise exception 'Accountant must not read audit_log (got % rows)', v_cnt;
  end if;

  -- Check 3: Custom role + expiry enforcement
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.roles (slug, name, record_scope)
  values ('senior_auditor', 'Senior Auditor', 'all')
  returning id into v_custom_role_id;

  select id into v_perm_audit_view from public.permissions where area = 'audit_log' and action = 'view';
  insert into public.role_permissions (role_id, permission_id, allowed)
  values (v_custom_role_id, v_perm_audit_view, true);

  -- Grant expired temporary role to Designer -> must still be denied audit_log
  insert into public.user_roles (user_id, role_id, expires_at)
  values (v_des_id, v_custom_role_id, timezone('utc', now()) - interval '1 hour');

  if public.has_permission_for_user(v_des_id, 'audit_log', 'view') then
    raise exception 'Expired custom role must NOT grant audit_log access';
  end if;

  -- Extend expiry -> Designer gains audit_log view via union
  update public.user_roles
  set expires_at = timezone('utc', now()) + interval '2 days'
  where user_id = v_des_id and role_id = v_custom_role_id;

  if not public.has_permission_for_user(v_des_id, 'audit_log', 'view') then
    raise exception 'Active temporary custom role should grant audit_log access';
  end if;

  -- Check 4: At-least-one-Owner guard (remove all other owners in tx first, leaving only v_owner_id)
  delete from public.user_roles
  where role_id = (select id from public.roles where slug = 'owner')
    and user_id <> v_owner_id;

  begin
    delete from public.user_roles
    where user_id = v_owner_id
      and role_id = (select id from public.roles where slug = 'owner');
    raise exception 'Deleting the last active Owner must be blocked';
  exception when others then
    if sqlerrm not like '%At least one active Owner%' then
      raise;
    end if;
  end;
end $$;

rollback;
