import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Briefcase,
  Mail,
  MapPin,
  MessageCircle,
  Palette,
  Phone,
  Receipt,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmArchiveModal } from '@/components/ui/confirm-archive-modal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SaveIndicator } from '@/components/ui/save-indicator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { parseClientPalette } from '@/lib/studioHelpers';
import { useDebouncedSave } from '@/lib/useDebouncedSave';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { useArchiveClient, useClientDetail, useSaveClient } from './hooks';
import type { ClientFormInput } from './schemas';

const Client360GrowthSection = lazy(() =>
  import('@/features/growth/Client360GrowthSection').then((m) => ({
    default: m.Client360GrowthSection,
  }))
);

export function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const { clientQuery, leadsQuery, projectsQuery, invoicesQuery } = useClientDetail(id);
  const saveClient = useSaveClient();
  const archiveClient = useArchiveClient();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const client = clientQuery.data;
  const leads = leadsQuery.data ?? [];
  const projects = projectsQuery.data ?? [];
  const invoices = invoicesQuery.data ?? [];

  const autosave = useDebouncedSave<Partial<ClientFormInput>>(async (patch) => {
    if (!client) return;
    await saveClient.mutateAsync({
      id: client.id,
      values: {
        name: patch.name ?? client.name,
        phone: patch.phone ?? client.phone ?? '',
        email: patch.email ?? client.email ?? '',
        billing_address: patch.billing_address ?? client.billing_address ?? '',
        site_address: patch.site_address ?? client.site_address ?? '',
        state: patch.state ?? client.state ?? '',
        style_notes: patch.style_notes ?? client.style_notes ?? '',
        palette: patch.palette ?? client.palette ?? '',
        notes: patch.notes ?? client.notes ?? '',
        is_repeat_client: patch.is_repeat_client ?? Boolean(client.is_repeat_client),
      },
    });
  }, 400);

  if (clientQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-52 w-full" />
      </div>
    );
  }

  if (!client) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-4">
          <p className="text-base text-muted-foreground">Client not found or archived.</p>
          <Link to="/clients">
            <Button>Back to Clients</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const swatches = parseClientPalette(client.palette);
  const totalInvoiced = invoices.reduce((sum, inv) => sum + Number(inv.total_amount ?? 0), 0);
  const whatsappUrl = buildWhatsAppUrl(
    client.phone,
    `Hi ${client.name}, sharing an update from ${settings?.company_name ?? 'Crafted Notion'}.`
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/clients"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>All clients</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{client.name}</h1>
            {client.state && <Badge variant="outline">{client.state}</Badge>}
            {client.is_repeat_client && <Badge variant="success">Repeat client</Badge>}
            <SaveIndicator status={autosave.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            Updated {formatDateTimeToSecond(client.updated_at, tz)} ({tz})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {client.phone && (
            <a href={`tel:${client.phone}`}>
              <Button type="button" variant="outline">
                <Phone className="h-4 w-4" />
                <span>Call</span>
              </Button>
            </a>
          )}
          {client.email && (
            <a href={`mailto:${client.email}`}>
              <Button type="button" variant="outline">
                <Mail className="h-4 w-4" />
                <span>Email</span>
              </Button>
            </a>
          )}
          {whatsappUrl && (
            <a href={whatsappUrl} target="_blank" rel="noreferrer">
              <Button type="button" variant="outline">
                <MessageCircle className="h-4 w-4 text-primary" />
                <span>WhatsApp</span>
              </Button>
            </a>
          )}
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:text-primary"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete</span>
          </Button>
        </div>
      </div>

      {/* Snapshot Strip */}
      <div className={`grid gap-4 sm:grid-cols-2 ${canSeeMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Projects</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{projects.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Enquiries / Leads</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{leads.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Site location</CardDescription>
            <CardTitle className="text-base font-medium truncate">
              {client.site_address || 'Not set'}
            </CardTitle>
          </CardHeader>
        </Card>
        {canSeeMoney && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total invoiced</CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {formatCurrency(totalInvoiced, currency)}
              </CardTitle>
            </CardHeader>
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: Design DNA & Contact Details */}
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette className="h-5 w-5 text-primary" />
                <span>Design DNA &amp; Palette</span>
              </CardTitle>
              <CardDescription>
                Comma-separated materials or hex colours render automatically as swatches.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {swatches.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {swatches.map((sw) => (
                    <span
                      key={sw.label}
                      className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/40 px-3 py-1 text-sm font-medium"
                    >
                      <span
                        className="h-4 w-4 rounded-full border border-border"
                        style={{ backgroundColor: sw.hex }}
                        aria-hidden="true"
                      />
                      <span>{sw.label}</span>
                    </span>
                  ))}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="c360-palette">Colour &amp; material palette</Label>
                  <Input
                    id="c360-palette"
                    defaultValue={client.palette ?? ''}
                    placeholder="Warm oak, travertine, #D9232A"
                    onChange={(e) => autosave.scheduleSave({ palette: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="c360-state">State (for GST)</Label>
                  <Input
                    id="c360-state"
                    defaultValue={client.state ?? ''}
                    onChange={(e) => autosave.scheduleSave({ state: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="c360-style">Style preferences &amp; brief</Label>
                <Textarea
                  id="c360-style"
                  rows={3}
                  defaultValue={client.style_notes ?? ''}
                  onChange={(e) => autosave.scheduleSave({ style_notes: e.target.value })}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-primary" />
                <span>Contact &amp; Addresses</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="c360-phone">Phone</Label>
                <Input
                  id="c360-phone"
                  type="tel"
                  inputMode="tel"
                  defaultValue={client.phone ?? ''}
                  onChange={(e) => autosave.scheduleSave({ phone: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="c360-email">Email</Label>
                <Input
                  id="c360-email"
                  type="email"
                  inputMode="email"
                  defaultValue={client.email ?? ''}
                  onChange={(e) => autosave.scheduleSave({ email: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="c360-site">Site address</Label>
                <Input
                  id="c360-site"
                  defaultValue={client.site_address ?? ''}
                  onChange={(e) => autosave.scheduleSave({ site_address: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="c360-billing">Billing address</Label>
                <Input
                  id="c360-billing"
                  defaultValue={client.billing_address ?? ''}
                  onChange={(e) => autosave.scheduleSave({ billing_address: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="c360-notes">Studio notes</Label>
                <Textarea
                  id="c360-notes"
                  rows={3}
                  defaultValue={client.notes ?? ''}
                  onChange={(e) => autosave.scheduleSave({ notes: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    defaultChecked={Boolean(client.is_repeat_client)}
                    onChange={(e) =>
                      autosave.scheduleSave({ is_repeat_client: e.target.checked })
                    }
                  />
                  <span>Repeat client (returning studio client)</span>
                </label>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Linked Projects, Leads & Invoices */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-primary" />
                <span>Projects ({projects.length})</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {projects.length === 0 ? (
                <p className="text-sm text-muted-foreground">No projects linked yet.</p>
              ) : (
                projects.map((p) => (
                  <Link
                    key={p.id}
                    to={`/projects/${p.id}`}
                    className="block rounded-xl border border-border p-3.5 transition-colors hover:bg-secondary/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{p.name}</span>
                      <Badge>{p.stage}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {p.project_type}
                      {p.size ? ` · ${p.size}` : ''}
                      {canSeeMoney && p.budget != null ? ` · ${formatCurrency(p.budget, currency)}` : ''}
                    </p>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                <span>Leads ({leads.length})</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {leads.length === 0 ? (
                <p className="text-sm text-muted-foreground">No enquiries linked.</p>
              ) : (
                leads.map((l) => (
                  <Link
                    key={l.id}
                    to={`/leads/${l.id}`}
                    className="block rounded-xl border border-border p-3.5 transition-colors hover:bg-secondary/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{l.name}</span>
                      <Badge variant="outline">{l.stage}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {l.project_type}
                      {l.total_sq_ft > 0 ? ` · ${l.total_sq_ft} sq ft` : ''}
                    </p>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          {canSeeMoney && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-primary" />
                  <span>Invoices ({invoices.length})</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {invoices.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No invoices created yet.</p>
                ) : (
                  invoices.map((inv) => (
                    <Link
                      key={inv.id}
                      to={`/projects/${inv.project_id}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 hover:bg-secondary/40"
                    >
                      <div>
                        <p className="font-semibold text-sm">{inv.invoice_number}</p>
                        <p className="text-xs text-muted-foreground">Due {inv.due_date}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold tabular-nums">
                          {formatCurrency(inv.total_amount, currency)}
                        </p>
                        <Badge variant="outline">{inv.status}</Badge>
                      </div>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Suspense fallback={<Skeleton className="h-44 w-full rounded-xl" />}>
        <Client360GrowthSection
          clientId={client.id}
          projects={projects.map((p) => ({ id: p.id, name: p.name }))}
          currency={currency}
        />
      </Suspense>

      <ConfirmArchiveModal
        open={deleteOpen}
        title="Delete client?"
        entityName={client.name}
        warning="This removes the client from active directories while keeping historical invoices and project audit records intact."
        confirmLabel="Delete client"
        busy={archiveClient.isPending}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          await archiveClient.mutateAsync(client.id);
          setDeleteOpen(false);
          navigate('/clients');
        }}
      />
    </div>
  );
}
