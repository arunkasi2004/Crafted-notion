import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2 } from 'lucide-react';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { env } from '@/lib/env';
import { publicEnquirySchema, type PublicEnquiryInput } from './schemas';

interface PublicFormMeta {
  id: string;
  slug: string;
  title: string;
  description: string;
  default_project_type: string;
  thank_you_message: string;
}

export function PublicEnquiryPage() {
  const { formId = 'studio' } = useParams<{ formId: string }>();
  const [formMeta, setFormMeta] = useState<PublicFormMeta | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PublicEnquiryInput>({
    resolver: zodResolver(publicEnquirySchema),
    defaultValues: {
      projectType: 'Full Home Interior',
      website_hp: '',
    },
  });

  useEffect(() => {
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) return;
    const url = `${env.VITE_SUPABASE_URL}/functions/v1/submit-enquiry?formId=${encodeURIComponent(formId)}`;
    fetch(url, {
      headers: {
        apikey: env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.form) {
          setFormMeta(data.form as PublicFormMeta);
        }
      })
      .catch(() => {
        // Fallback to default copy if edge function is unreachable
      });
  }, [formId]);

  const onSubmit = async (values: PublicEnquiryInput) => {
    setServerError(null);
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      setServerError('Enquiry service is not configured yet.');
      return;
    }

    try {
      const response = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/submit-enquiry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: env.VITE_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          formId,
          ...values,
        }),
      });

      const body = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) {
        setServerError(body.error ?? 'Could not submit your enquiry. Please try again.');
        return;
      }

      setSubmittedMessage(
        body.message ??
          formMeta?.thank_you_message ??
          'Thank you! We received your enquiry and will connect with you shortly.'
      );
    } catch {
      setServerError('Network error submitting enquiry. Please try again.');
    }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-8 md:py-12">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex justify-center">
          <CraftedNotionLogo variant="light" />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {formMeta?.title ?? 'Design your space with Crafted Notion'}
            </CardTitle>
            <CardDescription>
              {formMeta?.description ??
                'Share your project details below and one of our designers will reach out shortly.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {submittedMessage ? (
              <div className="flex flex-col items-center gap-3 py-6 text-center">
                <CheckCircle2 className="h-12 w-12 text-emerald-600" />
                <p className="text-lg font-semibold text-foreground">Enquiry received</p>
                <p className="text-base text-muted-foreground">{submittedMessage}</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                {/* Hidden spam honeypot field */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="website_hp">Website</label>
                  <input
                    id="website_hp"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    {...register('website_hp')}
                  />
                </div>

                <div>
                  <Label htmlFor="enq-name">Your name *</Label>
                  <Input id="enq-name" placeholder="Aarav Kapoor" {...register('name')} />
                  {errors.name && (
                    <p className="mt-1 text-sm text-destructive">{errors.name.message}</p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="enq-phone">Phone number</Label>
                    <Input id="enq-phone" placeholder="+91 98765 43210" {...register('phone')} />
                    {errors.phone && (
                      <p className="mt-1 text-sm text-destructive">{errors.phone.message}</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="enq-email">Email</Label>
                    <Input
                      id="enq-email"
                      type="email"
                      placeholder="aarav@example.com"
                      {...register('email')}
                    />
                    {errors.email && (
                      <p className="mt-1 text-sm text-destructive">{errors.email.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="enq-type">Project type</Label>
                    <Select id="enq-type" {...register('projectType')}>
                      <option value="Full Home Interior">Full Home Interior</option>
                      <option value="Kitchen & Wardrobe">Kitchen & Wardrobe</option>
                      <option value="Renovation">Renovation</option>
                      <option value="Commercial / Office">Commercial / Office</option>
                      <option value="Design Consultation">Design Consultation</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="enq-city">City</Label>
                    <Input id="enq-city" placeholder="Bengaluru" {...register('city')} />
                  </div>
                </div>

                <div>
                  <Label htmlFor="enq-budget">Approximate budget</Label>
                  <Input
                    id="enq-budget"
                    type="number"
                    min="0"
                    placeholder="Optional"
                    {...register('roughBudget')}
                  />
                </div>

                <div>
                  <Label htmlFor="enq-notes">Tell us about your space</Label>
                  <Textarea
                    id="enq-notes"
                    placeholder="Property size, timeline, or rooms you want designed"
                    {...register('notes')}
                  />
                </div>

                {serverError && (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {serverError}
                  </p>
                )}

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? 'Submitting...' : 'Send enquiry'}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
