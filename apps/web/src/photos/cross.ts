import {
  add,
  cross,
  cyclicPairs,
  dot,
  intersectLines,
  isPointInPolygon,
  normalize,
  perpendicular,
  roomInnerPolygon,
  scale,
  subtract,
  type Layout,
  type Point,
} from '@pps/model';

// Крестик из скотча на полу (чек-лист съёмки, раздел 4): опорная точка фото пола там,
// где углов комнаты в кадре не хватает. На крестике — расстояния до двух стен, мм.

/** Чистая грань стены у пола: ребро внутреннего контура комнаты, комната слева. */
export interface FloorEdge {
  from: Point;
  to: Point;
}

/** Стены, к которым меряют от крестика: почти параллельные дали бы размытую точку. */
const MIN_CROSS_ANGLE = (20 * Math.PI) / 180;

/**
 * Ребро контура короче этого — не стена, до которой меряют рулеткой, а ступенька там,
 * где на одной прямой сходятся стены разной толщины, мм.
 */
const MIN_WALL_LENGTH = 200;

/** Комната под крестиком: её внутренний контур и стены, до которых от него меряют. */
export interface CrossRoom {
  outline: Point[];
  /** undefined — напротив крестика нет двух стен под углом друг к другу. */
  walls: [FloorEdge, FloorEdge] | undefined;
}

/**
 * Комната этажа `levelId` под точкой `at` и две ближайшие стены напротив неё: ближайшая
 * и ближайшая из тех, что идут к ней под углом. Стена напротив — та, на которую падает
 * перпендикуляр из точки: в Г-образной комнате продолжение дальнего ребра не годится,
 * рулетка до него не достанет. undefined — точка не в комнате.
 */
export function crossRoom(layout: Layout, levelId: string, at: Point): CrossRoom | undefined {
  for (const room of Object.values(layout.rooms)) {
    if (layout.vertices[room.boundary[0] ?? '']?.levelId !== levelId) {
      continue;
    }
    const outline = roomInnerPolygon(layout, room);
    if (!isPointInPolygon(at, outline)) {
      continue;
    }
    const facing = cyclicPairs(outline)
      .map(([from, to]) => ({ from, to }))
      .filter((edge) => isFacing(at, edge))
      .toSorted((a, b) => distanceToWall(at, a) - distanceToWall(at, b));
    const [nearest] = facing;
    const second = facing.find((edge) => nearest && angleBetween(nearest, edge) >= MIN_CROSS_ANGLE);
    return { outline, walls: nearest && second ? [nearest, second] : undefined };
  }
  return undefined;
}

/** Расстояние от точки до прямой стены, мм: так его меряет рулетка от крестика. */
export function distanceToWall(at: Point, edge: FloorEdge): number {
  return Math.abs(cross(direction(edge), subtract(at, edge.from)));
}

/**
 * Точка крестика в плане: `toA` мм от стены `a` и `toB` мм от стены `b`, внутрь комнаты.
 * undefined — стены параллельны.
 */
export function crossPoint(
  a: FloorEdge,
  toA: number,
  b: FloorEdge,
  toB: number,
): Point | undefined {
  return intersectLines(insetLine(a, toA), insetLine(b, toB));
}

/** Прямая стены, сдвинутая внутрь комнаты: при обходе против часовой стрелки — влево. */
function insetLine(edge: FloorEdge, inset: number) {
  const along = direction(edge);
  return { point: add(edge.from, scale(perpendicular(along), inset)), direction: along };
}

function direction({ from, to }: FloorEdge): Point {
  return normalize(subtract(to, from));
}

/** Угол между прямыми стен, от 0 до π/2. */
function angleBetween(a: FloorEdge, b: FloorEdge): number {
  return Math.acos(Math.min(1, Math.abs(dot(direction(a), direction(b)))));
}

/** Стена напротив точки: достаточно длинная, и перпендикуляр из точки падает на неё. */
function isFacing(point: Point, { from, to }: FloorEdge): boolean {
  const along = subtract(to, from);
  const length = Math.hypot(along.x, along.y);
  if (length < MIN_WALL_LENGTH) {
    return false;
  }
  const t = dot(subtract(point, from), along) / (length * length);
  return t >= 0 && t <= 1;
}
