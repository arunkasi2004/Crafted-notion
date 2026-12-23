-- PRD v2.1 Final Parity Polish:
-- 1) Complete post_from_event() ledger mappings (running_bill w/ retention, grn, stock_issue, vendor_payment) + offset_client_advance()
-- 2) v2.1 in-app notification triggers (snag_assigned) & daily digest bell alerts (rfi_due, vendor_bill_due, collection_promise_due, activity_slipping, order_by_due, daily_report_missing, period_close_reminder)
-- 3) Sales & Referral attribution fields on leads/clients + refreshed sales_forecast view

-- ============================================================================
-- 1. Control Account 1115 (Retention Receivable) & Complete post_from_event()
-- ============================================================================
insert into public.accounts (code, name, account_group, normal_balance, is_system, gst_tag)
values ('1115', 'Retention Receivable', 'Asset', 'Debit', true, null)
on conflict (code) do nothing;

create or replace function public.post_from_event(p_source_type text, p_source_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_voucher_id uuid;
  v_ar uuid; v_ret_rec uuid; v_ap uuid; v_bank uuid; v_cash uuid; v_petty uuid;
  v_rev uuid; v_cost uuid; v_inv_asset uuid; v_accrued uuid;
  v_in_gst uuid; v_cgst uuid; v_sgst uuid; v_igst uuid; v_site_exp uuid;
  v_inv public.invoices%rowtype;
  v_rb public.running_bills%rowtype;
  v_pay public.payments%rowtype;
  v_bill public.vendor_bills%rowtype;
  v_pc public.petty_cash_entries%rowtype;
  v_grn public.grn%rowtype;
  v_sm public.stock_movements%rowtype;
  v_proj public.projects%rowtype;
  v_party_id uuid;
  v_net_rev numeric(12,2);
  v_other_tax numeric(12,2);
  v_grn_value numeric(12,2);
  v_issue_cost numeric(12,2);
  v_net_ar numeric(12,2);
begin
  if auth.uid() is not null and not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can post events to accounting.';
  end if;

  select id into v_existing
  from public.vouchers
  where source_type = p_source_type and source_id = p_source_id and status <> 'Reversed' and archived_at is null
  limit 1;
  if v_existing is not null then
    return v_existing;
  end if;

  select id into v_ar from public.accounts where code = '1110';
  select id into v_ret_rec from public.accounts where code = '1115';
  select id into v_ap from public.accounts where code = '2010';
  select id into v_bank from public.accounts where code = '1030';
  select id into v_cash from public.accounts where code = '1010';
  select id into v_petty from public.accounts where code = '1020';
  select id into v_rev from public.accounts where code = '4010';
  select id into v_cost from public.accounts where code = '5010';
  select id into v_inv_asset from public.accounts where code = '1120';
  select id into v_accrued from public.accounts where code = '2040';
  select id into v_in_gst from public.accounts where code = '1130';
  select id into v_cgst from public.accounts where code = '2110';
  select id into v_sgst from public.accounts where code = '2120';
  select id into v_igst from public.accounts where code = '2130';
  select id into v_site_exp from public.accounts where code = '5030';

  if p_source_type = 'invoice' then
    select * into v_inv from public.invoices where id = p_source_id and archived_at is null;
    if not found or coalesce(v_inv.total_amount, 0) <= 0 then return null; end if;
    select * into v_proj from public.projects where id = v_inv.project_id;
    v_party_id := public.ensure_party_for_client(v_proj.client_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Sales'),
      'Sales',
      coalesce(v_inv.created_at::date, current_date),
      v_inv.project_id,
      v_party_id,
      'Draft',
      'Client Invoice ' || v_inv.invoice_number,
      'invoice',
      v_inv.id,
      auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values (v_voucher_id, v_ar, v_party_id, v_inv.project_id, v_inv.total_amount, 0, 'Invoice receivable', auth.uid());

    v_other_tax := greatest(coalesce(v_inv.tax_amount, 0) - coalesce(v_inv.cgst_amount, 0) - coalesce(v_inv.sgst_amount, 0) - coalesce(v_inv.igst_amount, 0), 0);
    v_net_rev := round(v_inv.total_amount - coalesce(v_inv.cgst_amount, 0) - coalesce(v_inv.sgst_amount, 0) - coalesce(v_inv.igst_amount, 0) - v_other_tax, 2);

    if v_net_rev > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_rev, v_party_id, v_inv.project_id, 0, v_net_rev, 'Project revenue', auth.uid());
    end if;
    if coalesce(v_inv.cgst_amount, 0) > 0 then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_cgst, v_inv.project_id, 0, v_inv.cgst_amount, 'Output CGST', auth.uid());
    end if;
    if coalesce(v_inv.sgst_amount, 0) > 0 then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_sgst, v_inv.project_id, 0, v_inv.sgst_amount, 'Output SGST', auth.uid());
    end if;
    if coalesce(v_inv.igst_amount, 0) + v_other_tax > 0 then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_igst, v_inv.project_id, 0, round(coalesce(v_inv.igst_amount, 0) + v_other_tax, 2), 'Output IGST / Tax', auth.uid());
    end if;
    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'running_bill' then
    select * into v_rb from public.running_bills where id = p_source_id and archived_at is null;
    if not found or coalesce(v_rb.this_bill_amount, 0) <= 0 then return null; end if;
    select * into v_proj from public.projects where id = v_rb.project_id;
    v_party_id := public.ensure_party_for_client(v_proj.client_id);
    v_net_ar := round(greatest(v_rb.this_bill_amount - coalesce(v_rb.retention_amount, 0), 0), 2);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Sales'),
      'Sales',
      coalesce(v_rb.created_at::date, current_date),
      v_rb.project_id,
      v_party_id,
      'Draft',
      'Running Bill ' || v_rb.bill_number || ' (with Retention)',
      'running_bill',
      v_rb.id,
      auth.uid()
    ) returning id into v_voucher_id;

    if v_net_ar > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_ar, v_party_id, v_rb.project_id, v_net_ar, 0, 'Running bill receivable', auth.uid());
    end if;
    if coalesce(v_rb.retention_amount, 0) > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_ret_rec, v_party_id, v_rb.project_id, v_rb.retention_amount, 0, 'Retention receivable', auth.uid());
    end if;
    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values (v_voucher_id, v_rev, v_party_id, v_rb.project_id, 0, v_rb.this_bill_amount, 'Certified BOQ progress revenue', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'payment' then
    select * into v_pay from public.payments where id = p_source_id and archived_at is null;
    if not found then return null; end if;
    select * into v_inv from public.invoices where id = v_pay.invoice_id;
    select * into v_proj from public.projects where id = v_inv.project_id;
    v_party_id := public.ensure_party_for_client(v_proj.client_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Receipt'),
      'Receipt',
      v_pay.paid_at,
      v_inv.project_id,
      v_party_id,
      'Draft',
      'Payment for ' || coalesce(v_inv.invoice_number, 'Invoice') || ' (' || v_pay.method || ')',
      'payment',
      v_pay.id,
      auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, case when v_pay.method = 'Cash' then v_cash else v_bank end, v_party_id, v_inv.project_id, v_pay.amount, 0, 'Client collection', auth.uid()),
      (v_voucher_id, v_ar, v_party_id, v_inv.project_id, 0, v_pay.amount, 'Settlement vs receivable', auth.uid());
    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'vendor_bill' then
    select * into v_bill from public.vendor_bills where id = p_source_id and archived_at is null;
    if not found or v_bill.status not in ('Approved', 'Paid') or v_bill.total_amount <= 0 then return null; end if;
    v_party_id := public.ensure_party_for_vendor(v_bill.vendor_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Purchase'),
      'Purchase',
      v_bill.bill_date,
      v_bill.project_id,
      v_party_id,
      'Draft',
      'Vendor Bill ' || v_bill.bill_number,
      'vendor_bill',
      v_bill.id,
      auth.uid()
    ) returning id into v_voucher_id;

    if v_bill.subtotal > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_cost, v_party_id, v_bill.project_id, v_bill.subtotal, 0, 'Direct materials / vendor cost', auth.uid());
    end if;
    if v_bill.tax_amount > 0 then
      insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
      values (v_voucher_id, v_in_gst, v_party_id, v_bill.project_id, v_bill.tax_amount, 0, 'Input GST credit', auth.uid());
    end if;
    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values (v_voucher_id, v_ap, v_party_id, v_bill.project_id, 0, v_bill.total_amount, 'Vendor payable', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.vendor_bills set voucher_id = v_voucher_id where id = v_bill.id;
    return v_voucher_id;

  elsif p_source_type = 'vendor_payment' then
    select * into v_bill from public.vendor_bills where id = p_source_id and archived_at is null;
    if not found or v_bill.status not in ('Approved', 'Paid') or v_bill.total_amount <= 0 then return null; end if;
    v_party_id := public.ensure_party_for_vendor(v_bill.vendor_id);

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id, party_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Payment'),
      'Payment',
      current_date,
      v_bill.project_id,
      v_party_id,
      'Draft',
      'Vendor Payment — ' || v_bill.bill_number,
      'vendor_payment',
      v_bill.id,
      auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_ap, v_party_id, v_bill.project_id, v_bill.total_amount, 0, 'Settle vendor payable', auth.uid()),
      (v_voucher_id, v_bank, v_party_id, v_bill.project_id, 0, v_bill.total_amount, 'Bank transfer to vendor', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.vendor_bills set paid_amount = v_bill.total_amount, status = 'Paid' where id = v_bill.id;
    return v_voucher_id;

  elsif p_source_type = 'grn' then
    select * into v_grn from public.grn where id = p_source_id and archived_at is null;
    if not found or v_grn.po_id is null then return null; end if;
    select coalesce(sum(round(gl.accepted_qty * coalesce(pol.unit_cost, 0), 2)), 0.00)
    into v_grn_value
    from public.grn_lines gl
    left join public.po_lines pol on pol.po_id = v_grn.po_id and pol.product_id is not distinct from gl.product_id
    where gl.grn_id = v_grn.id and gl.archived_at is null;
    if v_grn_value <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'),
      'Journal',
      v_grn.received_date,
      v_grn.project_id,
      'Draft',
      'GRN Goods Receipt Accrual — ' || v_grn.grn_number,
      'grn',
      v_grn.id,
      auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_inv_asset, v_grn.project_id, v_grn_value, 0, 'Site material inventory received', auth.uid()),
      (v_voucher_id, v_accrued, v_grn.project_id, 0, v_grn_value, 'Accrued unbilled GRN receipt', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'stock_issue' then
    select * into v_sm from public.stock_movements where id = p_source_id and movement_type = 'issue' and archived_at is null;
    if not found then return null; end if;
    select coalesce(avg(nullif(pol.unit_cost, 0)), 0.00)
    into v_issue_cost
    from public.po_lines pol
    where pol.product_id is not distinct from v_sm.product_id and pol.archived_at is null;
    v_issue_cost := round(v_sm.quantity * v_issue_cost, 2);
    if v_issue_cost <= 0 then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number('Journal'),
      'Journal',
      v_sm.created_at::date,
      v_sm.project_id,
      'Draft',
      'Site Stock Issued — ' || v_sm.item_name,
      'stock_issue',
      v_sm.id,
      auth.uid()
    ) returning id into v_voucher_id;

    insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
    values
      (v_voucher_id, v_cost, v_sm.project_id, v_issue_cost, 0, 'Material consumed on site', auth.uid()),
      (v_voucher_id, v_inv_asset, v_sm.project_id, 0, v_issue_cost, 'Reduce site material inventory', auth.uid());

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    return v_voucher_id;

  elsif p_source_type = 'petty_cash' then
    select * into v_pc from public.petty_cash_entries where id = p_source_id and archived_at is null;
    if not found then return null; end if;

    insert into public.vouchers (
      voucher_number, voucher_type, voucher_date, project_id,
      status, narration, source_type, source_id, created_by
    ) values (
      public.next_voucher_number(case when v_pc.entry_type = 'Top-up' then 'Contra' else 'Payment' end),
      case when v_pc.entry_type = 'Top-up' then 'Contra' else 'Payment' end,
      v_pc.entry_date,
      v_pc.project_id,
      'Draft',
      'Petty Cash ' || v_pc.entry_type || ': ' || v_pc.description,
      'petty_cash',
      v_pc.id,
      auth.uid()
    ) returning id into v_voucher_id;

    if v_pc.entry_type = 'Top-up' then
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values
        (v_voucher_id, v_petty, v_pc.project_id, v_pc.amount, 0, 'Petty cash imprest top-up', auth.uid()),
        (v_voucher_id, v_bank, v_pc.project_id, 0, v_pc.amount, 'Bank withdrawal for petty cash', auth.uid());
    else
      insert into public.voucher_lines (voucher_id, account_id, project_id, debit, credit, line_narration, created_by)
      values
        (v_voucher_id, v_site_exp, v_pc.project_id, v_pc.amount, 0, v_pc.description, auth.uid()),
        (v_voucher_id, v_petty, v_pc.project_id, 0, v_pc.amount, 'Paid from site petty cash', auth.uid());
    end if;

    update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
    update public.petty_cash_entries set voucher_id = v_voucher_id where id = v_pc.id;
    return v_voucher_id;
  end if;

  return null;
