import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { isSupabaseConfigured } from '@/lib/env';
import { canAccessPath } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { AuthEditorialShell } from './AuthEditorialShell';
import { useAuth } from './authContext';
import { loginSchema, type LoginInput } from './schemas';

export function LoginPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<{ factorId: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  const requestedFrom = (location.state as { from?: string } | null)?.from ?? '/today';
  const from = profile?.role
    ? canAccessPath(profile.role, requestedFrom)
      ? requestedFrom
      : '/today'
    : requestedFrom;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  if (user && !mfaChallenge) {
    return <Navigate to={from} replace />;
  }

  const onSubmit = async (values: LoginInput) => {
    setServerError(null);
    if (!isSupabaseConfigured) {
      setServerError('Connect VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local first.');
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error) {
      setServerError(error.message);
      return;
    }

    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
      const { data: factorData } = await supabase.auth.mfa.listFactors();
      const verified = factorData?.totp?.find((f) => f.status === 'verified');
      if (verified) {
        setMfaChallenge({ factorId: verified.id });
        return;
      }
    }

    toast.success('Signed in to Crafted Notion - Studio CRM');
    navigate(from, { replace: true });
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge || !mfaCode.trim()) return;
    setServerError(null);
    setMfaBusy(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaChallenge.factorId,
        code: mfaCode.trim(),
      });
      if (error) throw error;
      setMfaChallenge(null);
      toast.success('Signed in to Crafted Notion - Studio CRM');
      navigate(from, { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setMfaBusy(false);
    }
  };

  return (
    <AuthEditorialShell>
      <Card className="shadow-[0_12px_32px_-16px_rgba(10,10,10,0.16)]">
        <CardHeader>
          <h1 className="font-sans text-2xl font-semibold tracking-tight">
            Sign in to your studio
          </h1>
          <CardDescription>
            Access leads, site visits, proposals, and active projects.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!isSupabaseConfigured && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-primary/30 bg-accent p-3 text-sm text-accent-foreground"
            >
              Supabase environment variables are not configured yet. Add{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to{' '}
              <code className="font-mono">.env.local</code>.
            </div>
          )}

          {mfaChallenge ? (
            <form onSubmit={handleMfaVerify} className="space-y-4">
              <div>
                <Label htmlFor="login-mfa">Authenticator code (6 digits)</Label>
                <Input
                  id="login-mfa"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                />
              </div>
              {serverError && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {serverError}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={mfaBusy || mfaCode.trim().length < 6}>
                {mfaBusy ? 'Verifying…' : 'Verify code'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div>
                <Label htmlFor="login-email">Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@craftednotion.com"
                  {...register('email')}
                />
                {errors.email && (
                  <p className="mt-1 text-sm text-destructive">{errors.email.message}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="login-password">Password</Label>
                  <Link
                    to="/reset-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <PasswordInput
                  id="login-password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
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
                {isSubmitting ? 'Signing in...' : 'Sign in'}
              </Button>
            </form>
          )}

          <p className="mt-5 text-center text-sm text-muted-foreground">
            Setting up a new studio?{' '}
            <Link to="/signup" className="font-semibold text-primary hover:underline">
              Create account
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthEditorialShell>
  );
}
