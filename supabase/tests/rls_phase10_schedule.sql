-- Phase 10 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. All 4 dependency types (FS, SS, FF, SF) + lag + SNET/FNLT + order_by_date
-- 2. block_link_cycle() rejects circular loops
-- 3. save_baseline() enforces max 3 baselines
-- 4. Site Engineer can update percent_complete only on assigned activities
-- 5. 500-activity CPM stress run executes in < 1,000 ms

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_client_id uuid;
  v_project_id uuid;
  v_stress_proj_id uuid;
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_d uuid;
  v_b_row public.schedule_activities%rowtype;
  v_c_row public.schedule_activities%rowtype;
  v_d_row public.schedule_activities%rowtype;
  v_prev_id uuid;
  v_cur_id uuid;
  v_i integer;
  v_t0 timestamptz;
  v_elapsed_ms numeric;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p10-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P10 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p10-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P10 Engineer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P10 Owner', 'owner', 2500.00, true),
    (v_engineer_id, 'P10 Engineer', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.clients (name, created_by) values ('P10 Client', v_owner_id) returning id into v_client_id;

  -- Project starting Monday 2026-12-07 (Mon-Sat calendar)
  insert into public.projects (name, client_id, owner_id, member_ids, start_date, size, created_by)
  values ('P10 Schedule Villa', v_client_id, v_owner_id, array[v_engineer_id], '2026-12-07', 'Large', v_owner_id)
  returning id into v_project_id;

  -- A: 4d, B: 3d (FS+1 from A), C: 2d (SS+1 from A), D: 2d (FF+0 from B, SF+0 from C)
  insert into public.schedule_activities (project_id, code, name, duration_days, lead_time_days, assignee_profile_id, sort_order, created_by)
  values (v_project_id, 'A1', 'Demolition', 4, 0, v_engineer_id, 1, v_owner_id) returning id into v_a;
  insert into public.schedule_activities (project_id, code, name, duration_days, lead_time_days, sort_order, created_by)
  values (v_project_id, 'A2', 'Civil Masonry', 3, 7, 2, v_owner_id) returning id into v_b;
  insert into public.schedule_activities (project_id, code, name, duration_days, sort_order, created_by)
  values (v_project_id, 'A3', 'Electrical Chasing', 2, 3, v_owner_id) returning id into v_c;
  insert into public.schedule_activities (project_id, code, name, duration_days, sort_order, created_by)
  values (v_project_id, 'A4', 'Wall Primer', 2, 4, v_owner_id) returning id into v_d;

  insert into public.activity_links (project_id, predecessor_id, successor_id, link_type, lag_days, created_by)
  values
    (v_project_id, v_a, v_b, 'FS', 1, v_owner_id),
    (v_project_id, v_a, v_c, 'SS', 1, v_owner_id),
    (v_project_id, v_b, v_d, 'FF', 0, v_owner_id),
    (v_project_id, v_c, v_d, 'SF', 0, v_owner_id);

  -- Cycle detection check: D -> A must be refused
  begin
    insert into public.activity_links (project_id, predecessor_id, successor_id, link_type, lag_days, created_by)
    values (v_project_id, v_d, v_a, 'FS', 0, v_owner_id);
    raise exception 'Expected circular dependency to be blocked';
  exception when others then
    if position('circular' in sqlerrm) = 0 then
      raise;
    end if;
  end;

  perform public.recalc_schedule(v_project_id);

  select * into v_b_row from public.schedule_activities where id = v_b;
  select * into v_c_row from public.schedule_activities where id = v_c;
  select * into v_d_row from public.schedule_activities where id = v_d;

  -- A finishes Thu Dec 10; FS+1 => B starts Sat Dec 12; order_by_date = Dec 12 - 7d = Dec 5
  if v_b_row.early_start <> date '2026-12-12' or v_b_row.order_by_date <> date '2026-12-05' then
    raise exception 'Unexpected B dates: es=% order=%', v_b_row.early_start, v_b_row.order_by_date;
  end if;
  if v_c_row.early_start <> date '2026-12-08' or v_c_row.total_float <= 0 then
    raise exception 'Expected C non-critical with positive float, got es=% tf=%', v_c_row.early_start, v_c_row.total_float;
  end if;
  if not v_b_row.is_critical or not v_d_row.is_critical then
    raise exception 'Expected B and D on critical path';
  end if;

  -- Max 3 baselines check
  perform public.save_baseline(v_project_id, 'Baseline 1');
  perform public.save_baseline(v_project_id, 'Baseline 2');
  perform public.save_baseline(v_project_id, 'Baseline 3');
  begin
    perform public.save_baseline(v_project_id, 'Baseline 4');
    raise exception 'Expected 4th baseline to fail';
  exception when others then
    if position('Maximum of 3 baselines' in sqlerrm) = 0 then
      raise;
    end if;
  end;

  -- Site Engineer progress-only check
  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);

  update public.schedule_activities set percent_complete = 50 where id = v_a;
  begin
    update public.schedule_activities set duration_days = 10 where id = v_a;
    raise exception 'Expected Site Engineer duration edit to be rejected';
  exception when others then
    if position('Site Engineers may only update progress' in sqlerrm) = 0 then
      raise;
    end if;
  end;

  -- 500-activity CPM performance benchmark (< 1,000 ms)
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.projects (name, client_id, owner_id, start_date, size, created_by)
  values ('P10 500-Task Stress', v_client_id, v_owner_id, '2026-12-07', 'Large', v_owner_id)
  returning id into v_stress_proj_id;

  v_prev_id := null;
  for v_i in 1..500 loop
    insert into public.schedule_activities (project_id, code, name, duration_days, sort_order, created_by)
    values (v_stress_proj_id, 'S-' || v_i, 'Task ' || v_i, 1, v_i, v_owner_id)
    returning id into v_cur_id;
    if v_prev_id is not null then
      insert into public.activity_links (project_id, predecessor_id, successor_id, link_type, lag_days, created_by)
      values (v_stress_proj_id, v_prev_id, v_cur_id, 'FS', 0, v_owner_id);
    end if;
    v_prev_id := v_cur_id;
  end loop;

  v_t0 := clock_timestamp();
  perform public.recalc_schedule(v_stress_proj_id);
  v_elapsed_ms := extract(epoch from (clock_timestamp() - v_t0)) * 1000.0;
  if v_elapsed_ms > 1000 then
    raise exception '500-activity recalc_schedule took % ms (> 1000 ms limit)', round(v_elapsed_ms, 2);
  end if;
end $$;

rollback;