end;
$$;

create or replace function public.offset_client_advance(p_invoice_id uuid, p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices%rowtype;
  v_proj public.projects%rowtype;
  v_party_id uuid;
  v_adv_acct uuid;
  v_ar_acct uuid;
  v_voucher_id uuid;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can offset client advances.';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    raise exception 'Advance offset amount must be positive.';
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id and archived_at is null;
  if not found then raise exception 'Invoice not found.'; end if;
  select * into v_proj from public.projects where id = v_inv.project_id;
  v_party_id := public.ensure_party_for_client(v_proj.client_id);

  select id into v_adv_acct from public.accounts where code = '2030';
  select id into v_ar_acct from public.accounts where code = '1110';

  insert into public.vouchers (
    voucher_number, voucher_type, voucher_date, project_id, party_id,
    status, narration, created_by
  ) values (
    public.next_voucher_number('Journal'),
    'Journal',
    current_date,
    v_inv.project_id,
    v_party_id,
    'Draft',
    'Offset Client Advance against ' || v_inv.invoice_number,
    auth.uid()
  ) returning id into v_voucher_id;

  insert into public.voucher_lines (voucher_id, account_id, party_id, project_id, debit, credit, line_narration, created_by)
  values
    (v_voucher_id, v_adv_acct, v_party_id, v_inv.project_id, round(p_amount, 2), 0, 'Adjust unearned client advance', auth.uid()),
    (v_voucher_id, v_ar_acct, v_party_id, v_inv.project_id, 0, round(p_amount, 2), 'Apply to client receivable', auth.uid());

  update public.vouchers set status = 'Posted', posted_by = auth.uid(), posted_at = timezone('utc', now()) where id = v_voucher_id;
  return v_voucher_id;
end;
$$;

revoke all on function public.offset_client_advance(uuid, numeric) from public;
grant execute on function public.offset_client_advance(uuid, numeric) to authenticated;

-- ============================================================================
-- 2. Snag Assigned Trigger & Expanded In-App Notifications in Daily Digest
-- ============================================================================
create or replace function public.notify_snag_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assignee_profile_id is not null
     and (tg_op = 'INSERT' or old.assignee_profile_id is distinct from new.assignee_profile_id) then
    perform public.emit_notification(
      new.assignee_profile_id,
      'snag_assigned',
      'Snag #' || new.snag_number || ' assigned: ' || new.title,
      coalesce(new.description, new.category || ' · ' || new.priority),
      '/projects/' || new.project_id,
      'snag_assigned_' || new.id || '_' || new.assignee_profile_id
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_snags_notify_assigned on public.snags;
create trigger trg_snags_notify_assigned
  after insert or update of assignee_profile_id on public.snags
  for each row execute function public.notify_snag_assigned();

create or replace function public.generate_daily_studio_digest()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_local_today date;
  v_overdue_invoices integer := 0;
  v_budget_alerts integer := 0;
  v_digest_queued integer := 0;
  v_auto_closed integer := 0;
  v_proj record;
  v_rec record;
  v_user record;
  v_followups_cnt integer;
  v_deliveries_cnt integer;
  v_overdue_inv_cnt integer;
  v_over_budget_cnt integer;
  v_overdue_snags_cnt integer;
  v_bills_due_cnt integer;
  v_promises_due_cnt integer;
  v_month_end_note text := '';
  v_body text;
begin
  select coalesce(timezone, 'Asia/Kolkata') into v_tz from public.settings where archived_at is null limit 1;
  v_local_today := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;
  v_auto_closed := public.auto_close_forgotten_checkouts();
  v_overdue_invoices := public.mark_overdue_invoices();

  -- 90%+ budget alerts
  for v_proj in
    select p.id as project_id, p.name as project_name, p.owner_id, pf.budget_total, pf.spent_total
    from public.projects p
    join public.project_financials pf on pf.project_id = p.id
    where p.archived_at is null and p.stage <> 'Closed' and p.owner_id is not null
  loop
    if v_proj.budget_total > 0 and (v_proj.spent_total / v_proj.budget_total) * 100.0 >= 90.0 then
      perform public.emit_notification(
        v_proj.owner_id,
        'budget_over_90',
        'Budget alert (90%+): ' || v_proj.project_name,
        'Spent ' || v_proj.spent_total || ' of ' || v_proj.budget_total || '.',
        '/projects/' || v_proj.project_id,
        'budget_over_90_' || v_proj.project_id || '_' || v_local_today::text
      );
      v_budget_alerts := v_budget_alerts + 1;
    end if;
  end loop;

  -- In-app notifications for due RFIs, slipping activities, and procurement order-by dates
  for v_rec in
    select r.id, r.rfi_number, r.subject, r.project_id, coalesce(r.assigned_to, p.owner_id) as target_user
    from public.rfis r
    join public.projects p on p.id = r.project_id
    where r.archived_at is null and r.status = 'Open' and r.due_date is not null and r.due_date <= v_local_today
  loop
    if v_rec.target_user is not null then
      perform public.emit_notification(
        v_rec.target_user, 'rfi_due', 'RFI overdue: ' || v_rec.rfi_number,
        v_rec.subject, '/projects/' || v_rec.project_id, 'rfi_due_' || v_rec.id || '_' || v_local_today::text
      );
    end if;
  end loop;

  for v_rec in
    select sa.id, sa.name, sa.project_id, p.owner_id, sa.early_finish, sa.order_by_date
    from public.schedule_activities sa
    join public.projects p on p.id = sa.project_id
    where sa.archived_at is null and sa.percent_complete < 100 and p.owner_id is not null
  loop
    if v_rec.early_finish < v_local_today then
      perform public.emit_notification(
        v_rec.owner_id, 'activity_slipping', 'Schedule activity slipping: ' || v_rec.name,
        'Planned finish ' || v_rec.early_finish::text || ' passed.',
        '/projects/' || v_rec.project_id, 'slip_' || v_rec.id || '_' || v_local_today::text
      );
    end if;
    if v_rec.order_by_date is not null and v_rec.order_by_date <= v_local_today + 2 then
      perform public.emit_notification(
        v_rec.owner_id, 'order_by_due', 'Order-by date due: ' || v_rec.name,
        'Place PO by ' || v_rec.order_by_date::text || ' to prevent site delay.',
        '/projects/' || v_rec.project_id, 'orderby_' || v_rec.id || '_' || v_local_today::text
      );
    end if;
  end loop;

  -- Vendor bills due <= 3 days, collection promises due, and day-3 month-end reminder for Owners/Managers
  for v_user in
    select pr.id, pr.full_name, pr.role, u.email
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.active = true and pr.archived_at is null
      and pr.role in ('owner', 'manager', 'designer', 'site_engineer')
      and u.email is not null
  loop
    if v_user.role in ('owner', 'manager') then
      for v_rec in
        select vb.id, vb.bill_number, vb.due_date from public.vendor_bills vb
        where vb.archived_at is null and vb.status = 'Approved' and vb.due_date is not null
          and vb.due_date between v_local_today and (v_local_today + 3)
      loop
        perform public.emit_notification(
          v_user.id, 'vendor_bill_due', 'Vendor bill due: ' || v_rec.bill_number,
          'Due date: ' || v_rec.due_date::text, '/accounts',
          'vbdue_' || v_rec.id || '_' || v_user.id || '_' || v_local_today::text
        );
      end loop;

      for v_rec in
        select cp.id, cp.client_id, cp.promised_amount, cp.promised_date from public.collection_promises cp
        where cp.archived_at is null and cp.status = 'Open' and cp.promised_date <= v_local_today
      loop
        perform public.emit_notification(
          v_user.id, 'collection_promise_due', 'Collection promise due (' || v_rec.promised_amount || ')',
          'Promised date: ' || v_rec.promised_date::text, '/clients/' || v_rec.client_id,
          'cpdue_' || v_rec.id || '_' || v_user.id || '_' || v_local_today::text
        );
      end loop;

      if extract(day from v_local_today) = 3 and v_user.role = 'owner' then
        perform public.emit_notification(
          v_user.id, 'period_close_reminder', 'Month-end close checklist due',
          'Review accruals, depreciation, and lock the prior monthly period.', '/accounts',
          'mclose_' || v_user.id || '_' || v_local_today::text
        );
      end if;
    end if;

    v_followups_cnt := 0;
    if v_user.role in ('owner', 'manager', 'designer')
      and public.is_notification_enabled(v_user.id, 'follow_up_due', 'email') then
      select count(*) into v_followups_cnt from public.leads l
      where l.archived_at is null and l.stage not in ('Won', 'Lost')
        and (v_user.role in ('owner', 'manager') or l.owner_id = v_user.id)
        and l.next_follow_up is not null
        and (timezone(coalesce(v_tz, 'Asia/Kolkata'), l.next_follow_up))::date <= v_local_today;
    end if;

    v_deliveries_cnt := 0;
    if public.is_notification_enabled(v_user.id, 'delivery_alert', 'email') then
      select count(*) into v_deliveries_cnt from public.deliveries d
      where d.archived_at is null and d.actual_date is null
        and d.expected_date between v_local_today and (v_local_today + 2);
    end if;

    select count(*) into v_overdue_snags_cnt from public.snags s
    where s.archived_at is null and s.status = 'Open' and s.created_at < timezone('utc', now()) - interval '7 days';

    v_overdue_inv_cnt := 0; v_bills_due_cnt := 0; v_promises_due_cnt := 0; v_over_budget_cnt := 0;
    if v_user.role in ('owner', 'manager') then
      if public.is_notification_enabled(v_user.id, 'invoice_overdue', 'email') then
        select count(*) into v_overdue_inv_cnt from public.invoices where archived_at is null and status = 'Overdue';
      end if;
      select count(*) into v_bills_due_cnt from public.vendor_bills
      where archived_at is null and status = 'Approved' and due_date between v_local_today and (v_local_today + 3);
      select count(*) into v_promises_due_cnt from public.collection_promises
      where archived_at is null and status = 'Open' and promised_date <= v_local_today;
      if public.is_notification_enabled(v_user.id, 'budget_over_90', 'email') then
        select count(*) into v_over_budget_cnt from public.notifications n
        where n.user_id = v_user.id and n.kind = 'budget_over_90'
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today;
      end if;
    end if;

    if extract(day from v_local_today) = 3 then
      v_month_end_note := E'- Reminder: Day 3 month-end close & period lock checklist due.\n';
    end if;

    if (v_followups_cnt + v_deliveries_cnt + v_overdue_inv_cnt + v_over_budget_cnt + v_overdue_snags_cnt + v_bills_due_cnt + v_promises_due_cnt) > 0
      and not exists (
        select 1 from public.email_queue eq
        where eq.recipient_email = v_user.email
          and eq.subject like 'Crafted Notion Daily Digest%'
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), eq.created_at))::date = v_local_today
      ) then
      v_body := 'Hello ' || coalesce(v_user.full_name, 'Team') || E',\n\n'
        || 'Your daily studio summary (' || v_local_today::text || E'):\n'
        || '- Follow-ups due or overdue: ' || v_followups_cnt || E'\n'
        || '- Deliveries due within 2 days: ' || v_deliveries_cnt || E'\n'
        || '- Overdue snags (>7d): ' || v_overdue_snags_cnt || E'\n'
        || '- Overdue client invoices: ' || v_overdue_inv_cnt || E'\n'
        || '- Vendor bills due within 3 days: ' || v_bills_due_cnt || E'\n'
        || '- Collection promises due: ' || v_promises_due_cnt || E'\n'
        || '- Projects at 90%+ budget: ' || v_over_budget_cnt || E'\n'
        || v_month_end_note;

      insert into public.email_queue (recipient_email, recipient_user_id, subject, body_html, body_text, status)
      values (
        v_user.email, v_user.id, 'Crafted Notion Daily Digest — ' || v_local_today::text,
        '<pre style="font-family:sans-serif;font-size:15px;">' || v_body || '</pre>', v_body, 'pending'
      );
      v_digest_queued := v_digest_queued + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'auto_closed_attendance', v_auto_closed,
    'overdue_invoices', v_overdue_invoices,
    'budget_alerts', v_budget_alerts,
    'digest_queued', v_digest_queued
  );
end;
$$;

-- ============================================================================
-- 3. Referrer, Expected Close Date & Repeat Client Fields (Section 20)
-- ============================================================================
alter table public.leads
  add column if not exists referrer_name text,
  add column if not exists expected_close_date date;

alter table public.clients
  add column if not exists is_repeat_client boolean not null default false;

drop view if exists public.sales_forecast;
create or replace view public.sales_forecast
with (security_invoker = true) as
select
  l.id as lead_id,
  l.name as lead_name,
  l.stage,
  l.owner_id,
  pr.full_name as owner_name,
  coalesce(l.rough_budget, 0.00)::numeric(12,2) as pipeline_value,
  coalesce(sp.probability_pct, 10) as probability_pct,
  round(coalesce(l.rough_budget, 0.00) * (coalesce(sp.probability_pct, 10) / 100.0), 2)::numeric(12,2) as weighted_value,
  l.next_follow_up,
  l.expected_close_date,
  l.referrer_name
from public.leads l
left join public.stage_probabilities sp on sp.stage = l.stage
left join public.profiles pr on pr.id = l.owner_id
where l.archived_at is null
  and l.stage <> 'Lost';

grant select on public.sales_forecast to authenticated;
