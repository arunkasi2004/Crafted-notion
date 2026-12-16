-- Phase 3 Migration 13: SQL estimate_material(), PO total trigger, and board approval RPC

-- Trigger recalculating purchase_orders.total_cost from po_lines in SQL
create or replace function public.recalculate_po_total()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_po_id uuid;
begin
  v_po_id := coalesce(new.po_id, old.po_id);
  update public.purchase_orders
  set total_cost = coalesce((
    select sum(line_total)
    from public.po_lines
    where po_id = v_po_id
      and archived_at is null
  ), 0.00)
  where id = v_po_id;
  return coalesce(new, old);
end;
$$;

create trigger trg_po_lines_recalc_total
  after insert or update or delete on public.po_lines
  for each row
  execute function public.recalculate_po_total();

-- Material estimator SQL function (PRD 6.8 & 8.1):
-- Quantity = ceil(area * (1 + waste/100) / coverage_per_unit)
-- Enforces role visibility: Designer never receives trade cost; Procurement never receives retail price.
create or replace function public.estimate_material(
  p_room_id uuid,
  p_product_id uuid,
  p_area_kind text default 'floor',
  p_waste_override numeric default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := public.current_user_role();
  v_room public.rooms%rowtype;
  v_prod public.products%rowtype;
  v_area numeric(10,2);
  v_waste numeric(6,2);
  v_units integer;
  v_trade_unit numeric(12,2);
  v_retail_unit numeric(12,2);
  v_trade_total numeric(12,2);
  v_retail_total numeric(12,2);
  v_markup numeric(8,2);
begin
  if v_role is null then
    raise exception 'Authentication required';
  end if;

  select * into v_room from public.rooms where id = p_room_id and archived_at is null;
  if not found then
    raise exception 'Room not found';
  end if;

  select * into v_prod from public.products where id = p_product_id and archived_at is null;
  if not found then
    raise exception 'Product not found';
  end if;

  v_area := case when p_area_kind = 'wall' then v_room.wall_sq_ft else v_room.floor_sq_ft end;
  v_waste := coalesce(p_waste_override, v_prod.waste_percent, 10.00);
  v_units := ceil((v_area * (1.0 + (v_waste / 100.0))) / v_prod.coverage_per_unit)::integer;

  if v_role in ('owner', 'procurement') then
    select unit_cost into v_trade_unit
    from public.product_trade_prices
    where product_id = v_prod.id
      and archived_at is null
      and effective_from <= timezone('utc', now())
    order by effective_from desc, created_at desc
    limit 1;

    if v_trade_unit is not null then
      v_trade_total := round(v_units * v_trade_unit, 2);
    end if;
  end if;

  if v_role in ('owner', 'designer') then
    select unit_price into v_retail_unit
    from public.product_retail_prices
    where product_id = v_prod.id
      and archived_at is null
      and effective_from <= timezone('utc', now())
    order by effective_from desc, created_at desc
    limit 1;

    if v_retail_unit is not null then
      v_retail_total := round(v_units * v_retail_unit, 2);
    end if;
  end if;

  if v_role = 'owner' and coalesce(v_trade_unit, 0) > 0 and v_retail_unit is not null then
    v_markup := round(((v_retail_unit - v_trade_unit) / v_trade_unit) * 100.0, 2);
  end if;

  return jsonb_build_object(
    'room_id', v_room.id,
    'room_name', v_room.name,
    'product_id', v_prod.id,
    'product_name', v_prod.name,
    'sku', v_prod.sku,
    'area_kind', p_area_kind,
    'area_sq_ft', v_area,
    'waste_percent', v_waste,
    'coverage_per_unit', v_prod.coverage_per_unit,
    'price_unit', v_prod.price_unit,
    'units_needed', v_units,
    'trade_unit_cost', v_trade_unit,
    'trade_total', v_trade_total,
    'retail_unit_price', v_retail_unit,
    'retail_total', v_retail_total,
    'markup_percent', v_markup
  );
end;
$$;

revoke all on function public.estimate_material(uuid, uuid, text, numeric) from public;
grant execute on function public.estimate_material(uuid, uuid, text, numeric) to authenticated;

-- Client mood board / selection approval via >=32-char secret token
create or replace function public.approve_board(
  p_token text,
  p_signer_name text,
  p_decision text,
  p_comment text,
  p_ip text,
  p_user_agent text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_board public.boards%rowtype;
  v_proj public.projects%rowtype;
begin
  if char_length(coalesce(p_token, '')) < 32 then
    raise exception 'Invalid board approval token';
  end if;

  if p_decision not in ('accepted', 'changes_requested') then
    raise exception 'Decision must be accepted or changes_requested';
  end if;

  select * into v_board
  from public.boards
  where secret_token = p_token
    and archived_at is null;

  if not found then
    raise exception 'Board not found';
  end if;

  if v_board.token_revoked_at is not null then
    raise exception 'This approval link has been revoked';
  end if;

  if v_board.token_expires_at is not null and v_board.token_expires_at < timezone('utc', now()) then
    raise exception 'This approval link has expired';
  end if;

  insert into public.signatures (entity_type, entity_id, signer_name, decision, ip_address, user_agent)
  values ('selection', v_board.id, trim(p_signer_name), p_decision, p_ip, p_user_agent);

  if p_decision = 'accepted' then
    update public.selections
    set
      status = 'Client approved',
      client_comment = coalesce(nullif(trim(p_comment), ''), client_comment)
    where board_id = v_board.id
      and archived_at is null
      and status = 'Proposed';
  else
    update public.selections
    set
      change_rounds = change_rounds + 1,
      client_comment = nullif(trim(p_comment), '')
    where board_id = v_board.id
      and archived_at is null
      and status in ('Proposed', 'Client approved');
  end if;

  select * into v_proj from public.projects where id = v_board.project_id;

  if v_proj.owner_id is not null then
    insert into public.notifications (user_id, kind, title, body, link_path, created_by)
    values (
      v_proj.owner_id,
      'board_' || p_decision,
      'Board ' || replace(p_decision, '_', ' ') || ': ' || v_board.title,
      trim(p_signer_name) || coalesce(': ' || nullif(trim(p_comment), ''), ''),
      '/projects/' || v_board.project_id,
      v_proj.owner_id
    );
  end if;

  insert into public.activities (entity_type, entity_id, kind, body, actor_id, created_by)
  values (
    'project',
    v_board.project_id,
    'system',
    'Mood board "' || v_board.title || '" ' || replace(p_decision, '_', ' ') || ' by ' || trim(p_signer_name),
    v_proj.owner_id,
    v_proj.owner_id
  );

  return jsonb_build_object('ok', true, 'decision', p_decision, 'board_id', v_board.id);
end;
$$;

revoke all on function public.approve_board(text, text, text, text, text, text) from public;
grant execute on function public.approve_board(text, text, text, text, text, text) to service_role;
