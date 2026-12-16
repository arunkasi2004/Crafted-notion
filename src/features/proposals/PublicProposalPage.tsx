import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { env } from '@/lib/env';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';

interface PublicProposalResponse {
  proposal: {
    id: string;
    version: number;
    status: string;
    title: string;
    deposit_type: 'percent' | 'flat';
    deposit_value: number;
    terms: string | null;
    subtotal: number;
    tax_amount: number;
    total_amount: number;
  };
  project: {
    name: string;
    site_address: string | null;
    project_type: string;
    size: string | null;
    client_name: string | null;
  } | null;
  items: Array<{
    id: string;
    kind: string;
    description: string;
    quantity: number;
    unit: string;
    unit_price: number;
    markup_percent: number;
    line_total: number;
  }>;
  signature: {
    signer_name: string;
    decision: string;
    signed_at: string;
  } | null;
  company: {
    company_name: string;
    address?: string;
    phone?: string;
    email?: string;
    currency: string;
    timezone: string;
  };
}

export function PublicProposalPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicProposalResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signerName, setSignerName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadProposal = async () => {
    if (token.trim().length < 32) {
      setError('Invalid or incomplete proposal link.');
      setLoading(false);
      return;
    }

    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      setError('Proposal service is not configured.');
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(
        `${env.VITE_SUPABASE_URL}/functions/v1/get-public-doc?token=${encodeURIComponent(token)}`,
        {
          headers: {
            apikey: env.VITE_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
          },
        }
      );
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Proposal unavailable.');
      } else {
        setData(body as PublicProposalResponse);
      }
    } catch {
      setError('Could not load proposal. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProposal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleDecision = async (decision: 'accepted' | 'declined') => {
    if (signerName.trim().length < 2) {
      setError('Please type your full name before signing.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/sign-public-doc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: env.VITE_SUPABASE_ANON_KEY!,
          Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY!}`,
        },
        body: JSON.stringify({
          token,
          signerName: signerName.trim(),
          decision,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Could not record signature.');
        return;
      }
      await loadProposal();
    } catch {
      setError('Network error while recording signature.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 space-y-4">
        <Skeleton className="h-12 w-48" />
        <Skeleton className="h-64 w-full" />
      </main>
    );
  }

  if (error && !data) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center space-y-6">
        <div className="flex justify-center">
          <CraftedNotionLogo variant="light" />
        </div>
        <Card>
          <CardContent className="py-10">
            <p className="text-base text-destructive font-medium">{error}</p>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!data) return null;

  const { proposal, project, items, signature, company } = data;
  const currency = company.currency || 'INR';
  const depositAmount =
    proposal.deposit_type === 'percent'
      ? (Number(proposal.total_amount) * Number(proposal.deposit_value)) / 100
      : Number(proposal.deposit_value);

  return (
    <main className="min-h-screen bg-background px-4 py-8 md:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <CraftedNotionLogo variant="light" />
          <Badge>{proposal.status}</Badge>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {proposal.title} (v{proposal.version})
            </CardTitle>
            <CardDescription>
              Prepared by {company.company_name}
              {project?.client_name ? ` for ${project.client_name}` : ''}
              {project?.site_address ? ` · ${project.site_address}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="divide-y divide-border rounded-lg border border-border">
              {items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-4 p-4">
                  <div>
                    <p className="font-semibold text-foreground">{item.description}</p>
                    <p className="text-sm text-muted-foreground">
                      {item.quantity} {item.unit}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(item.line_total, currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex justify-between text-base">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="tabular-nums">{formatCurrency(proposal.subtotal, currency)}</span>
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted-foreground">Tax</span>
                <span className="tabular-nums">{formatCurrency(proposal.tax_amount, currency)}</span>
              </div>
              <div className="flex justify-between text-xl font-bold pt-2 border-t border-border">
                <span>Total</span>
                <span className="tabular-nums">
                  {formatCurrency(proposal.total_amount, currency)}
                </span>
              </div>
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>Booking deposit required on acceptance</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {formatCurrency(depositAmount, currency)}
                </span>
              </div>
            </div>

            {proposal.terms && (
              <div className="rounded-lg border border-border bg-secondary/35 p-4 space-y-1">
                <p className="text-sm font-semibold">Terms & Payment Schedule</p>
                <p className="text-sm text-muted-foreground whitespace-pre-line">
                  {proposal.terms}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {signature || proposal.status !== 'Sent' ? (
          <Card>
            <CardContent className="flex items-center gap-3 p-6">
              {signature?.decision === 'declined' || proposal.status === 'Declined' ? (
                <XCircle className="h-8 w-8 text-destructive shrink-0" />
              ) : (
                <CheckCircle2 className="h-8 w-8 text-emerald-600 shrink-0" />
              )}
              <div>
                <p className="font-semibold text-foreground">
                  {signature
                    ? `Signed (${signature.decision}) by ${signature.signer_name}`
                    : `Status: ${proposal.status}`}
                </p>
                {signature && (
                  <p className="text-sm text-muted-foreground">
                    Signed at {formatDateTimeToSecond(signature.signed_at, company.timezone)}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Accept & Sign Online</CardTitle>
              <CardDescription>
                Type your full legal name below to accept or decline this proposal.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="signer-name">Full name *</Label>
                <Input
                  id="signer-name"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Type your full name"
                />
              </div>

              {error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  className="flex-1"
                  disabled={submitting}
                  onClick={() => void handleDecision('accepted')}
                >
                  {submitting ? 'Recording...' : 'Accept & Sign Proposal'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => void handleDecision('declined')}
                >
                  Decline
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
