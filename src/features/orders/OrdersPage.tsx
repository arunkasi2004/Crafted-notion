import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calculator,
  Download,
  Edit3,
  LayoutGrid,
  List,
  Mail,
  Package,
  Plus,
  Search,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmArchiveModal } from '@/components/ui/confirm-archive-modal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { SlidingTabs } from '@/components/ui/motion';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StorageImage } from '@/components/ui/storage-image';
import { Textarea } from '@/components/ui/textarea';
import { VirtualList } from '@/components/ui/virtual-list';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { parseCsv, downloadCsvFile } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency, formatDateTimeToSecond } from '@/lib/format';
import { compressImageForUpload } from '@/lib/imageCompression';
import { supabase } from '@/lib/supabase';
import { useDebouncedValue } from '@/lib/useDebouncedValue';

const MaterialEstimatorModal = lazy(() =>
  import('./MaterialEstimatorModal').then((m) => ({ default: m.MaterialEstimatorModal }))
);
const RateLibraryTab = lazy(() =>
  import('@/features/estimating/RateLibraryTab').then((m) => ({ default: m.RateLibraryTab }))
);
const TendersRfqsTab = lazy(() =>
  import('@/features/tenders/TendersRfqsTab').then((m) => ({ default: m.TendersRfqsTab }))
);
import {
  useArchivePoLine,
  useArchiveProduct,
  useArchivePurchaseOrder,
  useArchiveVendor,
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

type OrdersTab = 'orders' | 'deliveries' | 'products' | 'vendors' | 'rates' | 'tenders';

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
  const [productView, setProductView] = useState<'table' | 'grid'>('table');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [estimatorOpen, setEstimatorOpen] = useState(false);
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productImageFile, setProductImageFile] = useState<File | null>(null);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [selectedPo, setSelectedPo] = useState<PurchaseOrderRow | null>(null);
  const [poEditDelivery, setPoEditDelivery] = useState('');
  const [poEditNotes, setPoEditNotes] = useState('');
  const [pendingArchive, setPendingArchive] = useState<{
    kind: 'product' | 'vendor' | 'po' | 'po_line';
    id: string;
    name: string;
    poId?: string;
  } | null>(null);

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
  const archiveProduct = useArchiveProduct();
  const archiveVendor = useArchiveVendor();
  const archivePo = useArchivePurchaseOrder();
  const archivePoLine = useArchivePoLine();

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

  const openNewVendorModal = () => {
    setEditingVendorId(null);
    vendorForm.reset({
      name: '',
      contact_name: '',
      email: '',
      phone: '',
      default_lead_time_days: 14,
      payment_terms: '',
      notes: '',
    });
    setVendorModalOpen(true);
  };

  const openEditVendorModal = (v: (typeof vendors)[number]) => {
    setEditingVendorId(v.id);
    vendorForm.reset({
      name: v.name,
      contact_name: v.contact_name ?? '',
      email: v.email ?? '',
      phone: v.phone ?? '',
      default_lead_time_days: v.default_lead_time_days ?? 14,
      payment_terms: v.payment_terms ?? '',
      notes: v.notes ?? '',
    });
    setVendorModalOpen(true);
  };

  const openNewProductModal = () => {
    setEditingProductId(null);
    setProductImageFile(null);
    productForm.reset({
      sku: '',
      name: '',
      vendor_id: '',
      category: '',
      price_unit: 'box',
      coverage_per_unit: 1,
      waste_percent: 10,
      lead_time_days: 14,
      dimensions: '',
      finish: '',
      notes: '',
      trade_cost: '',
      retail_price: '',
    });
    setProductModalOpen(true);
  };

  const openEditProductModal = (p: (typeof products)[number]) => {
    setEditingProductId(p.id);
    setProductImageFile(null);
    productForm.reset({
      sku: p.sku,
      name: p.name,
      vendor_id: p.vendor_id ?? '',
      category: p.category ?? '',
      price_unit: p.price_unit,
      coverage_per_unit: p.coverage_per_unit,
      waste_percent: p.waste_percent,
      lead_time_days: p.lead_time_days,
      dimensions: p.dimensions ?? '',
      finish: p.finish ?? '',
      notes: p.notes ?? '',
      trade_cost: p.trade_cost != null ? Number(p.trade_cost) : '',
      retail_price: p.retail_price != null ? Number(p.retail_price) : '',
    });
    setProductModalOpen(true);
  };

  const openPoDetail = (po: PurchaseOrderRow) => {
    setSelectedPo(po);
    setPoEditDelivery(po.expected_delivery_date ?? '');
    setPoEditNotes(po.notes ?? '');
  };

  const onSaveVendor = async (values: VendorFormInput) => {
    const payload = {
      name: values.name.trim(),
      contact_name: values.contact_name?.trim() || null,
      email: values.email?.trim() || null,
      phone: values.phone?.trim() || null,
      default_lead_time_days: values.default_lead_time_days,
      payment_terms: values.payment_terms?.trim() || null,
      notes: values.notes?.trim() || null,
    };
    const { error } = editingVendorId
      ? await supabase.from('vendors').update(payload).eq('id', editingVendorId)
      : await supabase.from('vendors').insert({ ...payload, created_by: user?.id ?? null });
    if (error) {
      toast.error(error.message);
      return;
    }
    vendorForm.reset();
    setEditingVendorId(null);
    setVendorModalOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['vendors'] });
    toast.success(editingVendorId ? 'Vendor updated' : 'Vendor saved');
  };

  const onSaveProduct = async (values: ProductFormInput) => {
    try {
      let imagePath: string | null | undefined = undefined;
      if (productImageFile) {
        const compressed = await compressImageForUpload(productImageFile);
        const safeSku = values.sku.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        imagePath = `products/${Date.now()}-${safeSku}.webp`;
        const { error: upErr } = await supabase.storage
          .from('studio-files')
          .upload(imagePath, compressed.blob, { contentType: 'image/webp' });
        if (upErr) throw upErr;
      }

      const basePayload = {
        vendor_id: values.vendor_id || null,
        sku: values.sku.trim(),
        name: values.name.trim(),
        category: values.category?.trim() || null,
        ...(imagePath !== undefined ? { image_path: imagePath } : {}),
        price_unit: values.price_unit,
        coverage_per_unit: values.coverage_per_unit,
        waste_percent: values.waste_percent,
        lead_time_days: values.lead_time_days,
        dimensions: values.dimensions?.trim() || null,
        finish: values.finish?.trim() || null,
        notes: values.notes?.trim() || null,
      };

      let savedProductId = editingProductId;
      if (editingProductId) {
        const { error } = await supabase
          .from('products')
          .update(basePayload)
          .eq('id', editingProductId);
        if (error) throw error;
      } else {
        const { data: created, error } = await supabase
          .from('products')
          .insert({ ...basePayload, created_by: user?.id ?? null })
          .select('id')
          .single();
        if (error) throw error;
        savedProductId = created.id;
      }

      const existingProduct = editingProductId
        ? products.find((p) => p.id === editingProductId)
        : null;

      if (
        savedProductId &&
        canReadTrade &&
        values.trade_cost !== '' &&
        values.trade_cost !== undefined &&
        (!existingProduct || Number(values.trade_cost) !== Number(existingProduct.trade_cost ?? -1))
      ) {
        await supabase.from('product_trade_prices').insert({
          product_id: savedProductId,
          unit_cost: Number(values.trade_cost),
          created_by: user?.id ?? null,
        });
      }
      if (
        savedProductId &&
        canReadRetail &&
        values.retail_price !== '' &&
        values.retail_price !== undefined &&
        (!existingProduct || Number(values.retail_price) !== Number(existingProduct.retail_price ?? -1))
      ) {
        await supabase.from('product_retail_prices').insert({
          product_id: savedProductId,
          unit_price: Number(values.retail_price),
          created_by: user?.id ?? null,
        });
      }

      productForm.reset();
      setEditingProductId(null);
      setProductImageFile(null);
      setProductModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success(editingProductId ? 'Product updated' : 'Product added');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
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
        notes: newPo.notes.trim() || null,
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
    const { error: queueErr } = await supabase.from('email_queue').insert({
      recipient_email: po.vendors.email,
      subject: `${settings?.company_name ?? 'Crafted Notion'} Purchase Order ${po.po_number}`,
      body_text: `Hello ${po.vendors.name}, please confirm Purchase Order ${po.po_number} (expected delivery: ${po.expected_delivery_date ?? 'TBD'}).`,
      body_html: `<p>Hello ${po.vendors.name},</p><p>Please confirm Purchase Order <strong>${po.po_number}</strong>.</p>`,
      created_by: user?.id ?? null,
    });
    if (queueErr) {
      toast.error(humanizeDbError(queueErr));
      return;
    }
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

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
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
            <>
              <Link to="/accounts">
                <Button type="button" variant="outline">
                  Vendor Bills
                </Button>
              </Link>
              <Button
                type="button"
                className="col-span-2 sm:col-span-1"
                onClick={() => setPoModalOpen(true)}
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>New PO</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Underlined Tabs with GPU Sliding Indicator */}
      <SlidingTabs
        tabs={
          canManageOrders
            ? (['orders', 'products', 'vendors', 'deliveries', 'rates', 'tenders'] as const)
            : (['orders', 'products', 'vendors', 'deliveries', 'rates'] as const)
        }
        activeTab={tab}
        onChange={setTab}
        ariaLabel="Orders tabs"
        getLabel={(key) => {
          if (key === 'orders') {
            return `Purchase orders (${canManageOrders ? purchaseOrders.length : orderSummaries.length})`;
          }
          if (key === 'products') return `Products (${products.length})`;
          if (key === 'vendors') return `Vendors (${vendors.length})`;
          if (key === 'rates') return 'Rates & Assemblies';
          if (key === 'tenders') return 'Tenders & RFQs';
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
                            <Button type="button" size="sm" variant="outline" onClick={() => openPoDetail(po)}>
                              Manage
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Delete ${po.po_number}`}
                              className="text-muted-foreground hover:text-primary"
                              onClick={() =>
                                setPendingArchive({ kind: 'po', id: po.id, name: po.po_number })
                              }
                            >
                              <Trash2 className="h-4 w-4" />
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
                          <Button type="button" variant="outline" onClick={() => openPoDetail(po)}>
                            Manage
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${po.po_number}`}
                            className="text-muted-foreground hover:text-primary"
                            onClick={() =>
                              setPendingArchive({ kind: 'po', id: po.id, name: po.po_number })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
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

            <div className="no-scrollbar flex w-full flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:w-auto sm:flex-wrap sm:overflow-visible sm:pb-0">
              <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-card p-1">
                <Button
                  type="button"
                  size="sm"
                  variant={productView === 'table' ? 'default' : 'ghost'}
                  onClick={() => setProductView('table')}
                >
                  <List className="h-4 w-4" />
                  <span>Table</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={productView === 'grid' ? 'default' : 'ghost'}
                  onClick={() => setProductView('grid')}
                >
                  <LayoutGrid className="h-4 w-4" />
                  <span>Grid</span>
                </Button>
              </div>
              {canManageOrders && (
                <>
                  <label className="inline-flex shrink-0 min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-input bg-card px-4 py-2 text-sm sm:text-base font-medium hover:bg-secondary">
                    <Upload className="h-4 w-4 shrink-0" />
                    <span>Import CSV</span>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      className="sr-only"
                      onChange={(e) => void handleProductCsv(e.target.files?.[0])}
                    />
                  </label>
                  <Button
                    type="button"
                    className="shrink-0"
                    onClick={openNewProductModal}
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>New product</span>
                  </Button>
                </>
              )}
            </div>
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
                  <Button type="button" onClick={openNewProductModal}>
                    <Plus className="h-4 w-4" />
                    <span>New product</span>
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : productView === 'grid' ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => (
                  <Card key={p.id} className="overflow-hidden">
                    <div className="relative h-40 w-full bg-secondary/40 border-b border-border flex items-center justify-center">
                      {p.image_path ? (
                        <StorageImage
                          path={p.image_path}
                          alt={p.name}
                          width={400}
                          height={240}
                          className="h-full w-full"
                        />
                      ) : (
                        <Package className="h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
                      )}
                      {canManageOrders && (
                        <div className="absolute right-2 top-2 flex gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={`Edit ${p.name}`}
                            className="h-9 w-9 min-h-[36px] min-w-[36px] bg-card/90 text-muted-foreground hover:text-foreground"
                            onClick={() => openEditProductModal(p)}
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={`Delete ${p.name}`}
                            className="h-9 w-9 min-h-[36px] min-w-[36px] bg-card/90 text-muted-foreground hover:text-primary"
                            onClick={() =>
                              setPendingArchive({ kind: 'product', id: p.id, name: p.name })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-foreground">{p.name}</p>
                          <p className="text-xs text-muted-foreground">
                            SKU: {p.sku} · {p.vendors?.name ?? 'No vendor'}
                          </p>
                        </div>
                        <Badge variant="outline">{p.price_unit}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Coverage {p.coverage_per_unit} sq ft · Waste {p.waste_percent}% · {p.lead_time_days}d lead
                      </p>
                      {(canReadTrade || canReadRetail) && (
                        <div className="flex flex-wrap gap-3 border-t border-border pt-2 text-sm">
                          {canReadTrade && p.trade_cost != null && (
                            <span className="tabular-nums">
                              Trade: <strong>{formatCurrency(p.trade_cost, currency)}</strong>
                            </span>
                          )}
                          {canReadRetail && p.retail_price != null && (
                            <span className="tabular-nums text-muted-foreground">
                              Retail: {formatCurrency(p.retail_price, currency)}
                            </span>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
              {productsHasNext && (
                <div className="flex justify-center pt-2">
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
                      <th className="py-3.5 px-4 text-right">Price</th>
                      {canManageOrders && <th className="py-3.5 px-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-base tabular-nums">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-secondary/30 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary/40 flex items-center justify-center">
                              {p.image_path ? (
                                <StorageImage
                                  path={p.image_path}
                                  alt={p.name}
                                  width={96}
                                  height={96}
                                  className="h-full w-full"
                                />
                              ) : (
                                <Package className="h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                              )}
                            </div>
                            <div>
                              <p className="font-semibold text-foreground">{p.name}</p>
                              <p className="text-sm text-muted-foreground">
                                Coverage {p.coverage_per_unit} sq ft/{p.price_unit} · Waste {p.waste_percent}%
                                {p.finish ? ` · ${p.finish}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-muted-foreground">{p.sku}</td>
                        <td className="py-3.5 px-4">{p.vendors?.name ?? '—'}</td>
                        <td className="py-3.5 px-4">{p.price_unit}</td>
                        <td className="py-3.5 px-4 text-muted-foreground">{p.lead_time_days} days</td>
                        <td className="py-3.5 px-4 text-right font-semibold">
                          {canReadTrade && p.trade_cost != null && (
                            <span className="block">Trade: {formatCurrency(p.trade_cost, currency)}</span>
                          )}
                          {canReadRetail && p.retail_price != null && (
                            <span className="block text-sm text-muted-foreground">
                              Retail: {formatCurrency(p.retail_price, currency)}
                            </span>
                          )}
                        </td>
                        {canManageOrders && (
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Edit ${p.name}`}
                                className="text-muted-foreground hover:text-foreground"
                                onClick={() => openEditProductModal(p)}
                              >
                                <Edit3 className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Delete ${p.name}`}
                                className="text-muted-foreground hover:text-primary"
                                onClick={() =>
                                  setPendingArchive({ kind: 'product', id: p.id, name: p.name })
                                }
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </td>
                        )}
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
                          <div className="flex items-center gap-3">
                            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary/40 flex items-center justify-center">
                              {p.image_path ? (
                                <StorageImage
                                  path={p.image_path}
                                  alt={p.name}
                                  width={96}
                                  height={96}
                                  className="h-full w-full"
                                />
                              ) : (
                                <Package className="h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                              )}
                            </div>
                            <div>
                              <p className="font-semibold text-foreground">{p.name}</p>
                              <p className="text-sm text-muted-foreground">
                                SKU: {p.sku} · {p.vendors?.name ?? 'No vendor'}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <Badge variant="outline">{p.price_unit}</Badge>
                            {canManageOrders && (
                              <>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Edit ${p.name}`}
                                  className="text-muted-foreground hover:text-foreground"
                                  onClick={() => openEditProductModal(p)}
                                >
                                  <Edit3 className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Delete ${p.name}`}
                                  className="text-muted-foreground hover:text-primary"
                                  onClick={() =>
                                    setPendingArchive({ kind: 'product', id: p.id, name: p.name })
                                  }
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                          </div>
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
              <Button type="button" onClick={openNewVendorModal}>
                <Plus className="h-4 w-4" />
                <span>New vendor</span>
              </Button>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            {vendors.map((v) => (
              <Card key={v.id}>
                <CardContent className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-foreground">{v.name}</p>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline">{v.default_lead_time_days}d lead</Badge>
                      {canManageOrders && (
                        <>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${v.name}`}
                            className="h-9 w-9 min-h-[36px] min-w-[36px] text-muted-foreground hover:text-foreground"
                            onClick={() => openEditVendorModal(v)}
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${v.name}`}
                            className="h-9 w-9 min-h-[36px] min-w-[36px] text-muted-foreground hover:text-primary"
                            onClick={() =>
                              setPendingArchive({ kind: 'vendor', id: v.id, name: v.name })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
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

      {tab === 'rates' && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <RateLibraryTab />
        </Suspense>
      )}

      {tab === 'tenders' && canManageOrders && (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <TendersRfqsTab />
        </Suspense>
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
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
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

            <div className="grid gap-3 rounded-lg border border-border bg-secondary/20 p-3 sm:grid-cols-3 items-end">
              <div>
                <Label htmlFor="po-edit-deliv">Expected delivery</Label>
                <Input
                  id="po-edit-deliv"
                  type="date"
                  value={poEditDelivery}
                  onChange={(e) => setPoEditDelivery(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2 flex gap-2 items-end">
                <div className="flex-1">
                  <Label htmlFor="po-edit-notes">PO Notes</Label>
                  <Input
                    id="po-edit-notes"
                    value={poEditNotes}
                    onChange={(e) => setPoEditNotes(e.target.value)}
                    placeholder="Delivery instructions or reference"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const nextDate = poEditDelivery || null;
                    const nextNotes = poEditNotes.trim() || null;
                    const { error } = await supabase
                      .from('purchase_orders')
                      .update({ expected_delivery_date: nextDate, notes: nextNotes })
                      .eq('id', selectedPo.id);
                    if (error) {
                      toast.error(error.message);
                      return;
                    }
                    setSelectedPo((prev) =>
                      prev ? { ...prev, expected_delivery_date: nextDate, notes: nextNotes } : null
                    );
                    void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
                    toast.success('PO details updated');
                  }}
                >
                  Save details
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
                  <div key={line.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <div>
                      <p className="font-medium">{line.description}</p>
                      <p className="text-muted-foreground">
                        {line.quantity} {line.unit} × {formatCurrency(line.unit_cost, currency)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(line.line_total, currency)}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${line.description}`}
                        className="h-9 w-9 min-h-[36px] min-w-[36px] text-muted-foreground hover:text-primary"
                        onClick={() =>
                          setPendingArchive({
                            kind: 'po_line',
                            id: line.id,
                            name: line.description,
                            poId: selectedPo.id,
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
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

      {/* Vendor Modal */}
      <Modal
        open={vendorModalOpen}
        onClose={() => {
          setEditingVendorId(null);
          setVendorModalOpen(false);
        }}
        title={editingVendorId ? 'Edit vendor' : 'New vendor'}
      >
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

      {/* Product Modal */}
      <Modal
        open={productModalOpen}
        onClose={() => {
          setEditingProductId(null);
          setProductModalOpen(false);
        }}
        title={editingProductId ? 'Edit product' : 'New product'}
      >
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
          <div>
            <Label htmlFor="prod-image">Product photo (compressed WebP thumbnail)</Label>
            <Input
              id="prod-image"
              type="file"
              accept="image/*"
              onChange={(e) => setProductImageFile(e.target.files?.[0] ?? null)}
            />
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

      {pendingArchive && (
        <ConfirmArchiveModal
          open={Boolean(pendingArchive)}
          title={
            pendingArchive.kind === 'product'
              ? 'Delete product?'
              : pendingArchive.kind === 'vendor'
                ? 'Delete vendor?'
                : pendingArchive.kind === 'po'
                  ? 'Delete purchase order?'
                  : 'Remove PO item?'
          }
          entityName={pendingArchive.name}
          warning={
            pendingArchive.kind === 'product'
              ? 'Removes this product from the catalogue. Existing proposals and POs retain their saved descriptions.'
              : pendingArchive.kind === 'vendor'
                ? 'Removes this vendor from active vendor dropdowns while preserving past PO records.'
                : pendingArchive.kind === 'po'
                  ? 'Removes this purchase order and recalculates project budget spent.'
                  : 'Removes this line item and updates the PO total automatically.'
          }
          confirmLabel={pendingArchive.kind === 'po_line' ? 'Remove item' : 'Delete'}
          busy={
            archiveProduct.isPending ||
            archiveVendor.isPending ||
            archivePo.isPending ||
            archivePoLine.isPending
          }
          onCancel={() => setPendingArchive(null)}
          onConfirm={async () => {
            const target = pendingArchive;
            if (target.kind === 'product') await archiveProduct.mutateAsync(target.id);
            else if (target.kind === 'vendor') await archiveVendor.mutateAsync(target.id);
            else if (target.kind === 'po') {
              await archivePo.mutateAsync(target.id);
              if (selectedPo?.id === target.id) setSelectedPo(null);
            } else if (target.kind === 'po_line' && target.poId) {
              await archivePoLine.mutateAsync({ id: target.id, poId: target.poId });
            }
            setPendingArchive(null);
          }}
        />
      )}
    </div>
  );
}
