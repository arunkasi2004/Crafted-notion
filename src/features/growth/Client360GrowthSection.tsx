import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, HeartPulse, Link2Off, MessageSquarePlus, Plus, Star } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useClient360Growth } from './hooks';
import { generateSecureToken, type ClientTouchpointRow } from './schemas';

export function Client360GrowthSection({
  clientId,
  projects,
  currency,
}: {
  clientId: string;
  projects: Array<{ id: string; name: string }>;
  currency: string;
}) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const queryClient = useQueryClient();

  const {
    healthQuery,
    touchpointsQuery,
    promisesQuery,
    portalLinksQuery,
    clientSurveysQuery,
  } = useClient360Growth(clientId);

  const health = healthQuery.data ?? 'Good';
  const touchpoints = useMemo(() => touchpointsQuery.data ?? [], [touchpointsQuery.data]);
  const promises = useMemo(() => promisesQuery.data ?? [], [promisesQuery.data]);
  const portalLinks = useMemo(() => portalLinksQuery.data ?? [], [portalLinksQuery.data]);
  const surveys = useMemo(() => clientSurveysQuery.data ?? [], [clientSurveysQuery.data]);

  const [tpKind, setTpKind] = useState<ClientTouchpointRow['kind']>('Call');
  const [tpSummary, setTpSummary] = useState('');
  const [promiseDate, setPromiseDate] = useState(new Date().toISOString().slice(0, 10));
  const [promiseAmount, setPromiseAmount] = useState('');
  const [linkProjectId, setLinkProjectId] = useState(projects[0]?.id ?? '');

  const handleAddTouchpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tpSummary.trim()) {
      toast.error('Enter a touchpoint summary');
      return;
    }
    const { error } = await supabase.from('client_touchpoints').insert({
      client_id: clientId,
      project_id: projects[0]?.id ?? null,
      kind: tpKind,
      summary: tpSummary.trim(),
      logged_by: user?.id ?? null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setTpSummary('');
    void queryClient.invalidateQueries({ queryKey: ['client_touchpoints', clientId] });
    void queryClient.invalidateQueries({ queryKey: ['client_health', clientId] });
    toast.success('Touchpoint logged');
  };

  const handleAddPromise = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(promiseAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a positive promised amount');
      return;
    }
    const { error } = await supabase.from('collection_promises').insert({
      client_id: clientId,
      promised_date: promiseDate,
      promised_amount: amt,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setPromiseAmount('');
    void queryClient.invalidateQueries({ queryKey: ['collection_promises', clientId] });
    void queryClient.invalidateQueries({ queryKey: ['client_health', clientId] });
    toast.success('Collection promise recorded');
  };

  const handleUpdatePromise = async (id: string, status: 'Kept' | 'Broken') => {
    const { error } = await supabase.from('collection_promises').update({ status }).eq('id', id);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['collection_promises', clientId] });
    void queryClient.invalidateQueries({ queryKey: ['client_health', clientId] });
    toast.success(`Promise marked ${status}`);
  };

  const handleCreatePortalLink = async (kind: 'status' | 'survey') => {
    const projId = linkProjectId || projects[0]?.id;
    if (!projId) {
      toast.error('Create a project for this client before issuing a portal link');
      return;
    }
    const token = generateSecureToken(kind === 'status' ? 'st_' : 'sv_');
    const { error } = await supabase.from('portal_links').insert({
      project_id: projId,
      client_id: clientId,
      link_kind: kind,
      secret_token: token,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    const url = `${window.location.origin}/${kind === 'status' ? 's' : 'f'}/${token}`;
    void navigator.clipboard?.writeText(url);
    void queryClient.invalidateQueries({ queryKey: ['portal_links', clientId] });
    toast.success(`${kind === 'status' ? 'Status Portal' : 'Handover Survey'} link generated & copied`);
  };

  const handleRevokeLink = async (id: string) => {
    const { error } = await supabase
      .from('portal_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['portal_links', clientId] });
    toast.success('Portal link revoked');
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <HeartPulse className="h-5 w-5 text-[#D9232A]" />
                Client Health &amp; Touchpoints
              </CardTitle>
              <CardDescription>Tracks overdue risk, promises, and communication cadence.</CardDescription>
            </div>
            <Badge
              variant={health === 'Good' ? 'success' : health === 'Watch' ? 'warning' : 'default'}
            >
              Health: {health}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={(e) => void handleAddTouchpoint(e)} className="flex flex-wrap gap-2">
              <Select
                className="w-32"
                value={tpKind}
                onChange={(e) => setTpKind(e.target.value as ClientTouchpointRow['kind'])}
              >
                <option value="Call">Call</option>
                <option value="Email">Email</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Meeting">Meeting</option>
                <option value="Site Walk">Site Walk</option>
                <option value="Note">Note</option>
              </Select>
              <Input
                className="flex-1 min-w-[160px]"
                value={tpSummary}
                onChange={(e) => setTpSummary(e.target.value)}
                placeholder="Log check-in summary..."
              />
              <Button type="submit" size="sm">
                <MessageSquarePlus className="mr-1.5 h-3.5 w-3.5" /> Log
              </Button>
            </form>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {touchpoints.length === 0 ? (
                <p className="text-xs text-muted-foreground">No touchpoints logged yet.</p>
              ) : (
                touchpoints.map((tp) => (
                  <div key={tp.id} className="rounded border border-border p-2 text-xs">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline">{tp.kind}</Badge>
                      <span className="text-muted-foreground">{tp.touched_at.slice(0, 10)}</span>
                    </div>
                    <p className="mt-1">{tp.summary}</p>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Client Portals (`/s/:token`) &amp; Handover Survey (`/f/:token`)</CardTitle>
            <CardDescription>Share revocable read-only milestone status or collect 1–5 handover CSAT.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                className="flex-1 min-w-[160px]"
                value={linkProjectId || projects[0]?.id || ''}
                onChange={(e) => setLinkProjectId(e.target.value)}
              >
                {projects.length === 0 ? (
                  <option value="">No project yet</option>
                ) : (
                  projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))
                )}
              </Select>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCreatePortalLink('status')}>
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Status Link
              </Button>
              <Button type="button" size="sm" onClick={() => void handleCreatePortalLink('survey')}>
                <Star className="mr-1.5 h-3.5 w-3.5" /> Survey Link
              </Button>
            </div>

            <div className="space-y-2 max-h-40 overflow-y-auto">
              {portalLinks.map((pl) => {
                const path = `/${pl.link_kind === 'status' ? 's' : 'f'}/${pl.secret_token}`;
                const fullUrl = `${window.location.origin}${path}`;
                return (
                  <div key={pl.id} className="flex items-center justify-between gap-2 rounded border border-border p-2 text-xs">
                    <div className="truncate">
                      <Badge variant={pl.revoked_at ? 'warning' : 'success'} className="mr-2">
                        {pl.link_kind === 'status' ? 'Status' : 'Survey'} {pl.revoked_at ? '(Revoked)' : ''}
                      </Badge>
                      <span className="font-mono text-muted-foreground">{path}</span>
                    </div>
                    {!pl.revoked_at && (
                      <div className="flex gap-1 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            void navigator.clipboard?.writeText(fullUrl);
                            toast.success('Link copied');
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleRevokeLink(pl.id)}
                        >
                          <Link2Off className="h-3.5 w-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {surveys.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-2">
                <p className="text-xs font-semibold">Handover Survey Feedback</p>
                {surveys.map((sv) => (
                  <div key={sv.id} className="text-xs text-muted-foreground">
                    <strong>{sv.rating}/5</strong> — {sv.comment || 'No comment'} ({sv.submitted_at.slice(0, 10)})
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Collection Promises ({promises.length})</CardTitle>
            <CardDescription>Track committed client payment dates; broken promises alert Today &amp; Client Health.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={(e) => void handleAddPromise(e)} className="flex flex-wrap gap-2">
              <Input type="date" className="w-40" value={promiseDate} onChange={(e) => setPromiseDate(e.target.value)} />
              <Input
                type="number"
                step="0.01"
                className="w-40"
                value={promiseAmount}
                onChange={(e) => setPromiseAmount(e.target.value)}
                placeholder="Promised amount"
              />
              <Button type="submit" size="sm">
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Record Promise
              </Button>
            </form>

            <div className="space-y-2">
              {promises.map((pr) => (
                <div key={pr.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2.5 text-xs">
                  <div className="tabular-nums">
                    <span className="font-semibold">{formatCurrency(pr.promised_amount, currency)}</span>
                    <span className="ml-2 text-muted-foreground">by {pr.promised_date}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={pr.status === 'Kept' ? 'success' : pr.status === 'Broken' ? 'warning' : 'neutral'}>
                      {pr.status}
                    </Badge>
                    {pr.status === 'Open' && (
                      <>
                        <Button type="button" size="sm" variant="outline" onClick={() => void handleUpdatePromise(pr.id, 'Kept')}>
                          Kept
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => void handleUpdatePromise(pr.id, 'Broken')}>
                          Broken
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
