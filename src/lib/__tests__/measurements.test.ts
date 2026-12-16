import { describe, expect, it } from 'vitest';
import {
  computeRoomAreas,
  formatArea,
  parseFeetInches,
  sqFtToSqM,
  suggestProjectSize,
} from '../measurements';

describe('Feet-and-inches parser & room area maths', () => {
  it('parses feet and inches in multiple formats', () => {
    expect(parseFeetInches('12 ft 6 in')).toBe(12.5);
    expect(parseFeetInches("12' 6\"")).toBe(12.5);
    expect(parseFeetInches("12'6")).toBe(12.5);
    expect(parseFeetInches('12.5')).toBe(12.5);
    expect(parseFeetInches('15 ft')).toBe(15);
    expect(parseFeetInches('18 in')).toBe(1.5);
    expect(parseFeetInches('abc')).toBeNull();
  });

  it('computes floor sq ft and net wall sq ft after door/window deductions', () => {
    const { floorSqFt, wallSqFt } = computeRoomAreas(12.5, 10, 10, 30);
    expect(floorSqFt).toBe(125);
    expect(wallSqFt).toBe(420);
  });

  it('converts sq ft to sq m and formats units', () => {
    expect(sqFtToSqM(100)).toBe(9.29);
    expect(formatArea(125, 'sqft')).toBe('125.00 sq ft');
    expect(formatArea(100, 'sqm')).toBe('9.29 sq m');
  });

  it('suggests project size from thresholds without mutating state', () => {
    expect(suggestProjectSize(420)).toBe('Small');
    expect(suggestProjectSize(950)).toBe('Medium');
    expect(suggestProjectSize(2100)).toBe('Large');
  });
});
