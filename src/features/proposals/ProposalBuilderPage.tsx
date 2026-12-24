import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Mail,
  MessageCircle,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useLeadDetail } from '@/features/leads/hooks';
import { useProjectDetail } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import type { RoomRow } from '@/features/visits/schemas';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { buildWhatsAppUrl } from '@/lib/whatsapp';

interface ProposalRow {
  id: string;
  project_id: string | null;
  lead_id: string | null;
  version: number;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Superseded';
  title: string;
  secret_token: string;
  deposit_type: 'percent' | 'flat';
  deposit_value: number;
  terms: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
}

interface ProposalItemRow {
  id: string;
  proposal_id: string;
  kind: 'design_fee' | 'product' | 'labour' | 'service' | 'delivery';
  room_id: string | null;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  markup_percent: number;
  taxable: boolean;
  line_total: number;
  sort_order: number;
}

export function ProposalBuilderPage() {
  const { projectId, proposalId } = useParams<{ projectId: string; proposalId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile, user } = useAuth();
  const isOwner = profile?.role === 'owner' || profile?.role === 'manager';

  const { data: settings } = useSettings();
  const proposalQuery = useQuery({
    queryKey: ['proposal', proposalId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('proposals')
        .select('*')
        .eq('id', proposalId!)
        .maybeSingle();
      if (error) throw error;
      return data as ProposalRow | null;
    },
    enabled: Boolean(proposalId),
  });

  const resolvedProjectId = projectId ?? proposalQuery.data?.project_id ?? undefined;
  const resolvedLeadId = proposalQuery.data?.lead_id ?? undefined;

  const { projectQuery, clientQuery, roomsQuery } = useProjectDetail(resolvedProjectId);
  const { leadQuery } = useLeadDetail(resolvedLeadId);
  const leadRoomsQuery = useQuery({
    queryKey: ['rooms', 'lead', resolvedLeadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rooms')
        .select('*')
        .eq('lead_id', resolvedLeadId!)
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RoomRow[];
    },
    enabled: Boolean(resolvedLeadId && !resolvedProjectId),
  });

  const project = projectQuery.data;
  const lead = leadQuery.data;
  const client = clientQuery.data;
  const rooms = (resolvedProjectId ? roomsQuery.data : leadRoomsQuery.data) ?? [];

  const itemsQuery = useQuery({
    queryKey: ['proposal_items', proposalId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('proposal_items')
        .select('*')
        .eq('proposal_id', proposalId!)
        .is('archived_at', null)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ProposalItemRow[];
    },
    enabled: Boolean(proposalId),
  });

  // Owner-only costs table (RLS enforces 0 rows for non-owners)
  const costsQuery = useQuery({
    queryKey: ['proposal_item_costs', proposalId],
    queryFn: async () => {
      const itemIds = (itemsQuery.data ?? []).map((i) => i.id);
      if (itemIds.length === 0) return {} as Record<string, number>;
      const { data, error } = await supabase
        .from('proposal_item_costs')
        .select('proposal_item_id, unit_cost')
        .in('proposal_item_id', itemIds);
      if (error) throw error;
      return Object.fromEntries(
        (data ?? []).map((c: { proposal_item_id: string; unit_cost: number }) => [
          c.proposal_item_id,
          Number(c.unit_cost),
        ])
      );
    },
    enabled: Boolean(isOwner && itemsQuery.data && itemsQuery.data.length > 0),
  });

  const [newItem, setNewItem] = useState({
    kind: 'product' as ProposalItemRow['kind'],
    room_id: '',
    description: '',
    quantity: '1',
    unit: 'sq ft',
    unit_price: '0',
    markup_percent: '0',
    unit_cost: '0',
    waste_percent: '10',
  });

  const [designFeeMode, setDesignFeeMode] = useState<'flat' | 'hourly' | 'percent'>('flat');
  const [designFeePercent, setDesignFeePercent] = useState('12');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const proposal = proposalQuery.data;
  const items = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const costMap = useMemo(() => costsQuery.data ?? {}, [costsQuery.data]);
  const isDraft = proposal?.status === 'Draft';
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const refreshProposal = () => {
    void queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
    void queryClient.invalidateQueries({ queryKey: ['proposal_items', proposalId] });
    void queryClient.invalidateQueries({ queryKey: ['proposal_item_costs', proposalId] });
    if (resolvedProjectId) {
      void queryClient.invalidateQueries({ queryKey: ['proposals', 'project', resolvedProjectId] });
    }
    if (resolvedLeadId) {
      void queryClient.invalidateQueries({ queryKey: ['proposals', 'lead', resolvedLeadId] });
      void queryClient.invalidateQueries({ queryKey: ['lead'] });
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['lead_stage_history', resolvedLeadId] });
    }
  };

  const handleRoomPrefill = (roomId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) {
      setNewItem((n) => ({ ...n, room_id: '' }));
      return;
    }
    const waste = Number(newItem.waste_percent || 0);
    const qty = Number((Number(room.floor_sq_ft) * (1 + waste / 100)).toFixed(2));
    setNewItem((n) => ({
      ...n,
      room_id: room.id,
      description: n.description || `${room.name} flooring & install`,
      quantity: String(qty),
      unit: 'sq ft',
    }));
  };

  const addItem = useMutation({
    mutationFn: async () => {
      if (!proposal || !isDraft) return;
      if (!newItem.description.trim()) throw new Error('Enter an item description');

      const itemPayload = {
        kind: newItem.kind,
        room_id: newItem.room_id || null,
        description: newItem.description.trim(),
        quantity: Number(newItem.quantity || 1),
        unit: newItem.unit.trim() || 'unit',
        unit_price: Number(newItem.unit_price || 0),
        markup_percent: Number(newItem.markup_percent || 0),
      };

      if (editingItemId) {
        const { error } = await supabase
          .from('proposal_items')
          .update(itemPayload)
          .eq('id', editingItemId);
        if (error) throw error;

        if (isOwner && Number(newItem.unit_cost) > 0) {
          await supabase.from('proposal_item_costs').upsert({
            proposal_item_id: editingItemId,
            unit_cost: Number(newItem.unit_cost),
            created_by: user?.id ?? null,
          });
        }
        return true;
      }

      const { data: created, error } = await supabase
        .from('proposal_items')
        .insert({
          proposal_id: proposal.id,
          ...itemPayload,
          taxable: true,
          sort_order: items.length + 1,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();

      if (error) throw error;

      if (isOwner && Number(newItem.unit_cost) > 0) {
        await supabase.from('proposal_item_costs').upsert({
          proposal_item_id: created.id,
          unit_cost: Number(newItem.unit_cost),
          created_by: user?.id ?? null,
        });
      }
      return false;
    },
    onSuccess: (wasEdit) => {
      setEditingItemId(null);
      setNewItem({
        kind: 'product',
        room_id: '',
        description: '',
        quantity: '1',
        unit: 'sq ft',
        unit_price: '0',
        markup_percent: '0',
        unit_cost: '0',
        waste_percent: '10',
      });
      refreshProposal();
      toast.success(wasEdit ? 'Line item updated' : 'Line item added');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const archiveItem = useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await supabase
        .from('proposal_items')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', itemId);
      if (error) throw error;
    },
    onSuccess: () => {
      refreshProposal();
      toast.success('Line item removed');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateProposalField = async (patch: Partial<ProposalRow>) => {
    if (!proposal || !isDraft) return;
    const { error } = await supabase.from('proposals').update(patch).eq('id', proposal.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    refreshProposal();
  };

  const handleSendProposal = async () => {
    if (!proposal) return;
    const activeSize = project?.size ?? lead?.project_size;
    if (!activeSize) {
      toast.error('Set project size (Small, Medium, or Large) before sending.');
      return;
    }
    if (items.length === 0) {
      toast.error('Add at least one line item before sending.');
      return;
    }

    const { error } = await supabase
      .from('proposals')
      .update({ status: 'Sent' })
      .eq('id', proposal.id);
    if (error) {
      toast.error(error.message);
      return;
    }

    const recipientEmail = client?.email ?? lead?.email;
    const recipientName = client?.name ?? lead?.name ?? 'Client';
    if (recipientEmail) {
      const link = `${window.location.origin}/p/${proposal.secret_token}`;
      await supabase.from('email_queue').insert({
        recipient_email: recipientEmail,
        subject: `${settings?.company_name ?? 'Crafted Notion'} Proposal: ${proposal.title}`,
        body_text: `Hello ${recipientName}, please review and sign your proposal here: ${link}`,
        body_html: `<p>Hello ${recipientName},</p><p>Please review and sign your proposal here: <a href="${link}">${link}</a></p>`,
        created_by: user?.id ?? null,
      });
      void supabase.functions.invoke('send-email');
    }

    refreshProposal();
    toast.success('Proposal sent and frozen for client signing');
  };

  const handleCreateDraftVersion = async () => {
    if (!proposal) return;
    const { data: newId, error } = await supabase.rpc('create_proposal_version', {
      p_proposal_id: proposal.id,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success('Created new draft version');
    navigate(
      resolvedProjectId
        ? `/projects/${resolvedProjectId}/proposals/${newId}`
        : `/proposals/${newId}`
    );
  };

  const totalCost = useMemo(() => {
    if (!isOwner) return 0;
    return items.reduce((sum, it) => sum + (costMap[it.id] ?? 0) * Number(it.quantity), 0);
  }, [isOwner, items, costMap]);

  if (!isOwner) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          Proposals &amp; pricing are restricted to Owner and Manager accounts.
        </CardContent>
      </Card>
    );
  }

  if (proposalQuery.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  if (!proposal || (!project && !lead)) {
    return (
      <Card>
        <CardContent className="py-12 text-center">Proposal not found.</CardContent>
      </Card>
    );
  }

  const displayEntityName = project?.name ?? `${lead!.name} — ${lead!.project_type}`;
  const displaySiteAddress = project?.site_address ?? lead?.city;
  const displayClientName = client?.name ?? lead?.name;
  const displayPhone = client?.phone ?? lead?.phone;
  const displayEmail = client?.email ?? lead?.email;

  const publicUrl = `${window.location.origin}/p/${proposal.secret_token}`;
  const waShareUrl = buildWhatsAppUrl(
    displayPhone,
    `Hi ${displayClientName ?? 'there'}, here is your ${settings?.company_name ?? 'Crafted Notion'} proposal (${proposal.title} v${proposal.version}): ${publicUrl}`
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to={project ? `/projects/${project.id}` : `/leads/${lead!.id}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to {displayEntityName}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              {proposal.title} · v{proposal.version}
            </h1>
            <Badge>{proposal.status}</Badge>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              const { downloadProposalPdf } = await import('./ProposalPdfDocument');
              await downloadProposalPdf({
                companyName: settings?.company_name ?? 'Crafted Notion',
                companyAddress: settings?.address,
                companyEmail: settings?.email,
                companyPhone: settings?.phone,
                currency,
                title: proposal.title,
                version: proposal.version,
                status: proposal.status,
                projectName: displayEntityName,
                clientName: displayClientName,
                siteAddress: displaySiteAddress,
                items,
                subtotal: Number(proposal.subtotal),
                taxAmount: Number(proposal.tax_amount),
                totalAmount: Number(proposal.total_amount),
                depositType: proposal.deposit_type,
                depositValue: Number(proposal.deposit_value),
                terms: proposal.terms,
              });
            }}
          >
            <Download className="h-4 w-4" />
            <span>PDF</span>
          </Button>

          {waShareUrl && (
            <a href={waShareUrl} target="_blank" rel="noreferrer">
              <Button type="button" variant="outline">
                <MessageCircle className="h-4 w-4" />
                <span>WhatsApp</span>
              </Button>
            </a>
          )}

          <a href={`/p/${proposal.secret_token}`} target="_blank" rel="noreferrer">
            <Button type="button" variant="outline">
              <ExternalLink className="h-4 w-4" />
              <span>Preview link</span>
            </Button>
          </a>

          {isDraft ? (
            <Button type="button" onClick={() => void handleSendProposal()}>
              <Send className="h-4 w-4" />
              <span>Send proposal</span>
            </Button>
          ) : (
            <Button type="button" onClick={() => void handleCreateDraftVersion()}>
              <Copy className="h-4 w-4" />
              <span>New draft version</span>
            </Button>
          )}
        </div>
      </div>

      {!isDraft && (
        <div className="rounded-xl border border-primary/30 bg-accent p-4 text-sm text-accent-foreground">
          This proposal version is <strong>{proposal.status}</strong> and frozen against edits. Click{' '}
          <strong>New draft version</strong> to revise pricing or scope.
        </div>
      )}

      {/* Line Items */}
      <Card>
        <CardHeader>
          <CardTitle>Line Items</CardTitle>
          <CardDescription>
            Auto-fill flooring, tile, or paint quantities straight from measured rooms.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {items.length === 0 ? (
            <p className="text-base text-muted-foreground">No items added yet.</p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{item.description}</span>
                      <Badge variant="outline">{item.kind.replace('_', ' ')}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {item.quantity} {item.unit} × {formatCurrency(item.unit_price, currency)}
                      {item.markup_percent > 0 ? ` (+${item.markup_percent}% markup)` : ''}
                      {isOwner && costMap[item.id] !== undefined
                        ? ` · Cost: ${formatCurrency(costMap[item.id], currency)}/unit`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(item.line_total, currency)}
                    </span>
                    {isDraft && (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${item.description}`}
                          onClick={() => {
                            setEditingItemId(item.id);
                            setNewItem({
                              kind: item.kind,
                              room_id: item.room_id ?? '',
                              description: item.description,
                              quantity: String(item.quantity),
                              unit: item.unit,
                              unit_price: String(item.unit_price),
                              markup_percent: String(item.markup_percent),
                              unit_cost: String(costMap[item.id] ?? 0),
                              waste_percent: '10',
                            });
                          }}
                        >
                          <Edit3 className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${item.description}`}
                          onClick={() => archiveItem.mutate(item.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {isDraft && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addItem.mutate();
              }}
              className="rounded-lg border border-border bg-secondary/35 p-4 space-y-3"
            >
              <p className="font-semibold">{editingItemId ? 'Edit line item' : 'Add line item'}</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <Label htmlFor="pi-kind">Kind</Label>
                  <Select
                    id="pi-kind"
                    value={newItem.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as ProposalItemRow['kind'];
                      setNewItem((n) => ({
                        ...n,
                        kind: nextKind,
                        unit: nextKind === 'design_fee' && designFeeMode === 'hourly' ? 'hr' : n.unit,
                      }));
                    }}
                  >
                    <option value="design_fee">Design fee</option>
                    <option value="product">Product</option>
                    <option value="labour">Labour</option>
                    <option value="service">Service</option>
                    <option value="delivery">Delivery</option>
                  </Select>
                </div>
                {newItem.kind === 'design_fee' && (
                  <div className="sm:col-span-3 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-2.5">
                    <div className="min-w-[140px]">
                      <Label htmlFor="pi-fee-mode" className="text-xs">
                        Fee mode
                      </Label>
                      <Select
                        id="pi-fee-mode"
                        value={designFeeMode}
                        onChange={(e) => {
                          const m = e.target.value as 'flat' | 'hourly' | 'percent';
                          setDesignFeeMode(m);
                          if (m === 'flat') {
                            setNewItem((n) => ({ ...n, unit: 'set', quantity: '1' }));
                          } else if (m === 'hourly') {
                            setNewItem((n) => ({
                              ...n,
                              unit: 'hr',
                              description: n.description || 'Design consultation hours',
                            }));
                          } else {
                            const nonFeeSum = items
                              .filter((it) => it.kind !== 'design_fee')
                              .reduce((acc, it) => acc + Number(it.line_total), 0);
                            const pct = Number(designFeePercent || 12);
                            const fee = Number(((nonFeeSum * pct) / 100).toFixed(2));
                            setNewItem((n) => ({
                              ...n,
                              unit: 'set',
                              quantity: '1',
                              unit_price: String(fee),
                              description: n.description || `Design fee (${pct}% of project scope)`,
                            }));
                          }
                        }}
                      >
                        <option value="flat">Flat fee</option>
                        <option value="hourly">Hourly</option>
                        <option value="percent">% of project cost</option>
                      </Select>
                    </div>
                    {designFeeMode === 'percent' && (
                      <div className="w-28">
                        <Label htmlFor="pi-fee-pct" className="text-xs">
                          Percent (%)
                        </Label>
                        <Input
                          id="pi-fee-pct"
                          type="number"
                          min="0"
                          step="0.5"
                          value={designFeePercent}
                          onChange={(e) => {
                            const pctStr = e.target.value;
                            setDesignFeePercent(pctStr);
                            const nonFeeSum = items
                              .filter((it) => it.kind !== 'design_fee')
                              .reduce((acc, it) => acc + Number(it.line_total), 0);
                            const fee = Number(((nonFeeSum * (Number(pctStr) || 0)) / 100).toFixed(2));
                            setNewItem((n) => ({
                              ...n,
                              quantity: '1',
                              unit: 'set',
                              unit_price: String(fee),
                            }));
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
                <div>
                  <Label htmlFor="pi-room">Auto-fill from room</Label>
                  <Select
                    id="pi-room"
                    value={newItem.room_id}
                    onChange={(e) => handleRoomPrefill(e.target.value)}
                  >
                    <option value="">Manual entry</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.floor_sq_ft} sq ft)
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="pi-waste">Waste %</Label>
                  <Input
                    id="pi-waste"
                    type="number"
                    min="0"
                    value={newItem.waste_percent}
                    onChange={(e) => setNewItem((n) => ({ ...n, waste_percent: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="pi-unit">Unit</Label>
                  <Input
                    id="pi-unit"
                    value={newItem.unit}
                    onChange={(e) => setNewItem((n) => ({ ...n, unit: e.target.value }))}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-6 items-end">
                <div className="sm:col-span-2">
                  <Label htmlFor="pi-desc">Description *</Label>
                  <Input
                    id="pi-desc"
                    value={newItem.description}
                    onChange={(e) => setNewItem((n) => ({ ...n, description: e.target.value }))}
                    placeholder="Engineered oak flooring"
                  />
                </div>
                <div>
                  <Label htmlFor="pi-qty">Qty</Label>
                  <Input
                    id="pi-qty"
                    type="number"
                    step="0.01"
                    value={newItem.quantity}
                    onChange={(e) => setNewItem((n) => ({ ...n, quantity: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="pi-price">Unit price</Label>
                  <Input
                    id="pi-price"
                    type="number"
                    step="0.01"
                    value={newItem.unit_price}
                    onChange={(e) => setNewItem((n) => ({ ...n, unit_price: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="pi-markup">Markup %</Label>
                  <Input
                    id="pi-markup"
                    type="number"
                    step="0.01"
                    value={newItem.markup_percent}
                    onChange={(e) => setNewItem((n) => ({ ...n, markup_percent: e.target.value }))}
                  />
                </div>
                {isOwner && (
                  <div>
                    <Label htmlFor="pi-cost">Trade cost</Label>
                    <Input
                      id="pi-cost"
                      type="number"
                      step="0.01"
                      value={newItem.unit_cost}
                      onChange={(e) => setNewItem((n) => ({ ...n, unit_cost: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={addItem.isPending}>
                  <Plus className="h-4 w-4" />
                  <span>
                    {addItem.isPending
                      ? editingItemId
                        ? 'Saving...'
                        : 'Adding...'
                      : editingItemId
                        ? 'Save line item'
                        : 'Add line item'}
                  </span>
                </Button>
                {editingItemId && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEditingItemId(null);
                      setNewItem({
                        kind: 'product',
                        room_id: '',
                        description: '',
                        quantity: '1',
                        unit: 'sq ft',
                        unit_price: '0',
                        markup_percent: '0',
                        unit_cost: '0',
                        waste_percent: '10',
                      });
                    }}
                  >
                    Cancel edit
                  </Button>
                )}
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Totals, Deposit & Terms */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Deposit & Terms</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="p-dep-type">Deposit type</Label>
                <Select
                  id="p-dep-type"
                  disabled={!isDraft}
                  value={proposal.deposit_type}
                  onChange={(e) =>
                    void updateProposalField({
                      deposit_type: e.target.value as 'percent' | 'flat',
                    })
                  }
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="flat">Flat amount ({currency})</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="p-dep-val">Deposit value</Label>
                <Input
                  id="p-dep-val"
                  type="number"
                  disabled={!isDraft}
                  defaultValue={proposal.deposit_value}
                  onBlur={(e) =>
                    void updateProposalField({ deposit_value: Number(e.target.value || 0) })
                  }
                />
              </div>
            </div>
            <div>
              <Label htmlFor="p-terms">Terms</Label>
              <Textarea
                id="p-terms"
                disabled={!isDraft}
                defaultValue={proposal.terms ?? ''}
                onBlur={(e) =>
                  void updateProposalField({ terms: e.target.value.trim() || null })
                }
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Summary (SQL Calculated)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between text-base">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="font-medium tabular-nums">
                {formatCurrency(proposal.subtotal, currency)}
              </span>
            </div>
            <div className="flex justify-between text-base">
              <span className="text-muted-foreground">Tax</span>
              <span className="font-medium tabular-nums">
                {formatCurrency(proposal.tax_amount, currency)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-3 text-xl font-bold">
              <span>Total</span>
              <span className="tabular-nums">{formatCurrency(proposal.total_amount, currency)}</span>
            </div>

            {isOwner && (
              <div className="mt-4 rounded-lg border border-border bg-secondary/40 p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Owner-only trade cost</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(totalCost, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Estimated gross margin</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(Math.max(0, Number(proposal.subtotal) - totalCost), currency)}
                  </span>
                </div>
              </div>
            )}

            <div className="pt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(publicUrl);
                  toast.success('Client link copied');
                }}
              >
                <Copy className="h-4 w-4" />
                <span>Copy signing link</span>
              </Button>
              {displayEmail && (
                <a href={`mailto:${displayEmail}?subject=${encodeURIComponent(proposal.title)}&body=${encodeURIComponent(publicUrl)}`}>
                  <Button type="button" variant="outline">
                    <Mail className="h-4 w-4" />
                    <span>Email link</span>
                  </Button>
                </a>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
