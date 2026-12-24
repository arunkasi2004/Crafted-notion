import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CalendarDays, CheckCircle2, Receipt } from 'lucide-react';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { env, isSupabaseConfigured } from '@/lib/env';
import { formatCurrency } from '@/lib/format';

interface PortalPayload {
  kind: 'status';
  settings: { company_name?: string; currency?: string; phone?: string; email?: string };
  client: { name: string };
  project: { name: string; stage: string; start_date?: string | null; target_date?: string | null };
  milestones: Array<{ name: string; start_date: string; finish_date: string; percent_complete: number }>;
  pending_change_orders: number;
  invoices: Array<{ invoice_number: string; status: string; due_date: string; total_amount: number; paid_amount: number }>;
}

export function PublicPortalPage() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PortalPayload | null>(null);

  useEffect(() => {
    if (!token || token.length < 32) {
      setError('This client status link is invalid or incomplete.');
      setLoading(false);
      return;
    }
    if (!isSupabaseConfigured || !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      setError('Portal service is not configured yet.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    void fetch(`${env.VITE_SUPABASE_URL}/functions/v1/get-portal?token=${encodeURIComponent(token)}`, {
      headers: {
        apikey: env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
      },
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not load project status');
        return json as PortalPayload;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const currency = data?.settings?.currency ?? 'INR';

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CraftedNotionLogo />
          <Badge variant="outline">Client Project Portal</Badge>
        </div>

        {loading && <Skeleton className="h-64 w-full rounded-xl" />}

        {!loading && error && (
          <Card>
            <CardHeader>
              <CardTitle>Link Unavailable</CardTitle>
              <CardDescription>{error}</CardDescription>
            </CardHeader>
          </Card>
        )}

        {!loading && data && (
          <>
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardDescription>Welcome, {data.client.name}</CardDescription>
                    <CardTitle className="text-2xl">{data.project.name}</CardTitle>
                  </div>
                  <Badge variant="default">{data.project.stage}</Badge>
                </div>
                {(data.project.start_date || data.project.target_date) && (
                  <p className="text-xs text-muted-foreground">
                    {data.project.start_date ? `Start: ${data.project.start_date}` : ''}{' '}
                    {data.project.target_date ? `· Target Handover: ${data.project.target_date}` : ''}
                  </p>
                )}
              </CardHeader>
              {data.pending_change_orders > 0 && (
                <CardContent>
                  <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    You have {data.pending_change_orders} pending change order(s) sent for approval.
                  </p>
                </CardContent>
              )}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <CalendarDays className="h-5 w-5 text-[#D9232A]" /> Upcoming Site Milestones
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {data.milestones.length === 0 ? (
                  <p className="text-sm text-muted-foreground">All scheduled milestones are complete or pending update.</p>
                ) : (
                  data.milestones.map((m, idx) => (
                    <div key={idx} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
                      <div>
                        <p className="font-medium">{m.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.start_date} – {m.finish_date}
                        </p>
                      </div>
                      <Badge variant={m.percent_complete >= 100 ? 'success' : 'neutral'}>
                        {m.percent_complete >= 100 && <CheckCircle2 className="mr-1 h-3 w-3" />}
                        {m.percent_complete}%
                      </Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Receipt className="h-5 w-5 text-[#D9232A]" /> Invoices &amp; Payments
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {data.invoices.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No issued invoices yet.</p>
                ) : (
                  data.invoices.map((inv) => {
                    const balance = Math.max(0, Number(inv.total_amount) - Number(inv.paid_amount));
                    return (
                      <div key={inv.invoice_number} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm tabular-nums">
                        <div>
                          <p className="font-medium">{inv.invoice_number}</p>
                          <p className="text-xs text-muted-foreground">Due: {inv.due_date}</p>
                        </div>
                        <div className="text-right">
                          <Badge variant={inv.status === 'Paid' ? 'success' : inv.status === 'Overdue' ? 'warning' : 'outline'}>
                            {inv.status}
                          </Badge>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Balance: {formatCurrency(balance, currency)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
