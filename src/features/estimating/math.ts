export interface Point2D {
  x: number;
  y: number;
}

export interface CalibrationData {
  pixelsPerUnit: number;
  unit: 'ft' | 'm';
  p1: Point2D;
  p2: Point2D;
  realDistance: number;
}

/** Distance between two 2D points in pixels. */
export function pixelDistance(a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

/** Derive pixels-per-unit scale factor from two calibration points and a known real distance. */
export function computePixelsPerUnit(p1: Point2D, p2: Point2D, realDistance: number): number {
  if (!Number.isFinite(realDistance) || realDistance <= 0) {
    throw new Error('Calibration distance must be greater than zero.');
  }
  const px = pixelDistance(p1, p2);
  if (px <= 0.5) {
    throw new Error('Calibration points must be distinct.');
  }
  return px / realDistance;
}

/** Convert pixel polyline path to real-world length using pixelsPerUnit. */
export function computePolylineLength(points: Point2D[], pixelsPerUnit: number): number {
  if (points.length < 2 || pixelsPerUnit <= 0) return 0;
  let totalPx = 0;
  for (let i = 1; i < points.length; i += 1) {
    totalPx += pixelDistance(points[i - 1], points[i]);
  }
  return Number((totalPx / pixelsPerUnit).toFixed(4));
}

/** Unsigned polygon area in pixels^2 via the shoelace formula. */
export function shoelacePixelArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const j = (i + 1) % points.length;
    sum += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return Math.abs(sum) / 2;
}

/** Convert outer polygon minus cutout polygons from pixels^2 into real-world area. */
export function computePolygonAreaWithCutouts(
  outer: Point2D[],
  cutouts: Point2D[][],
  pixelsPerUnit: number
): number {
  if (outer.length < 3 || pixelsPerUnit <= 0) return 0;
  const outerPxArea = shoelacePixelArea(outer);
  const cutoutPxArea = cutouts.reduce((sum, hole) => sum + shoelacePixelArea(hole), 0);
  const netPxArea = Math.max(0, outerPxArea - cutoutPxArea);
  return Number((netPxArea / (pixelsPerUnit * pixelsPerUnit)).toFixed(4));
}

/** Perpendicular distance from point p to line segment a-b. */
function perpendicularDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return pixelDistance(p, a);
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return pixelDistance(p, proj);
}

/** Ramer-Douglas-Peucker simplification keeping simplified takeoff geometry well under the 5,000-point budget. */
export function simplifyPoints(points: Point2D[], tolerance = 1.5, maxPoints = 5000): Point2D[] {
  if (points.length <= 2) return points;

  let maxDist = 0;
  let index = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i += 1) {
    const d = perpendicularDistance(points[i], points[0], points[last]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  let result: Point2D[];
  if (maxDist > tolerance) {
    const left = simplifyPoints(points.slice(0, index + 1), tolerance, maxPoints);
    const right = simplifyPoints(points.slice(index), tolerance, maxPoints);
    result = [...left.slice(0, -1), ...right];
  } else {
    result = [points[0], points[last]];
  }

  if (result.length > maxPoints) {
    const step = Math.ceil(result.length / maxPoints);
    result = result.filter((_, idx) => idx % step === 0 || idx === result.length - 1);
  }
  return result;
}

/** Apply waste percentage to raw quantity. */
export function applyWasteQuantity(rawQuantity: number, wastePct: number): number {
  if (!Number.isFinite(rawQuantity) || rawQuantity <= 0) return 0;
  const waste = Number.isFinite(wastePct) ? Math.max(0, wastePct) : 0;
  return Number((rawQuantity * (1 + waste / 100)).toFixed(3));
}

/** Natural numeric sort comparator for hierarchical BOQ codes like 01.02.010 vs 01.02.002. */
export function compareHierarchicalCodes(a: string, b: string): number {
  const partsA = a.split('.').map((p) => Number.parseInt(p, 10));
  const partsB = b.split('.').map((p) => Number.parseInt(p, 10));
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const va = Number.isNaN(partsA[i]) ? -1 : partsA[i];
    const vb = Number.isNaN(partsB[i]) ? -1 : partsB[i];
    if (va !== vb) return va - vb;
  }
  return a.localeCompare(b);
}

/** Calculate Running Bill preview numbers matching SQL generate_running_bill(). */
export function calculateRunningBillPreview(params: {
  grossCertified: number;
  previousBilled: number;
  retentionPct: number;
  advanceRecovery: number;
}) {
  const thisBillAmount = Math.max(0, Number((params.grossCertified - params.previousBilled).toFixed(2)));
  const retentionAmount = Number((thisBillAmount * (Math.max(0, params.retentionPct) / 100)).toFixed(2));
  const advanceRecovery = Math.max(0, Number(params.advanceRecovery.toFixed(2)));
  const netPayable = Math.max(0, Number((thisBillAmount - retentionAmount - advanceRecovery).toFixed(2)));
  return {
    thisBillAmount,
    retentionAmount,
    advanceRecovery,
    netPayable,
  };
}
