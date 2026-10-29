import { faceToWall, wallToFace, type Collector, type Point, type WallFace } from '@pps/model';

// Коллектор на развёртке грани (ADR 0005): прямоугольник на стороне одной стены.
// Модель хранит его по оси стены от начального узла, развёртка — от левого угла грани.

/** Прямоугольник на развёртке, мм: `left` < `right`, `bottom` < `top`. */
export interface FaceRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export type CollectorPlacement = Pick<
  Collector,
  'wallId' | 'side' | 'offset' | 'width' | 'elevation' | 'height'
>;

/** Прямоугольник коллектора на развёртке; undefined — его сторона не из этой грани. */
export function collectorRect(face: WallFace, collector: Collector): FaceRect | undefined {
  const near = wallToFace(face, collector.wallId, collector.side, collector.offset);
  const far = wallToFace(
    face,
    collector.wallId,
    collector.side,
    collector.offset + collector.width,
  );
  return near === undefined || far === undefined
    ? undefined
    : {
        left: Math.min(near, far),
        right: Math.max(near, far),
        bottom: collector.elevation,
        top: collector.elevation + collector.height,
      };
}

/** Углы прямоугольника против часовой стрелки от левого нижнего. */
export function rectCorners({ left, right, bottom, top }: FaceRect): Point[] {
  return [
    { x: left, y: bottom },
    { x: right, y: bottom },
    { x: right, y: top },
    { x: left, y: top },
  ];
}

/**
 * Коллектор по противоположным углам `fixed` и `moving` на развёртке, целые мм. Он не уходит
 * за сторону стены `on` — по умолчанию той, на которой стоит `fixed`, — ниже чистого пола
 * и выше `ceiling`.
 * undefined — прямоугольник вырожден.
 */
export function placeCollector(
  face: WallFace,
  fixed: Point,
  moving: Point,
  ceiling = Infinity,
  on: { wallId: string; side: Collector['side'] } = faceToWall(face, fixed.x),
): CollectorPlacement | undefined {
  const part = face.parts.find(
    (candidate) => candidate.wallId === on.wallId && candidate.side === on.side,
  );
  if (!part) {
    return undefined;
  }
  const along = (s: number) =>
    Math.round(
      part.u +
        part.direction * (Math.min(Math.max(s, part.start), part.start + part.length) - part.start),
    );
  const height = (v: number) => Math.round(Math.min(Math.max(v, 0), ceiling));
  const a = { u: along(fixed.x), v: height(fixed.y) };
  const b = { u: along(moving.x), v: height(moving.y) };
  const offset = Math.min(a.u, b.u);
  const width = Math.abs(a.u - b.u);
  const elevation = Math.min(a.v, b.v);
  const span = Math.max(a.v, b.v) - elevation;
  return width > 0 && span > 0
    ? { wallId: on.wallId, side: on.side, offset, width, elevation, height: span }
    : undefined;
}
