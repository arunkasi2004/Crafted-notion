import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileText, Layers, Plus, Ruler, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { useProjectDrawings, useSeedTakeoffFromRooms } from './hooks';
import {
  DRAWING_DISCIPLINES,
  MAX_DRAWING_BYTES,
  WARN_DRAWING_BYTES,
  type DrawingRow,
} from './schemas';

export function ProjectDrawingsTab({ projectId }: { projectId: string }) {
  const { user, profile } = useAuth();
  const canEdit = profile?.role !== 'site_engineer';
  const queryClient = useQueryClient();
  const { data: drawings = [], isLoading } = useProjectDrawings(projectId);
  const seedRooms = useSeedTakeoffFromRooms();

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [drawingNumber, setDrawingNumber] = useState('');
  const [title, setTitle] = useState('');
  const [discipline, setDiscipline] = useState<(typeof DRAWING_DISCIPLINES)[number]>('Interior');
  const [revision, setRevision] = useState('R0');
  const [supersedesId, setSupersedesId] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    if (!picked) {
      setFile(null);
      return;
    }
    if (picked.size > MAX_DRAWING_BYTES) {
      toast.error('Drawing exceeds the 10 MB free-tier file limit.');
      e.target.value = '';
      setFile(null);
      return;
    }
    if (picked.size > WARN_DRAWING_BYTES) {
      toast.warning('Drawing is larger than 5 MB — consider optimizing PDF vector size.');
    }
    setFile(picked);
  };

  const handleUploadDrawing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !drawingNumber.trim() || !title.trim()) {
      toast.error('Drawing number, title, and PDF/image file are required');
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split('.').pop() || 'pdf';
      const path = `projects/${projectId}/drawings/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, file, { contentType: file.type || 'application/pdf', upsert: false });
      if (upErr) throw upErr;

      const { error: dbErr } = await supabase.from('drawings').insert({
        project_id: projectId,
        drawing_number: drawingNumber.trim().toUpperCase(),
        title: title.trim(),
        discipline,
        revision: revision.trim() || 'R0',
        storage_path: path,
        mime_type: file.type || 'application/pdf',
        file_size_bytes: file.size,
        supersedes_drawing_id: supersedesId || null,
        created_by: user?.id ?? null,
      });
      if (dbErr) throw dbErr;

      void queryClient.invalidateQueries({ queryKey: ['drawings', projectId] });
      toast.success('Drawing uploaded');
      setUploadOpen(false);
      setDrawingNumber('');
      setTitle('');
      setRevision('R0');
      setSupersedesId('');
      setFile(null);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Drawings & Browser Takeoff</h2>
          <p className="text-sm text-muted-foreground">
            Upload floorplans (PDF or image up to 10 MB), calibrate scale, and extract BOQ quantities.
          </p>
        </div>
        {canEdit && (
          <Button type="button" onClick={() => setUploadOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Upload drawing</span>
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : drawings.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <FileText className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              No drawings uploaded yet. Upload a PDF floorplan or image to run calibrated takeoff.
            </p>
            {canEdit && (
              <Button type="button" onClick={() => setUploadOpen(true)}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Upload first drawing</span>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {drawings.map((d: DrawingRow) => {
            const calibratedPages = Object.keys(d.calibration ?? {}).length;
            return (
              <Card key={d.id} className={d.status === 'Superseded' ? 'opacity-75' : ''}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {d.drawing_number} · Rev {d.revision}
                      </p>
                      <CardTitle className="text-lg">{d.title}</CardTitle>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline">{d.discipline}</Badge>
                      <Badge variant={d.status === 'Superseded' ? 'warning' : 'success'}>
                        {d.status}
                      </Badge>
                    </div>
                  </div>
                  <CardDescription>
                    {(d.file_size_bytes / (1024 * 1024)).toFixed(2)} MB ·{' '}
                    {calibratedPages > 0 ? 'Scale calibrated' : 'Needs scale calibration'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center gap-2 pt-2">
                  <Link to={`/projects/${projectId}/drawings/${d.id}`}>
                    <Button type="button" size="sm">
                      <Ruler className="h-4 w-4" aria-hidden="true" />
                      <span>Open Takeoff Canvas</span>
                    </Button>
                  </Link>
                  {canEdit && d.status === 'Active' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={seedRooms.isPending}
                      onClick={() => seedRooms.mutate({ projectId, drawingId: d.id })}
                    >
                      <Layers className="h-4 w-4" aria-hidden="true" />
                      <span>Seed Site Visit Rooms</span>
                    </Button>
                  )}
                  {d.status === 'Superseded' && (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      Superseded revision
                    </span>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload Drawing Revision"
        description="PDF or image floorplan up to 10 MB. Link a superseded drawing to flag linked BOQ quantities for review."
      >
        <form onSubmit={handleUploadDrawing} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="drw-num">Drawing # *</Label>
              <Input
                id="drw-num"
                value={drawingNumber}
                onChange={(e) => setDrawingNumber(e.target.value)}
                placeholder="ID-101"
              />
            </div>
            <div>
              <Label htmlFor="drw-rev">Revision *</Label>
              <Input id="drw-rev" value={revision} onChange={(e) => setRevision(e.target.value)} placeholder="R0" />
            </div>
            <div>
              <Label htmlFor="drw-disc">Discipline</Label>
              <Select
                id="drw-disc"
                value={discipline}
                onChange={(e) => setDiscipline(e.target.value as (typeof DRAWING_DISCIPLINES)[number])}
              >
                {DRAWING_DISCIPLINES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="drw-title">Drawing Title *</Label>
            <Input
              id="drw-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Furniture & Flooring Layout"
            />
          </div>

          {drawings.length > 0 && (
            <div>
              <Label htmlFor="drw-sup">Supersedes existing drawing (optional)</Label>
              <Select
                id="drw-sup"
                value={supersedesId}
                onChange={(e) => setSupersedesId(e.target.value)}
              >
                <option value="">New drawing (does not supersede)</option>
                {drawings
                  .filter((d) => d.status === 'Active')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.drawing_number} Rev {d.revision} — {d.title}
                    </option>
                  ))}
              </Select>
            </div>
          )}

          <div>
            <Label htmlFor="drw-file">PDF or Image File (max 10 MB) *</Label>
            <Input id="drw-file" type="file" accept=".pdf,image/*" onChange={handleFileChange} />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={uploading}>
              {uploading ? 'Uploading…' : 'Upload drawing'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
