import { describe, expect, it } from 'vitest';
import {
  computeAverageSurveyScore,
  computeTargetAttainmentPct,
  computeWeightedPipeline,
  generateSecureToken,
} from '../schemas';

describe('Phase 14 sales forecast, target attainment & portal helpers', () => {
  it('computes weighted pipeline across open leads while excluding Won/Lost', () => {
    const res = computeWeightedPipeline([
      {
        lead_id: 'l1',
        lead_name: 'Villa A',
        stage: 'Proposal sent',
        owner_id: 'u1',
        owner_name: 'Kavya',
        pipeline_value: 1000000,
        probability_pct: 75,
        weighted_value: 750000,
        next_follow_up: null,
      },
      {
        lead_id: 'l2',
        lead_name: 'Studio B',
        stage: 'Won',
        owner_id: 'u1',
        owner_name: 'Kavya',
        pipeline_value: 500000,
        probability_pct: 100,
        weighted_value: 500000,
        next_follow_up: null,
      },
    ]);
    expect(res.openCount).toBe(1);
    expect(res.rawPipeline).toBe(1000000);
    expect(res.weightedPipeline).toBe(750000);
  });

  it('computes target attainment percentage and CSAT average safely', () => {
    expect(computeTargetAttainmentPct(450000, 600000)).toBe(75);
    expect(computeTargetAttainmentPct(100000, 0)).toBe(0);
    expect(computeAverageSurveyScore([{ rating: 5 }, { rating: 4 }])).toEqual({
      avg: 4.5,
      count: 2,
    });
    expect(computeAverageSurveyScore([])).toEqual({ avg: null, count: 0 });
  });

  it('generates >= 32-character secret portal tokens', () => {
    const tok = generateSecureToken('st_');
    expect(tok.length).toBeGreaterThanOrEqual(32);
    expect(tok.startsWith('st_')).toBe(true);
  });
});
