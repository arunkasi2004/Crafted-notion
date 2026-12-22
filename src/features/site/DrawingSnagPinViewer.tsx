import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { DrawingRow } from '@/features/estimating/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { normalizePinCoordinate, type SnagRow } from './schemas';

interface DrawingSnagPinViewerProps {
  drawings: DrawingRow[];
  selectedDrawingId: string;
  onSelectDrawing: (id: string) => void;
  snags: SnagRow[];
  activePin: { x: number; y: number } | null;
  onPickPin: (coords: { x: number; y: number }) => void;
  onSelectSnag: (snag: SnagRow) => void;
}

export function DrawingSnagPinViewer({
  drawings,
  selectedDrawingId,
  onSelectDrawing,
  snags,
  activePin,
  onPickPin,
  onSelectSnag,
}: DrawingSnagPinViewerProps) {
  const selectedDrawing = drawings.find((d) => d.id === selectedDrawingId) ?? null;
  const [signedUrl, setSignedUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!selectedDrawing?.storage_path || !isSupabaseConfigured) {
      setSignedUrl(null);
      return;
    }
    void supabase.storage
      .from('studio-files')
      .createSignedUrl(selectedDrawing.storage_path, 3600)
      .then(({ data }) => {
        if (!cancelled) setSignedUrl(data?.signedUrl ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDrawing?.storage_path]);

  const pinnedSnags = snags.filter(
    (s) =>
      s.pin_x !== null &&
      s.pin_y !== null &&
      (!selectedDrawingId || s.drawing_id === selectedDrawingId || s.drawing_id === null)
  );

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = normalizePinCoordinate(e.clientX - rect.left, rect.width);
    const y = normalizePinCoordinate(e.clientY - rect.top, rect.height);
    onPickPin({ x, y });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full sm:max-w-xs space-y-1">
          <Label htmlFor="snag-drawing-select">Drawing sheet</Label>
          <Select
            id="snag-drawing-select"
            value={selectedDrawingId}
            onChange={(e) => onSelectDrawing(e.target.value)}
          >
            <option value="">General Site Floor Plan Grid</option>
            {drawings.map((d) => (
              <option key={d.id} value={d.id}>
                {d.drawing_number} — {d.title} ({d.revision})
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          Click anywhere on the sheet to drop a snag pin.
          {activePin ? ` Selected: (${Math.round(activePin.x * 100)}%, ${Math.round(activePin.y * 100)}%)` : ''}
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-label="Interactive drawing snag pin board"
        onClick={handleCanvasClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPickPin({ x: 0.5, y: 0.5 });
          }
        }}
        className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border bg-neutral-50 cursor-crosshair select-none dark:bg-neutral-900"
      >
        {signedUrl && selectedDrawing?.mime_type.startsWith('image/') ? (
          <img
            src={signedUrl}
            alt={selectedDrawing.title}
            className="h-full w-full object-contain pointer-events-none"
          />
        ) : (
          <div
            className="flex h-full w-full flex-col items-center justify-center gap-1 p-4 text-center"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(128,128,128,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(128,128,128,0.12) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          >
            <MapPin className="h-5 w-5 text-muted-foreground" />
            <span className="text-sm font-medium text-foreground">
              {selectedDrawing ? `${selectedDrawing.drawing_number} — ${selectedDrawing.title}` : 'Site Floor Plan Canvas'}
            </span>
            <span className="text-xs text-muted-foreground">
              {selectedDrawing && !selectedDrawing.mime_type.startsWith('image/')
                ? 'PDF sheet active — click on canvas to place normalized snag pins'
                : 'Click anywhere on the canvas to place a snag pin'}
            </span>
          </div>
        )}

        {pinnedSnags.map((snag) => {
          const pinColor =
            snag.status === 'Verified'
              ? 'bg-emerald-600 text-white border-white'
              : snag.status === 'Fixed'
                ? 'bg-amber-600 text-white border-white'
                : 'bg-[#D9232A] text-white border-white';
          return (
            <button
              key={snag.id}
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectSnag(snag);
              }}
              title={`#${snag.snag_number} ${snag.title} (${snag.status})`}
              style={{
                left: `${Number(snag.pin_x) * 100}%`,
                top: `${Number(snag.pin_y) * 100}%`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex h-7 min-w-[28px] items-center justify-center rounded-full border-2 px-1.5 text-xs font-semibold shadow-md transition-transform hover:scale-110 ${pinColor}`}
            >
              {snag.snag_number}
            </button>
          );
        })}

        {activePin && (
          <div
            style={{
              left: `${activePin.x * 100}%`,
              top: `${activePin.y * 100}%`,
            }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#D9232A] bg-white/90 text-xs font-bold text-[#D9232A] shadow-lg"
          >
            +
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#D9232A]" /> Open
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Fixed (awaiting verification)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Verified
        </span>
      </div>
    </div>
  );
}
