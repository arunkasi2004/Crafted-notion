import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { useAuth } from './authContext';
import { signupSchema, type SignupInput } from './schemas';

export function SignupPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
  });

  if (user) {
    return <Navigate to="/today" replace />;
  }

  const onSubmit = async (values: SignupInput) => {
    setServerError(null);
    if (!isSupabaseConfigured) {
      setServerError('Connect VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local first.');
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: {
          full_name: values.fullName,
        },
      },
    });

    if (error) {
      setServerError(error.message);
      return;
    }

    if (data.session) {
      toast.success('Account created! Welcome to Crafted Notion - Studio CRM.');
      navigate('/today', { replace: true });
      return;
    }

    setPendingConfirmation(true);
    toast.success('Account created. Check your email to confirm your address.');
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <CraftedNotionLogo variant="light" />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Create studio account</CardTitle>
            <CardDescription>
              The first user to register automatically becomes the Studio Owner.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {pendingConfirmation ? (
              <div className="space-y-4">
                <p className="text-base text-foreground">
                  Check your inbox to verify your email address, then sign in to open your studio.
                </p>
                <Link to="/login" className="block">
                  <Button className="w-full">Go to sign in</Button>
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                <div>
                  <Label htmlFor="signup-name">Full name</Label>
                  <Input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    placeholder="Ananya Rao"
                    {...register('fullName')}
                  />
                  {errors.fullName && (
                    <p className="mt-1 text-sm text-destructive">{errors.fullName.message}</p>
                  )}
                </div>

                <div>
                  <Label htmlFor="signup-email">Work email</Label>
                  <Input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    placeholder="ananya@craftednotion.com"
                    {...register('email')}
                  />
                  {errors.email && (
                    <p className="mt-1 text-sm text-destructive">{errors.email.message}</p>
                  )}
                </div>

                <div>
                  <Label htmlFor="signup-password">Password</Label>
                  <Input
                    id="signup-password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    {...register('password')}
                  />
                  {errors.password && (
                    <p className="mt-1 text-sm text-destructive">{errors.password.message}</p>
                  )}
                </div>

                {serverError && (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {serverError}
                  </p>
                )}

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? 'Creating account...' : 'Create account'}
                </Button>
              </form>
            )}

            <p className="mt-5 text-center text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
