import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Award, Check, Copy, FileText, Lock, Mail, Plus, Trophy, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useVendors } from '@/features/orders/hooks';
import { useProjects } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import {
  useAwardRfq,
  useConvertWonTender,
  useRfqDetail,
  useRfqPackages,
  useTenderAddenda,
  useTenders,
} from './hooks';
import { analyzeBidMatrix } from './schemas';

export function TendersRfqsTab() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const { data: tenders = [], isLoading: tendersLoading } = useTenders();
  const { data: rfqs = [], isLoading: rfqsLoading } = useRfqPackages();
  const { data: vendors = [] } = useVendors();
  const { data: projects = [] } = useProjects('');

  const awardRfq = useAwardRfq();
  const convertTender = useConvertWonTender();

  const [subTab, setSubTab] = useState<'rfqs' | 'tenders'>('rfqs');
  const [selectedPkgId, setSelectedPkgId] = useState('');
  const activePkg = useMemo(
    () => rfqs.find((r) => r.id === selectedPkgId) ?? rfqs[0] ?? null,
    [rfqs, selectedPkgId]
  );

  const { itemsQuery, invitesQuery, bidsQuery } = useRfqDetail(activePkg?.id);
  const items = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const invites = useMemo(() => invitesQuery.data ?? [], [invitesQuery.data]);
  const bids = useMemo(() => bidsQuery.data ?? [], [bidsQuery.data]);

  const bidMatrix = useMemo(() => analyzeBidMatrix(items, bids), [items, bids]);

  // Modals
  const [tenderModalOpen, setTenderModalOpen] = useState(false);
  const [tNumber, setTNumber] = useState('');
  const [tTitle, setTTitle] = useState('');
  const [tClient, setTClient] = useState('');
  const [tDue, setTDue] = useState('');
  const [tEst, setTEst] = useState('');
  const [tBid, setTBid] = useState('');

  const [addendumTenderId, setAddendumTenderId] = useState<string | null>(null);
  const { data: addenda = [] } = useTenderAddenda(addendumTenderId ?? undefined);
  const [addNum, setAddNum] = useState('ADD-01');
  const [addTitle, setAddTitle] = useState('');
  const [addDesc, setAddDesc] = useState('');

  const [rfqModalOpen, setRfqModalOpen] = useState(false);
  const [pkgNum, setPkgNum] = useState('');
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgTrade, setPkgTrade] = useState('Carpentry');
  const [pkgProjectId, setPkgProjectId] = useState('');
  const [pkgDue, setPkgDue] = useState('');
  const [pkgLines, setPkgLines] = useState([{ item_code: '01.001', description: '', unit: 'nos', quantity: 1 }]);

  const [inviteVendorId, setInviteVendorId] = useState('');

  const handleCreateTender = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { error } = await supabase.from('tenders').insert({
        tender_number: tNumber.trim().toUpperCase(),
        title: tTitle.trim(),
        client_name: tClient.trim() || null,
        due_at: tDue ? new Date(tDue).toISOString() : null,
        estimated_value: Number(tEst) || 0,
        bid_value: Number(tBid) || 0,
        status: 'Draft',
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setTenderModalOpen(false);
      setTNumber('');
      setTTitle('');
      void queryClient.invalidateQueries({ queryKey: ['tenders'] });
      toast.success('Tender saved');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleAddAddendum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addendumTenderId) return;
    try {
      const { error } = await supabase.from('tender_addenda').insert({
        tender_id: addendumTenderId,
        addendum_number: addNum.trim(),
        title: addTitle.trim(),
        description: addDesc.trim() || null,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setAddTitle('');
      setAddDesc('');
      void queryClient.invalidateQueries({ queryKey: ['tender_addenda', addendumTenderId] });
      toast.success('Addendum issued');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleCreateRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const validLines = pkgLines.filter((l) => l.description.trim());
      if (validLines.length === 0) {
        toast.error('Add at least one scope item to the RFQ package');
        return;
      }
      const { data: pkg, error } = await supabase
        .from('rfq_packages')
        .insert({
          project_id: pkgProjectId || null,
          package_number: pkgNum.trim().toUpperCase(),
          title: pkgTitle.trim(),
          trade: pkgTrade.trim(),
          due_date: pkgDue ? new Date(pkgDue).toISOString() : null,
          status: 'Open',
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      const { error: itemErr } = await supabase.from('rfq_items').insert(
        validLines.map((l, idx) => ({
          rfq_package_id: pkg.id,
          item_code: l.item_code.trim() || `01.${String(idx + 1).padStart(3, '0')}`,
          description: l.description.trim(),
          unit: l.unit.trim() || 'unit',
          quantity: Math.max(0.01, Number(l.quantity) || 1),
          sort_order: idx + 1,
          created_by: user?.id ?? null,
        }))
      );
      if (itemErr) throw itemErr;

      setSelectedPkgId(pkg.id);
      setRfqModalOpen(false);
      setPkgNum('');
      setPkgTitle('');
      setPkgLines([{ item_code: '01.001', description: '', unit: 'nos', quantity: 1 }]);
      void queryClient.invalidateQueries({ queryKey: ['rfq_packages'] });
      toast.success('RFQ Package created');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleInviteVendor = async () => {
    if (!activePkg || !inviteVendorId) return;
    try {
      const { error } = await supabase.from('rfq_invites').insert({
        rfq_package_id: activePkg.id,
        vendor_id: inviteVendorId,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      setInviteVendorId('');
      void queryClient.invalidateQueries({ queryKey: ['rfq_invites', activePkg.id] });
      toast.success('Vendor quote link generated');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const toggleLockPkg = async () => {
    if (!activePkg) return;
    const nextStatus = activePkg.status === 'Open' ? 'Locked' : 'Open';
    const { error } = await supabase
      .from('rfq_packages')
      .update({ status: nextStatus })
      .eq('id', activePkg.id);
    if (error) toast.error(humanizeDbError(error));
    else {
      void queryClient.invalidateQueries({ queryKey: ['rfq_packages'] });
      toast.success(`RFQ marked ${nextStatus}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-border bg-card p-1">
          <Button
            type="button"
            size="sm"
            variant={subTab === 'rfqs' ? 'default' : 'ghost'}
            onClick={() => setSubTab('rfqs')}
          >
            Vendor RFQs & Bid Matrix ({rfqs.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={subTab === 'tenders' ? 'default' : 'ghost'}
            onClick={() => setSubTab('tenders')}
          >
            Tender Register ({tenders.length})
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'rfqs' ? (
            <Button type="button" size="sm" onClick={() => setRfqModalOpen(true)}>
              <Plus className="h-4 w-4" /> New RFQ Package
            </Button>
          ) : (
            <Button type="button" size="sm" onClick={() => setTenderModalOpen(true)}>
              <Plus className="h-4 w-4" /> New Tender
            </Button>
          )}
        </div>
      </div>

      {subTab === 'rfqs' ? (
        rfqsLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : rfqs.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No RFQ packages yet. Create an RFQ to invite vendors with tokenized quote links (/q/:token) and compare bids.
            </CardContent>
          </Card>
        ) : (
          activePkg && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={activePkg.id} onChange={(e) => setSelectedPkgId(e.target.value)}>
                    {rfqs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.package_number} — {r.title} ({r.status})
                      </option>
                    ))}
                  </Select>
                  <Badge variant={activePkg.status === 'Awarded' ? 'success' : 'outline'}>
                    {activePkg.status}
                  </Badge>
                </div>
                {activePkg.status !== 'Awarded' && (
                  <Button type="button" size="sm" variant="outline" onClick={toggleLockPkg}>
                    {activePkg.status === 'Open' ? (
                      <>
                        <Lock className="h-4 w-4" /> Lock Submissions
                      </>
                    ) : (
                      <>
                        <Unlock className="h-4 w-4" /> Reopen Quotes
                      </>
                    )}
                  </Button>
                )}
              </div>

              {/* Invite Vendors Panel */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Invited Vendors ({invites.length})</CardTitle>
                  <CardDescription>
                    Share the secure `/q/:token` URL so vendors submit unit rates without logging in.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={inviteVendorId}
                      onChange={(e) => setInviteVendorId(e.target.value)}
                      className="max-w-xs"
                    >
                      <option value="">Select vendor to invite…</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </Select>
                    <Button type="button" size="sm" onClick={handleInviteVendor} disabled={!inviteVendorId}>
                      <Plus className="h-4 w-4" /> Invite Vendor
                    </Button>
                  </div>

                  <div className="space-y-2">
                    {invites.map((inv) => {
                      const shareUrl = `${window.location.origin}/q/${inv.secret_token}`;
                      return (
                        <div
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                        >
                          <div>
                            <p className="font-semibold">{inv.vendors?.name ?? 'Vendor'}</p>
                            <p className="text-xs text-muted-foreground">
                              {inv.submitted_at
                                ? `Quote received ${formatDateTimeToSecond(inv.submitted_at, tz)}`
                                : inv.last_viewed_at
                                  ? `Viewed ${formatDateTimeToSecond(inv.last_viewed_at, tz)}`
                                  : 'Awaiting vendor view'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                void navigator.clipboard?.writeText(shareUrl);
                                toast.success('Quote link copied');
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" /> Copy `/q` link
                            </Button>
                            {inv.vendors?.email && (
                              <a
                                href={`mailto:${inv.vendors.email}?subject=${encodeURIComponent(
                                  `RFQ ${activePkg.package_number}: ${activePkg.title}`
                                )}&body=${encodeURIComponent(`Please submit your unit pricing at: ${shareUrl}`)}`}
                              >
                                <Button type="button" size="sm" variant="outline">
                                  <Mail className="h-3.5 w-3.5" /> Email
                                </Button>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Bid Comparison Matrix */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Vendor Bid Comparison Matrix</CardTitle>
                  <CardDescription>
                    Lowest unit rate per line is labeled explicitly. Awarding creates a Draft Purchase Order automatically.
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  {invites.length === 0 ? (
                    <p className="py-4 text-sm text-muted-foreground">Invite vendors above to compare bids.</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="py-2 pr-3">Item</th>
                          <th className="py-2 pr-3 text-right">Qty</th>
                          {invites.map((inv) => {
                            const isLowestVendor = bidMatrix.lowestVendorId === inv.vendor_id;
                            return (
                              <th key={inv.id} className="py-2 px-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <span>{inv.vendors?.name ?? 'Vendor'}</span>
                                  {isLowestVendor && <Badge variant="success">Lowest Total</Badge>}
                                </div>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60 tabular-nums">
                        {items.map((item) => {
                          const lowestRate = bidMatrix.lowestRateByItem.get(item.id);
                          return (
                            <tr key={item.id}>
                              <td className="py-2.5 pr-3">
                                <span className="font-mono text-xs text-muted-foreground mr-1.5">
                                  {item.item_code}
                                </span>
                                {item.description}
                              </td>
                              <td className="py-2.5 pr-3 text-right">
                                {item.quantity} {item.unit}
                              </td>
                              {invites.map((inv) => {
                                const bid = bids.find(
                                  (b) => b.rfq_item_id === item.id && b.vendor_id === inv.vendor_id
                                );
                                const isLowest =
                                  bid && lowestRate !== undefined && Number(bid.unit_rate) === lowestRate;
                                return (
                                  <td key={inv.id} className="py-2.5 px-3 text-right">
                                    {bid ? (
                                      <div className="inline-flex flex-col items-end">
                                        <span className={isLowest ? 'font-bold text-emerald-700 dark:text-emerald-400' : ''}>
                                          {formatCurrency(bid.unit_rate, currency)}
                                        </span>
                                        {isLowest && <Badge variant="success">Lowest</Badge>}
                                      </div>
                                    ) : (
                                      <span className="text-muted-foreground">—</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}

                        {/* Totals + Award Row */}
                        <tr className="bg-secondary/40 font-semibold">
                          <td className="py-3 pr-3" colSpan={2}>
                            Total Quoted Amount / Award
                          </td>
                          {invites.map((inv) => {
                            const total = bidMatrix.vendorTotals.get(inv.vendor_id) ?? 0;
                            const sampleBid = bids.find((b) => b.vendor_id === inv.vendor_id);
                            const isAwarded = activePkg.awarded_vendor_id === inv.vendor_id;
                            return (
                              <td key={inv.id} className="py-3 px-3 text-right align-top space-y-2">
                                <div>{total > 0 ? formatCurrency(total, currency) : 'No quote'}</div>
                                {sampleBid && (
                                  <p className="text-xs font-normal text-muted-foreground">
                                    Lead: {sampleBid.lead_time_days}d · Valid: {sampleBid.validity_days}d
                                    {sampleBid.exclusions ? ` · ${sampleBid.exclusions}` : ''}
                                  </p>
                                )}
                                {total > 0 && activePkg.status !== 'Awarded' && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={awardRfq.isPending}
                                    onClick={() =>
                                      void awardRfq.mutateAsync({
                                        packageId: activePkg.id,
                                        vendorId: inv.vendor_id,
                                      })
                                    }
                                  >
                                    <Award className="h-3.5 w-3.5" /> Award Package
                                  </Button>
                                )}
                                {isAwarded && (
                                  <Badge variant="success">
                                    <Check className="h-3 w-3 mr-1" /> Awarded
                                  </Badge>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    </table>
                  )}
                </CardContent>
              </Card>
            </div>
          )
        )
      ) : tendersLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : tenders.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No tenders logged yet. Track competitive bid submissions, addenda, and convert Won tenders to projects.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {tenders.map((t) => (
            <Card key={t.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-muted-foreground">{t.tender_number}</p>
                    <CardTitle className="text-lg">{t.title}</CardTitle>
                  </div>
                  <Badge variant={t.status === 'Won' ? 'success' : 'outline'}>{t.status}</Badge>
                </div>
                <CardDescription>
                  {t.client_name ?? 'Client TBD'} · Bid {formatCurrency(t.bid_value, currency)}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setAddendumTenderId(t.id)}>
                  <FileText className="h-4 w-4" /> Addenda
                </Button>
                {t.status !== 'Won' ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={convertTender.isPending}
                    onClick={async () => {
                      const projId = await convertTender.mutateAsync(t.id);
                      navigate(`/projects/${projId}`);
                    }}
                  >
                    <Trophy className="h-4 w-4" /> Mark Won & Create Project
                  </Button>
                ) : (
                  t.project_id && (
                    <Button type="button" size="sm" variant="outline" onClick={() => navigate(`/projects/${t.project_id}`)}>
                      Open Project
                    </Button>
                  )
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* New Tender Modal */}
      <Modal open={tenderModalOpen} onClose={() => setTenderModalOpen(false)} title="New Tender">
        <form onSubmit={handleCreateTender} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Tender # *</Label>
              <Input value={tNumber} onChange={(e) => setTNumber(e.target.value)} placeholder="TND-2026-01" required />
            </div>
            <div>
              <Label>Due Date</Label>
              <Input type="datetime-local" value={tDue} onChange={(e) => setTDue(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Title *</Label>
            <Input value={tTitle} onChange={(e) => setTTitle(e.target.value)} required />
          </div>
          <div>
            <Label>Client Name</Label>
            <Input value={tClient} onChange={(e) => setTClient(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Estimated Cost</Label>
              <Input type="number" value={tEst} onChange={(e) => setTEst(e.target.value)} />
            </div>
            <div>
              <Label>Bid Value</Label>
              <Input type="number" value={tBid} onChange={(e) => setTBid(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setTenderModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Tender</Button>
          </div>
        </form>
      </Modal>

      {/* Addenda Modal */}
      <Modal open={Boolean(addendumTenderId)} onClose={() => setAddendumTenderId(null)} title="Tender Addenda">
        <div className="space-y-4">
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {addenda.length === 0 ? (
              <p className="text-sm text-muted-foreground">No addenda issued yet.</p>
            ) : (
              addenda.map((a) => (
                <div key={a.id} className="rounded-lg border border-border p-2.5 text-sm">
                  <p className="font-semibold">
                    {a.addendum_number} — {a.title}
                  </p>
                  {a.description && <p className="text-xs text-muted-foreground mt-1">{a.description}</p>}
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleAddAddendum} className="space-y-3 border-t border-border pt-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Input value={addNum} onChange={(e) => setAddNum(e.target.value)} placeholder="ADD-01" required />
              <Input
                value={addTitle}
                onChange={(e) => setAddTitle(e.target.value)}
                placeholder="Addendum title"
                className="sm:col-span-2"
                required
              />
            </div>
            <Textarea value={addDesc} onChange={(e) => setAddDesc(e.target.value)} placeholder="Clarification details…" />
            <Button type="submit" size="sm">
              Issue Addendum
            </Button>
          </form>
        </div>
      </Modal>

      {/* New RFQ Package Modal */}
      <Modal open={rfqModalOpen} onClose={() => setRfqModalOpen(false)} title="Create RFQ Package">
        <form onSubmit={handleCreateRfq} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>RFQ # *</Label>
              <Input value={pkgNum} onChange={(e) => setPkgNum(e.target.value)} placeholder="RFQ-2026-01" required />
            </div>
            <div>
              <Label>Trade</Label>
              <Input value={pkgTrade} onChange={(e) => setPkgTrade(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Title *</Label>
            <Input value={pkgTitle} onChange={(e) => setPkgTitle(e.target.value)} required />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Project (optional)</Label>
              <Select value={pkgProjectId} onChange={(e) => setPkgProjectId(e.target.value)}>
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Submission Due Date</Label>
              <Input type="datetime-local" value={pkgDue} onChange={(e) => setPkgDue(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Scope Line Items</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setPkgLines((prev) => [
                    ...prev,
                    { item_code: `01.00${prev.length + 1}`, description: '', unit: 'nos', quantity: 1 },
                  ])
                }
              >
                + Line
              </Button>
            </div>
            {pkgLines.map((line, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12">
                <Input
                  value={line.description}
                  onChange={(e) =>
                    setPkgLines((prev) => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                  }
                  placeholder="Item description"
                  className="sm:col-span-7"
                />
                <Input
                  value={line.unit}
                  onChange={(e) =>
                    setPkgLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))
                  }
                  placeholder="Unit"
                  className="sm:col-span-2"
                />
                <Input
                  type="number"
                  step="0.01"
                  value={line.quantity}
                  onChange={(e) =>
                    setPkgLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r))
                    )
                  }
                  placeholder="Qty"
                  className="sm:col-span-3"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRfqModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create RFQ Package</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
