-- Phase 11 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Daily reports lock once Approved
-- 2. Site Engineer can log & fix Snags, but CANNOT verify Snags; Designer CAN verify
-- 3. Failed inspection check auto-creates a Snag; Action Item creates a Task; Approved Submittal updates Selection; RFI -> Change Order
-- 4. GRN -> stock_movements -> project_site_stock quantity balance math

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_client_id uuid;
  v_project_id uuid;
  v_board_id uuid;
  v_sel_id uuid;
  v_report_id uuid;
  v_snag_id uuid;
  v_insp_id uuid;
  v_res_snag_id uuid;
  v_rfi_id uuid;
  v_co_id uuid;
  v_sub_id uuid;
  v_mtg_id uuid;
  v_task_id uuid;
  v_grn_id uuid;
  v_on_hand numeric(12,3);
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p11-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P11 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_designer_id, 'p11-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P11 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p11-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P11 Engineer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P11 Owner', 'owner', 2500.00, true),
    (v_designer_id, 'P11 Designer', 'designer', 1500.00, true),
    (v_engineer_id, 'P11 Engineer', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.clients (name, created_by) values ('P11 Client', v_owner_id) returning id into v_client_id;
  insert into public.projects (name, client_id, owner_id, member_ids, size, created_by)
  values ('P11 Site Ops Residence', v_client_id, v_designer_id, array[v_designer_id, v_engineer_id], 'Medium', v_owner_id)
  returning id into v_project_id;

  insert into public.boards (project_id, title, created_by) values (v_project_id, 'Living Board', v_owner_id) returning id into v_board_id;
  insert into public.selections (board_id, project_id, quantity, status, created_by)
  values (v_board_id, v_project_id, 5.00, 'Proposed', v_owner_id) returning id into v_sel_id;

  -- Site Engineer creates Daily Report, Snag (Open -> Fixed), Failed Inspection, GRN + Stock Issue
  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);

  insert into public.daily_reports (project_id, report_date, status, work_summary, attendance_hours, created_by)
  values (v_project_id, current_date, 'Submitted', 'Completed false ceiling framing', 16.00, v_engineer_id)
  returning id into v_report_id;

  insert into public.snags (project_id, title, category, priority, status, created_by)
  values (v_project_id, 'Gap in cornice joint', 'Carpentry', 'High', 'Open', v_engineer_id)
  returning id into v_snag_id;

  update public.snags set status = 'Fixed' where id = v_snag_id;

  -- Site Engineer MUST NOT verify snag
  begin
    update public.snags set status = 'Verified' where id = v_snag_id;
    raise exception 'Expected Site Engineer snag verification to fail';
  exception when others then
    if position('cannot verify' in sqlerrm) = 0 then
      raise;
    end if;
  end;

  -- Failed inspection auto-creates a snag
  insert into public.inspections (project_id, title, created_by)
  values (v_project_id, 'Tiling Level Check', v_engineer_id)
  returning id into v_insp_id;

  insert into public.inspection_results (inspection_id, project_id, check_label, result, notes, created_by)
  values (v_insp_id, v_project_id, 'Bathroom floor slope 1:100', 'Fail', 'Water pooling near door', v_engineer_id)
  returning snag_id into v_res_snag_id;

  if v_res_snag_id is null then
    raise exception 'Expected failed inspection check to auto-create a snag';
  end if;

  -- GRN + Issue -> project_site_stock balance (50 received - 2 damaged = 48 in; 12 issued -> 36 on_hand)
  insert into public.grn (project_id, grn_number, supplier_name, created_by)
  values (v_project_id, 'GRN-P11-01', 'StoneAge', v_engineer_id)
  returning id into v_grn_id;

  insert into public.grn_lines (grn_id, project_id, item_name, unit, received_qty, damaged_qty, created_by)
  values (v_grn_id, v_project_id, 'Statuario Tile', 'boxes', 50, 2, v_engineer_id);

  insert into public.stock_movements (project_id, item_name, unit, movement_type, quantity, issued_to, created_by)
  values (v_project_id, 'Statuario Tile', 'boxes', 'issue', 12, 'Master Bath', v_engineer_id);

  select on_hand_qty into v_on_hand
  from public.project_site_stock
  where project_id = v_project_id and item_key = 'statuario tile';
  if v_on_hand <> 36 then
    raise exception 'Expected on_hand_qty 36, got %', v_on_hand;
  end if;

  -- RFI created by Site Engineer
  insert into public.rfis (project_id, rfi_number, subject, question, cost_impact, created_by)
  values (v_project_id, 'RFI-01', 'Beam Depth Conflict', 'Clear height drops by 4 in — relocate AC duct?', true, v_engineer_id)
  returning id into v_rfi_id;

  -- Designer verifies snag, converts RFI -> Change Order, approves Submittal, logs Action Item -> Task
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);

  update public.snags set status = 'Verified' where id = v_snag_id;

  v_co_id := public.rfi_to_change_order(v_rfi_id);
  if v_co_id is null then
    raise exception 'Expected rfi_to_change_order to create Change Order';
  end if;

  insert into public.submittals (project_id, selection_id, submittal_number, title, status, created_by)
  values (v_project_id, v_sel_id, 'SUB-01', 'Walnut Veneer Sample', 'Approved', v_designer_id)
  returning id into v_sub_id;

  if (select status from public.selections where id = v_sel_id) <> 'Client approved' then
    raise exception 'Expected Approved submittal to update linked selection to Client approved';
  end if;

  insert into public.meeting_minutes (project_id, title, created_by)
  values (v_project_id, 'Weekly Site Walk', v_designer_id) returning id into v_mtg_id;

  insert into public.action_items (meeting_id, project_id, description, created_by)
  values (v_mtg_id, v_project_id, 'Confirm concealed trapdoor size', v_designer_id)
  returning task_id into v_task_id;

  if v_task_id is null then
    raise exception 'Expected meeting action item to auto-create task';
  end if;

  -- Owner approves Daily Report -> subsequent edit MUST fail
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  update public.daily_reports set status = 'Approved' where id = v_report_id;
  begin
    update public.daily_reports set work_summary = 'Tampered summary' where id = v_report_id;
    raise exception 'Expected Approved daily report to be immutable';
  exception when others then
    if position('locked' in sqlerrm) = 0 then
      raise;
    end if;
  end;
end $$;

rollback;
