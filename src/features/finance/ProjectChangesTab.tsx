import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Archive, Check, Copy, Download, ExternalLink, MessageCircle, Plus, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import {
  useArchiveChangeOrder,
  useChangeOrders,
  useCreateChangeOrder,
  useRaiseChangeRequest,
  useSendChangeOrder,
} from './hooks';
import { changeOrderFormSchema, type ChangeOrderFormInput, type ChangeOrderRow } from './schemas';

interface ProjectChangesTabProps {
  projectId: string;
  projectName: string;
  clientName?: string | null;
  clientPhone?: string | null;
}

export function ProjectChangesTab({
  projectId,
  projectName,
  clientName,
  clientPhone,
}: ProjectChangesTabProps) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const { data: changeOrders = [], isLoading } = useChangeOrders(projectId);
  const createCo = useCreateChangeOrder(projectId);
  const raiseRequest = useRaiseChangeRequest(projectId);
  const sendCo = useSendChangeOrder(projectId);
  const archiveCo = useArchiveChangeOrder(projectId);

  const [modalOpen, setModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const form = useForm<ChangeOrderFormInput>({
    resolver: zodResolver(changeOrderFormSchema),
    defaultValues: {
      title: '',
      description: '',
      reason: '',
      cost_impact: 0,
      time_impact_days: 0,
    },
  });

  const approvedSum = changeOrders
    .filter((c) => c.status === 'Approved')
    .reduce((acc, c) => acc + Number(c.cost_impact), 0);
  const pendingSum = changeOrders
    .filter((c) => c.status === 'Draft' || c.status === 'Sent')
    .reduce((acc, c) => acc + Number(c.cost_impact), 0);

  const onSubmitCo = async (values: ChangeOrderFormInput, sendImmediately: boolean) => {
    if (!canSeeMoney) {
      await raiseRequest.mutateAsync({
        title: values.title,
        description: values.description,
        reason: values.reason,
        time_impact_days: values.time_impact_days,
      });
    } else {
      await createCo.mutateAsync({ ...values, sendImmediately });
    }
    form.reset({
      title: '',
      description: '',
      reason: '',
      cost_impact: 0,
      time_impact_days: 0,
    });
    setModalOpen(false);
  };

  const handleCopyLink = async (co: ChangeOrderRow) => {
    const url = `${window.location.origin}/a/${co.secret_token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(co.id);
    toast.success('Client approval link copied');
    setTimeout(() => setCopiedId((prev) => (prev === co.id ? null : prev)), 2000);
  };

  const getWhatsAppShareUrl = (co: ChangeOrderRow) => {
    const approvalUrl = `${window.location.origin}/a/${co.secret_token}`;
    const msg = `Hi ${clientName?.trim() || 'there'}, please review & approve Change Order ${co.co_number} (${co.title}) for ${projectName}: ${approvalUrl}`;
    return buildWhatsAppUrl(clientPhone, msg);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle>{canSeeMoney ? 'Change Orders' : 'Scope Change Requests'}</CardTitle>
            <CardDescription>
              {canSeeMoney
                ? 'Approved change orders add directly to project budget; Draft, Sent, and Declined ones do not.'
                : 'Raise scope or site condition requests here; pricing and client sending are managed by Manager / Owner.'}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const headers = [
                  'CO #',
                  'Title',
                  'Status',
                  ...(canSeeMoney ? ['Cost Impact'] : []),
                  'Time Impact (days)',
                  'Created At',
                  'Approved At',
                ];
                downloadCsvFile(
                  `project-changes-${projectId}`,
                  headers,
                  changeOrders.map((c) => [
                    c.co_number,
                    c.title,
                    c.status,
                    ...(canSeeMoney ? [c.cost_impact] : []),
                    c.time_impact_days,
                    formatDateTimeToSecond(c.created_at, tz),
                    c.approved_at ? formatDateTimeToSecond(c.approved_at, tz) : '',
                  ])
                );
              }}
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </Button>
            <Button type="button" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>{canSeeMoney ? 'New change order' : 'Raise request'}</span>
            </Button>
          </div>
        </CardHeader>
        {canSeeMoney && (
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-secondary/40 p-3">
              <p className="text-sm text-muted-foreground">Approved budget impact</p>
              <p className="text-xl font-bold tabular-nums text-foreground">
                {approvedSum >= 0 ? '+' : ''}
                {formatCurrency(approvedSum, currency)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-secondary/40 p-3">
              <p className="text-sm text-muted-foreground">Pending (unapproved) impact</p>
              <p className="text-xl font-semibold tabular-nums text-muted-foreground">
                {pendingSum >= 0 ? '+' : ''}
                {formatCurrency(pendingSum, currency)}
              </p>
            </div>
          </CardContent>
        )}
      </Card>

      {isLoading ? (
        <Skeleton className="h-36 w-full" />
      ) : changeOrders.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-base text-muted-foreground">
              No change orders yet. Create one whenever scope or finishes change after signing.
            </p>
            <Button type="button" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New change order</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {changeOrders.map((co) => {
            const waUrl = getWhatsAppShareUrl(co);
            const approvalPath = `/a/${co.secret_token}`;
            return (
              <Card key={co.id}>
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {co.co_number} · {co.title}
                      </span>
                      <Badge
                        variant={
                          co.status === 'Approved'
                            ? 'default'
                            : co.status === 'Sent'
                              ? 'outline'
                              : 'neutral'
                        }
                      >
                        {co.status}
                      </Badge>
                    </div>
                    <p className="text-sm text-foreground">{co.description}</p>
                    {co.reason && (
                      <p className="text-sm text-muted-foreground">Reason: {co.reason}</p>
                    )}
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {canSeeMoney && (
                        <>
                          Cost impact:{' '}
                          <strong className="text-foreground">
                            {Number(co.cost_impact) >= 0 ? '+' : ''}
                            {formatCurrency(co.cost_impact, currency)}
                          </strong>{' '}
                          ·{' '}
                        </>
                      )}
                      Time impact: {co.time_impact_days >= 0 ? '+' : ''}
                      {co.time_impact_days} day(s) · Created {formatDateTimeToSecond(co.created_at, tz)}
                      {co.approved_at
                        ? ` · Approved ${formatDateTimeToSecond(co.approved_at, tz)}`
                        : co.sent_at
                          ? ` · Sent ${formatDateTimeToSecond(co.sent_at, tz)}`
                          : ''}
                    </p>
                  </div>

                  {canSeeMoney && (
                    <div className="flex flex-wrap items-center gap-2">
                      {co.status === 'Draft' && (
                        <Button
                          type="button"
                          disabled={sendCo.isPending}
                          onClick={() => void sendCo.mutateAsync(co.id)}
                        >
                          <Send className="h-4 w-4" />
                          <span>Send change order</span>
                        </Button>
                      )}
                      {(co.status === 'Sent' || co.status === 'Approved' || co.status === 'Declined') && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void handleCopyLink(co)}
                          >
                            {copiedId === co.id ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                            <span>{copiedId === co.id ? 'Copied' : 'Copy client link'}</span>
                          </Button>
                          <a href={approvalPath} target="_blank" rel="noreferrer">
                            <Button type="button" variant="ghost">
                              <ExternalLink className="h-4 w-4" />
                              <span>Open</span>
                            </Button>
                          </a>
                          {waUrl && co.status === 'Sent' && (
                            <a href={waUrl} target="_blank" rel="noreferrer">
                              <Button type="button" variant="outline">
                                <MessageCircle className="h-4 w-4" />
                                <span>WhatsApp</span>
                              </Button>
                            </a>
                          )}
                        </>
                      )}
                      {co.status === 'Draft' && (
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Archive ${co.co_number}`}
                          onClick={() => void archiveCo.mutateAsync(co.id)}
                        >
                          <Archive className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New change order"
        maxWidthClassName="max-w-lg"
      >
        <form
          onSubmit={form.handleSubmit((vals) => onSubmitCo(vals, false))}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="co-title">Title *</Label>
            <Input
              id="co-title"
              placeholder="e.g. Upgrade master bath vanity marble"
              {...form.register('title')}
            />
            {form.formState.errors.title && (
              <p className="mt-1 text-sm text-destructive">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div>
            <Label htmlFor="co-desc">Scope description *</Label>
            <Textarea
              id="co-desc"
              rows={3}
              placeholder="Describe the added or revised work and materials..."
              {...form.register('description')}
            />
            {form.formState.errors.description && (
              <p className="mt-1 text-sm text-destructive">
                {form.formState.errors.description.message}
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {canSeeMoney && (
              <div>
                <Label htmlFor="co-cost">Cost impact ({currency}) *</Label>
                <Input
                  id="co-cost"
                  type="number"
                  step="0.01"
                  {...form.register('cost_impact')}
                />
              </div>
            )}
            <div>
              <Label htmlFor="co-days">Schedule impact (days)</Label>
              <Input id="co-days" type="number" {...form.register('time_impact_days')} />
            </div>
          </div>

          <div>
            <Label htmlFor="co-reason">Reason</Label>
            <Input
              id="co-reason"
              placeholder="Client finish upgrade / structural site condition"
              {...form.register('reason')}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            {canSeeMoney ? (
              <>
                <Button type="submit" variant="outline" disabled={createCo.isPending}>
                  Save draft
                </Button>
                <Button
                  type="button"
                  disabled={createCo.isPending}
                  onClick={form.handleSubmit((vals) => onSubmitCo(vals, true))}
                >
                  <Send className="h-4 w-4" />
                  <span>Send change order</span>
                </Button>
              </>
            ) : (
              <Button type="submit" disabled={raiseRequest.isPending}>
                Submit change request
              </Button>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}
