import { useMemo, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, IndianRupee, Plus, Send, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import type { ClientRow } from '@/features/clients/schemas';
import type { ProposalSummaryRow } from '@/features/projects/schemas';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { computeInvoiceTaxBreakdown } from '@/lib/finance';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import {
  useArchivePayment,
  useCreateInvoice,
  useCreateMilestoneInvoice,
  useProjectInvoicesDetailed,
  useRecordPayment,
  useUpdateInvoiceStatus,
} from './hooks';
import {
  PAYMENT_METHODS,
  invoiceFormSchema,
  paymentFormSchema,
  type InvoiceDetailRow,
  type InvoiceFormInput,
  type PaymentFormInput,
} from './schemas';

interface ProjectInvoicesTabProps {
  projectId: string;
  projectName: string;
  client?: ClientRow | null;
  proposals: ProposalSummaryRow[];
}

export function ProjectInvoicesTab({
  projectId,
  projectName,
  client,
  proposals,
}: ProjectInvoicesTabProps) {
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const taxMode = settings?.tax_mode ?? 'gst_split';
  const taxRates = useMemo(
    () =>
      settings?.tax_rates ??
      DEFAULT_SETTINGS.tax_rates ?? {
        flat_percent: 18,
        cgst_percent: 9,
        sgst_percent: 9,
        igst_percent: 18,
      },
    [settings?.tax_rates]
  );

  const { data: invoices = [], isLoading } = useProjectInvoicesDetailed(projectId);
  const createInvoice = useCreateInvoice(projectId);
  const createMilestoneInvoice = useCreateMilestoneInvoice(projectId);
  const updateInvoiceStatus = useUpdateInvoiceStatus(projectId);
  const recordPayment = useRecordPayment(projectId);
  const archivePayment = useArchivePayment(projectId);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [payingInvoice, setPayingInvoice] = useState<InvoiceDetailRow | null>(null);
  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const [milestoneForm, setMilestoneForm] = useState({
    label: 'Procurement Stage Milestone (40%)',
    percent: 40,
    due_date: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
    taxable: true,
  });

  const acceptedProposal = useMemo(
    () => proposals.find((p) => p.status === 'Accepted') ?? null,
    [proposals]
  );

  const invForm = useForm<InvoiceFormInput>({
    resolver: zodResolver(invoiceFormSchema),
    defaultValues: {
      due_date: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
      notes: '',
      items: [{ description: 'Design & Execution Stage Payment', quantity: 1, unit_price: 0, taxable: true }],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: invForm.control,
    name: 'items',
  });

  const watchedItems = invForm.watch('items');
  const taxPreview = useMemo(
    () =>
      computeInvoiceTaxBreakdown({
        items: watchedItems.map((i) => ({
          quantity: Number(i.quantity) || 0,
          unit_price: Number(i.unit_price) || 0,
          taxable: Boolean(i.taxable),
        })),
        taxMode,
        taxRates,
        companyState: settings?.state ?? 'Karnataka',
        clientState: client?.state ?? null,
      }),
    [watchedItems, taxMode, taxRates, settings?.state, client?.state]
  );

  const payForm = useForm<PaymentFormInput>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      paid_at: new Date().toISOString().slice(0, 10),
      amount: 0,
      method: 'UPI',
      reference: '',
      notes: '',
    },
  });

  const openPaymentModal = (inv: InvoiceDetailRow) => {
    setPayingInvoice(inv);
    payForm.reset({
      paid_at: new Date().toISOString().slice(0, 10),
      amount: Number(inv.balance_due) > 0 ? Number(inv.balance_due) : Number(inv.total_amount),
      method: 'UPI',
      reference: '',
      notes: '',
    });
  };

  const onSaveInvoice = async (vals: InvoiceFormInput, sendImmediately: boolean) => {
    await createInvoice.mutateAsync({ ...vals, sendImmediately });
    invForm.reset({
      due_date: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
      notes: '',
      items: [{ description: 'Design & Execution Stage Payment', quantity: 1, unit_price: 0, taxable: true }],
    });
    setNewModalOpen(false);
  };

  const onSavePayment = async (vals: PaymentFormInput) => {
    if (!payingInvoice) return;
    await recordPayment.mutateAsync({ invoiceId: payingInvoice.id, payment: vals });
    setPayingInvoice(null);
  };

  const handleGenerateMilestone = async () => {
    if (!acceptedProposal) return;
    const amt = Math.round(Number(acceptedProposal.subtotal) * (milestoneForm.percent / 100) * 100) / 100;
    await createMilestoneInvoice.mutateAsync({
      proposalId: acceptedProposal.id,
      label: milestoneForm.label,
      amount: amt > 0 ? amt : 1000,
      dueDate: milestoneForm.due_date,
      taxable: milestoneForm.taxable,
    });
    setMilestoneModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle>Invoices & Payments</CardTitle>
            <CardDescription>
              Tax mode: {taxMode === 'flat' ? 'Flat rate' : 'GST Split (CGST/SGST intra-state, IGST inter-state)'}
              {client?.state ? ` · Client state: ${client.state}` : ''} · Series:{' '}
              {settings?.invoice_prefix ?? 'CN'}-FY
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
                downloadCsvFile(
                  `project-invoices-${projectId}`,
                  ['Invoice #', 'Status', 'Issue Date', 'Due Date', 'Subtotal', 'CGST', 'SGST', 'IGST', 'Total', 'Paid', 'Balance Due', 'Created At'],
                  invoices.map((i) => [
                    i.invoice_number,
                    i.status,
                    i.issue_date,
                    i.due_date,
                    i.subtotal,
                    i.cgst_amount,
                    i.sgst_amount,
                    i.igst_amount,
                    i.total_amount,
                    i.paid_amount,
                    i.balance_due,
                    formatDateTimeToSecond(i.created_at, tz),
                  ])
                );
              }}
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </Button>
            {acceptedProposal && (
              <Button type="button" variant="outline" onClick={() => setMilestoneModalOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>From proposal schedule</span>
              </Button>
            )}
            <Button type="button" onClick={() => setNewModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New invoice</span>
            </Button>
          </div>
        </CardHeader>
      </Card>

      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : invoices.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-base text-muted-foreground">
              No invoices created yet. Deposit invoices generate automatically on proposal acceptance, or create one now.
            </p>
            <Button type="button" onClick={() => setNewModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New invoice</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {invoices.map((inv) => (
            <Card key={inv.id}>
              <CardContent className="space-y-4 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-semibold text-foreground">
                        {inv.invoice_number}
                      </span>
                      <Badge
                        variant={
                          inv.status === 'Overdue'
                            ? 'default'
                            : inv.status === 'Paid'
                              ? 'outline'
                              : 'neutral'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Issued: {inv.issue_date} · Due: {inv.due_date}
                      {inv.notes ? ` · ${inv.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {inv.status === 'Draft' && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          void updateInvoiceStatus.mutateAsync({ invoiceId: inv.id, status: 'Sent' })
                        }
                      >
                        <Send className="h-4 w-4" />
                        <span>Mark sent</span>
                      </Button>
                    )}
                    {inv.status !== 'Paid' && Number(inv.balance_due) > 0 && (
                      <Button type="button" onClick={() => openPaymentModal(inv)}>
                        <IndianRupee className="h-4 w-4" />
                        <span>Record payment</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={async () => {
                        const { downloadInvoicePdf } = await import('./InvoicePdfDocument');
                        await downloadInvoicePdf({
                          companyName: settings?.company_name ?? 'Crafted Notion',
                          companyAddress: settings?.address,
                          companyPhone: settings?.phone,
                          companyEmail: settings?.email,
                          companyState: settings?.state,
                          currency,
                          projectName,
                          clientName: client?.name,
                          clientBillingAddress: client?.billing_address,
                          clientState: client?.state,
                          invoice: inv,
                        });
                      }}
                    >
                      <Download className="h-4 w-4" />
                      <span>PDF</span>
                    </Button>
                  </div>
                </div>

                {/* Tax & Totals Summary */}
                <div className="grid gap-2 rounded-lg border border-border bg-secondary/30 p-3 text-sm sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Subtotal</span>
                    <p className="font-semibold tabular-nums">
                      {formatCurrency(inv.subtotal, currency)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Tax Breakdown</span>
                    <p className="font-medium tabular-nums">
                      {Number(inv.cgst_amount) > 0 || Number(inv.sgst_amount) > 0
                        ? `CGST ${formatCurrency(inv.cgst_amount, currency)} + SGST ${formatCurrency(inv.sgst_amount, currency)}`
                        : Number(inv.igst_amount) > 0
                          ? `IGST ${formatCurrency(inv.igst_amount, currency)}`
                          : formatCurrency(inv.tax_amount, currency)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total / Paid</span>
                    <p className="font-semibold tabular-nums">
                      {formatCurrency(inv.total_amount, currency)} · Paid{' '}
                      {formatCurrency(inv.paid_amount, currency)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Balance Due</span>
                    <p className="font-bold tabular-nums text-foreground">
                      {formatCurrency(inv.balance_due, currency)}
                    </p>
                  </div>
                </div>

                {/* Recorded Payments */}
                {(inv.payments ?? []).length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Payments
                    </p>
                    <div className="space-y-1.5">
                      {(inv.payments ?? []).map((p) => (
                        <div
                          key={p.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2 text-sm"
                        >
                          <span>
                            {p.paid_at} · <strong>{p.method}</strong>
                            {p.reference ? ` · Ref: ${p.reference}` : ''}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums">
                              {formatCurrency(p.amount, currency)}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              aria-label="Remove payment"
                              onClick={() => void archivePayment.mutateAsync(p.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* New One-off Invoice Modal */}
      <Modal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="Create Invoice"
        maxWidthClassName="max-w-2xl"
      >
        <form
          onSubmit={invForm.handleSubmit((vals) => onSaveInvoice(vals, false))}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="inv-due">Due date *</Label>
              <Input id="inv-due" type="date" {...invForm.register('due_date')} />
            </div>
            <div>
              <Label htmlFor="inv-notes">Notes</Label>
              <Input id="inv-notes" placeholder="Payment instructions or milestone" {...invForm.register('notes')} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Line items</Label>
              <Button
                type="button"
                variant="outline"
                onClick={() => append({ description: '', quantity: 1, unit_price: 0, taxable: true })}
              >
                <Plus className="h-4 w-4" />
                <span>Add line</span>
              </Button>
            </div>
            {fields.map((f, index) => (
              <div key={f.id} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <Label className="text-xs">Description</Label>
                  <Input {...invForm.register(`items.${index}.description`)} />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs">Qty</Label>
                  <Input type="number" step="0.01" {...invForm.register(`items.${index}.quantity`)} />
                </div>
                <div className="sm:col-span-3">
                  <Label className="text-xs">Unit Price</Label>
                  <Input type="number" step="0.01" {...invForm.register(`items.${index}.unit_price`)} />
                </div>
                <div className="flex items-end justify-between gap-2 sm:col-span-2">
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" {...invForm.register(`items.${index}.taxable`)} />
                    <span>Tax</span>
                  </label>
                  {fields.length > 1 && (
                    <Button type="button" variant="ghost" onClick={() => remove(index)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-border bg-secondary/30 p-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCurrency(taxPreview.subtotal, currency)}</span>
            </div>
            {taxPreview.appliedMode === 'gst_intra' && (
              <>
                <div className="flex justify-between text-muted-foreground">
                  <span>CGST ({taxRates.cgst_percent ?? 9}%)</span>
                  <span className="tabular-nums">{formatCurrency(taxPreview.cgstAmount, currency)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>SGST ({taxRates.sgst_percent ?? 9}%)</span>
                  <span className="tabular-nums">{formatCurrency(taxPreview.sgstAmount, currency)}</span>
                </div>
              </>
            )}
            {taxPreview.appliedMode === 'gst_inter' && (
              <div className="flex justify-between text-muted-foreground">
                <span>IGST ({taxRates.igst_percent ?? 18}%)</span>
                <span className="tabular-nums">{formatCurrency(taxPreview.igstAmount, currency)}</span>
              </div>
            )}
            {taxPreview.appliedMode === 'flat' && (
              <div className="flex justify-between text-muted-foreground">
                <span>Tax ({taxRates.flat_percent ?? 18}%)</span>
                <span className="tabular-nums">{formatCurrency(taxPreview.taxAmount, currency)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold pt-1 border-t border-border">
              <span>Estimated Total</span>
              <span className="tabular-nums">{formatCurrency(taxPreview.totalAmount, currency)}</span>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="outline" disabled={createInvoice.isPending}>
              Save draft
            </Button>
            <Button
              type="button"
              disabled={createInvoice.isPending}
              onClick={invForm.handleSubmit((vals) => onSaveInvoice(vals, true))}
            >
              <Send className="h-4 w-4" />
              <span>Create &amp; mark sent</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* Milestone Invoice Modal */}
      <Modal
        open={milestoneModalOpen}
        onClose={() => setMilestoneModalOpen(false)}
        title="Invoice from Accepted Proposal"
      >
        {acceptedProposal && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Base proposal: <strong>{acceptedProposal.title}</strong> (Subtotal{' '}
              {formatCurrency(acceptedProposal.subtotal, currency)})
            </p>
            <div>
              <Label htmlFor="ms-label">Milestone label *</Label>
              <Input
                id="ms-label"
                value={milestoneForm.label}
                onChange={(e) => setMilestoneForm((p) => ({ ...p, label: e.target.value }))}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="ms-pct">Share of proposal (%)</Label>
                <Input
                  id="ms-pct"
                  type="number"
                  min={1}
                  max={100}
                  value={milestoneForm.percent}
                  onChange={(e) =>
                    setMilestoneForm((p) => ({ ...p, percent: Number(e.target.value) || 0 }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="ms-due">Due date</Label>
                <Input
                  id="ms-due"
                  type="date"
                  value={milestoneForm.due_date}
                  onChange={(e) => setMilestoneForm((p) => ({ ...p, due_date: e.target.value }))}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMilestoneModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={createMilestoneInvoice.isPending}
                onClick={() => void handleGenerateMilestone()}
              >
                Create milestone invoice
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => setPayingInvoice(null)}
        title={payingInvoice ? `Record Payment — ${payingInvoice.invoice_number}` : ''}
      >
        <form onSubmit={payForm.handleSubmit(onSavePayment)} className="space-y-4">
          {payingInvoice && (
            <p className="text-sm text-muted-foreground tabular-nums">
              Invoice total: {formatCurrency(payingInvoice.total_amount, currency)} · Balance due:{' '}
              <strong>{formatCurrency(payingInvoice.balance_due, currency)}</strong>
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pay-amount">Amount ({currency}) *</Label>
              <Input id="pay-amount" type="number" step="0.01" {...payForm.register('amount')} />
              {payForm.formState.errors.amount && (
                <p className="mt-1 text-sm text-destructive">{payForm.formState.errors.amount.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="pay-date">Payment date *</Label>
              <Input id="pay-date" type="date" {...payForm.register('paid_at')} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pay-method">Method *</Label>
              <Select id="pay-method" {...payForm.register('method')}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="pay-ref">Reference / UTR</Label>
              <Input id="pay-ref" placeholder="UPI ref / Cheque # / NEFT ID" {...payForm.register('reference')} />
            </div>
          </div>
          <div>
            <Label htmlFor="pay-notes">Notes</Label>
            <Textarea id="pay-notes" rows={2} {...payForm.register('notes')} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayingInvoice(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={recordPayment.isPending}>
              Save payment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
