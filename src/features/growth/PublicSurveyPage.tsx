import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Star } from 'lucide-react';
import { toast } from 'sonner';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { env, isSupabaseConfigured } from '@/lib/env';

interface SurveyMeta {
  project: { id: string; name: string; stage: string };
  client: { id: string; name: string };
  already_submitted: boolean;
}

export function PublicSurveyPage() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<SurveyMeta | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token || token.length < 32) {
      setError('This handover survey link is invalid or incomplete.');
      setLoading(false);
      return;
    }
    if (!isSupabaseConfigured || !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      setError('Survey service is not configured yet.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    void fetch(`${env.VITE_SUPABASE_URL}/functions/v1/submit-survey?token=${encodeURIComponent(token)}`, {
      headers: {
        apikey: env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
      },
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not open survey');
        return json as SurveyMeta;
      })
      .then((payload) => {
        if (!cancelled) {
          setMeta(payload);
          setSubmitted(payload.already_submitted);
        }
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    try {
      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/submit-survey`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: env.VITE_SUPABASE_ANON_KEY ?? '',
          Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY ?? ''}`,
        },
        body: JSON.stringify({ token, rating, comment }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to submit survey');
      setSubmitted(true);
      toast.success('Thank you for your feedback!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not submit survey');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-lg space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CraftedNotionLogo />
          <Badge variant="outline">Handover Feedback</Badge>
        </div>

        {loading && <Skeleton className="h-56 w-full rounded-xl" />}

        {!loading && error && (
          <Card>
            <CardHeader>
              <CardTitle>Survey Unavailable</CardTitle>
              <CardDescription>{error}</CardDescription>
            </CardHeader>
          </Card>
        )}

        {!loading && meta && submitted && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" /> Feedback Received
              </CardTitle>
              <CardDescription>
                Thank you, {meta.client.name}, for sharing your handover experience for {meta.project.name}.
              </CardDescription>
            </CardHeader>
          </Card>
        )}

        {!loading && meta && !submitted && (
          <Card>
            <CardHeader>
              <CardTitle>How was your handover for {meta.project.name}?</CardTitle>
              <CardDescription>
                Hi {meta.client.name}, tap a star rating below and add any comments for our design studio.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Rate ${star} out of 5`}
                      onClick={() => setRating(star)}
                      className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
                        rating >= star
                          ? 'border-[#D9232A] bg-[#D9232A]/10 text-[#D9232A]'
                          : 'border-border text-muted-foreground'
                      }`}
                    >
                      <Star className={`h-6 w-6 ${rating >= star ? 'fill-current' : ''}`} />
                    </button>
                  ))}
                  <span className="ml-2 text-sm font-medium">{rating} / 5</span>
                </div>

                <Textarea
                  rows={4}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share highlights on design execution, finishes, or studio communication..."
                />

                <Button type="submit" disabled={saving} className="w-full min-h-[44px]">
                  {saving ? 'Submitting…' : 'Submit Handover Rating'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
