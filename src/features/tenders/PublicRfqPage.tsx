import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { env, isSupabaseConfigured } from '@/lib/env';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { isRfqSubmissionOpen } from './schemas';

interface PublicRfqPayload {
  package: {
    id: string;
    package_number: string;
    title: string;
    trade: string;
    status: string;
    due_date: string | null;
    notes: string | null;
  };
  vendor: {
    id: string;
    name: string;
    contact_name: string | null;
  };
  invite: {
    id: string;
    submitted_at: string | null;
    is_locked: boolean;
  };
  settings: {
    company_name?: string;
    currency?: string;
    timezone?: string;
  };
  items: Array<{
    id: string;
    item_code: string;
    description: string;
    unit: string;
    quantity: number;
  }>;
  bids: Array<{
    rfq_item_id: string;
    unit_rate: number;
    lead_time_days: number;
    validity_days: number;
    exclusions: string | null;
    notes: string | null;
  }>;
}

export function PublicRfqPage() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicRfqPayload | null>(null);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [leadTime, setLeadTime] = useState('14');
  const [validityDays, setValidityDays] = useState('30');
  const [exclusions, setExclusions] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token || token.length < 32) {
      setError('This quote request link is invalid or incomplete.');
      setLoading(false);
      return;
    }
    if (!isSupabaseConfigured || !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      setError('Supabase environment is not configured.');
      setLoading(false);
      return;
    }

    fetch(`${env.VITE_SUPABASE_URL}/functions/v1/get-rfq?token=${encodeURIComponent(token)}`, {
      headers: {
        apikey: env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
      },
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not load quote request');
        const data = json as PublicRfqPayload;
        setPayload(data);
        const rateMap: Record<string, string> = {};
        for (const item of data.items) {
          const existing = data.bids.find((b) => b.rfq_item_id === item.id);
          rateMap[item.id] = existing ? String(existing.unit_rate) : '';
        }
        setRates(rateMap);
        if (data.bids[0]) {
          setLeadTime(String(data.bids[0].lead_time_days ?? 14));
          setValidityDays(String(data.bids[0].validity_days ?? 30));
          setExclusions(data.bids[0].exclusions ?? '');
        }
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [token]);

  const currency = payload?.settings?.currency ?? 'INR';
  const tz = payload?.settings?.timezone ?? 'Asia/Kolkata';

  const grandTotal = useMemo(() => {
    if (!payload) return 0;
    return payload.items.reduce(
      (sum, item) => sum + item.quantity * (Number(rates[item.id] ?? 0) || 0),
      0
    );
  }, [payload, rates]);

  const isOpen = payload
    ? isRfqSubmissionOpen({
        status: payload.package.status,
        dueDate: payload.package.due_date,
        isLocked: payload.invite.is_locked,
      })
    : false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload || !token || !env.VITE_SUPABASE_URL) return;
    setSubmitting(true);
    try {
      const bidsPayload = payload.items.map((item) => ({
        rfq_item_id: item.id,
        unit_rate: Number(rates[item.id] ?? 0) || 0,
      }));
      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/submit-rfq-bid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: env.VITE_SUPABASE_ANON_KEY ?? '',
          Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY ?? ''}`,
        },
        body: JSON.stringify({
          token,
          bids: bidsPayload,
          lead_time_days: Number(leadTime) || 14,
          validity_days: Number(validityDays) || 30,
          exclusions,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Submission failed');
      setPayload((prev) =>
        prev ? { ...prev, invite: { ...prev.invite, submitted_at: json.submitted_at } } : prev
      );
      toast.success('Quote submitted to studio');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <CraftedNotionLogo variant="auto" size="sm" />
          <Badge variant="outline">Vendor Quote Portal</Badge>
        </div>

        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : error ? (
          <Card>
            <CardHeader>
              <CardTitle>Quote Request Unavailable</CardTitle>
              <CardDescription>{error}</CardDescription>
            </CardHeader>
          </Card>
        ) : (
          payload && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {payload.package.package_number} · {payload.package.trade}
                      </p>
                      <CardTitle className="text-xl">{payload.package.title}</CardTitle>
                      <CardDescription>
                        Prepared for <strong>{payload.vendor.name}</strong>
                        {payload.package.due_date
                          ? ` · Due ${formatDateTimeToSecond(payload.package.due_date, tz)}`
                          : ''}
                      </CardDescription>
                    </div>
                    <Badge variant={isOpen ? 'success' : 'warning'}>
                      {isOpen ? 'Open for Quote' : 'Submissions Locked'}
                    </Badge>
                  </div>
                </CardHeader>
                {payload.invite.submitted_at && (
                  <CardContent className="pt-0">
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Last submitted {formatDateTimeToSecond(payload.invite.submitted_at, tz)}
                      </span>
                    </div>
                  </CardContent>
                )}
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Itemized Pricing ({payload.items.length} items)</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {payload.items.map((item) => {
                    const lineTotal = item.quantity * (Number(rates[item.id] ?? 0) || 0);
                    return (
                      <div key={item.id} className="rounded-xl border border-border p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs text-muted-foreground">{item.item_code}</p>
                            <p className="font-medium">{item.description}</p>
                          </div>
                          <span className="shrink-0 text-sm font-semibold tabular-nums">
                            {item.quantity} {item.unit}
                          </span>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 items-center">
                          <div>
                            <Label htmlFor={`rate-${item.id}`} className="text-xs">
                              Unit Rate ({currency})
                            </Label>
                            <Input
                              id={`rate-${item.id}`}
                              type="number"
                              step="0.01"
                              min="0"
                              inputMode="decimal"
                              disabled={!isOpen}
                              value={rates[item.id] ?? ''}
                              onChange={(e) =>
                                setRates((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              required
                            />
                          </div>
                          <div className="text-right text-sm tabular-nums">
                            <span className="text-xs text-muted-foreground block">Line Total</span>
                            <strong>{formatCurrency(lineTotal, currency)}</strong>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between border-t border-border pt-3 text-base font-bold tabular-nums">
                    <span>Quoted Total</span>
                    <span>{formatCurrency(grandTotal, currency)}</span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5 space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="rfq-lead">Delivery Lead Time (days)</Label>
                      <Input
                        id="rfq-lead"
                        type="number"
                        min="0"
                        disabled={!isOpen}
                        value={leadTime}
                        onChange={(e) => setLeadTime(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="rfq-valid">Quote Validity (days)</Label>
                      <Input
                        id="rfq-valid"
                        type="number"
                        min="1"
                        disabled={!isOpen}
                        value={validityDays}
                        onChange={(e) => setValidityDays(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="rfq-excl">Exclusions & Remarks</Label>
                    <Textarea
                      id="rfq-excl"
                      disabled={!isOpen}
                      value={exclusions}
                      onChange={(e) => setExclusions(e.target.value)}
                      placeholder="Specify taxes, unloading, or site scope exclusions…"
                    />
                  </div>
                  {isOpen ? (
                    <Button type="submit" className="w-full" disabled={submitting}>
                      {submitting ? 'Submitting Quote…' : 'Submit Quote'}
                    </Button>
                  ) : (
                    <div className="flex items-center justify-center gap-2 rounded-lg bg-secondary p-3 text-sm text-muted-foreground">
                      <Lock className="h-4 w-4" /> Submissions for this RFQ are closed.
                    </div>
                  )}
                </CardContent>
              </Card>
            </form>
          )
        )}
      </div>
    </div>
  );
}
