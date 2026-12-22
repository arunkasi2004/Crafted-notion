export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';
export type ConstraintType = 'ASAP' | 'SNET' | 'FNLT';

export interface WbsNodeRow {
  id: string;
  project_id: string;
  parent_id: string | null;
  code: string;
  name: string;
  sort_order: number;
}

export interface ScheduleActivityRow {
  id: string;
  project_id: string;
  wbs_id: string | null;
  calendar_id: string | null;
  boq_item_id: string | null;
  product_id: string | null;
  code: string;
  name: string;
  trade: string;
  assignee_profile_id: string | null;
  contractor_id: string | null;
  duration_days: number;
  constraint_type: ConstraintType;
  constraint_date: string | null;
  early_start: string | null;
  early_finish: string | null;
  late_start: string | null;
  late_finish: string | null;
  total_float: number;
  free_float: number;
  is_critical: boolean;
  percent_complete: number;
  actual_start: string | null;
  actual_finish: string | null;
  lead_time_days: number;
  order_by_date: string | null;
  sort_order: number;
  notes: string | null;
}

export interface ActivityLinkRow {
  id: string;
  project_id: string;
  predecessor_id: string;
  successor_id: string;
  link_type: LinkType;
  lag_days: number;
}

export interface ScheduleBaselineRow {
  id: string;
  project_id: string;
  baseline_number: number;
  label: string;
  saved_at: string;
}

export interface BaselineActivityRow {
  id: string;
  baseline_id: string;
  activity_id: string;
  planned_start: string | null;
  planned_finish: string | null;
  duration_days: number;
}

export interface DelayLogRow {
  id: string;
  project_id: string;
  activity_id: string;
  delay_days: number;
  cause_category: string;
  reason: string;
  logged_at: string;
}

/** Build weekly S-curve planned vs actual cumulative % series across project activities. */
export function buildSCurveSeries(activities: ScheduleActivityRow[]): Array<{
  week: string;
  plannedPct: number;
  actualPct: number;
}> {
  const dated = activities.filter((a) => a.early_start && a.early_finish);
  if (dated.length === 0) return [];

  const totalWeight = dated.reduce((sum, a) => sum + Math.max(1, a.duration_days), 0);
  const startMs = Math.min(...dated.map((a) => new Date(a.early_start!).getTime()));
  const endMs = Math.max(...dated.map((a) => new Date(a.early_finish!).getTime()));
  const weekMs = 7 * 86_400_000;

  const series: Array<{ week: string; plannedPct: number; actualPct: number }> = [];
  for (let cur = startMs, idx = 1; cur <= endMs + weekMs; cur += weekMs, idx += 1) {
    let plannedW = 0;
    let actualW = 0;
    for (const a of dated) {
      const w = Math.max(1, a.duration_days);
      const aStart = new Date(a.early_start!).getTime();
      const aEnd = new Date(a.early_finish!).getTime();
      const span = Math.max(86_400_000, aEnd - aStart + 86_400_000);
      const plannedRatio = Math.min(1, Math.max(0, (cur - aStart) / span));
      plannedW += w * plannedRatio;
      if (aStart <= cur) {
        actualW += w * (Math.min(100, Math.max(0, Number(a.percent_complete))) / 100);
      }
    }
    series.push({
      week: `W${idx}`,
      plannedPct: Number(((plannedW / totalWeight) * 100).toFixed(1)),
      actualPct: Number(((actualW / totalWeight) * 100).toFixed(1)),
    });
    if (cur >= endMs) break;
  }
  return series;
}

/** Calculate weekly assignee workload hours and flag over-allocation (> 48 hrs/wk). */
export function buildResourceLoadSeries(
  activities: ScheduleActivityRow[],
  assigneeNames: Map<string, string>,
  weeklyLimitHours = 48
): Array<{ assignee: string; week: string; hours: number; overloaded: boolean }> {
  const buckets = new Map<string, { assignee: string; week: string; hours: number }>();

  for (const a of activities) {
    if (!a.early_start || !a.early_finish || (!a.assignee_profile_id && !a.contractor_id)) continue;
    const ownerKey = a.assignee_profile_id ?? `contractor:${a.contractor_id}`;
    const ownerName = assigneeNames.get(ownerKey) ?? 'Assigned Resource';
    const start = new Date(a.early_start);
    const weekStart = new Date(start);
    weekStart.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const weekLabel = weekStart.toISOString().slice(0, 10);
    const key = `${ownerKey}__${weekLabel}`;
    const estHours = Math.min(6, Math.max(1, a.duration_days)) * 8;
    const cur = buckets.get(key) ?? { assignee: ownerName, week: weekLabel, hours: 0 };
    cur.hours += estHours;
    buckets.set(key, cur);
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.week.localeCompare(b.week))
    .map((row) => ({ ...row, overloaded: row.hours > weeklyLimitHours }));
}

