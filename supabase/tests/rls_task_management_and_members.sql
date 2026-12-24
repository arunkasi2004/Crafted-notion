-- SQL RLS & Lifecycle Tests for Migration 36:
-- Employee Task Management (assign -> progress -> complete -> notify) & Project Member Management.
-- Safe non-destructive verification inside a rolled-back transaction block.

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_des_a_id uuid := gen_random_uuid();
  v_des_b_id uuid := gen_random_uuid();
  v_eng_id uuid := gen_random_uuid();
  v_acc_id uuid := gen_random_uuid();
  v_client_id uuid := gen_random_uuid();
  v_proj_id uuid := gen_random_uuid();
  v_task_proj_id uuid;
  v_task_gen_id uuid;
  v_notif_cnt integer;
  v_res jsonb;
  v_blocked boolean := false;
begin
  -- Seed test auth users & profiles across roles
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role) values
    (v_owner_id, 'owner-m36@crafted.test', 'x', now(), '{}', '{"full_name":"Owner M36"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_a_id, 'des-a-m36@crafted.test', 'x', now(), '{}', '{"full_name":"Designer Lead"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_b_id, 'des-b-m36@crafted.test', 'x', now(), '{}', '{"full_name":"Designer Member"}', now(), now(), 'authenticated', 'authenticated'),
    (v_eng_id, 'eng-m36@crafted.test', 'x', now(), '{}', '{"full_name":"Site Engineer M36"}', now(), now(), 'authenticated', 'authenticated'),
    (v_acc_id, 'acc-m36@crafted.test', 'x', now(), '{}', '{"full_name":"Accountant M36"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, active) values
    (v_owner_id, 'Owner M36', 'owner', true),
    (v_des_a_id, 'Designer Lead', 'designer', true),
    (v_des_b_id, 'Designer Member', 'designer', true),
    (v_eng_id, 'Site Engineer M36', 'site_engineer', true),
    (v_acc_id, 'Accountant M36', 'accountant', true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    role = excluded.role,
    active = excluded.active;

  insert into public.clients (id, name, created_by)
  values (v_client_id, 'Task Test Client', v_owner_id);

  insert into public.projects (
    id, name, client_id, project_type, stage, owner_id, member_ids, budget, created_by
  ) values (
    v_proj_id, 'Member & Task Residence', v_client_id, 'Full Home', 'Design', v_des_a_id, '{}', 1000000.00, v_owner_id
  );

  -- 1. Project Lead (Designer A) can add Designer B and Site Engineer as project members
  perform set_config('request.jwt.claim.sub', v_des_a_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  v_res := public.manage_project_members(v_proj_id, array[v_des_b_id, v_eng_id, v_des_a_id], null);
  if (select count(*) from jsonb_array_elements_text(v_res->'member_ids')) <> 2 then
    raise exception 'Expected 2 deduplicated members (lead excluded from member_ids), got %', v_res;
  end if;

  -- Check notification emitted for added member Designer B
  reset role;
  select count(*) into v_notif_cnt
  from public.notifications
  where user_id = v_des_b_id and kind = 'project_member_added';
  if v_notif_cnt < 1 then
    raise exception 'Expected project_member_added notification for Designer B';
  end if;

  -- 2. Site Engineer CANNOT call manage_project_members
  perform set_config('request.jwt.claim.sub', v_eng_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  v_blocked := false;
  begin
    perform public.manage_project_members(v_proj_id, array[v_acc_id], null);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Site Engineer must not be allowed to manage project members';
  end if;

  -- 3. Project Lead removes Designer B from members
  reset role;
  perform set_config('request.jwt.claim.sub', v_des_a_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  v_res := public.manage_project_members(v_proj_id, array[v_eng_id], null);
  if (select count(*) from jsonb_array_elements_text(v_res->'member_ids')) <> 1 then
    raise exception 'Expected Designer B removed cleanly, got %', v_res;
  end if;

  -- 4. Owner assigns a project task to Accountant and a general (no-project) task to Designer B
  reset role;
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  insert into public.tasks (project_id, title, priority, assignee_profile_id, created_by)
  values (v_proj_id, 'Verify project GST invoice split', 'High', v_acc_id, v_owner_id)
  returning id into v_task_proj_id;

  insert into public.tasks (project_id, title, priority, assignee_profile_id, created_by)
  values (null, 'Update studio vendor sample library', 'Urgent', v_des_b_id, v_owner_id)
  returning id into v_task_gen_id;

  -- Verify Accountant sees assigned project task and can start + complete it with notes
  reset role;
  perform set_config('request.jwt.claim.sub', v_acc_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  if not exists (select 1 from public.tasks where id = v_task_proj_id) then
    raise exception 'Accountant must see task assigned to them';
  end if;

  update public.tasks
  set status = 'Doing'
  where id = v_task_proj_id;

  update public.tasks
  set status = 'Done', completion_notes = 'Verified 18% GST schedule cleanly'
  where id = v_task_proj_id;

  -- Accountant must NOT be allowed to reassign task or change title
  v_blocked := false;
  begin
    update public.tasks set title = 'Hijacked title' where id = v_task_proj_id;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Assigned non-manager employee must not change task title/assignment';
  end if;

  -- Verify Designer B sees general task and CANNOT see Accountant task
  reset role;
  perform set_config('request.jwt.claim.sub', v_des_b_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  if not exists (select 1 from public.tasks where id = v_task_gen_id) then
    raise exception 'Designer B must see general studio task assigned to them';
  end if;
  if exists (select 1 from public.tasks where id = v_task_proj_id) then
    raise exception 'Removed Designer B must not see unassigned project tasks';
  end if;

  -- Designer B logs time on general task (labour_cost must remain 0.00)
  insert into public.time_entries (task_id, project_id, user_id, started_at, stopped_at)
  values (
    v_task_gen_id,
    null,
    v_des_b_id,
    timezone('utc', now()) - interval '15 minutes',
    timezone('utc', now())
  );

  -- Verify notifications emitted for task assignment & completion
  reset role;
  select count(*) into v_notif_cnt
  from public.notifications
  where user_id = v_acc_id and kind = 'task_assigned';
  if v_notif_cnt < 1 then
    raise exception 'Expected task_assigned notification for Accountant';
  end if;

  select count(*) into v_notif_cnt
  from public.notifications
  where user_id = v_owner_id and kind = 'task_completed';
  if v_notif_cnt < 1 then
    raise exception 'Expected task_completed notification for Owner';
  end if;

  if exists (
    select 1 from public.time_entries
    where task_id = v_task_gen_id and labour_cost <> 0.00
  ) then
    raise exception 'General non-project task time entry must keep labour_cost at 0.00';
  end if;
end $$;

rollback;
