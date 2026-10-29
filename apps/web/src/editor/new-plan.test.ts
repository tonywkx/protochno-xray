import { validateLayout } from '@pps/model';
import { describe, expect, it } from 'vitest';
import { createEmptyLayout, createPlanLayout } from './new-plan';

describe('createPlanLayout', () => {
  it('создаёт этаж и кладёт картинку шириной 12 м в первую четверть плана', () => {
    let counter = 0;
    const layout = createPlanLayout(
      { id: 'image', width: 1600, height: 900 },
      { newId: () => `n${String(++counter)}` },
    );

    expect(layout.levels).toEqual({
      n1: { id: 'n1', name: '1 этаж', elevation: 0, height: 2700 },
    });
    expect(layout.underlays).toEqual({
      n2: {
        id: 'n2',
        levelId: 'n1',
        image: 'image',
        width: 1600,
        height: 900,
        origin: { x: 0, y: 6750 },
        scale: 7.5,
      },
    });
    expect(validateLayout(layout)).toEqual([]);
  });
});

describe('createEmptyLayout', () => {
  it('создаёт один этаж без подложки', () => {
    const layout = createEmptyLayout({ newId: () => 'level' });
    expect(Object.keys(layout.levels)).toEqual(['level']);
    expect(layout.underlays).toEqual({});
    expect(validateLayout(layout)).toEqual([]);
  });
});
