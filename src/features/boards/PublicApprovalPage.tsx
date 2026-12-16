import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { env } from '@/lib/env';

interface PublicBoardPayload {
  kind: 'board';
  board: {
    id: string;
    title: string;
    notes: string | null;
    swatches: Array<{ hex: string; label: string }>;
  };
  project: { name: string; site_address: string | null } | null;
  selections: Array<{
    id: string;
    quantity: number;
    status: string;
    change_rounds: number;
    client_comment: string | null;
    products?: {
      name: string;
      sku: string;
      finish: string | null;
      dimensions: string | null;
      price_unit: string;
    } | null;
  }>;
  images: Array<{ id: string; caption: string | null; url: string }>;
  signature: { signer_name: string; decision: string; signed_at: string } | null;
  company: { company_name: string };
}

export function PublicApprovalPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicBoardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signerName, setSignerName] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const loadDoc = async () => {
    if (token.trim().length < 32) {
      setError('Invalid or incomplete approval link.');
      setLoading(false);
      return;
    }
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      setError('Approval service is not configured.');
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
        setError(body.error ?? 'Board not found.');
      } else {
        setData(body as PublicBoardPayload);
      }
    } catch {
      setError('Could not load approval page.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDoc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const submitDecision = async (decision: 'accepted' | 'changes_requested') => {
    if (signerName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (decision === 'changes_requested' && !comment.trim()) {
      setError('Please add a short comment describing the requested changes.');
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
          kind: 'board',
          token,
          signerName: signerName.trim(),
          decision,
          comment: comment.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Could not record response.');
        return;
      }
      setDoneMessage(
        decision === 'accepted'
          ? 'Thank you! Your selections have been approved.'
          : 'Your change request has been sent to the designer.'
      );
      await loadDoc();
    } catch {
      setError('Network error submitting approval.');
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

  return (
    <main className="min-h-screen bg-background px-4 py-8 md:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <CraftedNotionLogo variant="light" />
          <Badge variant="outline">Design Approval</Badge>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{data.board.title}</CardTitle>
            <CardDescription>
              {data.company.company_name}
              {data.project?.name ? ` · ${data.project.name}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {data.board.notes && <p className="text-base text-muted-foreground">{data.board.notes}</p>}

            {data.board.swatches?.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {data.board.swatches.map((sw, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm"
                  >
                    <span
                      className="h-4 w-4 rounded-full border border-border"
                      style={{ backgroundColor: sw.hex }}
                    />
                    {sw.label}
                  </span>
                ))}
              </div>
            )}

            {data.images.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {data.images.map((img) => (
                  <img
                    key={img.id}
                    src={img.url}
                    alt={img.caption ?? 'Board reference'}
                    className="h-36 w-full rounded-lg border border-border object-cover"
                  />
                ))}
              </div>
            )}

            <div className="space-y-2">
              <p className="font-semibold">Selected Products</p>
              {data.selections.map((sel) => (
                <div
                  key={sel.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3.5"
                >
                  <div>
                    <p className="font-semibold">{sel.products?.name ?? 'Item'}</p>
                    <p className="text-sm text-muted-foreground">
                      Qty: {sel.quantity} {sel.products?.price_unit ?? 'unit'}
                      {sel.products?.finish ? ` · ${sel.products.finish}` : ''}
                    </p>
                  </div>
                  <Badge>{sel.status}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your Approval</CardTitle>
            <CardDescription>
              Approve these selections or request changes with a comment.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {doneMessage && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <span>{doneMessage}</span>
              </div>
            )}

            <div>
              <Label htmlFor="ap-name">Your name *</Label>
              <Input
                id="ap-name"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder="Type your full name"
              />
            </div>

            <div>
              <Label htmlFor="ap-comment">Comments (required if requesting changes)</Label>
              <Textarea
                id="ap-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Notes on finishes, colours, or substitutions"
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
                onClick={() => void submitDecision('accepted')}
              >
                Approve Selections
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => void submitDecision('changes_requested')}
              >
                Request Changes
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
