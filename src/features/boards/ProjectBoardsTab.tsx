import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Palette, Plus, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmArchiveModal } from '@/components/ui/confirm-archive-modal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StorageImage } from '@/components/ui/storage-image';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useProducts } from '@/features/orders/hooks';
import { SELECTION_STATUSES, type SelectionStatus } from '@/features/orders/schemas';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { hasAreaPermission } from '@/features/rbac/schemas';
import { useSettings } from '@/features/settings/hooks';
import type { AttachmentRow, RoomRow } from '@/features/visits/schemas';
import { downloadCsvFile } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { compressImageForUpload } from '@/lib/imageCompression';
import { supabase } from '@/lib/supabase';

interface Swatch {
  hex: string;
  label: string;
}

interface BoardRow {
  id: string;
  project_id: string;
  room_id: string | null;
  title: string;
  notes: string | null;
  swatches: Swatch[];
  secret_token: string;
}

interface SelectionRow {
  id: string;
  board_id: string;
  project_id: string;
  room_id: string | null;
  product_id: string | null;
  quantity: number;
  status: SelectionStatus;
  change_rounds: number;
  client_comment: string | null;
  products?: { name: string; sku: string; price_unit: string } | null;
}

export function ProjectBoardsTab({
  projectId,
  rooms,
}: {
  projectId: string;
  rooms: RoomRow[];
}) {
  const { user, profile } = useAuth();
  const { effective } = useRbac();
  const { data: settings } = useSettings();
  const canEditBoards = profile?.role !== 'site_engineer';
  const designerWorkspaceEnabled = Boolean(settings?.v22_features?.designer_workspace);
  const canCreatePo = hasAreaPermission(effective, profile?.role, 'purchase_orders', 'add');
  const queryClient = useQueryClient();
  const { data: products = [] } = useProducts('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pushingAction, setPushingAction] = useState<null | 'boq' | 'proposal' | 'po'>(null);

  const [newBoardOpen, setNewBoardOpen] = useState(false);
  const [boardForm, setBoardForm] = useState({ title: '', room_id: '', notes: '' });
  const [swatchInput, setSwatchInput] = useState<Record<string, { hex: string; label: string }>>({});
  const [selectionInput, setSelectionInput] = useState<
    Record<string, { product_id: string; quantity: string }>
  >({});
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'board' | 'selection';
    id: string;
    name: string;
  } | null>(null);
  const [archiving, setArchiving] = useState(false);

  const { data: boards = [], isLoading } = useQuery({
    queryKey: ['boards', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('boards')
        .select('*')
        .eq('project_id', projectId)
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as BoardRow[];
    },
  });

  const { data: selections = [] } = useQuery({
    queryKey: ['selections', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('selections')
        .select('*, products(name, sku, price_unit)')
        .eq('project_id', projectId)
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as SelectionRow[];
    },
  });

  const boardIds = boards.map((b) => b.id);
  const { data: boardAttachments = [] } = useQuery({
    queryKey: ['attachments', 'boards', projectId, boardIds.join(',')],
    queryFn: async () => {
      if (boardIds.length === 0) return [] as AttachmentRow[];
      const { data, error } = await supabase
        .from('attachments')
        .select('*')
        .eq('entity_type', 'board')
        .in('entity_id', boardIds)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as AttachmentRow[];
    },
    enabled: boardIds.length > 0,
  });

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!boardForm.title.trim()) return;
    const { error } = await supabase.from('boards').insert({
      project_id: projectId,
      room_id: boardForm.room_id || null,
      title: boardForm.title.trim(),
      notes: boardForm.notes.trim() || null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setBoardForm({ title: '', room_id: '', notes: '' });
    setNewBoardOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['boards', projectId] });
    toast.success('Mood board created');
  };

  const handleAddSwatch = async (board: BoardRow) => {
    const inp = swatchInput[board.id] ?? { hex: '#D9232A', label: '' };
    if (!inp.label.trim()) return;
    const next = [...(board.swatches ?? []), { hex: inp.hex || '#D9232A', label: inp.label.trim() }];
    const { error } = await supabase.from('boards').update({ swatches: next }).eq('id', board.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    setSwatchInput((s) => ({ ...s, [board.id]: { hex: '#D9232A', label: '' } }));
    void queryClient.invalidateQueries({ queryKey: ['boards', projectId] });
  };

  const handleBoardImage = async (boardId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageForUpload(file);
      const path = `board/${boardId}/${Date.now()}-${file.name.replace(/\.[^.]+$/, '')}.webp`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp' });
      if (upErr) throw upErr;

      await supabase.from('attachments').insert({
        entity_type: 'board',
        entity_id: boardId,
        storage_path: path,
        kind: 'photo',
        caption: file.name,
        file_size_bytes: compressed.sizeBytes,
        created_by: user?.id ?? null,
      });

      void queryClient.invalidateQueries({ queryKey: ['attachments', 'boards', projectId] });
      toast.success('Mood board image uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleAddSelection = async (board: BoardRow) => {
    const sel = selectionInput[board.id];
    if (!sel?.product_id) {
      toast.error('Select a product');
      return;
    }
    const { error } = await supabase.from('selections').insert({
      board_id: board.id,
      project_id: projectId,
      room_id: board.room_id,
      product_id: sel.product_id,
      quantity: Number(sel.quantity || 1),
      status: 'Proposed',
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setSelectionInput((prev) => ({ ...prev, [board.id]: { product_id: '', quantity: '1' } }));
    void queryClient.invalidateQueries({ queryKey: ['selections', projectId] });
    toast.success('Product added to board');
  };

  const handleRemoveSwatch = async (board: BoardRow, idx: number) => {
    const previous = board.swatches ?? [];
    const next = previous.filter((_, i) => i !== idx);
    const { error } = await supabase.from('boards').update({ swatches: next }).eq('id', board.id);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['boards', projectId] });
    const removed = previous[idx];
    toast.success(`Removed swatch "${removed?.label ?? 'Colour'}"`, {
      duration: 10_000,
      action: {
        label: 'Undo',
        onClick: () => {
          void supabase
            .from('boards')
            .update({ swatches: previous })
            .eq('id', board.id)
            .then(({ error: undoErr }) => {
              if (undoErr) {
                toast.error(humanizeDbError(undoErr));
                return;
              }
              void queryClient.invalidateQueries({ queryKey: ['boards', projectId] });
            });
        },
      },
    });
  };

  const handleArchiveTarget = async () => {
    if (!pendingDelete) return;
    setArchiving(true);
    const table = pendingDelete.kind === 'board' ? 'boards' : 'selections';
    const target = pendingDelete;
    const { error } = await supabase
      .from(table)
      .update({ archived_at: new Date().toISOString() })
      .eq('id', target.id);
    setArchiving(false);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setPendingDelete(null);
    void queryClient.invalidateQueries({
      queryKey: [target.kind === 'board' ? 'boards' : 'selections', projectId],
    });
    toast.success(
      `${target.kind === 'board' ? 'Mood board' : 'Selection'} "${target.name}" deleted`,
      {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: () => {
            void supabase
              .from(table)
              .update({ archived_at: null })
              .eq('id', target.id)
              .then(({ error: undoErr }) => {
                if (undoErr) {
                  toast.error(humanizeDbError(undoErr));
                  return;
                }
                void queryClient.invalidateQueries({
                  queryKey: [target.kind === 'board' ? 'boards' : 'selections', projectId],
                });
              });
          },
        },
      },
    );
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Mood Boards &amp; Selections</h2>
          <p className="text-sm text-muted-foreground">
            Share a board approval link (<code className="font-mono">/a/:token</code>) for client sign-off.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              downloadCsvFile(
                `project-selections-${projectId}`,
                ['Board', 'Product', 'SKU', 'Quantity', 'Unit', 'Status', 'Change Rounds', 'Client Comment'],
                selections.map((s) => [
                  boards.find((b) => b.id === s.board_id)?.title ?? '',
                  s.products?.name ?? '',
                  s.products?.sku ?? '',
                  s.quantity,
                  s.products?.price_unit ?? '',
                  s.status,
                  s.change_rounds,
                  s.client_comment ?? '',
                ])
              )
            }
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
          {canEditBoards && (
            <Button type="button" onClick={() => setNewBoardOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New board</span>
            </Button>
          )}
        </div>
      </div>

      {boards.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-10 text-center">
            <p className="text-base text-muted-foreground">
              {canEditBoards
                ? 'No mood boards created yet. Create a room board to curate finishes and products.'
                : 'No mood boards have been shared for this project yet.'}
            </p>
            {canEditBoards && (
              <Button type="button" onClick={() => setNewBoardOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>New board</span>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        boards.map((board) => {
          const boardSels = selections.filter((s) => s.board_id === board.id);
          const boardImgs = boardAttachments.filter((a) => a.entity_id === board.id);
          const approvalUrl = `${window.location.origin}/a/${board.secret_token}`;
          const curSwatch = swatchInput[board.id] ?? { hex: '#D9232A', label: '' };
          const curSel = selectionInput[board.id] ?? { product_id: '', quantity: '1' };

          return (
            <Card key={board.id}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Palette className="h-5 w-5 text-primary" />
                    <span>{board.title}</span>
                  </CardTitle>
                  {board.notes && <CardDescription>{board.notes}</CardDescription>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(approvalUrl);
                      toast.success('Approval link copied');
                    }}
                  >
                    <Copy className="h-4 w-4" />
                    <span>Copy approval link</span>
                  </Button>
                  <a href={`/a/${board.secret_token}`} target="_blank" rel="noreferrer">
                    <Button type="button" variant="outline">
                      <ExternalLink className="h-4 w-4" />
                      <span>Preview</span>
                    </Button>
                  </a>
                  {canEditBoards && (
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`Delete board ${board.title}`}
                      className="text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400 dark:hover:bg-red-950/40"
                      onClick={() =>
                        setPendingDelete({ kind: 'board', id: board.id, name: board.title })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Delete</span>
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* Colour Swatches */}
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Colour Swatches</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {(board.swatches ?? []).map((sw, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-sm"
                      >
                        <span
                          className="h-4 w-4 rounded-full border border-border"
                          style={{ backgroundColor: sw.hex }}
                        />
                        <span>{sw.label}</span>
                        {canEditBoards && (
                          <button
                            type="button"
                            aria-label={`Remove swatch ${sw.label}`}
                            onClick={() => void handleRemoveSwatch(board, idx)}
                            className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    ))}
                    {canEditBoards && (
                      <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label="Swatch colour"
                        value={curSwatch.hex}
                        onChange={(e) =>
                          setSwatchInput((prev) => ({
                            ...prev,
                            [board.id]: { ...curSwatch, hex: e.target.value },
                          }))
                        }
                        className="h-9 w-9 cursor-pointer rounded border border-border"
                      />
                      <Input
                        placeholder="Warm Oak..."
                        value={curSwatch.label}
                        onChange={(e) =>
                          setSwatchInput((prev) => ({
                            ...prev,
                            [board.id]: { ...curSwatch, label: e.target.value },
                          }))
                        }
                        className="w-36"
                      />
                      <Button type="button" variant="outline" onClick={() => void handleAddSwatch(board)}>
                        Add swatch
                      </Button>
                    </div>
                    )}
                  </div>
                </div>

                {/* Inspiration Images */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">Board Images</p>
                    {canEditBoards && (
                      <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-input px-3 text-sm font-medium hover:bg-secondary">
                        <Upload className="h-4 w-4" />
                        <span>Add image</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => void handleBoardImage(board.id, e.target.files?.[0])}
                        />
                      </label>
                    )}
                  </div>
                  {boardImgs.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {boardImgs.map((img) => (
                        <div key={img.id} className="overflow-hidden rounded-md border border-border">
                          <StorageImage
                            path={img.storage_path}
                            alt={img.caption ?? 'Board inspiration'}
                            width={400}
                            height={240}
                            className="h-24 w-full"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Product Selections */}
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">Selections</p>
                    {designerWorkspaceEnabled && boardSels.length > 0 && canEditBoards && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pushingAction !== null}
                          onClick={async () => {
                            const ids = boardSels
                              .map((s) => s.id)
                              .filter((id) => selectedIds.length === 0 || selectedIds.includes(id));
                            if (ids.length === 0) return;
                            setPushingAction('boq');
                            try {
                              const { error } = await supabase.rpc('push_selections_to_boq', {
                                p_project_id: projectId,
                                p_selection_ids: ids,
                              });
                              if (error) throw error;
                              void queryClient.invalidateQueries({ queryKey: ['boqs', projectId] });
                              toast.success(`Pushed ${ids.length} selection(s) to Draft BOQ`);
                            } catch (err) {
                              toast.error(humanizeDbError(err));
                            } finally {
                              setPushingAction(null);
                            }
                          }}
                        >
                          Push to Draft BOQ
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pushingAction !== null}
                          onClick={async () => {
                            const ids = boardSels
                              .map((s) => s.id)
                              .filter((id) => selectedIds.length === 0 || selectedIds.includes(id));
                            if (ids.length === 0) return;
                            setPushingAction('proposal');
                            try {
                              const { error } = await supabase.rpc('push_selections_to_proposal', {
                                p_project_id: projectId,
                                p_selection_ids: ids,
                              });
                              if (error) throw error;
                              void queryClient.invalidateQueries({ queryKey: ['proposals', 'project', projectId] });
                              toast.success(`Pushed ${ids.length} selection(s) to Draft Proposal`);
                            } catch (err) {
                              toast.error(humanizeDbError(err));
                            } finally {
                              setPushingAction(null);
                            }
                          }}
                        >
                          Push to Draft Proposal
                        </Button>
                        {canCreatePo && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pushingAction !== null}
                            onClick={async () => {
                              const ids = boardSels
                                .map((s) => s.id)
                                .filter((id) => selectedIds.length === 0 || selectedIds.includes(id));
                              if (ids.length === 0) return;
                              setPushingAction('po');
                              try {
                                const { data, error } = await supabase.rpc('push_selections_to_po', {
                                  p_project_id: projectId,
                                  p_selection_ids: ids,
                                });
                                if (error) throw error;
                                void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
                                toast.success(`Created ${data ?? 1} Draft PO(s) from selections`);
                              } catch (err) {
                                toast.error(humanizeDbError(err));
                              } finally {
                                setPushingAction(null);
                              }
                            }}
                          >
                            Create Draft PO
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  {boardSels.map((sel) => (
                    <div
                      key={sel.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                    >
                      <div className="flex items-start gap-2.5">
                        {designerWorkspaceEnabled && canEditBoards && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${sel.products?.name ?? 'product'}`}
                            checked={selectedIds.includes(sel.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, sel.id]
                                  : prev.filter((id) => id !== sel.id)
                              )
                            }
                            className="mt-1 h-4 w-4 accent-[#D9232A]"
                          />
                        )}
                        <div>
                          <p className="font-semibold">
                            {sel.products?.name ?? 'Product'} ({sel.quantity}{' '}
                            {sel.products?.price_unit ?? 'unit'})
                          </p>
                          <p className="text-xs text-muted-foreground">
                            SKU: {sel.products?.sku ?? '—'} · Change rounds: {sel.change_rounds}
                            {sel.client_comment ? ` · Client note: "${sel.client_comment}"` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {canEditBoards ? (
                          <Select
                            aria-label="Selection status"
                            value={sel.status}
                            className="w-44"
                            onChange={async (e) => {
                              await supabase
                                .from('selections')
                                .update({ status: e.target.value as SelectionStatus })
                                .eq('id', sel.id);
                              void queryClient.invalidateQueries({ queryKey: ['selections', projectId] });
                            }}
                          >
                            {SELECTION_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <Badge>{sel.status}</Badge>
                        )}
                        {sel.change_rounds > 0 && (
                          <Badge variant="outline">{sel.change_rounds} round(s)</Badge>
                        )}
                        {canEditBoards && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Remove selection ${sel.products?.name ?? 'Product'}`}
                            className="min-h-[44px] text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400 dark:hover:bg-red-950/40"
                            onClick={() =>
                              setPendingDelete({
                                kind: 'selection',
                                id: sel.id,
                                name: sel.products?.name ?? 'Selection',
                              })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}

                  {canEditBoards && (
                  <div className="flex flex-wrap gap-2 items-end">
                    <div className="flex-1 min-w-[200px]">
                      <Label htmlFor={`sel-prod-${board.id}`}>Add product</Label>
                      <Select
                        id={`sel-prod-${board.id}`}
                        value={curSel.product_id}
                        onChange={(e) =>
                          setSelectionInput((prev) => ({
                            ...prev,
                            [board.id]: { ...curSel, product_id: e.target.value },
                          }))
                        }
                      >
                        <option value="">Choose product...</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="w-24">
                      <Label htmlFor={`sel-qty-${board.id}`}>Qty</Label>
                      <Input
                        id={`sel-qty-${board.id}`}
                        type="number"
                        min="1"
                        value={curSel.quantity}
                        onChange={(e) =>
                          setSelectionInput((prev) => ({
                            ...prev,
                            [board.id]: { ...curSel, quantity: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <Button type="button" variant="outline" onClick={() => void handleAddSelection(board)}>
                      Add selection
                    </Button>
                  </div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })
      )}

      <Modal open={newBoardOpen} onClose={() => setNewBoardOpen(false)} title="New mood board">
        <form onSubmit={handleCreateBoard} className="space-y-4">
          <div>
            <Label htmlFor="b-title">Board title *</Label>
            <Input
              id="b-title"
              placeholder="Living Room — Warm Minimalist"
              value={boardForm.title}
              onChange={(e) => setBoardForm((b) => ({ ...b, title: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="b-room">Room (optional)</Label>
            <Select
              id="b-room"
              value={boardForm.room_id}
              onChange={(e) => setBoardForm((b) => ({ ...b, room_id: e.target.value }))}
            >
              <option value="">Whole project</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="b-notes">Design notes</Label>
            <Textarea
              id="b-notes"
              value={boardForm.notes}
              onChange={(e) => setBoardForm((b) => ({ ...b, notes: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewBoardOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create board</Button>
          </div>
        </form>
      </Modal>

      <ConfirmArchiveModal
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === 'board' ? 'Delete mood board?' : 'Remove product selection?'}
        entityName={pendingDelete?.name ?? ''}
        warning={
          pendingDelete?.kind === 'board'
            ? 'This mood board, its swatches, and its client approval view will be hidden from the project.'
            : 'This product selection will be removed from the room board.'
        }
        confirmLabel={pendingDelete?.kind === 'board' ? 'Yes, delete board' : 'Yes, remove'}
        busy={archiving}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleArchiveTarget()}
      />
    </div>
  );
}
