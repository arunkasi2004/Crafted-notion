import { describe, expect, it } from 'vitest';
import {
  applyWasteQuantity,
  calculateRunningBillPreview,
  compareHierarchicalCodes,
  computePixelsPerUnit,
  computePolygonAreaWithCutouts,
  computePolylineLength,
  simplifyPoints,
} from '../math';

describe('estimating takeoff & BOQ math', () => {
  it('computes pixelsPerUnit, polyline length, and polygon area minus cutouts', () => {
    const ppu = computePixelsPerUnit({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    expect(ppu).toBe(10);

    const len = computePolylineLength(
      [
        { x: 0, y: 0 },
        { x: 150, y: 0 },
        { x: 150, y: 50 },
      ],
      ppu
    );
    expect(len).toBe(20);

    // 20ft x 10ft outer (200 sq ft) minus 5ft x 4ft island cutout (20 sq ft) = 180 sq ft
    const area = computePolygonAreaWithCutouts(
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 100 },
        { x: 0, y: 100 },
      ],
      [
        [
          { x: 20, y: 20 },
          { x: 70, y: 20 },
          { x: 70, y: 60 },
          { x: 20, y: 60 },
        ],
      ],
      ppu
    );
    expect(area).toBe(180);
  });

  it('simplifies collinear takeoff points and applies waste', () => {
    const simplified = simplifyPoints([
      { x: 0, y: 0 },
      { x: 50, y: 0.2 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    expect(simplified.length).toBe(3);
    expect(applyWasteQuantity(100, 10)).toBe(110);
  });

  it('sorts hierarchical BOQ codes naturally and computes Running Bill retention', () => {
    const codes = ['03.02.010', '03.02.002', '01.01.001'];
    expect([...codes].sort(compareHierarchicalCodes)).toEqual([
      '01.01.001',
      '03.02.002',
      '03.02.010',
    ]);

    expect(
      calculateRunningBillPreview({
        grossCertified: 100000,
        previousBilled: 25000,
        retentionPct: 5,
        advanceRecovery: 5000,
      })
    ).toEqual({
      thisBillAmount: 75000,
      retentionAmount: 3750,
      advanceRecovery: 5000,
      netPayable: 66250,
    });
  });
});
