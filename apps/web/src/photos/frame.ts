import {
  findEntity,
  multiplyHomographies,
  roomAt,
  roomInnerPolygon,
  roundMillimeters,
  roundPoint,
  wallFace,
  wallHeight,
  type Homography,
  type Layout,
  type PhotoAnchor,
  type Pixel,
  type Photo,
  type Point,
} from '@pps/model';
import { rectify, type Raster } from './rectify';
import { centroid } from './surface';

// Развёртка поверхности фото в редакторе (ADR 0006). На стене человек работает в координатах
// замеров (s, v): от левого угла грани и от чистого пола. Привязка хранит (u, v) стены,
// развёртка переводит одно в другое. На полу обе системы — координаты плана.

/** Опорная точка в координатах развёртки. */
export interface FramePoint {
  pixel: Pixel;
  at: Point;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SurfaceFrame {
  /** Из координат развёртки в координаты привязки: на стене s → u, на полу — тождество. */
  toAnchor: Homography;
  /** Что показать на развёртке, мм. */
  bounds: Bounds;
  /** Опорные точки привязки в координатах развёртки. */
  points: FramePoint[];
  /** Привязка с опорными точками из координат развёртки, в целых мм. */
  withPoints: (points: readonly FramePoint[]) => PhotoAnchor;
  /** Только у стены: длина грани и высота стены, мм. */
  face?: { length: number; height: number };
}

/** Поле вокруг грани или комнаты на развёртке: фото обычно шире, мм. */
export const MARGIN = 300;

/**
 * Развёртка привязки. На полу показывается комната, в которой стоят точки, а без них —
 * комната под `focus`, кликом по которой фото привязали. undefined — стены или этажа нет.
 */
export function surfaceFrame(
  layout: Layout,
  anchor: PhotoAnchor,
  focus?: Point,
): SurfaceFrame | undefined {
  if (anchor.surface === 'floor') {
    if (!findEntity(layout.levels, anchor.levelId)) {
      return undefined;
    }
    const points = anchor.points.map(({ pixel, at }) => ({ pixel, at }));
    const center = points.length > 0 ? centroid(points.map(({ at }) => at)) : focus;
    const room = center && roomAt(layout, anchor.levelId, center);
    const outline = room
      ? roomInnerPolygon(layout, room)
      : Object.values(layout.vertices).filter(({ levelId }) => levelId === anchor.levelId);
    return {
      toAnchor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      bounds: expand(boundsOf([...outline, ...points.map(({ at }) => at)]), MARGIN),
      points,
      withPoints: (next) => ({
        ...anchor,
        points: next.map(({ pixel, at }) => ({ pixel, at: roundPoint(at) })),
      }),
    };
  }

  const wall = findEntity(layout.walls, anchor.wallId);
  if (!wall) {
    return undefined;
  }
  let face;
  try {
    face = wallFace(layout, wall.id, anchor.side);
  } catch {
    // Стена нулевой длины: развёртки нет.
    return undefined;
  }
  const part = face.parts.find(({ wallId, side }) => wallId === wall.id && side === anchor.side);
  if (!part) {
    return undefined;
  }
  // u = origin + direction · s на этой стороне стены, и за её краем по той же прямой.
  const { direction } = part;
  const origin = part.u - direction * part.start;
  const height = wallHeight(layout, wall);
  const points = anchor.points.map(({ pixel, at }) => ({
    pixel,
    // Не умножаем на direction: в левом углу вышел бы −0.
    at: { x: direction === 1 ? at.u - origin : origin - at.u, y: at.v },
  }));
  return {
    toAnchor: [direction, 0, origin, 0, 1, 0, 0, 0, 1],
    bounds: expand(
      boundsOf([{ x: 0, y: 0 }, { x: face.length, y: height }, ...points.map(({ at }) => at)]),
      MARGIN,
    ),
    points,
    withPoints: (next) => ({
      ...anchor,
      points: next.map(({ pixel, at }) => ({
        pixel,
        at: { u: roundMillimeters(origin + direction * at.x), v: roundMillimeters(at.y) },
      })),
    }),
    face: { length: face.length, height },
  };
}

/** Размер выпрямленной картинки развёртки: длинная сторона не больше `maxSide` пикселей. */
export function rasterSize(
  { minX, minY, maxX, maxY }: Bounds,
  maxSide: number,
): { width: number; height: number; millimetersPerPixel: number } {
  const millimetersPerPixel = Math.max(maxX - minX, maxY - minY) / maxSide;
  return {
    width: Math.max(1, Math.round((maxX - minX) / millimetersPerPixel)),
    height: Math.max(1, Math.round((maxY - minY) / millimetersPerPixel)),
    millimetersPerPixel,
  };
}

/**
 * Из пикселей выпрямленной картинки развёртки в пиксели фото. Строки картинки идут сверху
 * вниз, от `maxY`, а ось развёртки смотрит вверх.
 */
export function rectifyTransform(
  frame: Pick<SurfaceFrame, 'bounds' | 'toAnchor'>,
  toPhoto: Homography,
  millimetersPerPixel: number,
): Homography {
  const { minX, maxY } = frame.bounds;
  const raster: Homography = [millimetersPerPixel, 0, minX, 0, -millimetersPerPixel, maxY, 0, 0, 1];
  return multiplyHomographies(toPhoto, multiplyHomographies(frame.toAnchor, raster));
}

export function boundsOf(points: readonly Point[]): Bounds {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

export function expand({ minX, minY, maxX, maxY }: Bounds, margin: number): Bounds {
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}

/** Пиксели фото `raster`, выпрямленные в рамку развёртки с длинной стороной `side`. */
export function rectifyPhoto(
  raster: Raster,
  photo: Photo,
  frame: Pick<SurfaceFrame, 'bounds' | 'toAnchor'>,
  toPhoto: Homography,
  side: number,
): Raster {
  const size = rasterSize(frame.bounds, side);
  // Пиксели для выпрямления уменьшены относительно фото.
  const scale = raster.width / photo.width;
  const transform = multiplyHomographies(
    [scale, 0, 0, 0, scale, 0, 0, 0, 1],
    rectifyTransform(frame, toPhoto, size.millimetersPerPixel),
  );
  return rectify(raster, transform, size.width, size.height);
}
