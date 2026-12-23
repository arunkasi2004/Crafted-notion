-- Fix enforce_voucher_balance(): avoid single-expression CASE referencing NEW.voucher_id when firing on public.vouchers
create or replace function public.enforce_voucher_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_voucher_id uuid;
  v_voucher public.vouchers%rowtype;
  v_line_count integer;
  v_debit numeric(12,2);
  v_credit numeric(12,2);
begin
  if tg_table_name = 'vouchers' then
    if tg_op = 'DELETE' then
      v_voucher_id := old.id;
    else
      v_voucher_id := new.id;
    end if;
  else
    if tg_op = 'DELETE' then
      v_voucher_id := old.voucher_id;
    else
      v_voucher_id := new.voucher_id;
    end if;
  end if;

  if v_voucher_id is null then
    return null;
  end if;

  select * into v_voucher from public.vouchers where id = v_voucher_id and archived_at is null;
  if not found then
    return null;
  end if;

  select count(*), coalesce(sum(debit), 0.00), coalesce(sum(credit), 0.00)
  into v_line_count, v_debit, v_credit
  from public.voucher_lines
  where voucher_id = v_voucher_id and archived_at is null;

  if v_voucher.status = 'Posted' and v_line_count < 2 then
    raise exception 'Posted voucher % must have at least 2 lines.', v_voucher.voucher_number;
  end if;

  if v_line_count > 0 and round(v_debit, 2) <> round(v_credit, 2) then
    raise exception 'Voucher % is unbalanced: debits (%) <> credits (%).',
      v_voucher.voucher_number, v_debit, v_credit;
  end if;

  return null;
end;
$$;
