import { describe, expect, it } from 'vitest';
import {
  buildResourceLoadSeries,
  buildSCurveSeries,
  exportMsProjectXml,
  filterLookAheadActivities,
  parseMsProjectXml,
  type ActivityLinkRow,
  type ScheduleActivityRow,
} from '../cpm';

const sampleActivities: ScheduleActivityRow[] = [
  {
    id: 'act-1',
    project_id: 'proj-1',
    wbs_id: null,
    calendar_id: null,
    boq_item_id: null,
    product_id: null,
    code: 'A-1',
    name: 'Demolition',
    trade: 'Civil',
    assignee_profile_id: 'user-1',
    contractor_id: null,
    duration_days: 5,
    constraint_type: 'ASAP',
    constraint_date: null,
    early_start: '2026-12-21',
    early_finish: '2026-12-26',
    late_start: '2026-12-21',
    late_finish: '2026-12-26',
    total_float: 0,
    free_float: 0,
    is_critical: true,
    percent_complete: 100,
    actual_start: null,
    actual_finish: null,
    lead_time_days: 0,
    order_by_date: null,
    sort_order: 1,
    notes: null,
  },
  {
    id: 'act-2',
    project_id: 'proj-1',
    wbs_id: null,
    calendar_id: null,
    boq_item_id: null,
    product_id: null,
    code: 'A-2',
    name: 'Wardrobe Carcass',
    trade: 'Carpentry',
    assignee_profile_id: 'user-1',
    contractor_id: null,
    duration_days: 4,
    constraint_type: 'ASAP',
    constraint_date: null,
    early_start: '2026-12-28',
    early_finish: '2027-01-01',
    late_start: '2026-12-28',
    late_finish: '2027-01-01',
    total_float: 0,
    free_float: 0,
    is_critical: true,
    percent_complete: 25,
    actual_start: null,
    actual_finish: null,
    lead_time_days: 7,
    order_by_date: '2026-12-21',
    sort_order: 2,
    notes: null,
  },
];

describe('Phase 10 CPM, Look-Ahead & MS Project XML helpers', () => {
  it('round-trips tasks and dependencies in MS Project XML', () => {
    const links: ActivityLinkRow[] = [
      {
        id: 'lnk-1',
        project_id: 'proj-1',
        predecessor_id: 'act-1',
        successor_id: 'act-2',
        link_type: 'FS',
        lag_days: 1,
      },
    ];
    const xml = exportMsProjectXml('Villa Schedule', sampleActivities, links);
    const parsed = parseMsProjectXml(xml);
    expect(parsed.tasks).toHaveLength(2);
    expect(parsed.tasks[0].name).toBe('Demolition');
    expect(parsed.tasks[1].durationDays).toBe(4);
    expect(parsed.links).toEqual([
      { predUid: '1', succUid: '2', linkType: 'FS', lagDays: 1 },
    ]);
  });

  it('builds S-Curve, 2-week look-ahead, and weekly resource load', () => {
    const curve = buildSCurveSeries(sampleActivities);
    expect(curve.length).toBeGreaterThanOrEqual(2);
    expect(curve[curve.length - 1].plannedPct).toBe(100);

    const lookAhead = filterLookAheadActivities(
      sampleActivities,
      2,
      new Date('2026-12-22T00:00:00Z')
    );
    expect(lookAhead.map((a) => a.id)).toEqual(['act-2']);

    const load = buildResourceLoadSeries(
      sampleActivities,
      new Map([['user-1', 'Arjun']]),
      35
    );
    expect(load[0].overloaded).toBe(true);
  });
});
