import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmArchiveModal } from '@/components/ui/confirm-archive-modal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { VirtualList } from '@/components/ui/virtual-list';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatDateTimeToSecond } from '@/lib/format';
import { parseClientPalette } from '@/lib/studioHelpers';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useArchiveClient, useInfiniteClients, useSaveClient } from './hooks';
import { clientFormSchema, type ClientFormInput, type ClientRow } from './schemas';

export function ClientsPage() {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClientRow | null>(null);
  const [showMore, setShowMore] = useState(false);

  const { data: settings } = useSettings();
  const {
    data: clientPages,
    isLoading,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteClients(debouncedSearch);
  const clients = useMemo(
    () => clientPages?.pages.flat() ?? [],
    [clientPages]
  );
  const saveClient = useSaveClient();
  const archiveClient = useArchiveClient();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ClientFormInput>({
    resolver: zodResolver(clientFormSchema),
  });

  const openCreate = () => {
    setEditingClient(null);
    setShowMore(false);
    reset({
      name: '',
      phone: '',
      email: '',
      billing_address: '',
      site_address: '',
      state: '',
      style_notes: '',
      palette: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (client: ClientRow) => {
    setEditingClient(client);
    setShowMore(true);
    reset({
      name: client.name,
      phone: client.phone ?? '',
      email: client.email ?? '',
      billing_address: client.billing_address ?? '',
      site_address: client.site_address ?? '',
      state: client.state ?? '',
      style_notes: client.style_notes ?? '',
      palette: client.palette ?? '',
      notes: client.notes ?? '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: ClientFormInput) => {
    await saveClient.mutateAsync({ id: editingClient?.id, values });
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Clients</h1>
          <p className="text-base text-muted-foreground">
            Client contacts, site addresses, and design preferences.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;
              downloadCsvFile(
                `crafted-notion-clients-${new Date().toISOString().slice(0, 10)}`,
                ['Name', 'Phone', 'Email', 'State', 'Site Address', 'Billing Address', 'Created At', 'Updated At'],
                clients.map((c) => [
                  c.name,
                  c.phone ?? '',
                  c.email ?? '',
                  c.state ?? '',
                  c.site_address ?? '',
                  c.billing_address ?? '',
                  formatDateTimeToSecond(c.created_at, tz),
                  formatDateTimeToSecond(c.updated_at, tz),
                ])
              );
            }}
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
          <Button type="button" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            <span>New client</span>
          </Button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search clients by name, phone, email, or state..."
          className="pl-10"
        />
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[88px] w-full rounded-lg" />
          ))}
        </div>
      ) : clients.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
            <p className="text-base text-muted-foreground">
              No clients yet. Add your first client or convert a won lead.
            </p>
            <Button type="button" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              <span>New client</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile stacked cards (virtualized when > 30 rows, 50/page) */}
          <div className="md:hidden">
            <VirtualList
              items={clients}
              estimateSize={108}
              getItemKey={(c) => c.id}
              hasNextPage={hasNextPage}
              isFetchingNextPage={isFetchingNextPage}
              onLoadMore={() => void fetchNextPage()}
              renderItem={(c) => (
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/clients/${c.id}`}
                          className="font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {c.name}
                        </Link>
                        <p className="text-sm text-muted-foreground">
                          {c.phone || c.email || 'No contact info'}
                        </p>
                        {parseClientPalette(c.palette).length > 0 && (
                          <div className="mt-1.5 flex items-center gap-1" aria-label="Palette swatches">
                            {parseClientPalette(c.palette)
                              .slice(0, 5)
                              .map((sw) => (
                                <span
                                  key={sw.label}
                                  title={sw.label}
                                  className="h-3 w-3 rounded-full border border-border"
                                  style={{ backgroundColor: sw.hex }}
                                />
                              ))}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${c.name}`}
                          onClick={() => openEdit(c)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${c.name}`}
                          onClick={() => setPendingDelete(c)}
                          className="text-muted-foreground hover:text-primary"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    {c.site_address && (
                      <p className="text-sm text-muted-foreground">{c.site_address}</p>
                    )}
                  </CardContent>
                </Card>
              )}
            />
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full text-left text-base">
              <thead className="border-b border-border bg-secondary/50 text-sm font-semibold text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Site / State</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {clients.map((c) => (
                  <tr key={c.id} className="hover:bg-secondary/30">
                    <td className="px-4 py-3 font-medium">
                      <Link
                        to={`/clients/${c.id}`}
                        className="font-semibold text-foreground hover:text-primary hover:underline"
                      >
                        {c.name}
                      </Link>
                      {parseClientPalette(c.palette).length > 0 && (
                        <div className="mt-1 flex items-center gap-1" aria-label="Palette swatches">
                          {parseClientPalette(c.palette)
                            .slice(0, 5)
                            .map((sw) => (
                              <span
                                key={sw.label}
                                title={sw.label}
                                className="h-3 w-3 rounded-full border border-border"
                                style={{ backgroundColor: sw.hex }}
                              />
                            ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      <div>{c.phone ?? '—'}</div>
                      <div>{c.email ?? ''}</div>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      <div>{c.site_address ?? '—'}</div>
                      <div>{c.state ?? ''}</div>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {formatDateTimeToSecond(c.updated_at, settings?.timezone)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${c.name}`}
                        onClick={() => openEdit(c)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${c.name}`}
                        onClick={() => setPendingDelete(c)}
                        className="text-muted-foreground hover:text-primary"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasNextPage && (
            <div className="hidden md:flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
              >
                {isFetchingNextPage ? 'Loading more…' : 'Load 50 more'}
              </Button>
            </div>
          )}
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingClient ? 'Edit client' : 'New client'}
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label htmlFor="c-name">Client name *</Label>
            <Input id="c-name" {...register('name')} />
            {errors.name && <p className="mt-1 text-sm text-destructive">{errors.name.message}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="c-phone">Phone</Label>
              <Input id="c-phone" type="tel" inputMode="tel" autoComplete="tel" {...register('phone')} />
            </div>
            <div>
              <Label htmlFor="c-email">Email</Label>
              <Input id="c-email" type="email" inputMode="email" autoComplete="email" {...register('email')} />
              {errors.email && (
                <p className="mt-1 text-sm text-destructive">{errors.email.message}</p>
              )}
            </div>
          </div>

          <div>
            <Label htmlFor="c-site">Site address</Label>
            <Input id="c-site" {...register('site_address')} />
          </div>

          <button
            type="button"
            className="text-sm font-semibold text-primary hover:underline"
            onClick={() => setShowMore((v) => !v)}
          >
            {showMore ? 'Hide extra details' : 'More details'}
          </button>

          {showMore && (
            <div className="space-y-4 border-t border-border pt-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="c-state">State</Label>
                  <Input id="c-state" {...register('state')} />
                </div>
                <div>
                  <Label htmlFor="c-palette">Colour palette</Label>
                  <Input id="c-palette" placeholder="Warm oak, travertine..." {...register('palette')} />
                </div>
              </div>
              <div>
                <Label htmlFor="c-billing">Billing address</Label>
                <Input id="c-billing" {...register('billing_address')} />
              </div>
              <div>
                <Label htmlFor="c-style">Style preferences</Label>
                <Textarea id="c-style" {...register('style_notes')} />
              </div>
              <div>
                <Label htmlFor="c-notes">Notes</Label>
                <Textarea id="c-notes" {...register('notes')} />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save client'}
            </Button>
          </div>
        </form>
      </Modal>

      {pendingDelete && (
        <ConfirmArchiveModal
          open={Boolean(pendingDelete)}
          title="Delete client?"
          entityName={pendingDelete.name}
          warning="This removes the client from active directories while keeping historical invoices and projects intact."
          confirmLabel="Delete client"
          busy={archiveClient.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={async () => {
            await archiveClient.mutateAsync(pendingDelete.id);
            setPendingDelete(null);
          }}
        />
      )}
    </div>
  );
}
