import {
  add,
  cyclicPairs,
  distance,
  dot,
  intersectLines,
  MITER_LIMIT,
  normalize,
  perpendicular,
  scale,
  subtract,
  type Line,
} from './geometry';
import { wallEndpoints } from './layout';
import type { Layout, Point, Wall } from './schema';

// Контуры стен на плане со стыками в узлах.
//
// В каждом узле стены сортируются по углу. У двух соседних по кругу стен
// левая грань одной и правая грань другой (если смотреть из узла вдоль стены)
// сходятся в общий угол. Узел входит в контур каждой стены стыка: так стены
// в Т-примыкании и на перекрёстке покрывают узел без щели посередине.

/** Сторона по взгляду из узла вдоль стены. */
type Side = 'left' | 'right';

/** Ось стены: начало, единичное направление к концу и нормаль к левой стороне. */
export interface WallFrame {
  origin: Point;
  direction: Point;
  leftNormal: Point;
  length: number;
}

/** Контур стены на плане, мм. Стороны — относительно направления стены. */
export interface WallFootprint {
  startLeft: Point;
  startRight: Point;
  endLeft: Point;
  endRight: Point;
  /** Против часовой стрелки; в стыках проходит через узел. */
  polygon: Point[];
}

/**
 * Конец стены, как его видно из узла. Углы `left` и `right` — по взгляду из узла
 * вдоль стены: сначала это торец, стык с соседними стенами их подрезает.
 */
interface WallEnd {
  vertex: Point;
  outward: Point;
  halfThickness: number;
  wallLength: number;
  left: Point;
  right: Point;
  joined: boolean;
}

export function wallFrame(layout: Layout, wall: Wall): WallFrame {
  const [start, end] = wallEndpoints(layout, wall);
  const direction = normalize(subtract(end, start));
  return {
    origin: { x: start.x, y: start.y },
    direction,
    leftNormal: perpendicular(direction),
    length: distance(start, end),
  };
}

/** Контуры стен раскладки по id стены. Стены нулевой длины пропускаются. */
export function wallFootprints(layout: Layout): Map<string, WallFootprint> {
  const endsByVertex = new Map<string, WallEnd[]>();
  const wallsWithEnds: { wall: Wall; start: WallEnd; end: WallEnd }[] = [];

  for (const wall of Object.values(layout.walls)) {
    const [startVertex, endVertex] = wallEndpoints(layout, wall);
    const length = distance(startVertex, endVertex);
    if (length === 0) {
      continue;
    }
    const direction = normalize(subtract(endVertex, startVertex));
    const start = createEnd(startVertex, direction, wall, length);
    const end = createEnd(endVertex, scale(direction, -1), wall, length);

    wallsWithEnds.push({ wall, start, end });
    appendTo(endsByVertex, wall.start, start);
    appendTo(endsByVertex, wall.end, end);
  }

  for (const ends of endsByVertex.values()) {
    joinEnds(ends);
  }

  return new Map(wallsWithEnds.map(({ wall, start, end }) => [wall.id, toFootprint(start, end)]));
}

function createEnd(vertex: Point, outward: Point, wall: Wall, wallLength: number): WallEnd {
  const halfThickness = wall.thickness / 2;
  return {
    vertex: { x: vertex.x, y: vertex.y },
    outward,
    halfThickness,
    wallLength,
    left: sidePoint(vertex, outward, halfThickness, 'left'),
    right: sidePoint(vertex, outward, halfThickness, 'right'),
    joined: false,
  };
}

/** Подрезает концы стен, сходящихся в одном узле. */
function joinEnds(ends: readonly WallEnd[]): void {
  if (ends.length < 2) {
    return;
  }

  const counterClockwise = ends.toSorted((a, b) => angleOf(a.outward) - angleOf(b.outward));
  // Между стеной и её соседкой против часовой стрелки сходятся левая грань первой и правая второй.
  for (const [current, next] of cyclicPairs(counterClockwise)) {
    const corner = intersectLines(sideLine(current, 'left'), sideLine(next, 'right'));
    // Без общего угла (стены на одной прямой, слишком острый угол, слишком короткая стена)
    // остаются торцы.
    if (corner && fitsBoth(corner, current, next)) {
      current.left = corner;
      next.right = corner;
    }
  }

  for (const end of ends) {
    end.joined = true;
  }
}

/** Не уходит ли угол дальше предела от узла и не выходит ли за дальний конец любой из стен. */
function fitsBoth(corner: Point, a: WallEnd, b: WallEnd): boolean {
  const miterLimit = MITER_LIMIT * Math.max(a.halfThickness, b.halfThickness);
  const along = (end: WallEnd) => dot(subtract(corner, end.vertex), end.outward);
  return (
    distance(corner, a.vertex) <= miterLimit && along(a) <= a.wallLength && along(b) <= b.wallLength
  );
}

/** Прямая грани стены по взгляду из узла. */
function sideLine(end: WallEnd, side: Side): Line {
  return {
    point: sidePoint(end.vertex, end.outward, end.halfThickness, side),
    direction: end.outward,
  };
}

/** Точка грани напротив узла. */
function sidePoint(vertex: Point, outward: Point, halfThickness: number, side: Side): Point {
  const toSide = side === 'left' ? halfThickness : -halfThickness;
  return add(vertex, scale(perpendicular(outward), toSide));
}

function toFootprint(start: WallEnd, end: WallEnd): WallFootprint {
  // У начала взгляд из узла совпадает с направлением стены, у конца — противоположен ему.
  const startLeft = start.left;
  const startRight = start.right;
  const endLeft = end.right;
  const endRight = end.left;

  const polygon = [
    startRight,
    endRight,
    ...(end.joined ? [end.vertex] : []),
    endLeft,
    startLeft,
    ...(start.joined ? [start.vertex] : []),
  ];
  return { startLeft, startRight, endLeft, endRight, polygon };
}

function angleOf(vector: Point): number {
  return Math.atan2(vector.y, vector.x);
}

function appendTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const values = map.get(key);
  if (values) {
    values.push(value);
  } else {
    map.set(key, [value]);
  }
}
