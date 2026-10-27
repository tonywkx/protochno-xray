import {
  add,
  cyclicPairs,
  distance,
  intersectLines,
  isPointInPolygon,
  isSelfIntersecting,
  MITER_LIMIT,
  normalize,
  perpendicular,
  polygonArea,
  scale,
  segmentsIntersect,
  signedArea,
  subtract,
} from './geometry';
import { findEntity, findWallBetween, getEntity, roomLevel, roomPolygon } from './layout';
import type { Layout, Point, Room, Vertex } from './schema';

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

/** Комната этажа под точкой плана по осевому контуру. Из вложенных друг в друга — наименьшая. */
export function roomAt(layout: Layout, levelId: string, point: Point): Room | undefined {
  const candidates = Object.values(layout.rooms)
    .filter((room) => roomLevel(layout, room).id === levelId)
    .map((room) => ({ room, polygon: roomPolygon(layout, room) }));
  return smallestAround(candidates, point)?.room;
}

/**
 * Наименьший замкнутый контур стен этажа вокруг точки: id узлов против часовой стрелки.
 * Стены — рёбра плоского графа на узлах, контур — грань этого графа, поэтому узлы
 * Т-примыканий попадают в контур. Стена с висящим концом, например огрызок перегородки,
 * контур не замыкает и не учитывается. Отдельно стоящий контур внутри, без стен к внешнему,
 * в комнату не вырезается.
 * undefined — стены вокруг точки не замыкаются или контур не годится в комнату:
 * проходит через узел дважды, пересекает сам себя или его пересекает стена без общего узла.
 */
export function findEnclosure(layout: Layout, levelId: string, point: Point): string[] | undefined {
  const walls = levelWalls(layout, levelId);
  const graph = wallGraph(walls);
  pruneDangling(graph);
  const faces = graphFaces(layout, graph)
    .map((ids) => ({ ids, polygon: ids.map((id) => getEntity(layout.vertices, id)) }))
    // Внешняя граница связной группы стен обходится по часовой стрелке: это не комната.
    .filter(({ polygon }) => signedArea(polygon) > 0);

  const face = smallestAround(faces, point);
  if (
    !face ||
    new Set(face.ids).size < face.ids.length ||
    isSelfIntersecting(face.polygon) ||
    isCrossedByWall(face.polygon, walls)
  ) {
    return undefined;
  }
  return face.ids;
}

/** Концы стен этажа. Стены с битой ссылкой и замкнутые на один узел пропускаются. */
function levelWalls(layout: Layout, levelId: string): [Vertex, Vertex][] {
  return Object.values(layout.walls).flatMap(({ start, end }): [Vertex, Vertex][] => {
    const from = findEntity(layout.vertices, start);
    const to = findEntity(layout.vertices, end);
    return from?.levelId === levelId && to?.levelId === levelId && start !== end
      ? [[from, to]]
      : [];
  });
}

/** Соседи каждого узла по стенам. */
type WallGraph = Map<string, Set<string>>;

function wallGraph(walls: readonly [Vertex, Vertex][]): WallGraph {
  const graph: WallGraph = new Map();
  const link = (from: string, to: string) => {
    const neighbors = graph.get(from) ?? new Set();
    graph.set(from, neighbors.add(to));
  };
  for (const [from, to] of walls) {
    link(from.id, to.id);
    link(to.id, from.id);
  }
  return graph;
}

/**
 * Пересекает ли ребро контура стена без общего узла с этим ребром. Грани графа считают,
 * что стены встречаются только в узлах, а стены, пересечённые крестом без узла, это нарушают.
 */
function isCrossedByWall(polygon: readonly Vertex[], walls: readonly [Vertex, Vertex][]): boolean {
  return cyclicPairs(polygon).some(([a, b]) =>
    walls.some(([c, d]) => {
      const sharesVertex = [c.id, d.id].some((id) => id === a.id || id === b.id);
      return !sharesVertex && segmentsIntersect(a, b, c, d);
    }),
  );
}

/** Убирает висящие стены: узлы меньше чем с двумя соседями, пока такие есть. */
function pruneDangling(graph: WallGraph): void {
  const queue = [...graph].filter(([, neighbors]) => neighbors.size < 2).map(([id]) => id);
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    const neighbors = graph.get(id);
    graph.delete(id);
    for (const other of neighbors ?? []) {
      const rest = graph.get(other);
      rest?.delete(id);
      if (rest && rest.size < 2) {
        queue.push(other);
      }
    }
  }
}

/**
 * Грани графа как обходы узлов, грань слева от направления обхода. Из узла `v`, куда пришли
 * из `u`, обход уходит к соседу, ближайшему к `u` по часовой стрелке, — так грань наименьшая.
 */
function graphFaces(layout: Layout, graph: WallGraph): string[][] {
  // Соседи каждого узла против часовой стрелки по углу направления на них.
  const rings = new Map<string, string[]>();
  for (const [id, neighbors] of graph) {
    const origin = getEntity(layout.vertices, id);
    const angle = (neighborId: string) => {
      const { x, y } = subtract(getEntity(layout.vertices, neighborId), origin);
      return Math.atan2(y, x);
    };
    rings.set(
      id,
      [...neighbors].toSorted((a, b) => angle(a) - angle(b)),
    );
  }

  // Каждое направленное ребро входит ровно в одну грань.
  const visited = new Map<string, Set<string>>();
  /** Отмечает ребро `from` → `to`; false, если оно уже пройдено. */
  const visit = (from: string, to: string): boolean => {
    const targets = visited.get(from) ?? new Set();
    visited.set(from, targets);
    if (targets.has(to)) {
      return false;
    }
    targets.add(to);
    return true;
  };

  const faces: string[][] = [];
  for (const [start, ring] of rings) {
    for (const next of ring) {
      const face: string[] = [];
      let [from, to] = [start, next];
      while (visit(from, to)) {
        face.push(from);
        const around = rings.get(to) ?? [];
        // Граф симметричен, поэтому `from` есть среди соседей `to`; at(−1) — последний.
        const turn = around.at(around.indexOf(from) - 1) ?? from;
        [from, to] = [to, turn];
      }
      if (face.length > 0) {
        faces.push(face);
      }
    }
  }
  return faces;
}

/** Из контуров вокруг точки — наименьший по площади. */
function smallestAround<T extends { polygon: readonly Point[] }>(
  candidates: readonly T[],
  point: Point,
): T | undefined {
  return candidates
    .filter(({ polygon }) => isPointInPolygon(point, polygon))
    .reduce<T | undefined>(
      (best, candidate) =>
        best && polygonArea(best.polygon) <= polygonArea(candidate.polygon) ? best : candidate,
      undefined,
    );
}
