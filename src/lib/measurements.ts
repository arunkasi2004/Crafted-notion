export type ProjectSize = 'Small' | 'Medium' | 'Large';

export interface SizeThresholds {
  small_max_sqft: number;
  medium_max_sqft: number;
}

export const DEFAULT_SIZE_THRESHOLDS: SizeThresholds = {
  small_max_sqft: 500,
  medium_max_sqft: 1500,
};

/**
 * Parses feet-and-inches strings such as:
 * - "12 ft 6 in" -> 12.5
 * - "12' 6\"" -> 12.5
 * - "12'6" -> 12.5
 * - "12.5" -> 12.5
 * - "12 ft" -> 12
 * - "18 in" -> 1.5
 */
export function parseFeetInches(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Number(raw.toFixed(2)) : null;
  }
  if (!raw) return null;
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  // Plain decimal feet
  if (/^\d+(\.\d+)?$/.test(text)) {
    const val = Number(text);
    return Number.isFinite(val) && val >= 0 ? Number(val.toFixed(2)) : null;
  }

  // Combined feet + inches: "12 ft 6 in", "12' 6\"", "12'6"
  const ftInMatch = text.match(
    /^(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|')\s*(\d+(?:\.\d+)?)\s*(?:in|inch|inches|"|'')?$/
  );
  if (ftInMatch) {
    const feet = Number(ftInMatch[1]);
    const inches = Number(ftInMatch[2]);
    if (Number.isFinite(feet) && Number.isFinite(inches) && feet >= 0 && inches >= 0) {
      return Number((feet + inches / 12).toFixed(2));
    }
  }

  // Feet only: "12 ft" or "12'"
  const ftOnlyMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|')$/);
  if (ftOnlyMatch) {
    const feet = Number(ftOnlyMatch[1]);
    return Number.isFinite(feet) && feet >= 0 ? Number(feet.toFixed(2)) : null;
  }

  // Inches only: "18 in" or "18\""
  const inOnlyMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:in|inch|inches|"|'')$/);
  if (inOnlyMatch) {
    const inches = Number(inOnlyMatch[1]);
    return Number.isFinite(inches) && inches >= 0 ? Number((inches / 12).toFixed(2)) : null;
  }

  return null;
}

export function computeRoomAreas(
  lengthFt: number,
  widthFt: number,
  heightFt = 0,
  deductionsSqFt = 0
): { floorSqFt: number; wallSqFt: number } {
  const safeL = Math.max(0, lengthFt);
  const safeW = Math.max(0, widthFt);
  const safeH = Math.max(0, heightFt);
  const safeDed = Math.max(0, deductionsSqFt);

  const floorSqFt = Number((safeL * safeW).toFixed(2));
  const rawWall = 2 * (safeL + safeW) * safeH - safeDed;
  const wallSqFt = Number(Math.max(0, rawWall).toFixed(2));

  return { floorSqFt, wallSqFt };
}

export function sqFtToSqM(sqFt: number): number {
  return Number((sqFt * 0.092903).toFixed(2));
}

export function formatArea(sqFt: number, unit: 'sqft' | 'sqm' = 'sqft'): string {
  if (unit === 'sqm') {
    return `${sqFtToSqM(sqFt).toFixed(2)} sq m`;
  }
  return `${Number(sqFt).toFixed(2)} sq ft`;
}

export function suggestProjectSize(
  totalSqFt: number,
  thresholds: SizeThresholds = DEFAULT_SIZE_THRESHOLDS
): ProjectSize {
  if (totalSqFt < thresholds.small_max_sqft) return 'Small';
  if (totalSqFt <= thresholds.medium_max_sqft) return 'Medium';
  return 'Large';
}
