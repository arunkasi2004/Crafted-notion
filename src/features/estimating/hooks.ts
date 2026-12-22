import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { QUERY_STALE } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type {
  AssemblyRow,
  BoqItemRow,
  BoqProgressRow,
  BoqRow,
  DrawingRow,
  EstimateLineRow,
  EstimateMarginRow,
  EstimateRow,
  EstimateSummaryRow,
  RateItemCostRow,
  RateItemFormInput,
  RateItemRow,
  RunningBillRow,
  SiteEngineerBoqItemRow,
  TakeoffMeasurementRow,
} from './schemas';

export function useRateItems(search = '') {
  const { profile } = useAuth();
  const canRead = profile?.role && profile.role !== 'site_engineer';

  return useQuery({
    queryKey: ['rate_items', search],
    queryFn: async () => {
      let q = supabase
        .from('rate_items')
        .select('*')
        .is('archived_at', null)
        .order('code', { ascending: true })
        .limit(500);
      if (search.trim()) {
        const term = `%${search.trim()}%`;
        q = q.or(`code.ilike.${term},name.ilike.${term},category.ilike.${term}`);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as RateItemRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(canRead && isSupabaseConfigured),
  });
}

export function useRateItemCosts() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  return useQuery({
    queryKey: ['rate_item_costs'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rate_item_costs')
        .select('*')
        .is('archived_at', null)
        .order('effective_from', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RateItemCostRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  });
}

export function useCreateRateItem() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: RateItemFormInput) => {
      const { data: item, error } = await supabase
        .from('rate_items')
        .insert({
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          category: input.category,
          unit: input.unit.trim(),
          client_rate: input.client_rate,
          default_waste_pct: input.default_waste_pct,
          taxable: input.taxable,
          effective_from: input.effective_from,
          notes: input.notes?.trim() || null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (isAdmin && (input.material_cost || input.labour_cost || input.equipment_cost)) {
        const { error: costErr } = await supabase.from('rate_item_costs').insert({
          rate_item_id: item.id,
          material_cost: input.material_cost ?? 0,
          labour_cost: input.labour_cost ?? 0,
          equipment_cost: input.equipment_cost ?? 0,
          effective_from: input.effective_from,
          created_by: user?.id ?? null,
        });
        if (costErr) throw costErr;
      }
      return item as RateItemRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rate_items'] });
      void queryClient.invalidateQueries({ queryKey: ['rate_item_costs'] });
      toast.success('Rate item saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useArchiveRateItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('rate_items')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rate_items'] });
      toast.success('Rate item archived');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useAssemblies() {
  const { profile } = useAuth();
  const canRead = profile?.role && profile.role !== 'site_engineer';

  return useQuery({
    queryKey: ['assemblies'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assemblies')
        .select('*, assembly_lines(*)')
        .is('archived_at', null)
        .order('code', { ascending: true });
      if (error) throw error;
      return (data ?? []) as AssemblyRow[];
    },
    staleTime: QUERY_STALE.REFERENCE,
    enabled: Boolean(canRead && isSupabaseConfigured),
  });
}

export function useCreateAssembly() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      code: string;
      name: string;
      category: string;
      unit: string;
      description?: string;
      lines: Array<{
        rate_item_id: string | null;
        description: string;
        unit: string;
        quantity_per_unit: number;
        waste_pct: number;
      }>;
    }) => {
      const { data: assembly, error } = await supabase
        .from('assemblies')
        .insert({
          code: params.code.trim().toUpperCase(),
          name: params.name.trim(),
          category: params.category.trim(),
          unit: params.unit.trim(),
          description: params.description?.trim() || null,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (params.lines.length > 0) {
        const { error: lineErr } = await supabase.from('assembly_lines').insert(
          params.lines.map((l, idx) => ({
            assembly_id: assembly.id,
            rate_item_id: l.rate_item_id,
            description: l.description,
            unit: l.unit,
            quantity_per_unit: l.quantity_per_unit,
            waste_pct: l.waste_pct,
            sort_order: idx + 1,
            created_by: user?.id ?? null,
          }))
        );
        if (lineErr) throw lineErr;
      }
      return assembly as AssemblyRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assemblies'] });
      toast.success('Assembly saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useProjectDrawings(projectId: string | undefined) {
  return useQuery({
    queryKey: ['drawings', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('drawings')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('drawing_number', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as DrawingRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });
}

export function useDrawing(drawingId: string | undefined) {
  return useQuery({
    queryKey: ['drawing', drawingId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('drawings')
        .select('*')
        .eq('id', drawingId!)
        .maybeSingle();
      if (error) throw error;
      return data as DrawingRow | null;
    },
    enabled: Boolean(drawingId && isSupabaseConfigured),
  });
}

export function useTakeoffMeasurements(drawingId: string | undefined) {
  return useQuery({
    queryKey: ['takeoff_measurements', drawingId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('takeoff_measurements')
        .select('*')
        .eq('drawing_id', drawingId!)
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as TakeoffMeasurementRow[];
    },
    enabled: Boolean(drawingId && isSupabaseConfigured),
  });
}

export function useProjectTakeoffMeasurements(projectId: string | undefined) {
  return useQuery({
    queryKey: ['takeoff_measurements', 'project', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('takeoff_measurements')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as TakeoffMeasurementRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });
}

export function useSaveCalibration(drawingId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (calibration: DrawingRow['calibration']) => {
      const { data, error } = await supabase
        .from('drawings')
        .update({ calibration })
        .eq('id', drawingId!)
        .select('*')
        .single();
      if (error) throw error;
      return data as DrawingRow;
    },
    onSuccess: (row) => {
      queryClient.setQueryData(['drawing', row.id], row);
      void queryClient.invalidateQueries({ queryKey: ['drawings', row.project_id] });
      toast.success('Scale calibration saved');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useCreateTakeoffMeasurement() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      drawing_id: string;
      project_id: string;
      page_number: number;
      room_id?: string | null;
      kind: 'polyline' | 'polygon' | 'count';
      label: string;
      trade: string;
      unit: string;
      points_json: Array<{ x: number; y: number }>;
      cutouts_json?: Array<Array<{ x: number; y: number }>>;
      raw_quantity: number;
      waste_pct: number;
    }) => {
      const { data, error } = await supabase
        .from('takeoff_measurements')
        .insert({
          ...params,
          room_id: params.room_id ?? null,
          cutouts_json: params.cutouts_json ?? [],
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      return data as TakeoffMeasurementRow;
    },
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', row.drawing_id] });
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', 'project', row.project_id] });
      toast.success(`Saved measurement: ${row.label}`);
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useArchiveTakeoffMeasurement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; drawingId: string; projectId: string }) => {
      const { error } = await supabase
        .from('takeoff_measurements')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', params.id);
      if (error) throw error;
      return params;
    },
    onSuccess: (p) => {
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', p.drawingId] });
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', 'project', p.projectId] });
      toast.success('Measurement removed');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useSeedTakeoffFromRooms() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { projectId: string; drawingId: string }) => {
      const { data, error } = await supabase.rpc('seed_takeoff_from_rooms', {
        p_project_id: params.projectId,
        p_drawing_id: params.drawingId,
      });
      if (error) throw error;
      return { count: Number(data ?? 0), ...params };
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', res.drawingId] });
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', 'project', res.projectId] });
      toast.success(
        res.count > 0
          ? `Seeded ${res.count} room measurement(s) from Site Visit`
          : 'All site-visit rooms are already seeded on this drawing'
      );
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });
}

export function useProjectEstimates(projectId: string | undefined) {
  const { profile } = useAuth();
  const canRead = profile?.role && profile.role !== 'site_engineer';

  return useQuery({
    queryKey: ['estimates', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('estimates')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('version', { ascending: false });
      if (error) throw error;
      return (data ?? []) as EstimateRow[];
    },
    enabled: Boolean(projectId && canRead && isSupabaseConfigured),
  });
}

export function useEstimateDetail(estimateId: string | undefined) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';

  const linesQuery = useQuery({
    queryKey: ['estimate_lines', estimateId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('estimate_lines')
        .select('*')
        .eq('estimate_id', estimateId!)
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as EstimateLineRow[];
    },
    enabled: Boolean(estimateId && isSupabaseConfigured),
  });

  const summaryQuery = useQuery({
    queryKey: ['estimate_summary', estimateId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('estimate_client_summaries')
        .select('*')
        .eq('estimate_id', estimateId!)
        .maybeSingle();
      if (error) throw error;
      return data as EstimateSummaryRow | null;
    },
    enabled: Boolean(estimateId && isSupabaseConfigured),
  });

  const marginQuery = useQuery({
    queryKey: ['estimate_margin', estimateId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('estimate_margin_summaries')
        .select('*')
        .eq('estimate_id', estimateId!)
        .maybeSingle();
      if (error) throw error;
      return data as EstimateMarginRow | null;
    },
    enabled: Boolean(estimateId && isAdmin && isSupabaseConfigured),
  });

  return { linesQuery, summaryQuery, marginQuery };
}

export function useProjectBoqs(projectId: string | undefined) {
  const { profile } = useAuth();
  const isSiteEngineer = profile?.role === 'site_engineer';

  const boqsQuery = useQuery({
    queryKey: ['boqs', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('boqs')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('version', { ascending: false });
      if (error) throw error;
      return (data ?? []) as BoqRow[];
    },
    enabled: Boolean(projectId && !isSiteEngineer && isSupabaseConfigured),
  });

  const engineerItemsQuery = useQuery({
    queryKey: ['site_engineer_boq_items', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('site_engineer_boq_items')
        .select('*')
        .eq('project_id', projectId!)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as SiteEngineerBoqItemRow[];
    },
    enabled: Boolean(projectId && isSiteEngineer && isSupabaseConfigured),
  });

  return { boqsQuery, engineerItemsQuery };
}

export function useBoqDetail(boqId: string | undefined, projectId: string | undefined) {
  const { profile } = useAuth();
  const isSiteEngineer = profile?.role === 'site_engineer';

  const itemsQuery = useQuery({
    queryKey: ['boq_items', boqId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('boq_items')
        .select('*')
        .eq('boq_id', boqId!)
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as BoqItemRow[];
    },
    enabled: Boolean(boqId && !isSiteEngineer && isSupabaseConfigured),
  });

  const progressQuery = useQuery({
    queryKey: ['boq_progress', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('boq_progress')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as BoqProgressRow[];
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const billsQuery = useQuery({
    queryKey: ['running_bills', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('running_bills')
        .select('*')
        .eq('project_id', projectId!)
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RunningBillRow[];
    },
    enabled: Boolean(projectId && !isSiteEngineer && isSupabaseConfigured),
  });

  return { itemsQuery, progressQuery, billsQuery };
}
