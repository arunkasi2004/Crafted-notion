import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Crosshair,
  Hexagon,
  MinusSquare,
  MousePointer,
  Plus,
  Ruler,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { supabase } from '@/lib/supabase';
import {
  useArchiveTakeoffMeasurement,
  useCreateTakeoffMeasurement,
  useDrawing,
  useSaveCalibration,
  useTakeoffMeasurements,
} from './hooks';
import {
  computePixelsPerUnit,
  computePolygonAreaWithCutouts,
  computePolylineLength,
  pixelDistance,
  simplifyPoints,
  type Point2D,
} from './math';

type ToolMode = 'select' | 'calibrate' | 'polyline' | 'polygon' | 'count';

export function DrawingTakeoffPage() {
  const { id: projectId, drawingId } = useParams<{ id: string; drawingId: string }>();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canEdit = profile?.role !== 'site_engineer';

  const { data: drawing, isLoading } = useDrawing(drawingId);
  const { data: measurements = [] } = useTakeoffMeasurements(drawingId);
  const saveCalibration = useSaveCalibration(drawingId);
  const createMeasurement = useCreateTakeoffMeasurement();
  const archiveMeasurement = useArchiveTakeoffMeasurement();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [canvasDims, setCanvasDims] = useState({ width: 1200, height: 800 });
  const [zoom, setZoom] = useState(1);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [tool, setTool] = useState<ToolMode>('select');

  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [calibDistance, setCalibDistance] = useState('10');
  const [calibUnit, setCalibUnit] = useState<'ft' | 'm'>('ft');
  const [labelInput, setLabelInput] = useState('');
  const [tradeInput, setTradeInput] = useState('Flooring');
  const [wastePct, setWastePct] = useState('10');
  const [cutoutTargetId, setCutoutTargetId] = useState<string | null>(null);

  const pageCalibration = drawing?.calibration?.[String(pageNumber)] ?? null;
  const isCalibrated = Boolean(pageCalibration && pageCalibration.pixelsPerUnit > 0);

  useEffect(() => {
    if (!drawing?.storage_path) return;
    let active = true;
    supabase.storage
      .from('studio-files')
      .createSignedUrl(drawing.storage_path, 3600)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          toast.error('Unable to load drawing file');
          return;
        }
        setSignedUrl(data?.signedUrl ?? null);
      });
    return () => {
      active = false;
    };
  }, [drawing?.storage_path]);

  // Lazy-load PDF.js only when rendering a PDF drawing
  useEffect(() => {
    if (!signedUrl || !drawing) return;
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (drawing.mime_type === 'application/pdf') {
      (async () => {
        try {
          const pdfjs = await import('pdfjs-dist');
          const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
          pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
          const doc = await pdfjs.getDocument({ url: signedUrl }).promise;
          if (cancelled) return;
          setTotalPages(doc.numPages);
          const page = await doc.getPage(Math.min(pageNumber, doc.numPages));
          const viewport = page.getViewport({ scale: 1.5 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          if (!cancelled) {
            setCanvasDims({ width: viewport.width, height: viewport.height });
            await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          }
        } catch (err) {
          if (!cancelled) {
            console.error(err);
            toast.error('Could not render PDF page');
          }
        }
      })();
    } else {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        canvas.width = img.naturalWidth || 1200;
        canvas.height = img.naturalHeight || 800;
        setCanvasDims({ width: canvas.width, height: canvas.height });
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
      };
      img.src = signedUrl;
    }

    return () => {
      cancelled = true;
    };
  }, [drawing, pageNumber, signedUrl]);

  const pageMeasurements = useMemo(
    () => measurements.filter((m) => m.page_number === pageNumber),
    [measurements, pageNumber]
  );

  const existingVertices = useMemo(() => {
    const pts: Point2D[] = [];
    for (const m of pageMeasurements) {
      for (const p of m.points_json ?? []) pts.push(p);
    }
    return pts;
  }, [pageMeasurements]);

  const toCanvasPoint = (e: React.MouseEvent<SVGSVGElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    const raw: Point2D = {
      x: ((e.clientX - rect.left) / rect.width) * canvasDims.width,
      y: ((e.clientY - rect.top) / rect.height) * canvasDims.height,
    };
    if (!snapEnabled) return raw;
    let best = raw;
    let bestDist = 14;
    for (const v of existingVertices) {
      const d = pixelDistance(raw, v);
      if (d < bestDist) {
        best = v;
        bestDist = d;
      }
    }
    return best;
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!canEdit || tool === 'select') return;
    if (tool !== 'calibrate' && !isCalibrated) {
      toast.error('Calibrate page scale first before measuring.');
      setTool('calibrate');
      return;
    }

    const pt = toCanvasPoint(e);
    if (tool === 'calibrate') {
      if (draftPoints.length >= 2) {
        setDraftPoints([pt]);
      } else {
        setDraftPoints((prev) => [...prev, pt]);
      }
      return;
    }

    setDraftPoints((prev) => [...prev, pt]);
  };

  const handleSaveCalibration = async () => {
    if (draftPoints.length !== 2) {
      toast.error('Click exactly 2 calibration points on the drawing.');
      return;
    }
    const dist = Number(calibDistance);
    try {
      const pixelsPerUnit = computePixelsPerUnit(draftPoints[0], draftPoints[1], dist);
      await saveCalibration.mutateAsync({
        ...(drawing?.calibration ?? {}),
        [String(pageNumber)]: {
          pixelsPerUnit,
          unit: calibUnit,
          p1: draftPoints[0],
          p2: draftPoints[1],
          realDistance: dist,
        },
      });
      setDraftPoints([]);
      setTool('polygon');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleSaveMeasurement = async () => {
    if (!drawingId || !projectId || !pageCalibration) return;
    const pts = simplifyPoints(draftPoints);

    if (cutoutTargetId) {
      if (pts.length < 3) {
        toast.error('Draw at least 3 points for a cutout.');
        return;
      }
      const parent = measurements.find((m) => m.id === cutoutTargetId);
      if (!parent) return;
      const nextCutouts = [...(parent.cutouts_json ?? []), pts];
      const nextArea = computePolygonAreaWithCutouts(
        parent.points_json,
        nextCutouts,
        pageCalibration.pixelsPerUnit
      );
      const { error } = await supabase
        .from('takeoff_measurements')
        .update({ cutouts_json: nextCutouts, raw_quantity: nextArea })
        .eq('id', parent.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['takeoff_measurements', drawingId] });
      toast.success('Cutout subtracted from polygon area');
      setCutoutTargetId(null);
      setDraftPoints([]);
      setTool('select');
      return;
    }

    if (tool === 'polyline' && pts.length < 2) {
      toast.error('Click at least 2 points for a polyline.');
      return;
    }
    if (tool === 'polygon' && pts.length < 3) {
      toast.error('Click at least 3 points for a polygon.');
      return;
    }
    if (tool === 'count' && pts.length < 1) {
      toast.error('Click at least 1 pin for a count.');
      return;
    }

    const label = labelInput.trim() || `${tradeInput} ${tool}`;
    const rawQty =
      tool === 'polyline'
        ? computePolylineLength(pts, pageCalibration.pixelsPerUnit)
        : tool === 'polygon'
          ? computePolygonAreaWithCutouts(pts, [], pageCalibration.pixelsPerUnit)
          : pts.length;

    const unit =
      tool === 'count'
        ? 'nos'
        : tool === 'polyline'
          ? pageCalibration.unit === 'm'
            ? 'm'
            : 'rft'
          : pageCalibration.unit === 'm'
            ? 'sq m'
            : 'sq ft';

    await createMeasurement.mutateAsync({
      drawing_id: drawingId,
      project_id: projectId,
      page_number: pageNumber,
      kind: tool as 'polyline' | 'polygon' | 'count',
      label,
      trade: tradeInput,
      unit,
      points_json: pts,
      raw_quantity: rawQty,
      waste_pct: Number(wastePct) || 0,
    });

    setDraftPoints([]);
    setLabelInput('');
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-[520px] w-full" />
      </div>
    );
  }

  if (!drawing) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Drawing not found.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to={`/projects/${projectId}`}>
            <Button type="button" variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Project</span>
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">
              {drawing.drawing_number} Rev {drawing.revision} — {drawing.title}
            </h1>
            <p className="text-xs text-muted-foreground">
              {pageCalibration
                ? `Calibrated: ${pageCalibration.pixelsPerUnit.toFixed(2)} px / ${pageCalibration.unit}`
                : 'Uncalibrated — click Calibrate Scale and trace a known dimension first'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {totalPages > 1 && (
            <div className="flex items-center gap-1 rounded-full border border-border bg-card px-2 py-1 text-xs">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pageNumber <= 1}
                onClick={() => {
                  setPageNumber((p) => p - 1);
                  setDraftPoints([]);
                }}
              >
                Prev
              </Button>
              <span>
                Page {pageNumber}/{totalPages}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pageNumber >= totalPages}
                onClick={() => {
                  setPageNumber((p) => p + 1);
                  setDraftPoints([]);
                }}
              >
                Next
              </Button>
            </div>
          )}

          <Button type="button" size="icon" variant="outline" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="w-12 text-center text-xs font-medium tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button type="button" size="icon" variant="outline" onClick={() => setZoom((z) => Math.min(3, z + 0.25))}>
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {!isCalibrated && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-300">
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Scale calibration required on Page {pageNumber}: click two points on a known dimension to unlock measuring.
          </span>
          {canEdit && (
            <Button type="button" size="sm" onClick={() => { setTool('calibrate'); setDraftPoints([]); }}>
              <Ruler className="h-4 w-4" /> Calibrate Scale
            </Button>
          )}
        </div>
      )}

      {/* Toolbar */}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2">
          <Button
            type="button"
            size="sm"
            variant={tool === 'select' ? 'default' : 'ghost'}
            onClick={() => { setTool('select'); setDraftPoints([]); setCutoutTargetId(null); }}
          >
            <MousePointer className="h-4 w-4" /> Pan / View
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tool === 'calibrate' ? 'default' : 'ghost'}
            onClick={() => { setTool('calibrate'); setDraftPoints([]); setCutoutTargetId(null); }}
          >
            <Ruler className="h-4 w-4" /> Calibrate
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!isCalibrated}
            variant={tool === 'polyline' ? 'default' : 'ghost'}
            onClick={() => { setTool('polyline'); setDraftPoints([]); setCutoutTargetId(null); }}
          >
            Polyline (Length)
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!isCalibrated}
            variant={tool === 'polygon' && !cutoutTargetId ? 'default' : 'ghost'}
            onClick={() => { setTool('polygon'); setDraftPoints([]); setCutoutTargetId(null); }}
          >
            <Hexagon className="h-4 w-4" /> Polygon (Area)
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!isCalibrated}
            variant={tool === 'count' ? 'default' : 'ghost'}
            onClick={() => { setTool('count'); setDraftPoints([]); setCutoutTargetId(null); }}
          >
            <Plus className="h-4 w-4" /> Count Pins
          </Button>
          <Button
            type="button"
            size="sm"
            variant={snapEnabled ? 'secondary' : 'ghost'}
            onClick={() => setSnapEnabled((s) => !s)}
          >
            <Crosshair className="h-4 w-4" /> Snap: {snapEnabled ? 'On' : 'Off'}
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8 overflow-auto rounded-xl border border-border bg-secondary/30 p-2 max-h-[72vh]">
          <div
            className="relative inline-block origin-top-left"
            style={{ width: canvasDims.width * zoom, height: canvasDims.height * zoom }}
          >
            <canvas
              ref={canvasRef}
              className="block h-full w-full"
            />
            <svg
              viewBox={`0 0 ${canvasDims.width} ${canvasDims.height}`}
              onClick={handleSvgClick}
              className="absolute inset-0 h-full w-full cursor-crosshair"
            >
              {/* Saved measurements */}
              {pageMeasurements.map((m) => {
                const ptsStr = m.points_json.map((p) => `${p.x},${p.y}`).join(' ');
                if (m.kind === 'polygon') {
                  return (
                    <g key={m.id}>
                      <polygon
                        points={ptsStr}
                        fill="rgba(217, 35, 42, 0.16)"
                        stroke="#D9232A"
                        strokeWidth={2}
                      />
                      {(m.cutouts_json ?? []).map((hole, idx) => (
                        <polygon
                          key={idx}
                          points={hole.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="rgba(255, 255, 255, 0.55)"
                          stroke="#111111"
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                      ))}
                    </g>
                  );
                }
                if (m.kind === 'polyline') {
                  return (
                    <polyline
                      key={m.id}
                      points={ptsStr}
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth={2.5}
                    />
                  );
                }
                return m.points_json.map((p, idx) => (
                  <circle key={`${m.id}-${idx}`} cx={p.x} cy={p.y} r={6} fill="#D9232A" stroke="#FFFFFF" strokeWidth={2} />
                ));
              })}

              {/* Active draft geometry */}
              {draftPoints.length > 0 && (
                <g>
                  {tool === 'polygon' && (
                    <polygon
                      points={draftPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="rgba(217, 35, 42, 0.18)"
                      stroke="#D9232A"
                      strokeWidth={2}
                      strokeDasharray="6 3"
                    />
                  )}
                  {(tool === 'polyline' || tool === 'calibrate') && (
                    <polyline
                      points={draftPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="none"
                      stroke="#16A34A"
                      strokeWidth={2.5}
                    />
                  )}
                  {draftPoints.map((p, idx) => (
                    <circle key={idx} cx={p.x} cy={p.y} r={5} fill="#16A34A" stroke="#FFFFFF" strokeWidth={1.5} />
                  ))}
                </g>
              )}
            </svg>
          </div>
        </div>

        {/* Right Side Panel */}
        <div className="lg:col-span-4 space-y-4">
          {tool === 'calibrate' && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Scale Calibration ({draftPoints.length}/2 pts)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="cal-dist">Known Distance</Label>
                    <Input
                      id="cal-dist"
                      type="number"
                      step="0.01"
                      value={calibDistance}
                      onChange={(e) => setCalibDistance(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="cal-unit">Unit</Label>
                    <select
                      id="cal-unit"
                      value={calibUnit}
                      onChange={(e) => setCalibUnit(e.target.value as 'ft' | 'm')}
                      className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
                    >
                      <option value="ft">ft</option>
                      <option value="m">m</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button type="button" size="sm" onClick={handleSaveCalibration} disabled={draftPoints.length !== 2}>
                    <Check className="h-4 w-4" /> Save scale
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setDraftPoints([])}>
                    Clear
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {(tool === 'polyline' || tool === 'polygon' || tool === 'count') && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  {cutoutTargetId ? 'Draw Polygon Cutout' : `Finish ${tool} (${draftPoints.length} pts)`}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {!cutoutTargetId && (
                  <>
                    <div>
                      <Label htmlFor="tk-label">Label</Label>
                      <Input
                        id="tk-label"
                        value={labelInput}
                        onChange={(e) => setLabelInput(e.target.value)}
                        placeholder="Master Bedroom Flooring"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label htmlFor="tk-trade">Trade</Label>
                        <Input id="tk-trade" value={tradeInput} onChange={(e) => setTradeInput(e.target.value)} />
                      </div>
                      <div>
                        <Label htmlFor="tk-waste">Waste %</Label>
                        <Input
                          id="tk-waste"
                          type="number"
                          step="0.5"
                          value={wastePct}
                          onChange={(e) => setWastePct(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                )}
                <div className="flex gap-2">
                  <Button type="button" size="sm" onClick={handleSaveMeasurement} disabled={createMeasurement.isPending}>
                    <Check className="h-4 w-4" /> Save measurement
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => { setDraftPoints([]); setCutoutTargetId(null); }}
                  >
                    Clear
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Page {pageNumber} Measurements ({pageMeasurements.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {pageMeasurements.length === 0 ? (
                <p className="text-sm text-muted-foreground">No measurements on this page yet.</p>
              ) : (
                pageMeasurements.map((m) => (
                  <div key={m.id} className="rounded-lg border border-border p-2.5 text-sm space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{m.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.trade} · {m.kind}
                          {m.needs_review && (
                            <Badge variant="warning" className="ml-1.5">
                              Needs review
                            </Badge>
                          )}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {m.final_quantity} {m.unit}
                      </span>
                    </div>
                    {canEdit && (
                      <div className="flex items-center justify-end gap-1">
                        {m.kind === 'polygon' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setCutoutTargetId(m.id);
                              setTool('polygon');
                              setDraftPoints([]);
                              toast.info(`Drawing cutout to subtract from "${m.label}"`);
                            }}
                          >
                            <MinusSquare className="h-3.5 w-3.5" /> Add cutout
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            archiveMeasurement.mutate({
                              id: m.id,
                              drawingId: m.drawing_id,
                              projectId: m.project_id,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
