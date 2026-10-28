import {
  areaScale,
  invertHomography,
  MIN_HOMOGRAPHY_PAIRS,
  residuals,
  solveHomography,
  type Homography,
  type PointPair,
} from './homography';
import type { PhotoAnchor } from './schema';

// Выпрямление фото стены или пола по опорным точкам привязки (ADR 0006).

/** Выпрямляется ли фото: сколько не хватает точек, почему не выходит или его гомографии. */
export type PhotoFit =
  | { kind: 'incomplete'; missing: number }
  /** Точки совпадают, три из четырёх на одной прямой или часть оказалась бы позади камеры. */
  | { kind: 'degenerate' }
  /** Фото выходит зеркальным: точки перепутаны местами. */
  | { kind: 'mirrored' }
  | {
      kind: 'fitted';
      /** Пиксели → поверхность: `(u, v)` стороны стены или `(x, y)` плана, мм. */
      toSurface: Homography;
      /** Поверхность → пиксели. */
      toPhoto: Homography;
      /** Невязка каждой опорной точки, мм: от образа пикселя до точки на поверхности. */
      residuals: number[];
    };

export function fitPhoto(anchor: PhotoAnchor): PhotoFit {
  const pairs = anchorPairs(anchor);
  if (pairs.length < MIN_HOMOGRAPHY_PAIRS) {
    return { kind: 'incomplete', missing: MIN_HOMOGRAPHY_PAIRS - pairs.length };
  }
  const toSurface = solveHomography(pairs);
  const toPhoto = toSurface && invertHomography(toSurface);
  const [first] = pairs;
  if (!toSurface || !toPhoto || !first) {
    return { kind: 'degenerate' };
  }
  if (Math.sign(areaScale(toSurface, first.from)) !== expectedOrientation(anchor)) {
    return { kind: 'mirrored' };
  }
  return { kind: 'fitted', toSurface, toPhoto, residuals: residuals(toSurface, pairs) };
}

/** Опорные пары привязки: пиксель → точка поверхности, `(u, v)` стены — как `(x, y)`. */
export function anchorPairs(anchor: PhotoAnchor): PointPair[] {
  return anchor.surface === 'wall'
    ? anchor.points.map(({ pixel, at }) => ({ from: pixel, to: { x: at.u, y: at.v } }))
    : anchor.points.map(({ pixel, at }) => ({ from: pixel, to: at }));
}

/**
 * Знак площади у снимка без зеркала. Ось Y фото смотрит вниз, а `v` и ось Y плана — вверх,
 * поэтому знак минус. Лицом к левой стороне стены `u` убывает слева направо — знак плюс.
 */
function expectedOrientation(anchor: PhotoAnchor): 1 | -1 {
  return anchor.surface === 'wall' && anchor.side === 'left' ? 1 : -1;
}