/** Filter activities starting or finishing within the next N weeks (2w / 6w look-ahead). */
export function filterLookAheadActivities(
  activities: ScheduleActivityRow[],
  weeks: 2 | 6,
  fromDate = new Date()
): ScheduleActivityRow[] {
  const startMs = new Date(fromDate.toISOString().slice(0, 10)).getTime();
  const endMs = startMs + weeks * 7 * 86_400_000;
  return activities.filter((a) => {
    if (!a.early_start || !a.early_finish || Number(a.percent_complete) >= 100) return false;
    const s = new Date(a.early_start).getTime();
    const e = new Date(a.early_finish).getTime();
    return s <= endMs && e >= startMs;
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LINK_TO_MSP: Record<LinkType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };
const MSP_TO_LINK: Record<string, LinkType> = { '0': 'FF', '1': 'FS', '2': 'SF', '3': 'SS' };

/** Export schedule activities & links as MS Project XML (.xml). */
export function exportMsProjectXml(
  projectName: string,
  activities: ScheduleActivityRow[],
  links: ActivityLinkRow[]
): string {
  const uidById = new Map(activities.map((a, idx) => [a.id, idx + 1]));
  const tasksXml = activities
    .map((a, idx) => {
      const uid = idx + 1;
      const preds = links
        .filter((l) => l.successor_id === a.id && uidById.has(l.predecessor_id))
        .map(
          (l) => `      <PredecessorLink>
        <PredecessorUID>${uidById.get(l.predecessor_id)}</PredecessorUID>
        <Type>${LINK_TO_MSP[l.link_type]}</Type>
        <LinkLag>${l.lag_days * 4800}</LinkLag>
      </PredecessorLink>`
        )
        .join('\n');
      return `    <Task>
      <UID>${uid}</UID>
      <ID>${uid}</ID>
      <Name>${escapeXml(a.name)}</Name>
      <Duration>PT${Math.max(0, a.duration_days) * 8}H0M0S</Duration>
      <PercentComplete>${Math.round(Number(a.percent_complete))}</PercentComplete>
      ${a.early_start ? `<Start>${a.early_start}T09:00:00</Start>` : ''}
      ${a.early_finish ? `<Finish>${a.early_finish}T18:00:00</Finish>` : ''}
      <Critical>${a.is_critical ? 1 : 0}</Critical>
${preds}
    </Task>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>${escapeXml(projectName)}</Name>
  <Tasks>
${tasksXml}
  </Tasks>
</Project>`;
}

export interface ParsedMsProjectSchedule {
  tasks: Array<{ uid: string; name: string; durationDays: number; percentComplete: number }>;
  links: Array<{ predUid: string; succUid: string; linkType: LinkType; lagDays: number }>;
}

/** Parse MS Project XML (<Task> + <PredecessorLink>) safely using DOMParser. */
export function parseMsProjectXml(xmlText: string): ParsedMsProjectSchedule {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const taskEls = Array.from(doc.getElementsByTagName('Task'));
  const tasks: ParsedMsProjectSchedule['tasks'] = [];
  const links: ParsedMsProjectSchedule['links'] = [];

  for (const el of taskEls) {
    const uid = el.getElementsByTagName('UID')[0]?.textContent?.trim() ?? '';
    const name = el.getElementsByTagName('Name')[0]?.textContent?.trim() ?? '';
    if (!uid || uid === '0' || !name) continue;

    const durRaw = el.getElementsByTagName('Duration')[0]?.textContent?.trim() ?? 'PT40H0M0S';
    const hourMatch = durRaw.match(/PT(\d+)H/i);
    const dayMatch = durRaw.match(/P(\d+)D/i);
    const durationDays = hourMatch
      ? Math.max(1, Math.round(Number(hourMatch[1]) / 8))
      : dayMatch
        ? Math.max(1, Number(dayMatch[1]))
        : 5;
    const pct = Number(el.getElementsByTagName('PercentComplete')[0]?.textContent ?? 0) || 0;

    tasks.push({ uid, name, durationDays, percentComplete: Math.min(100, Math.max(0, pct)) });

    const predEls = Array.from(el.getElementsByTagName('PredecessorLink'));
    for (const p of predEls) {
      const predUid = p.getElementsByTagName('PredecessorUID')[0]?.textContent?.trim() ?? '';
      const rawType = p.getElementsByTagName('Type')[0]?.textContent?.trim() ?? '1';
      const rawLag = Number(p.getElementsByTagName('LinkLag')[0]?.textContent ?? 0) || 0;
      if (predUid) {
        links.push({
          predUid,
          succUid: uid,
          linkType: MSP_TO_LINK[rawType] ?? 'FS',
          lagDays: Math.round(rawLag / 4800),
        });
      }
    }
  }

  return { tasks, links };
}
