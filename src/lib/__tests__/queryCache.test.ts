import { describe, expect, it } from 'vitest';
import { patchListOrInfiniteCache } from '../queryCache';

interface SampleRow {
  id: string;
  size: string | null;
}

describe('patchListOrInfiniteCache', () => {
  it('updates matching items in a flat array cache', () => {
    const rows: SampleRow[] = [
      { id: '1', size: null },
      { id: '2', size: 'Small' },
    ];
    const next = patchListOrInfiniteCache<SampleRow>(rows, (items) =>
      items.map((r) => (r.id === '1' ? { ...r, size: 'Medium' } : r))
    ) as SampleRow[];

    expect(next).toEqual([
      { id: '1', size: 'Medium' },
      { id: '2', size: 'Small' },
    ]);
  });

  it('updates matching items inside InfiniteData pages without calling .map on the wrapper object', () => {
    const infinite = {
      pages: [
        [{ id: '1', size: null }],
        [{ id: '2', size: 'Small' }],
      ],
      pageParams: [0, 1],
    };

    const next = patchListOrInfiniteCache<SampleRow>(infinite, (items) =>
      items.map((r) => (r.id === '1' ? { ...r, size: 'Large' } : r))
    ) as typeof infinite;

    expect(next.pages[0]).toEqual([{ id: '1', size: 'Large' }]);
    expect(next.pages[1]).toEqual([{ id: '2', size: 'Small' }]);
    expect(next.pageParams).toEqual([0, 1]);
  });

  it('safely returns null, undefined, or unexpected objects untouched', () => {
    const fn = (items: SampleRow[]) => items;
    expect(patchListOrInfiniteCache<SampleRow>(undefined, fn)).toBeUndefined();
    expect(patchListOrInfiniteCache<SampleRow>(null, fn)).toBeNull();
    const weird = { foo: 'bar' };
    expect(patchListOrInfiniteCache<SampleRow>(weird, fn)).toBe(weird);
  });
});
