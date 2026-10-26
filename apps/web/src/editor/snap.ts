import {
  add,
  distance,
  dot,
  roundPoint,
  scale,
  subtract,
  wallFrame,
  wallLevel,
  type Layout,
  type Point,
  type VertexRef,
} from '@pps/model';

// Привязка точки при обводке: к узлу, к оси стены, к горизонтали и вертикали
// от предыдущей точки. Все расстояния — мм плана.

/** Куда попала точка: в существующий узел, на ось стены или в пустое место. */
export type Snap =
  | { kind: 'vertex'; vertexId: string; point: Point }
  | { kind: 'wall'; wallId: string; offset: number; point: Point }
  | { kind: 'free'; point: Point };

export interface SnapOptions {
  levelId: string;
  /** Радиус привязки к узлам и стенам. */
  radius: number;
  /** Предыдущая точка: от неё отрезок выпрямляется по осям плана. */
  from?: Point;
}

/** Отклонение от оси плана, которое ещё выпрямляется: тангенс 6°. */
const AXIS_TOLERANCE = Math.tan((6 * Math.PI) / 180);

export function snapPoint(layout: Layout, raw: Point, options: SnapOptions): Snap {
  const { levelId, radius, from } = options;
  const point = from ? straighten(from, raw) : raw;
  // Выпрямленная точка может прийти на узел, до которого от курсора дальше радиуса.
  const vertex =
    nearestVertex(layout, levelId, raw, radius) ?? nearestVertex(layout, levelId, point, radius);
  if (vertex) {
    return vertex;
  }
  const wall = nearestWall(layout, levelId, point, radius);
  if (wall) {
    // Край стены — это узел: делить стену в нём нельзя.
    const offset = Math.round(wall.offset);
    if (offset > 0 && offset < wall.length) {
      return { kind: 'wall', wallId: wall.wallId, offset, point: wall.pointAt(offset) };
    }
  }
  return { kind: 'free', point: roundPoint(point) };
}

/** Конец стены для `addWall` по привязке. */
export function snapRef(snap: Snap): VertexRef {
  switch (snap.kind) {
    case 'vertex':
      return snap.vertexId;
    case 'wall':
      return { wallId: snap.wallId, offset: snap.offset };
    case 'free':
      return snap.point;
  }
}

/** Точка, сдвинутая на горизонталь или вертикаль через `from`, если отрезок почти по оси. */
export function straighten(from: Point, raw: Point): Point {
  const dx = Math.abs(raw.x - from.x);
  const dy = Math.abs(raw.y - from.y);
  if (dy <= dx * AXIS_TOLERANCE) {
    return { x: raw.x, y: from.y };
  }
  if (dx <= dy * AXIS_TOLERANCE) {
    return { x: from.x, y: raw.y };
  }
  return raw;
}

/** Узел этажа ближе `radius` к точке. */
export function nearestVertex(
  layout: Layout,
  levelId: string,
  point: Point,
  radius: number,
): Extract<Snap, { kind: 'vertex' }> | undefined {
  let best: { id: string; point: Point; distance: number } | undefined;
  for (const vertex of Object.values(layout.vertices)) {
    const gap = distance(vertex, point);
    if (vertex.levelId === levelId && gap <= radius && (!best || gap < best.distance)) {
      best = { id: vertex.id, point: { x: vertex.x, y: vertex.y }, distance: gap };
    }
  }
  return best && { kind: 'vertex', vertexId: best.id, point: best.point };
}

export interface WallHit {
  wallId: string;
  /** Проекция точки на ось стены от начального узла, в пределах стены. Не округляется. */
  offset: number;
  length: number;
  /** Точка на оси в `offset` мм от начала, округлённая до мм. */
  pointAt: (offset: number) => Point;
}

/** Стена этажа, ось которой ближе `radius` к точке. */
export function nearestWall(
  layout: Layout,
  levelId: string,
  point: Point,
  radius: number,
): WallHit | undefined {
  let best: (WallHit & { distance: number }) | undefined;
  for (const wall of Object.values(layout.walls)) {
    const frame = wallFrame(layout, wall);
    if (wallLevel(layout, wall).id !== levelId || frame.length === 0) {
      continue;
    }
    const offset = Math.min(
      Math.max(dot(subtract(point, frame.origin), frame.direction), 0),
      frame.length,
    );
    const pointAt = (at: number) => roundPoint(add(frame.origin, scale(frame.direction, at)));
    const gap = distance(add(frame.origin, scale(frame.direction, offset)), point);
    if (gap <= radius && (!best || gap < best.distance)) {
      best = { wallId: wall.id, offset, length: frame.length, pointAt, distance: gap };
    }
  }
  return (
    best && { wallId: best.wallId, offset: best.offset, length: best.length, pointAt: best.pointAt }
  );
}
