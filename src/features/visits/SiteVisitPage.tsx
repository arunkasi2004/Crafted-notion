import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  CloudOff,
  LogIn,
  LogOut as LogOutIcon,
  Plus,
  RefreshCw,
  Ruler,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Skeleton } from '@/components/ui/skeleton';
import { StorageImage } from '@/components/ui/storage-image';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { formatDateTimeToSecond } from '@/lib/format';
import { compressImageForUpload } from '@/lib/imageCompression';
import { computeRoomAreas, formatArea, parseFeetInches } from '@/lib/measurements';
import { offlineDb } from '@/lib/offlineDb';
import { supabase } from '@/lib/supabase';
import { captureOptionalLocation } from '@/features/attendance/hooks';
import { useOfflineSync, useVisitDetail } from './hooks';
import { roomMeasurementSchema, type RoomMeasurementInput } from './schemas';

export function SiteVisitPage() {
  const { id } = useParams<{ id: string }>();
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const [unitOverride, setUnitOverride] = useState<'sqft' | 'sqm' | null>(null);
  const [revisitOpen, setRevisitOpen] = useState(false);
  const [revisitReason, setRevisitReason] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const { visitQuery, roomsQuery, attachmentsQuery } = useVisitDetail(id);
  const queuedRoomsQuery = useQuery({
    queryKey: ['queued_rooms', id],
    queryFn: () => offlineDb.queuedRooms.where('siteVisitId').equals(id!).toArray(),
    enabled: Boolean(id),
  });
  const visit = visitQuery.data;
  const serverRooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);
  const queuedRooms = useMemo(() => queuedRoomsQuery.data ?? [], [queuedRoomsQuery.data]);
  const rooms = useMemo(() => {
    const offlineMapped = queuedRooms.map((q) => {
      const areas = computeRoomAreas(q.lengthFt, q.widthFt, q.heightFt, q.deductionsSqFt);
      return {
        id: `offline-${q.localId}`,
        lead_id: q.leadId,
        project_id: q.projectId,
        site_visit_id: q.siteVisitId,
        name: `${q.name} (Pending Sync)`,
        length_ft: q.lengthFt,
        width_ft: q.widthFt,
        height_ft: q.heightFt,
        deductions_sq_ft: q.deductionsSqFt,
        floor_sq_ft: areas.floorSqFt,
        wall_sq_ft: areas.wallSqFt,
        notes: q.notes,
        measured_at: q.measuredAt,
        measured_by: q.measuredBy,
        created_at: q.measuredAt,
        updated_at: q.clientUpdatedAt,
        created_by: q.measuredBy,
        archived_at: null,
      };
    });
    return [...serverRooms, ...offlineMapped];
  }, [queuedRooms, serverRooms]);
  const attachments = useMemo(() => attachmentsQuery.data ?? [], [attachmentsQuery.data]);

  const invalidateVisit = () => {
    void queryClient.invalidateQueries({ queryKey: ['site_visit', id] });
    void queryClient.invalidateQueries({ queryKey: ['rooms', 'visit', id] });
    void queryClient.invalidateQueries({ queryKey: ['queued_rooms', id] });
    void queryClient.invalidateQueries({ queryKey: ['attachments', 'site_visit', id] });
    if (visit?.lead_id) {
      void queryClient.invalidateQueries({ queryKey: ['lead'] });
      void queryClient.invalidateQueries({ queryKey: ['leads'] });
    }
  };

  const { online, pendingCount, syncing, syncNow, refreshCount } = useOfflineSync(invalidateVisit);

  const unit = unitOverride ?? settings?.measurement_unit ?? 'sqft';
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<RoomMeasurementInput>({
    resolver: zodResolver(roomMeasurementSchema),
    defaultValues: {
      name: '',
      length: '',
      width: '',
      height: '10 ft',
      deductions_sq_ft: 0,
      notes: '',
    },
  });

  const liveLength = parseFeetInches(watch('length')) ?? 0;
  const liveWidth = parseFeetInches(watch('width')) ?? 0;
  const liveHeight = parseFeetInches(watch('height')) ?? 0;
  const liveDed = Number(watch('deductions_sq_ft') || 0);
  const livePreview = computeRoomAreas(liveLength, liveWidth, liveHeight, liveDed);

  const totalSqFt = useMemo(
    () => rooms.reduce((sum, r) => sum + Number(r.floor_sq_ft), 0),
    [rooms]
  );

  const updateVisit = async (patch: Record<string, unknown>, successMsg: string) => {
    if (!visit) return;
    const nowIso = new Date().toISOString();

    if (!navigator.onLine) {
      await offlineDb.queuedVisits.add({
        visitId: visit.id,
        patch,
        clientUpdatedAt: nowIso,
        createdAt: nowIso,
      });
      await refreshCount();
      toast('Saved offline — waiting to sync');
      return;
    }

    const { error } = await supabase
      .from('site_visits')
      .update({ ...patch, client_updated_at: nowIso })
      .eq('id', visit.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    invalidateVisit();
    toast.success(successMsg);
  };

  const onAddRoom = async (values: RoomMeasurementInput) => {
    if (!visit) return;
    const lengthFt = parseFeetInches(values.length) ?? 0;
    const widthFt = parseFeetInches(values.width) ?? 0;
    const heightFt = values.height ? (parseFeetInches(values.height) ?? 0) : 0;
    const nowIso = new Date().toISOString();

    if (!navigator.onLine) {
      await offlineDb.queuedRooms.add({
        localId: crypto.randomUUID(),
        leadId: visit.lead_id,
        projectId: visit.project_id,
        siteVisitId: visit.id,
        name: values.name.trim(),
        lengthFt,
        widthFt,
        heightFt,
        deductionsSqFt: Number(values.deductions_sq_ft || 0),
        notes: values.notes?.trim() || null,
        measuredAt: nowIso,
        measuredBy: user?.id ?? null,
        clientUpdatedAt: nowIso,
      });
      await refreshCount();
      void queryClient.invalidateQueries({ queryKey: ['queued_rooms', id] });
      reset({ name: '', length: '', width: '', height: '10 ft', deductions_sq_ft: 0, notes: '' });
      toast('Room saved offline — waiting to sync');
      return;
    }

    const { error } = await supabase.from('rooms').insert({
      lead_id: visit.lead_id,
      project_id: visit.project_id,
      site_visit_id: visit.id,
      name: values.name.trim(),
      length_ft: lengthFt,
      width_ft: widthFt,
      height_ft: heightFt,
      deductions_sq_ft: Number(values.deductions_sq_ft || 0),
      notes: values.notes?.trim() || null,
      measured_at: nowIso,
      measured_by: user?.id ?? null,
      created_by: user?.id ?? null,
    });

    if (error) {
      toast.error(error.message);
      return;
    }

    reset({ name: '', length: '', width: '', height: '10 ft', deductions_sq_ft: 0, notes: '' });
    invalidateVisit();
    toast.success('Room measurement saved');
  };

  const handlePhotoUpload = async (file: File | undefined, kind: 'photo' | 'sketch') => {
    if (!file || !visit) return;
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageForUpload(file);
      const fileName = `${file.name.replace(/\.[^.]+$/, '')}.webp`;
      const nowIso = new Date().toISOString();

      if (!navigator.onLine) {
        await offlineDb.queuedPhotos.add({
          localId: crypto.randomUUID(),
          entityType: 'site_visit',
          entityId: visit.id,
          fileName,
          caption: kind === 'sketch' ? 'Site sketch' : 'Room photo',
          kind,
          blob: compressed.blob,
          sizeBytes: compressed.sizeBytes,
          createdAt: nowIso,
        });
        await refreshCount();
        toast(`Compressed (${Math.round(compressed.sizeBytes / 1024)} KB) & queued offline`);
        return;
      }

      const path = `site_visit/${visit.id}/${Date.now()}-${fileName}`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp', upsert: false });
      if (upErr) throw upErr;

      const { error: attErr } = await supabase.from('attachments').insert({
        entity_type: 'site_visit',
        entity_id: visit.id,
        storage_path: path,
        kind,
        caption: kind === 'sketch' ? 'Site sketch' : 'Room photo',
        file_size_bytes: compressed.sizeBytes,
        created_by: user?.id ?? null,
      });
      if (attErr) throw attErr;

      invalidateVisit();
      toast.success(`Uploaded (${Math.round(compressed.sizeBytes / 1024)} KB WebP)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Photo compression/upload failed');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleMarkDone = async () => {
    if (!visit) return;
    await updateVisit(
      {
        status: 'Done',
        check_out_at: visit.check_out_at ?? new Date().toISOString(),
      },
      'Site visit marked Done'
    );
    if (visit.lead_id && navigator.onLine) {
      if (profile?.role === 'owner' || profile?.role === 'manager') {
        const { error: stageErr } = await supabase
          .from('leads')
          .update({ stage: 'Site visit done' })
          .eq('id', visit.lead_id);
        if (stageErr) toast.error(stageErr.message);
      } else if (profile?.role === 'designer') {
        const { error: stageErr } = await supabase.rpc('save_designer_lead', {
          p_lead_id: visit.lead_id,
          p_stage: 'Site visit done',
        });
        if (stageErr) toast.error(stageErr.message);
      }
      invalidateVisit();
    }
  };

  if (visitQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (!visit) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-4">
          <p className="text-base text-muted-foreground">Site visit not found.</p>
          <Link to="/leads">
            <Button>Back to Leads</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Sync Status */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          {visit.lead_id && (
            <Link
              to={`/leads/${visit.lead_id}`}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to lead</span>
            </Link>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Site Visit</h1>
            <Badge>{visit.status}</Badge>
            {pendingCount > 0 || !online ? (
              <Badge variant="warning">
                <CloudOff className="mr-1 h-3.5 w-3.5" />
                Waiting to sync ({pendingCount})
              </Badge>
            ) : (
              <Badge variant="success">
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                Synced
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {visit.address || 'Site address pending'} · Scheduled:{' '}
            {formatDateTimeToSecond(visit.scheduled_at, tz)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingCount > 0 && online && (
            <Button type="button" variant="outline" disabled={syncing} onClick={() => void syncNow()}>
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>Sync now</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => setUnitOverride(unit === 'sqft' ? 'sqm' : 'sqft')}
          >
            Units: {unit === 'sqft' ? 'sq ft' : 'sq m'}
          </Button>
        </div>
      </div>

      {/* Check-in / Check-out & Outcome */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>
              Check-in:{' '}
              <strong className="text-foreground">
                {visit.check_in_at ? formatDateTimeToSecond(visit.check_in_at, tz) : 'Not checked in'}
              </strong>
            </p>
            <p>
              Check-out:{' '}
              <strong className="text-foreground">
                {visit.check_out_at ? formatDateTimeToSecond(visit.check_out_at, tz) : 'Not checked out'}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {!visit.check_in_at && (
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  const nowIso = new Date().toISOString();
                  await updateVisit({ check_in_at: nowIso }, 'Checked in at site');
                  if (navigator.onLine) {
                    const loc = await captureOptionalLocation();
                    await supabase.rpc('check_in_attendance', {
                      p_work_mode: 'Project site',
                      p_project_id: visit.project_id ?? null,
                      p_site_visit_id: visit.id,
                      p_device_time: nowIso,
                      p_latitude: loc.latitude,
                      p_longitude: loc.longitude,
                      p_notes: `Site visit at ${visit.address ?? ''}`,
                    });
                    void queryClient.invalidateQueries({ queryKey: ['attendance'] });
                  }
                }}
              >
                <LogIn className="h-4 w-4" />
                <span>Check in</span>
              </Button>
            )}
            {visit.check_in_at && !visit.check_out_at && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  void updateVisit({ check_out_at: new Date().toISOString() }, 'Checked out')
                }
              >
                <LogOutIcon className="h-4 w-4" />
                <span>Check out</span>
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setRevisitOpen(true)}>
              Needs revisit
            </Button>
            <Button type="button" onClick={() => void handleMarkDone()}>
              <CheckCircle2 className="h-4 w-4" />
              <span>Mark Done</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Room Measurements */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Ruler className="h-5 w-5 text-primary" />
              <span>Measure a Room</span>
            </CardTitle>
            <CardDescription>
              Type feet and inches like <code className="font-mono">12 ft 6 in</code> or{' '}
              <code className="font-mono">12&apos;6&quot;</code>. Subtract doors and windows from wall area.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onAddRoom)} className="space-y-4">
              <div>
                <Label htmlFor="rm-name">Room name *</Label>
                <Input id="rm-name" placeholder="Master Bedroom" {...register('name')} />
                {errors.name && <p className="mt-1 text-sm text-destructive">{errors.name.message}</p>}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="rm-len">Length *</Label>
                  <Input id="rm-len" placeholder="12 ft 6 in" {...register('length')} />
                  {errors.length && (
                    <p className="mt-1 text-sm text-destructive">{errors.length.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="rm-wid">Width *</Label>
                  <Input id="rm-wid" placeholder="10 ft 0 in" {...register('width')} />
                  {errors.width && (
                    <p className="mt-1 text-sm text-destructive">{errors.width.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="rm-ht">Ceiling height</Label>
                  <Input id="rm-ht" placeholder="10 ft" {...register('height')} />
                </div>
                <div>
                  <Label htmlFor="rm-ded">Door/window deductions (sq ft)</Label>
                  <Input id="rm-ded" type="number" step="0.01" min="0" {...register('deductions_sq_ft')} />
                </div>
              </div>

              <div className="rounded-md border border-border bg-secondary/45 p-3 text-sm flex flex-wrap justify-between gap-2">
                <span>
                  Floor: <strong>{formatArea(livePreview.floorSqFt, unit)}</strong>
                </span>
                <span>
                  Walls (net): <strong>{formatArea(livePreview.wallSqFt, unit)}</strong>
                </span>
              </div>

              <div>
                <Label htmlFor="rm-notes">Room notes</Label>
                <Textarea id="rm-notes" placeholder="Wardrobe niche on east wall" {...register('notes')} />
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                <Plus className="h-4 w-4" />
                <span>{isSubmitting ? 'Saving...' : 'Add room measurement'}</span>
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Measured Rooms List + Photos */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Measured Rooms</CardTitle>
              <CardDescription>
                Project total floor area: <strong>{formatArea(totalSqFt, unit)}</strong>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {rooms.length === 0 ? (
                <p className="text-base text-muted-foreground">No rooms measured yet.</p>
              ) : (
                rooms.map((r) => (
                  <div key={r.id} className="rounded-lg border border-border p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{r.name}</span>
                      <Badge variant="neutral">{formatArea(r.floor_sq_ft, unit)}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {r.length_ft} ft × {r.width_ft} ft (H: {r.height_ft} ft) · Wall:{' '}
                      {formatArea(r.wall_sq_ft, unit)}
                    </p>
                    {r.notes && <p className="text-sm text-muted-foreground">{r.notes}</p>}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Camera className="h-5 w-5 text-primary" />
                <span>Site Photos & Sketches</span>
              </CardTitle>
              <CardDescription>
                Compressed automatically in browser to &le;1600px WebP (~300 KB).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-4 py-2 text-base font-medium hover:bg-secondary">
                  <Camera className="h-4 w-4" />
                  <span>{uploadingPhoto ? 'Compressing...' : 'Take / Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    disabled={uploadingPhoto}
                    onChange={(e) => void handlePhotoUpload(e.target.files?.[0], 'photo')}
                  />
                </label>

                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-4 py-2 text-base font-medium hover:bg-secondary">
                  <span>Upload Sketch</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploadingPhoto}
                    onChange={(e) => void handlePhotoUpload(e.target.files?.[0], 'sketch')}
                  />
                </label>
              </div>

              {attachments.length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {attachments.map((att) => (
                    <div key={att.id} className="overflow-hidden rounded-lg border border-border">
                      <StorageImage
                        path={att.storage_path}
                        alt={att.caption ?? 'Site photo'}
                        width={400}
                        height={240}
                        className="h-28 w-full"
                      />
                      <div className="px-2 py-1.5 text-xs text-muted-foreground flex justify-between">
                        <span>{att.kind}</span>
                        <span>
                          {att.file_size_bytes ? `${Math.round(att.file_size_bytes / 1024)} KB` : ''}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Modal
        open={revisitOpen}
        onClose={() => setRevisitOpen(false)}
        title="Needs revisit"
        description="Explain why a follow-up visit is required."
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="rv-reason">Reason *</Label>
            <Textarea
              id="rv-reason"
              value={revisitReason}
              onChange={(e) => setRevisitReason(e.target.value)}
              placeholder="False ceiling locked; need access to utility balcony"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRevisitOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!revisitReason.trim()}
              onClick={async () => {
                await updateVisit(
                  { status: 'Needs revisit', revisit_reason: revisitReason.trim() },
                  'Marked Needs revisit'
                );
                setRevisitOpen(false);
              }}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
