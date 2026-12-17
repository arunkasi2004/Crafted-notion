export type SnoozePreset = '1d' | '3d' | 'next_mon';

/**
 * Computes a follow-up ISO timestamp for quick snooze actions (+1d, +3d, Next Monday at 10:00).
 */
export function computeSnoozeFollowUp(preset: SnoozePreset, now = new Date()): string {
  const target = new Date(now);
  if (preset === '1d') {
    target.setDate(target.getDate() + 1);
  } else if (preset === '3d') {
    target.setDate(target.getDate() + 3);
  } else {
    const day = target.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
    const daysUntilMonday = day === 0 ? 1 : 8 - day;
    target.setDate(target.getDate() + daysUntilMonday);
    target.setHours(10, 0, 0, 0);
  }
  return target.toISOString();
}

const INTERIOR_TONE_SWATCHES: Array<[RegExp, string]> = [
  [/black|obsidian|onyx|ebony/i, '#141414'],
  [/charcoal|graphite|slate/i, '#3A3A3D'],
  [/white|alabaster|chalk/i, '#F7F7F5'],
  [/ivory|cream|linen|off-white/i, '#EFECE6'],
  [/travertine|limestone|sand|beige|taupe/i, '#D6CBB8'],
  [/oak|teak|birch|ash/i, '#C29B6B'],
  [/walnut|mahogany|espresso/i, '#5C3D28'],
  [/brass|gold|champagne/i, '#C5A059'],
  [/copper|terracotta|rust|clay/i, '#B85D3B'],
  [/red|crimson|burgundy|oxblood/i, '#D9232A'],
  [/sage|olive|moss|forest|emerald|green/i, '#6B7D65'],
  [/navy|indigo|cobalt|blue/i, '#354A63'],
  [/grey|gray|stone|cement|concrete/i, '#8E8E93'],
];

/**
 * Parses a client's free-text palette string (e.g. "Warm oak, #D9232A, Travertine")
 * into labelled colour swatches for visual preview.
 */
export function parseClientPalette(
  palette: string | null | undefined
): Array<{ label: string; hex: string }> {
  if (!palette?.trim()) return [];
  const parts = palette
    .split(/[,;/|\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const result: Array<{ label: string; hex: string }> = [];

  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const hexMatch = part.match(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
    if (hexMatch) {
      result.push({ label: part, hex: hexMatch[0] });
      continue;
    }

    const tone = INTERIOR_TONE_SWATCHES.find(([rx]) => rx.test(part));
    result.push({
      label: part,
      hex: tone ? tone[1] : '#D4D4D8',
    });
  }

  return result;
}

/**
 * Returns whole calendar days from today until a target YYYY-MM-DD or ISO date.
 * Negative means past due; 0 means today.
 */
export function daysUntilTarget(targetDate: string | null | undefined, now = new Date()): number | null {
  if (!targetDate) return null;
  const target = new Date(targetDate);
  if (Number.isNaN(target.getTime())) return null;

  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  return Math.round((startTarget - startToday) / 86_400_000);
}
