import { lazy, Suspense, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Download, Mail, Plus, Search, Truck, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { SlidingTabs } from '@/components/ui/motion';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { VirtualList } from '@/components/ui/virtual-list';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { parseCsv, downloadCsvFile } from '@/lib/csv';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useDebouncedValue } from '@/lib/useDebouncedValue';

const MaterialEstimatorModal = lazy(() =>
  import('./MaterialEstimatorModal').then((m) => ({ default: m.MaterialEstimatorModal }))
);
import {
  useDeliveries,
  useInfiniteProducts,
  useInfinitePurchaseOrders,
  useMarkDeliveryReceived,
  useProjectOrderSummaries,
  useVendors,
} from './hooks';
import {
  PO_STATUSES,
  PRICE_UNITS,
  productFormSchema,
  vendorFormSchema,
  type PoLineRow,
  type PoStatus,
  type ProductFormInput,
  type PurchaseOrderRow,
  type VendorFormInput,
} from './schemas';

type OrdersTab = 'orders' | 'deliveries' | 'products' | 'vendors';

export function OrdersPage() {
  const { profile, user } = useAuth();
  const role = profile?.role;
  const canManageOrders = role === 'owner' || role === 'manager';
  const canReadTrade = role === 'owner' || role === 'manager';
  const canReadRetail = role === 'owner' || role === 'manager';

  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const [tab, setTab] = useState<OrdersTab>('orders');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [estimatorOpen, setEstimatorOpen] = useState(false);
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [selectedPo, setSelectedPo] = useState<PurchaseOrderRow | null>(null);

  const { data: vendors = [] } = useVendors();
  const {
    data: productPages,
    isLoading: productsLoading,
    hasNextPage: productsHasNext,
    isFetchingNextPage: productsFetchingNext,
    fetchNextPage: fetchNextProducts,
  } = useInfiniteProducts(debouncedSearch);
  const products = useMemo(() => productPages?.pages.flat() ?? [], [productPages]);
  const {
    data: poPages,
    isLoading: posLoading,
    hasNextPage: posHasNext,
    isFetchingNextPage: posFetchingNext,
    fetchNextPage: fetchNextPos,
  } = useInfinitePurchaseOrders();
  const purchaseOrders = useMemo(() => poPages?.pages.flat() ?? [], [poPages]);
  const { data: orderSummaries = [] } = useProjectOrderSummaries();
  const { data: deliveries = [] } = useDeliveries();
  const { data: projects = [] } = useProjects('');
  const markDeliveryReceived = useMarkDeliveryReceived();

  const { data: selectedPoLines = [] } = useQuery({
    queryKey: ['po_lines', selectedPo?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('po_lines')
        .select('*')
        .eq('po_id', selectedPo!.id)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as PoLineRow[];
    },
    enabled: Boolean(selectedPo?.id && canManageOrders),
  });

  const [newPo, setNewPo] = useState({
    project_id: '',
    vendor_id: '',
    expected_delivery_date: '',
    notes: '',
  });

  const vendorForm = useForm<VendorFormInput>({
    resolver: zodResolver(vendorFormSchema),
    defaultValues: { default_lead_time_days: 14 },
  });

  const productForm = useForm<ProductFormInput>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      price_unit: 'box',
      coverage_per_unit: 1,
      waste_percent: 10,
      lead_time_days: 14,
    },
  });

  const onSaveVendor = async (values: VendorFormInput) => {
    const { error } = await supabase.from('vendors').insert({
      name: values.name.trim(),
      contact_name: values.contact_name?.trim() || null,
      email: values.email?.trim() || null,
      phone: values.phone?.trim() || null,
      default_lead_time_days: values.default_lead_time_days,
      payment_terms: values.payment_terms?.trim() || null,
      notes: values.notes?.trim() || null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    vendorForm.reset();
    setVendorModalOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['vendors'] });
    toast.success('Vendor saved');
  };

  const onSaveProduct = async (values: ProductFormInput) => {
    const { data: created, error } = await supabase
      .from('products')
      .insert({
        vendor_id: values.vendor_id || null,
        sku: values.sku.trim(),
        name: values.name.trim(),
        category: values.category?.trim() || null,
        price_unit: values.price_unit,
        coverage_per_unit: values.coverage_per_unit,
        waste_percent: values.waste_percent,
        lead_time_days: values.lead_time_days,
        dimensions: values.dimensions?.trim() || null,
        finish: values.finish?.trim() || null,
        notes: values.notes?.trim() || null,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) {
      toast.error(error.message);
      return;
    }

    if (canReadTrade && values.trade_cost !== '' && values.trade_cost !== undefined) {
      await supabase.from('product_trade_prices').insert({
        product_id: created.id,
        unit_cost: Number(values.trade_cost),
        created_by: user?.id ?? null,
      });
    }
    if (canReadRetail && values.retail_price !== '' && values.retail_price !== undefined) {
      await supabase.from('product_retail_prices').insert({
        product_id: created.id,
        unit_price: Number(values.retail_price),
        created_by: user?.id ?? null,
      });
    }

    productForm.reset();
    setProductModalOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    toast.success('Product added');
  };

  const handleProductCsv = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const { headers, rows } = parseCsv(text);
    const idx = (key: string) => headers.findIndex((h) => h.toLowerCase().includes(key));
    const skuIdx = idx('sku');
    const nameIdx = idx('name');
    if (skuIdx === -1 || nameIdx === -1) {
      toast.error('CSV must include SKU and Name columns');
      return;
    }

    const payload = rows
      .filter((r) => r[skuIdx]?.trim() && r[nameIdx]?.trim())
      .map((r) => ({
        sku: r[skuIdx].trim(),
        name: r[nameIdx].trim(),
        category: idx('category') >= 0 ? r[idx('category')]?.trim() || null : null,
        price_unit: 'piece',
        coverage_per_unit: 1,
        waste_percent: 10,
        created_by: user?.id ?? null,
      }));

    const { error } = await supabase.from('products').upsert(payload, { onConflict: 'sku' });
    if (error) {
      toast.error(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    toast.success(`Imported ${payload.length} products`);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPo.vendor_id) {
      toast.error('Select a vendor');
      return;
    }
    const poNumber = `PO-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 9000) + 1000)}`;
    const { data, error } = await supabase
      .from('purchase_orders')
      .insert({
        project_id: newPo.project_id || null,
        vendor_id: newPo.vendor_id,
        po_number: poNumber,
        status: 'Draft',
        expected_delivery_date: newPo.expected_delivery_date || null,
        created_by: user?.id ?? null,
      })
      .select('*, vendors(name, email), projects(name)')
      .single();

    if (error) {
      toast.error(error.message);
      return;
    }

    if (newPo.expected_delivery_date) {
      await supabase.from('deliveries').insert({
        po_id: data.id,
        expected_date: newPo.expected_delivery_date,
        created_by: user?.id ?? null,
      });
    }

    setPoModalOpen(false);
    setNewPo({ project_id: '', vendor_id: '', expected_delivery_date: '', notes: '' });
    void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
    void queryClient.invalidateQueries({ queryKey: ['deliveries'] });
    void queryClient.invalidateQueries({ queryKey: ['project_order_summaries'] });
    setSelectedPo(data as PurchaseOrderRow);
    toast.success(`Created ${poNumber}`);
  };

  const handleUpdatePoStatus = async (poId: string, status: PoStatus) => {
    const { error } = await supabase.from('purchase_orders').update({ status }).eq('id', poId);
    if (error) {
      toast.error(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
    void queryClient.invalidateQueries({ queryKey: ['project_order_summaries'] });
    if (selectedPo?.id === poId) {
      setSelectedPo((prev) => (prev ? { ...prev, status } : null));
    }
    toast.success(`PO marked ${status}`);
  };

  const handleTogglePoPaid = async (po: PurchaseOrderRow) => {
    const nextPaymentStatus = po.payment_status === 'Paid' ? 'Unpaid' : 'Paid';
    const paidAt = nextPaymentStatus === 'Paid' ? new Date().toISOString().slice(0, 10) : null;
    const { error } = await supabase
      .from('purchase_orders')
      .update({ payment_status: nextPaymentStatus, paid_at: paidAt })
      .eq('id', po.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
    void queryClient.invalidateQueries({ queryKey: ['project_financials'] });
    if (selectedPo?.id === po.id) {
      setSelectedPo((prev) => (prev ? { ...prev, payment_status: nextPaymentStatus } : null));
    }
    toast.success(`PO marked ${nextPaymentStatus}`);
  };

  const handleEmailVendor = async (po: PurchaseOrderRow) => {
    if (!po.vendors?.email) {
      toast.error('Vendor has no email configured');
      return;
    }
    await supabase.from('email_queue').insert({
      recipient_email: po.vendors.email,
      subject: `${settings?.company_name ?? 'Crafted Notion'} Purchase Order ${po.po_number}`,
      body_text: `Hello ${po.vendors.name}, please confirm Purchase Order ${po.po_number} (expected delivery: ${po.expected_delivery_date ?? 'TBD'}).`,
      body_html: `<p>Hello ${po.vendors.name},</p><p>Please confirm Purchase Order <strong>${po.po_number}</strong>.</p>`,
      created_by: user?.id ?? null,
    });
    void supabase.functions.invoke('send-email');
    await handleUpdatePoStatus(po.id, 'Sent');
  };

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v.name])), [vendors]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Orders & Catalogue</h1>
          <p className="text-base text-muted-foreground">
            Purchase orders, deliveries, materials catalogue, and vendor pricing.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (tab === 'orders') {
                if (canManageOrders) {
                  downloadCsvFile(
                    `crafted-notion-purchase-orders-${new Date().toISOString().slice(0, 10)}`,
                    ['PO #', 'Project', 'Vendor', 'Expected Delivery', 'Total Cost', 'Status', 'Payment Status', 'Created At'],
                    purchaseOrders.map((po) => [
                      po.po_number,
                      po.projects?.name ?? '',
                      po.vendors?.name ?? '',
                      po.expected_delivery_date ?? '',
                      po.total_cost,
                      po.status,
                      po.payment_status,
                      formatDateTimeToSecond(po.created_at, tz),
                    ])
                  );
                } else {
                  downloadCsvFile(
                    `crafted-notion-order-statuses-${new Date().toISOString().slice(0, 10)}`,
                    ['PO #', 'Vendor', 'Items', 'Expected Delivery', 'Status', 'Created At'],
                    orderSummaries.map((po) => [
                      po.po_number,
                      po.vendor_name ?? '',
                      po.item_count,
                      po.expected_delivery_date ?? '',
                      po.status,
                      formatDateTimeToSecond(po.created_at, tz),
                    ])
                  );
                }
              } else if (tab === 'products') {
                const headers = [
                  'SKU',
                  'Name',
                  'Vendor',
                  'Unit',
                  'Coverage',
                  'Waste %',
                  'Lead Time (days)',
                  ...(canReadTrade ? ['Trade Cost'] : []),
                  ...(canReadRetail ? ['Retail Price'] : []),
                ];
                downloadCsvFile(
                  `crafted-notion-products-${new Date().toISOString().slice(0, 10)}`,
                  headers,
                  products.map((p) => [
                    p.sku,
                    p.name,
                    p.vendors?.name ?? '',
                    p.price_unit,
                    p.coverage_per_unit,
                    p.waste_percent,
                    p.lead_time_days,
                    ...(canReadTrade ? [p.trade_cost ?? ''] : []),
                    ...(canReadRetail ? [p.retail_price ?? ''] : []),
                  ])
                );
              } else if (tab === 'vendors') {
                downloadCsvFile(
                  `crafted-notion-vendors-${new Date().toISOString().slice(0, 10)}`,
                  ['Name', 'Contact', 'Email', 'Phone', 'Lead Time (days)', 'Payment Terms'],
                  vendors.map((v) => [
                    v.name,
                    v.contact_name ?? '',
                    v.email ?? '',
                    v.phone ?? '',
                    v.default_lead_time_days,
                    v.payment_terms ?? '',
                  ])
                );
              } else {
                downloadCsvFile(
                  `crafted-notion-deliveries-${new Date().toISOString().slice(0, 10)}`,
                  ['PO #', 'Expected Date', 'Actual Date', 'Damage Notes'],
                  deliveries.map((d) => [
                    d.purchase_orders?.po_number ?? '',
                    d.expected_date ?? '',
                    d.actual_date ?? '',
                    d.damage_notes ?? '',
                  ])
                );
              }
            }}
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
          {role !== 'site_engineer' && (
            <Button type="button" variant="outline" onClick={() => setEstimatorOpen(true)}>
              <Calculator className="h-4 w-4" />
              <span>Material estimator</span>
            </Button>
          )}
          {canManageOrders && (
            <Button type="button" onClick={() => setPoModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New PO</span>
            </Button>
          )}
        </div>
      </div>

      {/* Underlined Tabs with GPU Sliding Indicator */}
      <SlidingTabs
        tabs={['orders', 'products', 'vendors', 'deliveries'] as const}
        activeTab={tab}
        onChange={setTab}
        ariaLabel="Orders tabs"
        getLabel={(key) => {
          if (key === 'orders') {
            return `Purchase orders (${canManageOrders ? purchaseOrders.length : orderSummaries.length})`;
          }
          if (key === 'products') return `Products (${products.length})`;
          if (key === 'vendors') return `Vendors (${vendors.length})`;
          return `Deliveries (${deliveries.length})`;
        }}
      />

      {/* Purchase Orders Tab */}
      {tab === 'orders' && (
        <div className="space-y-4">
          {!canManageOrders ? (
            <Card>
              <CardHeader>
                <CardTitle>Order Statuses (Read-Only)</CardTitle>
                <CardDescription>
                  Trade costs are restricted to Owner and Procurement.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {orderSummaries.length === 0 ? (
                  <p className="text-base text-muted-foreground">No purchase orders yet.</p>
                ) : (
                  orderSummaries.map((po) => (
                    <div
                      key={po.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
                    >
                      <div>
                        <p className="font-semibold">
                          {po.po_number} · {po.vendor_name ?? 'Vendor'}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {po.item_count} line(s) · Expected: {po.expected_delivery_date ?? 'TBD'}
                        </p>
                      </div>
                      <Badge>{po.status}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          ) : posLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : purchaseOrders.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
                <p className="text-base text-muted-foreground">
                  No purchase orders yet. Create a PO or generate one from approved selections.
                </p>
                <Button type="button" onClick={() => setPoModalOpen(true)}>
                  <Plus className="h-4 w-4" />
                  <span>New PO</span>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(17,17,17,0.03)]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <th className="py-3.5 px-5">PO #</th>
                      <th className="py-3.5 px-4">Project</th>
                      <th className="py-3.5 px-4">Vendor</th>
                      <th className="py-3.5 px-4">Expected</th>
                      <th className="py-3.5 px-4">Total</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-base tabular-nums">
                    {purchaseOrders.map((po) => (
                      <tr key={po.id} className="hover:bg-secondary/30 transition-colors">
                        <td className="py-3.5 px-5 font-semibold">{po.po_number}</td>
                        <td className="py-3.5 px-4">{po.projects?.name ?? 'Studio stock'}</td>
                        <td className="py-3.5 px-4 text-muted-foreground">{po.vendors?.name ?? 'Vendor'}</td>
                        <td className="py-3.5 px-4 text-muted-foreground">{po.expected_delivery_date ?? 'TBD'}</td>
                        <td className="py-3.5 px-4 font-semibold">{formatCurrency(po.total_cost, currency)}</td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={po.status === 'Delivered' || po.status === 'Closed' ? 'success' : 'default'}>
                              {po.status}
                            </Badge>
                            <Badge variant={po.payment_status === 'Paid' ? 'success' : 'outline'}>
                              {po.payment_status}
                            </Badge>
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={po.payment_status === 'Paid' ? 'outline' : 'secondary'}
                              onClick={() => void handleTogglePoPaid(po)}
                            >
                              {po.payment_status === 'Paid' ? 'Mark Unpaid' : 'Mark Paid'}
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => setSelectedPo(po)}>
                              Manage
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards (virtualized >30 rows, 50/page) */}
              <div className="md:hidden">
                <VirtualList
                  items={purchaseOrders}
                  estimateSize={124}
                  getItemKey={(po) => po.id}
                  hasNextPage={posHasNext}
                  isFetchingNextPage={posFetchingNext}
                  onLoadMore={() => void fetchNextPos()}
                  renderItem={(po) => (
                    <Card>
                      <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{po.po_number}</span>
                            <Badge>{po.status}</Badge>
                            <Badge variant={po.payment_status === 'Paid' ? 'success' : 'outline'}>
                              {po.payment_status}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {po.vendors?.name ?? 'Vendor'}
                            {po.projects?.name ? ` · ${po.projects.name}` : ''} · Expected:{' '}
                            {po.expected_delivery_date ?? 'TBD'}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-semibold tabular-nums">
                            {formatCurrency(po.total_cost, currency)}
                          </span>
                          <Button
                            type="button"
                            variant={po.payment_status === 'Paid' ? 'outline' : 'secondary'}
                            onClick={() => void handleTogglePoPaid(po)}
                          >
                            {po.payment_status === 'Paid' ? 'Mark Unpaid' : 'Mark Paid'}
                          </Button>
                          <Button type="button" variant="outline" onClick={() => setSelectedPo(po)}>
                            Manage
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                />
              </div>
              {posHasNext && (
                <div className="hidden md:flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={posFetchingNext}
                    onClick={() => void fetchNextPos()}
                  >
                    {posFetchingNext ? 'Loading more…' : 'Load 50 more'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Deliveries Tab */}
      {tab === 'deliveries' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" />
              <span>Deliveries</span>
            </CardTitle>
            <CardDescription>
              Track expected and received deliveries; arrivals within 2 days show on Today.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {deliveries.length === 0 ? (
              <p className="text-base text-muted-foreground">No deliveries scheduled yet.</p>
            ) : (
              deliveries.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
                >
                  <div>
                    <p className="font-semibold">
                      {d.purchase_orders?.po_number ?? 'PO'} ·{' '}
                      {vendorMap.get(d.purchase_orders?.vendor_id ?? '') ?? 'Vendor'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Expected: {d.expected_date ?? 'TBD'} ·{' '}
                      {d.actual_date ? `Received: ${d.actual_date}` : 'Pending arrival'}
                    </p>
                    {d.damage_notes && (
                      <p className="text-sm text-destructive">Damage: {d.damage_notes}</p>
                    )}
                  </div>

                  {canManageOrders && !d.actual_date && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => markDeliveryReceived.mutate({ id: d.id })}
                    >
                      Mark received
                    </Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Products Tab */}
      {tab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, SKU, or category..."
                className="pl-10"
              />
            </div>

            {canManageOrders && (
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-4 py-2 text-base font-medium hover:bg-secondary">
                  <Upload className="h-4 w-4" />
                  <span>Import CSV</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => void handleProductCsv(e.target.files?.[0])}
                  />
                </label>
                <Button type="button" onClick={() => setProductModalOpen(true)}>
                  <Plus className="h-4 w-4" />
                  <span>New product</span>
                </Button>
              </div>
            )}
          </div>

          {productsLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : products.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                <p className="text-base text-muted-foreground">
                  No products found matching your search.
                </p>
                {canManageOrders && (
                  <Button type="button" onClick={() => setProductModalOpen(true)}>
                    <Plus className="h-4 w-4" />
                    <span>New product</span>
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Desktop Products Table */}
              <div className="hidden md:block overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(17,17,17,0.03)]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <th className="py-3.5 px-5">Product</th>
                      <th className="py-3.5 px-4">SKU</th>
                      <th className="py-3.5 px-4">Vendor</th>
                      <th className="py-3.5 px-4">Unit</th>
                      <th className="py-3.5 px-4">Lead time</th>
                      <th className="py-3.5 px-5 text-right">Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-base tabular-nums">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-secondary/30 transition-colors">
                        <td className="py-3.5 px-5">
                          <p className="font-semibold text-foreground">{p.name}</p>
                          <p className="text-sm text-muted-foreground">
                            Coverage {p.coverage_per_unit} sq ft/{p.price_unit} · Waste {p.waste_percent}%
                            {p.finish ? ` · ${p.finish}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-muted-foreground">{p.sku}</td>
                        <td className="py-3.5 px-4">{p.vendors?.name ?? '—'}</td>
                        <td className="py-3.5 px-4">{p.price_unit}</td>
                        <td className="py-3.5 px-4 text-muted-foreground">{p.lead_time_days} days</td>
                        <td className="py-3.5 px-5 text-right font-semibold">
                          {canReadTrade && p.trade_cost != null && (
                            <span className="block">Trade: {formatCurrency(p.trade_cost, currency)}</span>
                          )}
                          {canReadRetail && p.retail_price != null && (
                            <span className="block text-sm text-muted-foreground">
                              Retail: {formatCurrency(p.retail_price, currency)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Product Cards (virtualized >30 rows, 50/page) */}
              <div className="md:hidden">
                <VirtualList
                  items={products}
                  estimateSize={132}
                  getItemKey={(p) => p.id}
                  hasNextPage={productsHasNext}
                  isFetchingNextPage={productsFetchingNext}
                  onLoadMore={() => void fetchNextProducts()}
                  renderItem={(p) => (
                    <Card>
                      <CardContent className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-foreground">{p.name}</p>
                            <p className="text-sm text-muted-foreground">
                              SKU: {p.sku} · {p.vendors?.name ?? 'No vendor'}
                            </p>
                          </div>
                          <Badge variant="outline">{p.price_unit}</Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Coverage: {p.coverage_per_unit} sq ft/{p.price_unit} · Waste: {p.waste_percent}%
                          {p.finish ? ` · ${p.finish}` : ''}
                        </p>
                        <div className="flex flex-wrap gap-4 pt-2 border-t border-border text-sm">
                          {canReadTrade && (
                            <span>
                              Trade:{' '}
                              <strong className="tabular-nums">
                                {p.trade_cost !== null && p.trade_cost !== undefined
                                  ? formatCurrency(p.trade_cost, currency)
                                  : '—'}
                              </strong>
                            </span>
                          )}
                          {canReadRetail && (
                            <span>
                              Retail:{' '}
                              <strong className="tabular-nums">
                                {p.retail_price !== null && p.retail_price !== undefined
                                  ? formatCurrency(p.retail_price, currency)
                                  : '—'}
                              </strong>
                            </span>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  )}
                />
              </div>
              {productsHasNext && (
                <div className="hidden md:flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={productsFetchingNext}
                    onClick={() => void fetchNextProducts()}
                  >
                    {productsFetchingNext ? 'Loading more…' : 'Load 50 more'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Vendors Tab */}
      {tab === 'vendors' && (
        <div className="space-y-4">
          {canManageOrders && (
            <div className="flex justify-end">
              <Button type="button" onClick={() => setVendorModalOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>New vendor</span>
              </Button>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            {vendors.map((v) => (
              <Card key={v.id}>
                <CardContent className="p-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-foreground">{v.name}</p>
                    <Badge variant="outline">{v.default_lead_time_days}d lead</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {[v.contact_name, v.phone, v.email].filter(Boolean).join(' · ') || 'No contact info'}
                  </p>
                  {v.payment_terms && (
                    <p className="text-xs text-muted-foreground">Terms: {v.payment_terms}</p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* PO Detail Modal */}
      <Modal
        open={Boolean(selectedPo)}
        onClose={() => setSelectedPo(null)}
        title={selectedPo ? `${selectedPo.po_number} — ${selectedPo.vendors?.name ?? 'Vendor'}` : ''}
        maxWidthClassName="max-w-2xl"
      >
        {selectedPo && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Select
                aria-label="PO status"
                className="w-48"
                value={selectedPo.status}
                onChange={(e) => void handleUpdatePoStatus(selectedPo.id, e.target.value as PoStatus)}
              >
                {PO_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={selectedPo.payment_status === 'Paid' ? 'outline' : 'secondary'}
                  onClick={() => void handleTogglePoPaid(selectedPo)}
                >
                  {selectedPo.payment_status === 'Paid' ? 'Paid (Mark Unpaid)' : 'Mark Paid'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const { downloadPoPdf } = await import('./PoPdfDocument');
                    await downloadPoPdf({
                      companyName: settings?.company_name ?? 'Crafted Notion',
                      companyAddress: settings?.address,
                      currency,
                      poNumber: selectedPo.po_number,
                      status: selectedPo.status,
                      vendorName: selectedPo.vendors?.name ?? 'Vendor',
                      projectName: selectedPo.projects?.name,
                      expectedDeliveryDate: selectedPo.expected_delivery_date,
                      lines: selectedPoLines,
                      totalCost: Number(selectedPo.total_cost),
                      notes: selectedPo.notes,
                    });
                  }}
                >
                  <Download className="h-4 w-4" />
                  <span>PO PDF</span>
                </Button>
                <Button type="button" onClick={() => void handleEmailVendor(selectedPo)}>
                  <Mail className="h-4 w-4" />
                  <span>Email Vendor</span>
                </Button>
              </div>
            </div>

            <div className="divide-y divide-border rounded-lg border border-border">
              {selectedPoLines.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  No line items yet. Use the Material Estimator or create from approved selections.
                </p>
              ) : (
                selectedPoLines.map((line) => (
                  <div key={line.id} className="flex items-center justify-between p-3 text-sm">
                    <div>
                      <p className="font-medium">{line.description}</p>
                      <p className="text-muted-foreground">
                        {line.quantity} {line.unit} × {formatCurrency(line.unit_cost, currency)}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(line.line_total, currency)}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-between font-bold text-lg pt-2 border-t border-border">
              <span>Total</span>
              <span className="tabular-nums">
                {formatCurrency(selectedPo.total_cost, currency)}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* New Vendor Modal */}
      <Modal open={vendorModalOpen} onClose={() => setVendorModalOpen(false)} title="New vendor">
        <form onSubmit={vendorForm.handleSubmit(onSaveVendor)} className="space-y-4">
          <div>
            <Label htmlFor="v-name">Vendor name *</Label>
            <Input id="v-name" {...vendorForm.register('name')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="v-contact">Contact person</Label>
              <Input id="v-contact" {...vendorForm.register('contact_name')} />
            </div>
            <div>
              <Label htmlFor="v-lead">Lead time (days)</Label>
              <Input id="v-lead" type="number" {...vendorForm.register('default_lead_time_days')} />
            </div>
            <div>
              <Label htmlFor="v-email">Email</Label>
              <Input id="v-email" type="email" {...vendorForm.register('email')} />
            </div>
            <div>
              <Label htmlFor="v-phone">Phone</Label>
              <Input id="v-phone" {...vendorForm.register('phone')} />
            </div>
          </div>
          <div>
            <Label htmlFor="v-terms">Payment terms</Label>
            <Input id="v-terms" {...vendorForm.register('payment_terms')} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setVendorModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save vendor</Button>
          </div>
        </form>
      </Modal>

      {/* New Product Modal */}
      <Modal open={productModalOpen} onClose={() => setProductModalOpen(false)} title="New product">
        <form onSubmit={productForm.handleSubmit(onSaveProduct)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="prod-sku">SKU *</Label>
              <Input id="prod-sku" {...productForm.register('sku')} />
            </div>
            <div>
              <Label htmlFor="prod-vendor">Vendor</Label>
              <Select id="prod-vendor" {...productForm.register('vendor_id')}>
                <option value="">None</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="prod-name">Product name *</Label>
            <Input id="prod-name" {...productForm.register('name')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="prod-unit">Price unit</Label>
              <Select id="prod-unit" {...productForm.register('price_unit')}>
                {PRICE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="prod-cov">Coverage / unit</Label>
              <Input id="prod-cov" type="number" step="0.01" {...productForm.register('coverage_per_unit')} />
            </div>
            <div>
              <Label htmlFor="prod-waste">Waste %</Label>
              <Input id="prod-waste" type="number" step="0.01" {...productForm.register('waste_percent')} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {canReadTrade && (
              <div>
                <Label htmlFor="prod-trade">Trade cost ({currency})</Label>
                <Input id="prod-trade" type="number" step="0.01" {...productForm.register('trade_cost')} />
              </div>
            )}
            {canReadRetail && (
              <div>
                <Label htmlFor="prod-retail">Retail price ({currency})</Label>
                <Input id="prod-retail" type="number" step="0.01" {...productForm.register('retail_price')} />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setProductModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save product</Button>
          </div>
        </form>
      </Modal>

      {/* New PO Modal */}
      <Modal open={poModalOpen} onClose={() => setPoModalOpen(false)} title="New Purchase Order">
        <form onSubmit={handleCreatePo} className="space-y-4">
          <div>
            <Label htmlFor="po-vendor">Vendor *</Label>
            <Select
              id="po-vendor"
              value={newPo.vendor_id}
              onChange={(e) => setNewPo((p) => ({ ...p, vendor_id: e.target.value }))}
            >
              <option value="">Select vendor...</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="po-project">Project (optional)</Label>
            <Select
              id="po-project"
              value={newPo.project_id}
              onChange={(e) => setNewPo((p) => ({ ...p, project_id: e.target.value }))}
            >
              <option value="">Studio stock / General</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="po-deliv">Expected delivery date</Label>
            <Input
              id="po-deliv"
              type="date"
              value={newPo.expected_delivery_date}
              onChange={(e) => setNewPo((p) => ({ ...p, expected_delivery_date: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="po-notes">Notes</Label>
            <Textarea
              id="po-notes"
              value={newPo.notes}
              onChange={(e) => setNewPo((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPoModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create PO</Button>
          </div>
        </form>
      </Modal>

      {estimatorOpen && (
        <Suspense fallback={null}>
          <MaterialEstimatorModal open={estimatorOpen} onClose={() => setEstimatorOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
