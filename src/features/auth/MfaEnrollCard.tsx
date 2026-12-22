import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';

interface VerifiedFactor {
  id: string;
  friendly_name?: string;
}

export function MfaEnrollCard() {
  const [factors, setFactors] = useState<VerifiedFactor[]>([]);
  const [enrolling, setEnrolling] = useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const loadFactors = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (!error && data?.totp) {
      setFactors(
        data.totp
          .filter((f) => f.status === 'verified')
          .map((f) => ({ id: f.id, friendly_name: f.friendly_name }))
      );
    }
  }, []);

  useEffect(() => {
    void loadFactors();
  }, [loadFactors]);

  const handleStartEnroll = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Crafted Notion Authenticator',
      });
      if (error) throw error;
      setEnrolling({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setCode('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start 2FA setup');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrolling || !code.trim()) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enrolling.factorId,
        code: code.trim(),
      });
      if (error) throw error;
      setEnrolling(null);
      setCode('');
      await loadFactors();
      toast.success('Two-factor authentication enabled');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid authenticator code');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (factorId: string) => {
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      await loadFactors();
      toast.success('Two-factor authentication disabled');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not disable 2FA');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-secondary/30 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold text-foreground">Two-Factor Sign-In (TOTP)</span>
        </div>
        <Badge variant={factors.length > 0 ? 'success' : 'outline'}>
          {factors.length > 0 ? 'Enabled' : 'Optional'}
        </Badge>
      </div>

      {factors.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Authenticator app is active on this account.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void handleDisable(factors[0].id)}
          >
            <ShieldOff className="h-4 w-4" />
            <span>Disable 2FA</span>
          </Button>
        </div>
      ) : enrolling ? (
        <form onSubmit={handleVerifyEnroll} className="space-y-3">
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card p-3">
            <img
              src={enrolling.qrCode}
              alt="Scan TOTP QR code with authenticator app"
              className="h-36 w-36 rounded-md bg-white p-1"
            />
            <p className="text-xs text-muted-foreground text-center break-all">
              Manual key: <code className="font-mono text-foreground">{enrolling.secret}</code>
            </p>
          </div>
          <div>
            <Label htmlFor="mfa-verify-code" className="text-xs">
              6-digit verification code
            </Label>
            <Input
              id="mfa-verify-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setEnrolling(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy || code.trim().length < 6}>
              Verify &amp; enable
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Protect your studio login with Google Authenticator or 1Password.
          </p>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void handleStartEnroll()}>
            Set up 2FA
          </Button>
        </div>
      )}
    </div>
  );
}
