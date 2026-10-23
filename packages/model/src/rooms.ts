import {
  add,
  cyclicPairs,
  distance,
  intersectLines,
  MITER_LIMIT,
  normalize,
  perpendicular,
  polygonArea,
  scale,
  signedArea,
  subtract,
} from './geometry';
import { findWallBetween, roomPolygon } from './layout';
import type { Layout, Point, Room } from './schema';

// Чистый контур комнаты проходит по внутренним граням стен.
// Поэтому контур в модели проходит через все узлы на своих стенах (ADR 0001). Ребро,
// для которого нет стены между его узлами, считается открытой границей
// (кухня-гостиная) и внутрь не сдвигается.

/** Совпадение точек с точностью до долей микрона — защита от шума float. */
const SAME_POINT_TOLERANCE = 1e-6;

/** Ребро контура, сдвинутое внутрь комнаты на `inset`. `to` — исходный конечный узел. */
interface InsetEdge {
  start: Point;
  end: Point;
  direction: Point;
  inset: number;
  to: Point;
}

/**
 * Внутренний контур комнаты против часовой стрелки, мм.
 * Если участок комнаты уже толщины стен, контур выворачивается — это ловит validateLayout.
 */
export function roomInnerPolygon(layout: Layout, room: Room): Point[] {
  const outline = roomPolygon(layout, room);
  const counterClockwise = signedArea(outline) < 0 ? outline.toReversed() : outline;

  // При обходе против часовой стрелки комната лежит слева от каждого ребра.
  const edges = cyclicPairs(counterClockwise).map(([from, to]): InsetEdge => {
    const wall = findWallBetween(layout, from.id, to.id);
    const inset = wall ? wall.thickness / 2 : 0;
    const direction = normalize(subtract(to, from));
    const shift = scale(perpendicular(direction), inset);
    return { start: add(from, shift), end: add(to, shift), direction, inset, to };
  });

  return cyclicPairs(edges).flatMap(([previous, next]) => {
    const corner = intersectLines(
      { point: previous.end, direction: previous.direction },
      { point: next.start, direction: next.direction },
    );
    // Почти на одной прямой стены разной толщины сходятся очень далеко — тогда ступенька.
    const miterLimit = MITER_LIMIT * Math.max(previous.inset, next.inset);
    if (corner && distance(corner, previous.to) <= miterLimit) {
      return [corner];
    }
    return distance(previous.end, next.start) < SAME_POINT_TOLERANCE
      ? [previous.end]
      : [previous.end, next.start];
  });
}

/** Чистая площадь комнаты по внутренним граням стен, мм². */
export function roomNetArea(layout: Layout, room: Room): number {
  return polygonArea(roomInnerPolygon(layout, room));
}
