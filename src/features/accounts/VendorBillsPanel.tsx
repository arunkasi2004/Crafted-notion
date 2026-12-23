import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileCheck2, Plus, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { useVendors } from '@/features/orders/hooks';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { usePostFromEvent } from './hooks';
import { computeThreeWayMatchVariance, type VendorBillRow } from './schemas';

interface PoBrief {
  id: string;
  po_number: string;
  vendor_id: string;
  project_id: string | null;
  total_cost: number;
}

export function VendorBillsPanel({
  bills,
  currency,
}: {
  bills: VendorBillRow[];
  currency: string;
}) {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { data: vendors = [] } = useVendors();
  const postFromEvent = usePostFromEvent();

  const [vendorId, setVendorId] = useState('');
  const [poId, setPoId] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [orderedQty, setOrderedQty] = useState('1');
  const [receivedQty, setReceivedQty] = useState('1');
  const [billedQty, setBilledQty] = useState('1');
  const [unitRate, setUnitRate] = useState('0');
  const [taxPct, setTaxPct] = useState('18');
  const [saving, setSaving] = useState(false);

  const posQuery = useQuery({
    queryKey: ['accounts', 'pos_brief'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('purchase_orders')
        .select('id, po_number, vendor_id, project_id, total_cost')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as PoBrief[];
    },
    enabled: isSupabaseConfigured,
  });

  const pos = useMemo(() => posQuery.data ?? [], [posQuery.data]);
  const selectedPo = pos.find((p) => p.id === poId) ?? null;

  const handleSelectPo = async (nextPoId: string) => {
    setPoId(nextPoId);
    const po = pos.find((p) => p.id === nextPoId);
    if (!po) return;
    setVendorId(po.vendor_id);

    const [{ data: poLines }, { data: grns }] = await Promise.all([
      supabase
        .from('po_lines')
        .select('description, quantity, unit_cost')
        .eq('po_id', po.id)
        .is('archived_at', null)
        .limit(1),
      supabase
        .from('grn')
        .select('id, grn_lines(accepted_qty)')
        .eq('po_id', po.id)
        .is('archived_at', null),
    ]);

    const firstLine = poLines?.[0] as { description: string; quantity: number; unit_cost: number } | undefined;
    if (firstLine) {
      setDescription(firstLine.description);
      setOrderedQty(String(firstLine.quantity));
      setBilledQty(String(firstLine.quantity));
      setUnitRate(String(firstLine.unit_cost));
    }
    const totalRcvd = (grns ?? []).reduce((sum, g) => {
      const lines = (g as { grn_lines?: Array<{ accepted_qty: number }> }).grn_lines ?? [];
      return sum + lines.reduce((s, l) => s + Number(l.accepted_qty || 0), 0);
    }, 0);
    if (totalRcvd > 0) setReceivedQty(String(totalRcvd));
  };

  const matchCheck = useMemo(
    () =>
      computeThreeWayMatchVariance({
        orderedQty: Number(orderedQty) || 0,
        receivedQty: Number(receivedQty) || 0,
        billedQty: Number(billedQty) || 0,
      }),
    [orderedQty, receivedQty, billedQty]
  );

  const computedSubtotal = useMemo(
    () => Number(((Number(billedQty) || 0) * (Number(unitRate) || 0)).toFixed(2)),
    [billedQty, unitRate]
  );
  const computedTax = useMemo(
    () => Number((computedSubtotal * ((Number(taxPct) || 0) / 100)).toFixed(2)),
    [computedSubtotal, taxPct]
  );
  const computedTotal = useMemo(
    () => Number((computedSubtotal + computedTax).toFixed(2)),
    [computedSubtotal, computedTax]
  );

  const handleSubmitBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendorId || !billNumber.trim() || !description.trim() || computedTotal <= 0) {
      toast.error('Vendor, invoice number, item description, and non-zero amount are required');
      return;
    }
    setSaving(true);
    try {
      const { data: bill, error } = await supabase
        .from('vendor_bills')
        .insert({
          vendor_id: vendorId,
          project_id: selectedPo?.project_id ?? null,
          po_id: poId || null,
          bill_number: billNumber.trim(),
          bill_date: billDate,
          due_date: dueDate || null,
          subtotal: computedSubtotal,
          tax_amount: computedTax,
          total_amount: computedTotal,
          status: 'Submitted',
          submitted_by: user?.id ?? null,
          created_by: user?.id ?? null,
        })
        .select('id')
        .single();
      if (error) throw error;

      const { error: lineErr } = await supabase.from('vendor_bill_lines').insert({
        bill_id: bill.id,
        description: description.trim(),
        ordered_qty: Number(orderedQty) || 0,
        received_qty: Number(receivedQty) || 0,
        billed_qty: Number(billedQty) || 0,
        unit_rate: Number(unitRate) || 0,
        tax_pct: Number(taxPct) || 0,
        created_by: user?.id ?? null,
      });
      if (lineErr) throw lineErr;

      setBillNumber('');
      setDescription('');
      void queryClient.invalidateQueries({ queryKey: ['vendor_bills'] });
      toast.success('Vendor bill submitted for independent approval');
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAndPost = async (bill: VendorBillRow) => {
    try {
      const { error } = await supabase
        .from('vendor_bills')
        .update({ status: 'Approved' })
        .eq('id', bill.id);
      if (error) throw error;

      await supabase.from('bill_approvals').insert({
        bill_id: bill.id,
        approver_id: user?.id ?? null,
        decision: 'Approved',
        created_by: user?.id ?? null,
      });

      await postFromEvent.mutateAsync({ sourceType: 'vendor_bill', sourceId: bill.id });
      void queryClient.invalidateQueries({ queryKey: ['vendor_bills'] });
      void queryClient.invalidateQueries({ queryKey: ['party_ageing'] });
      toast.success(`Approved ${bill.bill_number} and posted to Accounts Payable`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleMarkPaidAndPost = async (bill: VendorBillRow) => {
    try {
      await postFromEvent.mutateAsync({ sourceType: 'vendor_payment', sourceId: bill.id });
      void queryClient.invalidateQueries({ queryKey: ['vendor_bills'] });
      void queryClient.invalidateQueries({ queryKey: ['party_ageing'] });
      void queryClient.invalidateQueries({ queryKey: ['trial_balance'] });
      toast.success(`Recorded vendor payment for ${bill.bill_number} (Dr AP 2010 / Cr Bank 1030)`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>New Vendor Bill (3-Way Match)</CardTitle>
          <CardDescription>
            Compare PO Ordered vs GRN Received vs Vendor Billed quantities. Independent approver required.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmitBill(e)} className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="vb-po">Link PO (optional)</Label>
                <Select id="vb-po" value={poId} onChange={(e) => void handleSelectPo(e.target.value)}>
                  <option value="">Direct expense / No PO</option>
                  {pos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.po_number} ({formatCurrency(po.total_cost, currency)})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-vendor">Vendor *</Label>
                <Select id="vb-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                  <option value="">Select vendor...</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="vb-num">Vendor Invoice # *</Label>
                <Input
                  id="vb-num"
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  placeholder="INV-2026-441"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-date">Bill date</Label>
                <Input id="vb-date" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-due">Due date</Label>
                <Input id="vb-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="vb-desc">Item / Scope description *</Label>
              <Input
                id="vb-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Statuario marble slabs / sanitary fixtures"
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-5">
              <div className="space-y-1">
                <Label htmlFor="vb-ord">PO Qty</Label>
                <Input id="vb-ord" type="number" step="0.01" value={orderedQty} onChange={(e) => setOrderedQty(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-rcvd">GRN Qty</Label>
                <Input id="vb-rcvd" type="number" step="0.01" value={receivedQty} onChange={(e) => setReceivedQty(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-billed">Billed Qty</Label>
                <Input id="vb-billed" type="number" step="0.01" value={billedQty} onChange={(e) => setBilledQty(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-rate">Rate</Label>
                <Input id="vb-rate" type="number" step="0.01" value={unitRate} onChange={(e) => setUnitRate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vb-gst">GST %</Label>
                <Input id="vb-gst" type="number" step="0.5" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
              </div>
            </div>

            {!matchCheck.matched && matchCheck.warning && (
              <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>3-Way Match Variance: {matchCheck.warning}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 p-2.5 text-sm tabular-nums">
              <span>
                Subtotal {formatCurrency(computedSubtotal, currency)} + Tax {formatCurrency(computedTax, currency)}
              </span>
              <strong>Total {formatCurrency(computedTotal, currency)}</strong>
            </div>

            <Button type="submit" disabled={saving} className="w-full">
              <Plus className="mr-1.5 h-4 w-4" /> Submit Bill for Approval
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Vendor Bills Register ({bills.length})</CardTitle>
          <CardDescription>
            Creator cannot approve their own bill ({profile?.role === 'manager' ? 'Manager limit enforced' : 'Owner unlimited'}).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {bills.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vendor bills recorded yet.</p>
          ) : (
            bills.map((b) => {
              const vendorName = vendors.find((v) => v.id === b.vendor_id)?.name ?? 'Vendor';
              const isCreator = Boolean(user?.id && (b.submitted_by === user.id || b.created_by === user.id));
              return (
                <div key={b.id} className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm">{b.bill_number}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{vendorName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm tabular-nums">
                        {formatCurrency(b.total_amount, currency)}
                      </span>
                      <Badge
                        variant={
                          b.status === 'Approved' || b.status === 'Paid'
                            ? 'success'
                            : b.status === 'Submitted'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {b.status}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Bill Date: {b.bill_date} {b.due_date ? `· Due: ${b.due_date}` : ''} ·{' '}
                    {b.voucher_id ? 'Posted to AP' : 'Pending posting'}
                  </p>
                  {b.status === 'Submitted' && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {isCreator ? (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <ShieldCheck className="h-3.5 w-3.5" /> Awaiting another admin&apos;s approval
                        </span>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleApproveAndPost(b)}
                        >
                          <FileCheck2 className="mr-1.5 h-3.5 w-3.5" /> Approve &amp; Post AP
                        </Button>
                      )}
                    </div>
                  )}
                  {b.status === 'Approved' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {b.voucher_id ? 'Posted to AP' : 'Approved'}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={postFromEvent.isPending}
                        onClick={() => void handleMarkPaidAndPost(b)}
                      >
                        Mark Paid &amp; Post Payment
                      </Button>
                    </div>
                  )}
                  {b.status === 'Paid' && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Settled &amp; Payment voucher posted
                    </span>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
