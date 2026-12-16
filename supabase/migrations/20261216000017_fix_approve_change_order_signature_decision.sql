-- Map Change Order decision ('approved' / 'accepted' / 'declined') to signatures_decision_check
-- ('accepted', 'declined', 'changes_requested') while keeping change_orders.status as 'Approved' / 'Declined'.

create or replace function public.approve_change_order(
  p_token text,
  p_signer_name text,
  p_decision text,
  p_comment text default null,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_co public.change_orders%rowtype;
  v_proj public.projects%rowtype;
  v_is_approved boolean;
  v_new_status text;
  v_sig_decision text;
  v_notif_kind text;
begin
  if p_decision not in ('approved', 'accepted', 'declined') then
    raise exception 'Decision must be approved or declined';
  end if;

  v_is_approved := p_decision in ('approved', 'accepted');

  select *
  into v_co
  from public.change_orders
  where secret_token = trim(p_token)
    and archived_at is null
  limit 1;

  if not found then
    raise exception 'Change order not found';
  end if;

  if v_co.token_revoked_at is not null then
    raise exception 'This change order link has been revoked';
  end if;

  if v_co.token_expires_at is not null and v_co.token_expires_at < timezone('utc', now()) then
    raise exception 'This change order link has expired';
  end if;

  if v_co.status <> 'Sent' then
    raise exception 'This change order is no longer open for approval (status: %)', v_co.status;
  end if;

  v_new_status := case when v_is_approved then 'Approved' else 'Declined' end;
  v_sig_decision := case when v_is_approved then 'accepted' else 'declined' end;
  v_notif_kind := case when v_is_approved then 'change_order_approved' else 'change_order_rejected' end;

  insert into public.signatures (entity_type, entity_id, signer_name, decision, ip_address, user_agent)
  values ('change_order', v_co.id, trim(p_signer_name), v_sig_decision, p_ip, p_user_agent);

  perform set_config('app.allow_co_lifecycle', 'on', true);
  update public.change_orders
  set
    status = v_new_status,
    approved_at = case when v_is_approved then timezone('utc', now()) else null end
  where id = v_co.id;
  perform set_config('app.allow_co_lifecycle', 'off', true);

  perform public.sync_project_budget(v_co.project_id);

  select * into v_proj from public.projects where id = v_co.project_id;

  if v_proj.owner_id is not null then
    insert into public.notifications (user_id, kind, title, body, link_path, created_by)
    values (
      v_proj.owner_id,
      v_notif_kind,
      'Change Order ' || v_new_status || ': ' || v_co.co_number,
      trim(p_signer_name) || ' ' || lower(v_new_status) || ' ' || v_co.title
        || coalesce(' — ' || nullif(trim(p_comment), ''), '.'),
      '/projects/' || v_co.project_id,
      v_proj.owner_id
    );
  end if;

  insert into public.activities (entity_type, entity_id, kind, body, actor_id, created_by)
  values (
    'project',
    v_co.project_id,
    'system',
    'Change Order ' || v_co.co_number || ' ' || lower(v_new_status) || ' by ' || trim(p_signer_name),
    v_proj.owner_id,
    v_proj.owner_id
  );

  return jsonb_build_object(
    'status', v_new_status,
    'change_order_id', v_co.id,
    'project_id', v_co.project_id,
    'new_budget', v_proj.budget
  );
end;
$$;

revoke all on function public.approve_change_order(text, text, text, text, text, text) from public;
grant execute on function public.approve_change_order(text, text, text, text, text, text) to service_role;
