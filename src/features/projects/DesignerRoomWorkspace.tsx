import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, MessageSquarePlus, Palette, Ruler, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import type { RoomRow } from '@/features/visits/schemas';
import { humanizeDbError } from '@/lib/errors';
import { compressImageForUpload } from '@/lib/imageCompression';
import { formatArea, parseFeetInches } from '@/lib/measurements';
import { supabase } from '@/lib/supabase';

interface RoomTemplateRow {
  id: string;
  name: string;
  room_type: string;
  style_notes: string | null;
  palette_swatches: Array<{ hex: string; label: string }>;
  default_items: string[];
}

export function DesignerRoomWorkspace({
  projectId,
  rooms,
  unit,
  canEditBoards,
  onOpenTab,
}: {
  projectId: string;
  rooms: RoomRow[];
  unit: 'sqft' | 'sqm';
  canEditBoards: boolean;
  onOpenTab: (tab: 'Rooms' | 'Boards' | 'Site Ops' | 'Files') => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [siteModal, setSiteModal] = useState<null | 'photo' | 'measure' | 'snag' | 'note'>(null);
  const [templateModalRoom, setTemplateModalRoom] = useState<RoomRow | null>(null);
  const [busy, setBusy] = useState(false);

  // Quick Photo state
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');

  // Quick Measure state
  const [mName, setMName] = useState('');
  const [mLen, setMLen] = useState('');
  const [mWid, setMWid] = useState('');
  const [mHt, setMHt] = useState('10 ft');

  // Quick Snag state
  const [snagTitle, setSnagTitle] = useState('');
  const [snagDesc, setSnagDesc] = useState('');
  const [snagPriority, setSnagPriority] = useState<'Low' | 'Medium' | 'High' | 'Critical'>('Medium');

  // Quick Note state
  const [noteBody, setNoteBody] = useState('');

  const { data: templates = [] } = useQuery({
    queryKey: ['room_templates'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('room_templates')
        .select('*')
        .eq('active', true)
        .is('archived_at', null)
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RoomTemplateRow[];
    },
  });

  const handlePhotoUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoFile) {
      toast.error('Select a site photo');
      return;
    }
    setBusy(true);
    try {
      const compressed = await compressImageForUpload(photoFile);
      const path = `project/${projectId}/${Date.now()}-${photoFile.name.replace(/\.[^.]+$/, '')}.webp`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp' });
      if (upErr) throw upErr;

      const { error: attErr } = await supabase.from('attachments').insert({
        entity_type: 'project',
        entity_id: projectId,
        storage_path: path,
        kind: 'photo',
        caption: photoCaption.trim() || photoFile.name,
        file_size_bytes: compressed.sizeBytes,
        created_by: user?.id ?? null,
      });
      if (attErr) throw attErr;

      void queryClient.invalidateQueries({ queryKey: ['attachments', 'project', projectId] });
      toast.success('Compressed site photo saved');
      setPhotoFile(null);
      setPhotoCaption('');
      setSiteModal(null);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickMeasure = async (e: React.FormEvent) => {
    e.preventDefault();
    const len = parseFeetInches(mLen);
    const wid = parseFeetInches(mWid);
    const ht = parseFeetInches(mHt);
    if (!mName.trim() || !len || !wid) {
      toast.error('Enter room name, length, and width (e.g. 14 ft 6 in)');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.from('rooms').insert({
        project_id: projectId,
        name: mName.trim(),
        length_ft: len,
        width_ft: wid,
        height_ft: ht ?? 10,
        measured_by: user?.id ?? null,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['rooms', 'project', projectId] });
      toast.success('Room measurement saved');
      setMName('');
      setMLen('');
      setMWid('');
      setSiteModal(null);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickSnag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snagTitle.trim()) {
      toast.error('Enter snag title');
      return;
    }
    setBusy(true);
    try {
      const { data: existing } = await supabase
        .from('snags')
        .select('snag_number')
        .eq('project_id', projectId)
        .order('snag_number', { ascending: false })
        .limit(1);
      const nextNum = ((existing?.[0]?.snag_number as number | undefined) ?? 0) + 1;

      const { error } = await supabase.from('snags').insert({
        project_id: projectId,
        snag_number: nextNum,
        title: snagTitle.trim(),
        description: snagDesc.trim() || null,
        category: 'Finishing',
        priority: snagPriority,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
      toast.success(`Snag #${nextNum} logged`);
      setSnagTitle('');
      setSnagDesc('');
      setSiteModal(null);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) {
      toast.error('Enter note text');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.from('activities').insert({
        entity_type: 'project',
        entity_id: projectId,
        kind: 'note',
        body: noteBody.trim(),
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['activities', 'project', projectId] });
      toast.success('Project note logged');
      setNoteBody('');
      setSiteModal(null);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTemplate = async (room: RoomRow, tpl: RoomTemplateRow) => {
    setBusy(true);
    try {
      const notes = [
        tpl.style_notes ?? '',
        tpl.default_items.length > 0 ? `Suggested items: ${tpl.default_items.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const { error } = await supabase.from('boards').insert({
        project_id: projectId,
        room_id: room.id,
        title: `${room.name} — ${tpl.name}`,
        notes,
        swatches: tpl.palette_swatches ?? [],
        created_by: user?.id ?? null,
      });
      if (error) throw error;
      void queryClient.invalidateQueries({ queryKey: ['boards', projectId] });
      toast.success(`Applied "${tpl.name}" palette to ${room.name}`);
      setTemplateModalRoom(null);
      onOpenTab('Boards');
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-primary/20 bg-card">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Sparkles className="h-5 w-5 text-primary" />
              <span>Designer Room-First Workspace &amp; Site Kit</span>
            </CardTitle>
            <CardDescription>
              4 mobile site actions (`Photo`, `Measure`, `Snag`, `Note`) plus 1-click room templates.
            </CardDescription>
          </div>
          <Badge variant="outline">{rooms.length} room(s)</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 4 Phone Site Action Buttons (>= 44px touch targets) */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Button
            type="button"
            variant="outline"
            className="min-h-[48px] justify-center gap-2 font-medium"
            onClick={() => setSiteModal('photo')}
          >
            <Camera className="h-4 w-4 text-primary" />
            <span>Photo</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-[48px] justify-center gap-2 font-medium"
            onClick={() => setSiteModal('measure')}
          >
            <Ruler className="h-4 w-4 text-primary" />
            <span>Measure</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-[48px] justify-center gap-2 font-medium"
            onClick={() => setSiteModal('snag')}
          >
            <AlertTriangle className="h-4 w-4 text-primary" />
            <span>Snag</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-[48px] justify-center gap-2 font-medium"
            onClick={() => setSiteModal('note')}
          >
            <MessageSquarePlus className="h-4 w-4 text-primary" />
            <span>Note</span>
          </Button>
        </div>

        {/* Visual Room Grid */}
        {rooms.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((rm) => (
              <div
                key={rm.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-secondary/20 p-3.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-foreground">{rm.name}</p>
                    <Badge variant="neutral">{formatArea(Number(rm.floor_sq_ft), unit)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {rm.length_ft}′ × {rm.width_ft}′ × {rm.height_ft}′ · Wall{' '}
                    {formatArea(Number(rm.wall_sq_ft), unit)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenTab('Boards')}
                  >
                    Boards
                  </Button>
                  {canEditBoards && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setTemplateModalRoom(rm)}
                    >
                      <Palette className="mr-1 h-3.5 w-3.5 text-primary" /> Apply Palette Template
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {/* Photo Modal */}
      <Modal
        open={siteModal === 'photo'}
        onClose={() => setSiteModal(null)}
        title="Upload Compressed Site Photo"
      >
        <form onSubmit={(e) => void handlePhotoUpload(e)} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="dw-photo">Photo (camera or gallery)</Label>
            <Input
              id="dw-photo"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dw-photo-cap">Caption (room / wall note)</Label>
            <Input
              id="dw-photo-cap"
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
              placeholder="e.g. Living North Wall — Electrical Conduit"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSiteModal(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Uploading…' : 'Save Photo'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Measure Modal */}
      <Modal
        open={siteModal === 'measure'}
        onClose={() => setSiteModal(null)}
        title="Quick Room Measurement"
      >
        <form onSubmit={(e) => void handleQuickMeasure(e)} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="dw-rm-name">Room name *</Label>
            <Input
              id="dw-rm-name"
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Master Bedroom"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="dw-rm-l">Length *</Label>
              <Input
                id="dw-rm-l"
                value={mLen}
                onChange={(e) => setMLen(e.target.value)}
                placeholder="14 ft 6 in"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="dw-rm-w">Width *</Label>
              <Input
                id="dw-rm-w"
                value={mWid}
                onChange={(e) => setMWid(e.target.value)}
                placeholder="12 ft"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="dw-rm-h">Height</Label>
              <Input
                id="dw-rm-h"
                value={mHt}
                onChange={(e) => setMHt(e.target.value)}
                placeholder="10 ft"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSiteModal(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Add Room'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Snag Modal */}
      <Modal open={siteModal === 'snag'} onClose={() => setSiteModal(null)} title="Log Site Snag">
        <form onSubmit={(e) => void handleQuickSnag(e)} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="dw-snag-t">Snag title *</Label>
            <Input
              id="dw-snag-t"
              value={snagTitle}
              onChange={(e) => setSnagTitle(e.target.value)}
              placeholder="False ceiling cove alignment off by 15mm"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dw-snag-p">Priority</Label>
            <Select
              id="dw-snag-p"
              value={snagPriority}
              onChange={(e) =>
                setSnagPriority(e.target.value as 'Low' | 'Medium' | 'High' | 'Critical')
              }
            >
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="dw-snag-d">Details</Label>
            <Textarea
              id="dw-snag-d"
              value={snagDesc}
              onChange={(e) => setSnagDesc(e.target.value)}
              placeholder="Exact location & corrective action needed..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSiteModal(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Logging…' : 'Log Snag'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Note Modal */}
      <Modal open={siteModal === 'note'} onClose={() => setSiteModal(null)} title="Add Site Note">
        <form onSubmit={(e) => void handleQuickNote(e)} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="dw-note">Field / Design Note *</Label>
            <Textarea
              id="dw-note"
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Client approved satin walnut veneer sample at site walkthrough."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSiteModal(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save Note'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Room Template Modal */}
      <Modal
        open={Boolean(templateModalRoom)}
        onClose={() => setTemplateModalRoom(null)}
        title={`Apply Palette Template to ${templateModalRoom?.name ?? 'Room'}`}
        description="Creates a starter Mood Board with colour swatches and design notes."
      >
        <div className="space-y-3">
          {templates.map((tpl) => (
            <div key={tpl.id} className="rounded-xl border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm">{tpl.name}</p>
                  <p className="text-xs text-muted-foreground">{tpl.room_type}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => templateModalRoom && void handleApplyTemplate(templateModalRoom, tpl)}
                >
                  Apply
                </Button>
              </div>
              {tpl.style_notes && <p className="text-xs text-muted-foreground">{tpl.style_notes}</p>}
              <div className="flex flex-wrap gap-2">
                {(tpl.palette_swatches ?? []).map((sw) => (
                  <span
                    key={sw.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs"
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-border"
                      style={{ backgroundColor: sw.hex }}
                    />
                    {sw.label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </Card>
  );
}
