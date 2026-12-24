import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import type { RoomRow } from '@/features/visits/schemas';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useProducts } from './hooks';
import type { MaterialEstimateResult } from './schemas';

interface MaterialEstimatorModalProps {
  open: boolean;
  onClose: () => void;
  defaultProjectId?: string;
}

export function MaterialEstimatorModal({
  open,
  onClose,
  defaultProjectId = '',
}: MaterialEstimatorModalProps) {
  const { profile, user } = useAuth();
  const role = profile?.role;
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: projects = [] } = useProjects('');
  const { data: products = [] } = useProducts('');

  const [projectId, setProjectId] = useState(defaultProjectId);
  const [roomId, setRoomId] = useState('');
  const [productId, setProductId] = useState('');
  const [areaKind, setAreaKind] = useState<'floor' | 'wall'>('floor');
  const [wasteOverride, setWasteOverride] = useState('');
  const [estimate, setEstimate] = useState<MaterialEstimateResult | null>(null);
  const [calculating, setCalculating] = useState(false);

  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const { data: rooms = [] } = useQuery({
    queryKey: ['rooms', 'estimator', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rooms')
        .select('*')
        .eq('project_id', projectId)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as RoomRow[];
    },
    enabled: Boolean(projectId),
  });

  const handleCalculate = async () => {
    if (!roomId || !productId) {
      toast.error('Select a room and a product');
      return;
    }
    setCalculating(true);
    try {
      const { data, error } = await supabase.rpc('estimate_material', {
        p_room_id: roomId,
        p_product_id: productId,
        p_area_kind: areaKind,
        p_waste_override: wasteOverride.trim() ? Number(wasteOverride) : null,
      });
      if (error) throw error;
      setEstimate(data as MaterialEstimateResult);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Estimation failed');
    } finally {
      setCalculating(false);
    }
  };

  const handleAddToProposal = async () => {
    if (!estimate || !projectId) return;
    try {
      let { data: draft } = await supabase
        .from('proposals')
        .select('id')
        .eq('project_id', projectId)
        .eq('status', 'Draft')
        .is('archived_at', null)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!draft) {
        const { data: created, error: pErr } = await supabase
          .from('proposals')
          .insert({
            project_id: projectId,
            title: 'Material Proposal',
            created_by: user?.id ?? null,
          })
          .select('id')
          .single();
        if (pErr) throw pErr;
        draft = created;
      }

      const { data: item, error: itemErr } = await supabase
        .from('proposal_items')
        .insert({
          proposal_id: draft.id,
          kind: 'product',
          room_id: estimate.room_id,
          product_id: estimate.product_id,
          description: `${estimate.product_name} (${estimate.room_name})`,
          quantity: estimate.units_needed,
          unit: estimate.price_unit,
          unit_price: estimate.retail_unit_price ?? 0,
          markup_percent: 0,
          taxable: true,
          created_by: user?.id ?? null,
        })
        .select('id')
        .single();
      if (itemErr) throw itemErr;

      if ((role === 'owner' || role === 'manager') && estimate.trade_unit_cost !== null) {
        await supabase.from('proposal_item_costs').upsert({
          proposal_item_id: item.id,
          unit_cost: estimate.trade_unit_cost,
          created_by: user?.id ?? null,
        });
      }

      void queryClient.invalidateQueries({ queryKey: ['proposals', 'project', projectId] });
      toast.success(`Added ${estimate.units_needed} ${estimate.price_unit} to Draft proposal`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add to proposal');
    }
  };

  const handleAddToPo = async () => {
    if (!estimate || !projectId) return;
    try {
      const prod = products.find((p) => p.id === estimate.product_id);
      if (!prod?.vendor_id) {
        toast.error('Assign a vendor to this product before creating a PO');
        return;
      }

      let { data: po } = await supabase
        .from('purchase_orders')
        .select('id')
        .eq('project_id', projectId)
        .eq('vendor_id', prod.vendor_id)
        .eq('status', 'Draft')
        .is('archived_at', null)
        .limit(1)
        .maybeSingle();

      if (!po) {
        const poNumber = `PO-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 9000) + 1000)}`;
        const { data: createdPo, error: poErr } = await supabase
          .from('purchase_orders')
          .insert({
            project_id: projectId,
            vendor_id: prod.vendor_id,
            po_number: poNumber,
            status: 'Draft',
            expected_delivery_date: new Date(
              Date.now() + (prod.lead_time_days || 14) * 86400_000
            )
              .toISOString()
              .slice(0, 10),
            created_by: user?.id ?? null,
          })
          .select('id')
          .single();
        if (poErr) throw poErr;
        po = createdPo;
      }

      const { error: lineErr } = await supabase.from('po_lines').insert({
        po_id: po.id,
        product_id: estimate.product_id,
        room_id: estimate.room_id,
        description: `${estimate.product_name} (${estimate.room_name})`,
        quantity: estimate.units_needed,
        unit: estimate.price_unit,
        unit_cost: estimate.trade_unit_cost ?? 0,
        created_by: user?.id ?? null,
      });
      if (lineErr) throw lineErr;

      void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
      void queryClient.invalidateQueries({ queryKey: ['project_order_summaries'] });
      toast.success(`Added ${estimate.units_needed} ${estimate.price_unit} to Draft PO`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add to PO');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Material Estimator (SQL)"
      description="Calculates rounded-up boxes/units with waste allowance from measured room sq ft."
      maxWidthClassName="max-w-xl"
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="est-proj">Project</Label>
            <Select
              id="est-proj"
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setRoomId('');
                setEstimate(null);
              }}
            >
              <option value="">Select project...</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="est-room">Measured room</Label>
            <Select
              id="est-room"
              value={roomId}
              onChange={(e) => {
                setRoomId(e.target.value);
                setEstimate(null);
              }}
            >
              <option value="">Select room...</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.floor_sq_ft} sq ft floor)
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label htmlFor="est-prod">Product</Label>
            <Select
              id="est-prod"
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setEstimate(null);
              }}
            >
              <option value="">Select product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.coverage_per_unit} sq ft / {p.price_unit})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="est-surface">Surface</Label>
            <Select
              id="est-surface"
              value={areaKind}
              onChange={(e) => setAreaKind(e.target.value as 'floor' | 'wall')}
            >
              <option value="floor">Floor area</option>
              <option value="wall">Wall area</option>
            </Select>
          </div>
        </div>

        <div className="flex items-end gap-3">
          <div className="w-40">
            <Label htmlFor="est-waste">Waste % override</Label>
            <Input
              id="est-waste"
              type="number"
              min="0"
              placeholder="Product default"
              value={wasteOverride}
              onChange={(e) => setWasteOverride(e.target.value)}
            />
          </div>
          <Button type="button" disabled={calculating} onClick={() => void handleCalculate()}>
            <Calculator className="h-4 w-4" />
            <span>{calculating ? 'Calculating...' : 'Calculate'}</span>
          </Button>
        </div>

        {estimate && (
          <div className="rounded-lg border border-border bg-secondary/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                {estimate.units_needed} {estimate.price_unit}(s) needed
              </span>
              <Badge>
                {estimate.area_sq_ft} sq ft + {estimate.waste_percent}% waste
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Coverage: {estimate.coverage_per_unit} sq ft per {estimate.price_unit}
            </p>

            <div className="grid gap-2 sm:grid-cols-3 text-sm pt-2 border-t border-border">
              {estimate.trade_total !== null && (
                <div>
                  <span className="text-muted-foreground">Trade cost:</span>{' '}
                  <strong className="tabular-nums">
                    {formatCurrency(estimate.trade_total, currency)}
                  </strong>
                </div>
              )}
              {estimate.retail_total !== null && (
                <div>
                  <span className="text-muted-foreground">Client price:</span>{' '}
                  <strong className="tabular-nums">
                    {formatCurrency(estimate.retail_total, currency)}
                  </strong>
                </div>
              )}
              {estimate.markup_percent !== null && (
                <div>
                  <span className="text-muted-foreground">Markup:</span>{' '}
                  <strong>{estimate.markup_percent}%</strong>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {(role === 'owner' || role === 'manager') && (
                <Button type="button" variant="outline" onClick={() => void handleAddToProposal()}>
                  Add to Draft Proposal
                </Button>
              )}
              {(role === 'owner' || role === 'manager') && (
                <Button type="button" onClick={() => void handleAddToPo()}>
                  Add to Draft PO
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
