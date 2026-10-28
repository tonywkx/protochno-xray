import type { PhotoAnchor } from '@pps/model';
import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { isSameSurface, pickSurface, surfaceTitle } from './surface';

describe('pickSurface', () => {
  const layout = createStudioLayout();

  it.each([
    ['у южной стены изнутри — её левую сторону', { x: 3000, y: 300 }, 'left'],
    ['у южной стены снаружи — правую', { x: 3000, y: -300 }, 'right'],
  ])('клик %s', (_, point, side) => {
    expect(pickSurface(layout, 'first', point)).toEqual({ surface: 'wall', wallId: 'south', side });
  });

  it('клик посреди комнаты — пол этажа, далеко снаружи — ничего', () => {
    expect(pickSurface(layout, 'first', { x: 3000, y: 2000 })).toEqual({
      surface: 'floor',
      levelId: 'first',
    });
    expect(pickSurface(layout, 'first', { x: -3000, y: 2000 })).toBeUndefined();
  });
});

describe('surfaceTitle', () => {
  const layout = createStudioLayout();
  const wall = (side: 'left' | 'right'): Extract<PhotoAnchor, { surface: 'wall' }> => ({
    surface: 'wall',
    wallId: 'south',
    side,
    points: [],
  });

  it('называет грань стены с длиной и комнатой', () => {
    expect(surfaceTitle(layout, wall('left'))).toBe('Стена 5800 мм · Кухня-гостиная');
    expect(surfaceTitle(layout, wall('right'))).toBe('Стена 6200 мм · снаружи');
    expect(surfaceTitle(layout, { ...wall('left'), wallId: 'ghost' })).toBe('Стена не найдена');
  });

  it('называет пол комнатой, где стоят точки, а без них — этажом', () => {
    const floor: PhotoAnchor = { surface: 'floor', levelId: 'first', points: [] };
    expect(surfaceTitle(layout, floor)).toBe('Пол · 1 этаж');
    const corners = [
      { x: 100, y: 100 },
      { x: 5900, y: 100 },
      { x: 5900, y: 3900 },
    ];
    expect(
      surfaceTitle(layout, {
        ...floor,
        points: corners.map((at) => ({ pixel: { x: 0, y: 0 }, at })),
      }),
    ).toBe('Пол · Кухня-гостиная');
  });
});

describe('isSameSurface', () => {
  it('сравнивает сторону стены и этаж', () => {
    const anchor: PhotoAnchor = { surface: 'wall', wallId: 'south', side: 'left', points: [] };
    expect(isSameSurface(anchor, { surface: 'wall', wallId: 'south', side: 'left' })).toBe(true);
    expect(isSameSurface(anchor, { surface: 'wall', wallId: 'south', side: 'right' })).toBe(false);
    expect(isSameSurface(anchor, { surface: 'floor', levelId: 'first' })).toBe(false);
    expect(isSameSurface(undefined, { surface: 'floor', levelId: 'first' })).toBe(false);
    expect(
      isSameSurface(
        { surface: 'floor', levelId: 'first', points: [] },
        { surface: 'floor', levelId: 'first' },
      ),
    ).toBe(true);
  });
});
