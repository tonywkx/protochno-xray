import { applyHomography, type PhotoAnchor } from '@pps/model';
import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { rasterSize, rectifyTransform, surfaceFrame } from './frame';

const layout = createStudioLayout();

/** Внутренняя грань южной стены: левая сторона, левый угол — на востоке, в u = 5900. */
const wallAnchor: PhotoAnchor = {
  surface: 'wall',
  wallId: 'south',
  side: 'left',
  points: [
    { pixel: { x: 10, y: 20 }, at: { u: 5900, v: 2700 } },
    { pixel: { x: 30, y: 40 }, at: { u: 100, v: -80 } },
  ],
};

describe('surfaceFrame', () => {
  it('на стене переводит u в расстояние от левого угла грани и обратно', () => {
    const frame = surfaceFrame(layout, wallAnchor);
    expect(frame?.points).toEqual([
      { pixel: { x: 10, y: 20 }, at: { x: 0, y: 2700 } },
      { pixel: { x: 30, y: 40 }, at: { x: 5800, y: -80 } },
    ]);
    expect(frame?.face).toEqual({ length: 5800, height: 2700 });
    expect(frame?.bounds).toEqual({ minX: -300, minY: -380, maxX: 6100, maxY: 3000 });
    expect(frame?.withPoints([{ pixel: { x: 1, y: 2 }, at: { x: 1000.4, y: 999.6 } }])).toEqual({
      ...wallAnchor,
      points: [{ pixel: { x: 1, y: 2 }, at: { u: 4900, v: 1000 } }],
    });
  });

  it('на полу показывает комнату под кликом и округляет точки до мм', () => {
    const floor: PhotoAnchor = { surface: 'floor', levelId: 'first', points: [] };
    const frame = surfaceFrame(layout, floor, { x: 3000, y: 2000 });
    expect(frame?.bounds).toEqual({ minX: -200, minY: -200, maxX: 6200, maxY: 4200 });
    expect(frame?.withPoints([{ pixel: { x: 1, y: 2 }, at: { x: 100.4, y: 99.5 } }])).toEqual({
      ...floor,
      points: [{ pixel: { x: 1, y: 2 }, at: { x: 100, y: 100 } }],
    });
  });

  it('без стены или этажа развёртки нет', () => {
    expect(surfaceFrame(layout, { ...wallAnchor, wallId: 'ghost' })).toBeUndefined();
    expect(
      surfaceFrame(layout, { surface: 'floor', levelId: 'attic', points: [] }),
    ).toBeUndefined();
  });
});

describe('выпрямленная картинка развёртки', () => {
  it('длинная сторона — не больше заданной', () => {
    expect(rasterSize({ minX: -300, minY: -300, maxX: 6100, maxY: 3000 }, 1280)).toEqual({
      width: 1280,
      height: 660,
      millimetersPerPixel: 5,
    });
  });

  it('пиксель картинки идёт от левого верхнего угла развёртки в координаты привязки', () => {
    const frame = surfaceFrame(layout, wallAnchor);
    if (!frame) {
      throw new Error('Нет развёртки');
    }
    const transform = rectifyTransform(frame, [1, 0, 0, 0, 1, 0, 0, 0, 1], 5);
    expect(applyHomography(transform, { x: 0, y: 0 })).toEqual({ x: 6200, y: 3000 });
    expect(applyHomography(transform, { x: 1, y: 1 })).toEqual({ x: 6195, y: 2995 });
  });
});
