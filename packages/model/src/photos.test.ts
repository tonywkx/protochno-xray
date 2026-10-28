import { describe, expect, it } from 'vitest';
import { applyHomography } from './homography';
import { fitPhoto } from './photos';
import type { PhotoAnchor, Pixel, UVPoint } from './schema';

/** Углы фото стены 3000 × 2700 мм, снятой чуть сбоку. По часовой с верхнего левого. */
const PIXELS: Pixel[] = [
  { x: 310, y: 240 },
  { x: 3720, y: 410 },
  { x: 3480, y: 2790 },
  { x: 460, y: 2610 },
];

function wallAnchor(side: 'left' | 'right', targets: readonly UVPoint[]): PhotoAnchor {
  return {
    surface: 'wall',
    wallId: 'south',
    side,
    points: targets.map((at, index) => ({ pixel: PIXELS[index] as Pixel, at })),
  };
}

/** Лицом к правой стороне `u` растёт слева направо. */
const RIGHT_SIDE: UVPoint[] = [
  { u: 0, v: 2700 },
  { u: 3000, v: 2700 },
  { u: 3000, v: 0 },
  { u: 0, v: 0 },
];

describe('fitPhoto', () => {
  it('выпрямляет фото правой стороны стены: пиксели в (u, v) и обратно', () => {
    const fit = fitPhoto(wallAnchor('right', RIGHT_SIDE));
    if (fit.kind !== 'fitted') {
      throw new Error(fit.kind);
    }
    expect(Math.max(...fit.residuals)).toBeLessThan(1e-6);
    const corner = applyHomography(fit.toSurface, { x: 3480, y: 2790 });
    expect(corner.x).toBeCloseTo(3000);
    expect(corner.y).toBeCloseTo(0);
    const pixel = applyHomography(fit.toPhoto, { x: 0, y: 2700 });
    expect(pixel.x).toBeCloseTo(310);
    expect(pixel.y).toBeCloseTo(240);
  });

  it('на левой стороне u убывает слева направо — фото не зеркальное', () => {
    const leftSide = RIGHT_SIDE.map(({ u, v }) => ({ u: 5000 - u, v }));
    expect(fitPhoto(wallAnchor('left', leftSide)).kind).toBe('fitted');
    expect(fitPhoto(wallAnchor('right', leftSide)).kind).toBe('mirrored');
  });

  it('перепутанные левый и правый углы дают зеркальное фото', () => {
    const swapped = RIGHT_SIDE.map(({ u, v }) => ({ u: 3000 - u, v }));
    expect(fitPhoto(wallAnchor('right', swapped)).kind).toBe('mirrored');
  });

  it('фото пола сверху: ось Y плана вверх, фото не зеркальное', () => {
    const corners = [
      { x: 0, y: 3000 },
      { x: 2000, y: 3000 },
      { x: 2000, y: 0 },
      { x: 0, y: 0 },
    ];
    const anchor: PhotoAnchor = {
      surface: 'floor',
      levelId: 'first',
      points: corners.map((at, index) => ({ pixel: PIXELS[index] as Pixel, at })),
    };
    expect(fitPhoto(anchor).kind).toBe('fitted');
    const mirrored = anchor.points.map(({ pixel, at }) => ({
      pixel,
      at: { x: at.x, y: 3000 - at.y },
    }));
    expect(fitPhoto({ ...anchor, points: mirrored }).kind).toBe('mirrored');
  });

  it('до четырёх точек сообщает, сколько не хватает', () => {
    expect(fitPhoto(wallAnchor('right', RIGHT_SIDE.slice(0, 3)))).toEqual({
      kind: 'incomplete',
      missing: 1,
    });
    expect(fitPhoto(wallAnchor('right', []))).toEqual({ kind: 'incomplete', missing: 4 });
  });

  it('три точки на одной вертикали — фото не выпрямить', () => {
    const anchor = wallAnchor('right', [
      { u: 0, v: 2700 },
      { u: 0, v: 1000 },
      { u: 0, v: 0 },
      { u: 3000, v: 0 },
    ]);
    const points = anchor.points.map((point, index) =>
      index === 1 ? { ...point, pixel: { x: 385, y: 1425 } } : point,
    );
    expect(fitPhoto({ ...anchor, points } as PhotoAnchor).kind).toBe('degenerate');
  });
});
