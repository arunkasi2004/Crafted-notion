import { lazy, Suspense, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Check,
  Copy,
  Database,
  ExternalLink,
  ListChecks,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { MfaEnrollCard } from '@/features/auth/MfaEnrollCard';
import { formatRoleLabel, supabase, type UserRole } from '@/lib/supabase';
import {
  DEFAULT_SETTINGS,
  useLookupValues,
  useSettings,
  useTeamProfiles,
  useUpdateSettings,
  useUpdateTeamProfile,
} from './hooks';
import { ProposalTemplatesCard } from './ProposalTemplatesCard';
import { StudioOpsSection } from './StudioOpsSection';
import { TradesSection } from './TradesSection';
import { inviteMemberSchema, type LookupKind } from './schemas';

const RoleEditorCard = lazy(() =>
  import('@/features/rbac/RoleEditorCard').then((m) => ({ default: m.RoleEditorCard }))
);

const LOOKUP_KINDS: Array<{ kind: LookupKind; label: string }> = [
  { kind: 'source', label: 'Lead sources' },
  { kind: 'lost_reason', label: 'Lost reasons' },
  { kind: 'project_stage', label: 'Project stages' },
  { kind: 'trade', label: 'Trades' },
  { kind: 'product_category', label: 'Product categories' },
];

const SETTINGS_TABS = [
  { id: 'studio', label: 'Studio & Routing', icon: Building2 },
  { id: 'team', label: 'Team & Roles', icon: Users },
  { id: 'templates', label: 'Templates & Lists', icon: ListChecks },
  { id: 'data', label: 'Data & Audit', icon: Database },
  { id: 'security', label: 'Security', icon: ShieldCheck },
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number]['id'];

export function SettingsPage() {
  const { profile } = useAuth();
  const isOwner = profile?.role === 'owner';
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<SettingsTab>('studio');
  const { data: settings, isLoading: settingsLoading } = useSettings();
  const updateSettings = useUpdateSettings();
  const { data: team = [], isLoading: teamLoading } = useTeamProfiles();
  const updateTeamProfile = useUpdateTeamProfile();

  const [selectedKind, setSelectedKind] = useState<LookupKind>('source');
  const { data: lookups = [] } = useLookupValues(selectedKind);
  const [newLookupLabel, setNewLookupLabel] = useState('');

  const { data: enquiryForm } = useQuery({
    queryKey: ['enquiry_forms', 'studio'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('enquiry_forms')
        .select('*')
        .is('archived_at', null)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; slug: string; title: string } | null;
    },
  });

  const [companyForm, setCompanyForm] = useState({
    company_name: DEFAULT_SETTINGS.company_name,
    address: '',
    phone: '',
    email: '',
    currency: DEFAULT_SETTINGS.currency,
    state: DEFAULT_SETTINGS.state,
    timezone: DEFAULT_SETTINGS.timezone,
    round_robin_enabled: DEFAULT_SETTINGS.round_robin_enabled,
    tax_mode: DEFAULT_SETTINGS.tax_mode,
    invoice_prefix: DEFAULT_SETTINGS.invoice_prefix,
    flat_percent: String(DEFAULT_SETTINGS.tax_rates?.flat_percent ?? 18),
    cgst_percent: String(DEFAULT_SETTINGS.tax_rates?.cgst_percent ?? 9),
    sgst_percent: String(DEFAULT_SETTINGS.tax_rates?.sgst_percent ?? 9),
    igst_percent: String(DEFAULT_SETTINGS.tax_rates?.igst_percent ?? 18),
    measurement_unit: DEFAULT_SETTINGS.measurement_unit ?? 'sqft',
    small_max_sqft: '500',
    medium_max_sqft: '1500',
    office_start: '10:00',
    office_end: '19:00',
    digest_time: '10:00',
    first_response: DEFAULT_SETTINGS.whatsapp_templates.first_response,
    follow_up: DEFAULT_SETTINGS.whatsapp_templates.follow_up,
    site_visit_confirm: DEFAULT_SETTINGS.whatsapp_templates.site_visit_confirm,
  });

  useEffect(() => {
    if (!settings) return;
    setCompanyForm({
      company_name: settings.company_name,
      address: settings.address ?? '',
      phone: settings.phone ?? '',
      email: settings.email ?? '',
      currency: settings.currency,
      state: settings.state,
      timezone: settings.timezone,
      round_robin_enabled: settings.round_robin_enabled,
      tax_mode: settings.tax_mode ?? 'gst_split',
      invoice_prefix: settings.invoice_prefix ?? DEFAULT_SETTINGS.invoice_prefix,
      flat_percent: String(settings.tax_rates?.flat_percent ?? 18),
      cgst_percent: String(settings.tax_rates?.cgst_percent ?? 9),
      sgst_percent: String(settings.tax_rates?.sgst_percent ?? 9),
      igst_percent: String(settings.tax_rates?.igst_percent ?? 18),
      measurement_unit: settings.measurement_unit ?? 'sqft',
      small_max_sqft: String(settings.size_thresholds?.small_max_sqft ?? 500),
      medium_max_sqft: String(settings.size_thresholds?.medium_max_sqft ?? 1500),
      office_start: settings.office_hours?.start ?? '10:00',
      office_end: settings.office_hours?.end ?? '19:00',
      digest_time: settings.digest_time ?? '10:00',
      first_response:
        settings.whatsapp_templates?.first_response ??
        DEFAULT_SETTINGS.whatsapp_templates.first_response,
      follow_up:
        settings.whatsapp_templates?.follow_up ?? DEFAULT_SETTINGS.whatsapp_templates.follow_up,
      site_visit_confirm:
        settings.whatsapp_templates?.site_visit_confirm ??
        DEFAULT_SETTINGS.whatsapp_templates.site_visit_confirm,
    });
  }, [settings]);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteData, setInviteData] = useState({
    fullName: '',
    email: '',
    role: 'designer' as UserRole,
    labourRatePerHour: '0',
  });
  const [inviteLoading, setInviteLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const addLookup = useMutation({
    mutationFn: async () => {
      const label = newLookupLabel.trim();
      if (!label) throw new Error('Enter a label');
      const { error } = await supabase.from('lookup_values').insert({
        kind: selectedKind,
        label,
        sort_order: (lookups.length + 1) * 10,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setNewLookupLabel('');
      void queryClient.invalidateQueries({ queryKey: ['lookup_values'] });
      toast.success('Option added');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const archiveLookup = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('lookup_values')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ['lookup_values'] });
      toast('Option archived', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: async () => {
            await supabase.from('lookup_values').update({ archived_at: null }).eq('id', id);
            void queryClient.invalidateQueries({ queryKey: ['lookup_values'] });
          },
        },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleSaveCompany = async () => {
    if (!settings) return;
    await updateSettings.mutateAsync({
      id: settings.id,
      company_name: companyForm.company_name.trim() || 'Crafted Notion',
      address: companyForm.address.trim() || null,
      phone: companyForm.phone.trim() || null,
      email: companyForm.email.trim() || null,
      currency: companyForm.currency.trim().toUpperCase(),
      state: companyForm.state.trim(),
      timezone: companyForm.timezone.trim(),
      round_robin_enabled: companyForm.round_robin_enabled,
      tax_mode: companyForm.tax_mode,
      invoice_prefix: companyForm.invoice_prefix.trim().toUpperCase() || 'CN',
      tax_rates: {
        flat_percent: Number(companyForm.flat_percent || 18),
        cgst_percent: Number(companyForm.cgst_percent || 9),
        sgst_percent: Number(companyForm.sgst_percent || 9),
        igst_percent: Number(companyForm.igst_percent || 18),
      },
      measurement_unit: companyForm.measurement_unit,
      size_thresholds: {
        small_max_sqft: Number(companyForm.small_max_sqft || 500),
        medium_max_sqft: Number(companyForm.medium_max_sqft || 1500),
      },
      office_hours: {
        start: companyForm.office_start || '10:00',
        end: companyForm.office_end || '19:00',
      },
      digest_time: companyForm.digest_time || '10:00',
      whatsapp_templates: {
        first_response: companyForm.first_response,
        follow_up: companyForm.follow_up,
        site_visit_confirm: companyForm.site_visit_confirm,
      },
    });
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = inviteMemberSchema.safeParse(inviteData);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid team member details');
      return;
    }

    setInviteLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('invite-team-member', {
        body: parsed.data,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast.success(`Invitation sent to ${parsed.data.email}`);
      setInviteOpen(false);
      setInviteData({ fullName: '', email: '', role: 'designer', labourRatePerHour: '0' });
      void queryClient.invalidateQueries({ queryKey: ['team_profiles'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to invite team member');
    } finally {
      setInviteLoading(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const formSlug = enquiryForm?.slug ?? 'studio';
  const publicFormUrl = `${origin}/enquiry/${formSlug}`;
  const embedSnippet = `<div data-crafted-notion-enquiry="${formSlug}"></div>\n<script src="${origin}/enquiry-embed.js" data-form="${formSlug}" defer></script>`;

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (settingsLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-12 w-full max-w-2xl rounded-full" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (!isOwner) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-2">
          <h1 className="text-2xl font-semibold">Studio Settings</h1>
          <p className="text-base text-muted-foreground">
            Company settings, team &amp; roles, audit log, and full studio exports are restricted to the Studio Owner.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Settings</h1>
            <p className="text-sm text-muted-foreground md:text-base">
              Studio defaults, role permissions, templates, backups, and security.
            </p>
          </div>
          {tab === 'studio' && (
            <Button type="button" onClick={() => void handleSaveCompany()} disabled={updateSettings.isPending}>
              <Save className="mr-1.5 h-4 w-4" />
              <span>{updateSettings.isPending ? 'Saving…' : 'Save studio settings'}</span>
            </Button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          {SETTINGS_TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#D9232A] text-white shadow-sm'
                    : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: STUDIO PROFILE, OPERATIONS, WHATSAPP & PUBLIC ENQUIRY */}
      {tab === 'studio' && (
        <div className="grid gap-6 xl:grid-cols-12 items-start">
          <Card className="xl:col-span-7">
            <CardHeader>
              <CardTitle>Studio Profile &amp; Operations</CardTitle>
              <CardDescription>
                Company identity, GST state, working hours, measurement scale, and round-robin routing.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="s-company">Company name</Label>
                  <Input
                    id="s-company"
                    value={companyForm.company_name}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, company_name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-email">Studio email</Label>
                  <Input
                    id="s-email"
                    type="email"
                    value={companyForm.email}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-phone">Studio phone</Label>
                  <Input
                    id="s-phone"
                    value={companyForm.phone}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, phone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-state">State (for GST split)</Label>
                  <Input
                    id="s-state"
                    value={companyForm.state}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, state: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-currency">Currency (ISO)</Label>
                  <Input
                    id="s-currency"
                    value={companyForm.currency}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, currency: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-timezone">Time zone</Label>
                  <Input
                    id="s-timezone"
                    value={companyForm.timezone}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, timezone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="s-address">Studio address</Label>
                  <Input
                    id="s-address"
                    value={companyForm.address}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, address: e.target.value }))}
                  />
                </div>
              </div>

              <div className="border-t border-border pt-5 space-y-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  Tax, Schedule &amp; Size Thresholds
                </h3>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="s-tax-mode">Tax rule</Label>
                    <Select
                      id="s-tax-mode"
                      value={companyForm.tax_mode}
                      onChange={(e) =>
                        setCompanyForm((f) => ({ ...f, tax_mode: e.target.value as 'flat' | 'gst_split' }))
                      }
                    >
                      <option value="gst_split">GST split (CGST+SGST / IGST)</option>
                      <option value="flat">Single flat tax rate</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-unit">Measurement display</Label>
                    <Select
                      id="s-unit"
                      value={companyForm.measurement_unit}
                      onChange={(e) =>
                        setCompanyForm((f) => ({
                          ...f,
                          measurement_unit: e.target.value as 'sqft' | 'sqm',
                        }))
                      }
                    >
                      <option value="sqft">Feet &amp; sq ft</option>
                      <option value="sqm">Metric (sq m)</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-digest">Daily digest time</Label>
                    <Input
                      id="s-digest"
                      type="time"
                      value={companyForm.digest_time}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, digest_time: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="grid gap-4 grid-cols-2 sm:grid-cols-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="s-inv-prefix">Invoice prefix</Label>
                    <Input
                      id="s-inv-prefix"
                      value={companyForm.invoice_prefix}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, invoice_prefix: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-flat-tax">Flat tax %</Label>
                    <Input
                      id="s-flat-tax"
                      type="number"
                      step="0.01"
                      min="0"
                      value={companyForm.flat_percent}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, flat_percent: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-cgst">CGST %</Label>
                    <Input
                      id="s-cgst"
                      type="number"
                      step="0.01"
                      min="0"
                      value={companyForm.cgst_percent}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, cgst_percent: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-sgst">SGST %</Label>
                    <Input
                      id="s-sgst"
                      type="number"
                      step="0.01"
                      min="0"
                      value={companyForm.sgst_percent}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, sgst_percent: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-igst">IGST %</Label>
                    <Input
                      id="s-igst"
                      type="number"
                      step="0.01"
                      min="0"
                      value={companyForm.igst_percent}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, igst_percent: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="grid gap-4 grid-cols-2 sm:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="s-small">Small max (sq ft)</Label>
                    <Input
                      id="s-small"
                      type="number"
                      value={companyForm.small_max_sqft}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, small_max_sqft: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-medium">Medium max (sq ft)</Label>
                    <Input
                      id="s-medium"
                      type="number"
                      value={companyForm.medium_max_sqft}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, medium_max_sqft: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-off-start">Office open</Label>
                    <Input
                      id="s-off-start"
                      type="time"
                      value={companyForm.office_start}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, office_start: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-off-end">Office close</Label>
                    <Input
                      id="s-off-end"
                      type="time"
                      value={companyForm.office_end}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, office_end: e.target.value }))}
                    />
                  </div>
                </div>

                <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-border bg-secondary/30 px-4 py-2.5">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0 accent-[#D9232A]"
                    checked={companyForm.round_robin_enabled}
                    onChange={(e) =>
                      setCompanyForm((f) => ({ ...f, round_robin_enabled: e.target.checked }))
                    }
                  />
                  <div>
                    <p className="text-sm font-semibold text-foreground">Round-robin lead assignment</p>
                    <p className="text-xs text-muted-foreground">
                      Automatically distribute incoming public enquiries across active designers.
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex justify-end border-t border-border pt-4">
                <Button type="button" onClick={() => void handleSaveCompany()} disabled={updateSettings.isPending}>
                  <Save className="mr-1.5 h-4 w-4" />
                  <span>{updateSettings.isPending ? 'Saving…' : 'Save studio settings'}</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6 xl:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>WhatsApp Message Templates</CardTitle>
                <CardDescription>
                  Pre-filled click-to-chat messages used across Today &amp; Lead drawers.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="wa-first">First response</Label>
                  <Textarea
                    id="wa-first"
                    className="min-h-[80px]"
                    value={companyForm.first_response}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, first_response: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-followup">Follow-up</Label>
                  <Textarea
                    id="wa-followup"
                    className="min-h-[80px]"
                    value={companyForm.follow_up}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, follow_up: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleSaveCompany()}
                    disabled={updateSettings.isPending}
                  >
                    Save templates
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Public Enquiry Link &amp; Website Embed</CardTitle>
                <CardDescription>
                  Share your studio enquiry URL or drop one script tag on your website.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="pub-form-url">Shareable URL</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input id="pub-form-url" readOnly value={publicFormUrl} className="flex-1 font-mono text-xs sm:text-sm" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void copyText('url', publicFormUrl)}
                    >
                      {copiedKey === 'url' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      <span>Copy</span>
                    </Button>
                    <a href={`/enquiry/${formSlug}`} target="_blank" rel="noreferrer">
                      <Button type="button" variant="outline" size="sm">
                        <ExternalLink className="h-4 w-4" />
                        <span>Open</span>
                      </Button>
                    </a>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="embed-code">Website embed snippet</Label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <Textarea
                      id="embed-code"
                      readOnly
                      value={embedSnippet}
                      className="flex-1 font-mono text-xs min-h-[76px]"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => void copyText('embed', embedSnippet)}
                    >
                      {copiedKey === 'embed' ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      <span>Copy embed</span>
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: TEAM MEMBERS & FLEXIBLE ROLE MATRIX */}
      {tab === 'team' && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
              <div>
                <CardTitle>Team &amp; Roles</CardTitle>
                <CardDescription>
                  Manage active studio members, assigned roles, and hourly labour rates.
                </CardDescription>
              </div>
              <Button type="button" onClick={() => setInviteOpen(true)}>
                <UserPlus className="mr-1.5 h-4 w-4" />
                <span>Invite member</span>
              </Button>
            </CardHeader>
            <CardContent>
              {teamLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(() => {
                    const activeOwnerCount = team.filter((m) => m.role === 'owner' && m.active).length;
                    return team.map((member) => {
                      const isOnlyActiveOwner =
                        member.role === 'owner' && member.active && activeOwnerCount <= 1;

                      return (
                        <div
                          key={member.id}
                          className="flex flex-wrap items-center justify-between gap-4 p-4"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-foreground">{member.full_name}</p>
                              <Badge variant={member.active ? 'outline' : 'neutral'}>
                                {formatRoleLabel(member.role)}
                              </Badge>
                              {!member.active && <Badge variant="warning">Inactive</Badge>}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Hourly rate: {member.labour_rate_per_hour}/hr
                              {isOnlyActiveOwner ? ' · Primary Owner (add another Owner before changing)' : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            <Select
                              aria-label={`Role for ${member.full_name}`}
                              value={member.role}
                              disabled={isOnlyActiveOwner}
                              className="w-40"
                              onChange={(e) =>
                                updateTeamProfile.mutate({
                                  id: member.id,
                                  role: e.target.value as UserRole,
                                })
                              }
                            >
                              <option value="owner">Owner</option>
                              <option value="manager">Manager</option>
                              <option value="designer">Designer</option>
                              <option value="site_engineer">Site Engineer</option>
                              <option value="accountant">Accountant</option>
                              <option value="hr">HR</option>
                            </Select>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isOnlyActiveOwner}
                              title={
                                isOnlyActiveOwner
                                  ? 'Assign another Owner before deactivating this account'
                                  : undefined
                              }
                              onClick={() =>
                                updateTeamProfile.mutate({
                                  id: member.id,
                                  active: !member.active,
                                })
                              }
                            >
                              {member.active ? 'Deactivate' : 'Activate'}
                            </Button>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </CardContent>
          </Card>

          <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
            <RoleEditorCard team={team} currency={companyForm.currency} />
          </Suspense>
        </div>
      )}

      {/* TAB 3: PROPOSAL TEMPLATES, TRADES & EDITABLE DROPDOWN LISTS */}
      {tab === 'templates' && (
        <div className="space-y-6">
          <ProposalTemplatesCard />

          <div className="grid gap-6 xl:grid-cols-2 items-start">
            <TradesSection />

            <Card>
              <CardHeader>
                <CardTitle>Editable Studio Lists</CardTitle>
                <CardDescription>
                  Customize dropdown options used across leads, projects, and products.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {LOOKUP_KINDS.map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      onClick={() => setSelectedKind(item.kind)}
                      className={`min-h-[38px] rounded-full px-3.5 text-xs font-medium transition-colors ${
                        selectedKind === item.kind
                          ? 'bg-[#D9232A] text-white'
                          : 'border border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addLookup.mutate();
                  }}
                >
                  <Input
                    value={newLookupLabel}
                    onChange={(e) => setNewLookupLabel(e.target.value)}
                    placeholder="Add new option..."
                    className="flex-1 min-w-[200px]"
                  />
                  <Button type="submit" size="sm" disabled={addLookup.isPending}>
                    <Plus className="mr-1 h-4 w-4" />
                    <span>Add</span>
                  </Button>
                </form>

                <div className="divide-y divide-border rounded-xl border border-border">
                  {lookups.map((item) => (
                    <div key={item.id} className="flex items-center justify-between px-4 py-2.5">
                      <span className="text-sm font-medium">{item.label}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Archive ${item.label}`}
                        onClick={() => archiveLookup.mutate(item.id)}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 4: NOTIFICATIONS, STORAGE METERS, BACKUPS & AUDIT LOG */}
      {tab === 'data' && <StudioOpsSection />}

      {/* TAB 5: ACCOUNT SECURITY (2FA) */}
      {tab === 'security' && (
        <div className="max-w-2xl">
          <Card>
            <CardHeader>
              <CardTitle>Account Security (2FA)</CardTitle>
              <CardDescription>
                Optional authenticator app verification (TOTP) for studio logins.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MfaEnrollCard />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Invite Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite team member"
        description="Send an email invite with an assigned role and hourly rate."
      >
        <form onSubmit={handleInviteSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="inv-name">Full name</Label>
            <Input
              id="inv-name"
              required
              value={inviteData.fullName}
              onChange={(e) => setInviteData((d) => ({ ...d, fullName: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-email">Email</Label>
            <Input
              id="inv-email"
              type="email"
              required
              value={inviteData.email}
              onChange={(e) => setInviteData((d) => ({ ...d, email: e.target.value }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-role">Role</Label>
              <Select
                id="inv-role"
                value={inviteData.role}
                onChange={(e) =>
                  setInviteData((d) => ({ ...d, role: e.target.value as UserRole }))
                }
              >
                <option value="manager">Manager</option>
                <option value="designer">Designer</option>
                <option value="site_engineer">Site Engineer</option>
                <option value="accountant">Accountant</option>
                <option value="hr">HR</option>
                <option value="owner">Owner</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-rate">Labour rate / hr</Label>
              <Input
                id="inv-rate"
                type="number"
                min="0"
                step="0.01"
                value={inviteData.labourRatePerHour}
                onChange={(e) =>
                  setInviteData((d) => ({ ...d, labourRatePerHour: e.target.value }))
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={inviteLoading}>
              {inviteLoading ? 'Sending invite...' : 'Send invite'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
