import { sideRange } from './faces';
import {
  cyclicPairs,
  distance,
  isInsideSegment,
  isSelfIntersecting,
  polygonArea,
  roundMillimeters,
  signedArea,
} from './geometry';
import {
  findEntity,
  repeatsPrevious,
  roomPolygon,
  wallEndpoints,
  wallHeight,
  wallLength,
} from './layout';
import { roomInnerPolygon } from './rooms';
import type { Layout, Opening, Project, Room, Vertex, Wall, WallSide } from './schema';
import { wallFootprints, wallFrame, type WallFootprint } from './walls';

// Инварианты, которые не выразить схемой: ссылки между сущностями и геометрия.
// Проблемы возвращаются списком — редактор показывает их как предупреждения.

export type IssueCode =
  | 'id-mismatch'
  | 'missing-reference'
  | 'level-mismatch'
  | 'coincident-vertices'
  | 'degenerate-wall'
  | 'duplicate-wall'
  | 'opening-out-of-wall'
  | 'openings-overlap'
  | 'degenerate-room'
  | 'room-skips-vertex'
  | 'out-of-wall'
  | 'degenerate-route';

export interface Issue {
  code: IssueCode;
  /** Сущность, у которой найдена проблема. */
  entityId: string;
  /** Вариант, в раскладке которого найдена проблема. */
  variantId?: string;
  message: string;
}

type Report = (code: IssueCode, entityId: string, message: string) => void;

export function validateProject(project: Project): Issue[] {
  const issues: Issue[] = [];

  if (!findEntity(project.variants, project.baseVariantId)) {
    issues.push({
      code: 'missing-reference',
      entityId: project.id,
      message: `Базовый вариант ${project.baseVariantId} не найден`,
    });
  }

  for (const [key, variant] of Object.entries(project.variants)) {
    if (key !== variant.id) {
      issues.push({ code: 'id-mismatch', entityId: variant.id, message: idMismatch(key) });
    }
    for (const issue of validateLayout(variant.layout)) {
      issues.push({ ...issue, variantId: variant.id });
    }
  }

  return issues;
}

export function validateLayout(layout: Layout): Issue[] {
  const issues: Issue[] = [];
  const report: Report = (code, entityId, message) => {
    issues.push({ code, entityId, message });
  };

  checkKeys(layout, report);
  checkVertices(layout, report);
  checkWalls(layout, report);
  checkOpenings(layout, report);
  checkRooms(layout, report);
  checkItems(layout, report);
  checkUnderlays(layout, report);
  checkEngineering(layout, report);
  checkPhotos(layout, report);

  return issues;
}

function checkKeys(layout: Layout, report: Report): void {
  const collections: readonly Readonly<Record<string, { id: string }>>[] = [
    layout.levels,
    layout.vertices,
    layout.walls,
    layout.openings,
    layout.rooms,
    layout.items,
    layout.underlays,
    layout.routes,
    layout.outlets,
    layout.collectors,
    layout.photos,
  ];
  for (const entities of collections) {
    for (const [key, entity] of Object.entries(entities)) {
      if (key !== entity.id) {
        report('id-mismatch', entity.id, idMismatch(key));
      }
    }
  }
}

function checkVertices(layout: Layout, report: Report): void {
  const vertexByPosition = new Map<string, string>();

  for (const vertex of Object.values(layout.vertices)) {
    checkLevelRef(layout, vertex.id, vertex.levelId, report);

    // Общий угол — один узел, иначе перенос угла разорвёт примыкающие стены.
    const positionKey = `${vertex.levelId}|${String(vertex.x)}|${String(vertex.y)}`;
    const twinId = vertexByPosition.get(positionKey);
    if (twinId === undefined) {
      vertexByPosition.set(positionKey, vertex.id);
    } else {
      report('coincident-vertices', vertex.id, `Совпадает с узлом ${twinId}`);
    }
  }
}

function checkWalls(layout: Layout, report: Report): void {
  const wallByVertexPair = new Map<string, string>();

  for (const wall of Object.values(layout.walls)) {
    if (!checkVertexRefs(layout, wall.id, [wall.start, wall.end], report)) {
      continue;
    }

    const [start, end] = wallEndpoints(layout, wall);
    if (start.levelId !== end.levelId) {
      report('level-mismatch', wall.id, 'Узлы стены на разных этажах');
    }
    if (distance(start, end) === 0) {
      report('degenerate-wall', wall.id, 'Стена нулевой длины');
    }

    const pairKey = vertexPairKey(wall.start, wall.end);
    const twinId = wallByVertexPair.get(pairKey);
    if (twinId === undefined) {
      wallByVertexPair.set(pairKey, wall.id);
    } else {
      report('duplicate-wall', wall.id, `Повторяет стену ${twinId}`);
    }
  }
}

function checkOpenings(layout: Layout, report: Report): void {
  const openingsByWall = new Map<string, Opening[]>();

  for (const opening of Object.values(layout.openings)) {
    const wall = findEntity(layout.walls, opening.wallId);
    if (!wall) {
      report('missing-reference', opening.id, `Стена ${opening.wallId} не найдена`);
      continue;
    }
    // О битых ссылках самой стены уже сообщила checkWalls.
    if (!isMeasurable(layout, wall)) {
      continue;
    }

    if (openingEnd(opening) > wallLength(layout, wall)) {
      report('opening-out-of-wall', opening.id, 'Проём выходит за край стены');
    }
    if (opening.sill + opening.height > wallHeight(layout, wall)) {
      report('opening-out-of-wall', opening.id, 'Проём выше стены');
    }

    const wallOpenings = openingsByWall.get(wall.id) ?? [];
    wallOpenings.push(opening);
    openingsByWall.set(wall.id, wallOpenings);
  }

  for (const wallOpenings of openingsByWall.values()) {
    checkOverlaps(wallOpenings, report);
  }
}

/**
 * Проёмы одной стены не должны пересекаться на её грани.
 * Проёмов на стене единицы, поэтому сравниваем каждую пару.
 */
function checkOverlaps(openings: readonly Opening[], report: Report): void {
  const sorted = openings.toSorted((a, b) => a.offset - b.offset);
  sorted.forEach((opening, index) => {
    const overlapped = sorted.slice(0, index).find((other) => openingsIntersect(other, opening));
    if (overlapped) {
      report('openings-overlap', opening.id, `Накладывается на проём ${overlapped.id}`);
    }
  });
}

/** Пересекаются ли проёмы и вдоль стены, и по высоте: окно над проходом допустимо. */
function openingsIntersect(a: Opening, b: Opening): boolean {
  return (
    rangesIntersect(a.offset, openingEnd(a), b.offset, openingEnd(b)) &&
    rangesIntersect(a.sill, a.sill + a.height, b.sill, b.sill + b.height)
  );
}

/** Пересекаются ли полуинтервалы [startA, endA) и [startB, endB): касание не в счёт. */
function rangesIntersect(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

function checkRooms(layout: Layout, report: Report): void {
  for (const room of Object.values(layout.rooms)) {
    checkRoom(layout, room, report);
  }
}

/** Проверки идут от ссылок к геометрии: после первой серьёзной проблемы дальше считать нечего. */
function checkRoom(layout: Layout, room: Room, report: Report): void {
  if (!checkVertexRefs(layout, room.id, room.boundary, report)) {
    return;
  }
  if (new Set(room.boundary).size < room.boundary.length) {
    report('degenerate-room', room.id, 'Узел контура повторяется');
    return;
  }

  const polygon = roomPolygon(layout, room);
  if (new Set(polygon.map((vertex) => vertex.levelId)).size > 1) {
    report('level-mismatch', room.id, 'Узлы контура на разных этажах');
    return;
  }
  if (isSelfIntersecting(polygon)) {
    report('degenerate-room', room.id, 'Контур пересекает сам себя');
    return;
  }
  if (polygonArea(polygon) === 0) {
    report('degenerate-room', room.id, 'Контур нулевой площади');
    return;
  }

  for (const vertex of skippedVertices(layout, polygon)) {
    report('room-skips-vertex', room.id, `Контур пропускает узел ${vertex.id} на своём ребре`);
  }

  // Участок уже толщины стен выворачивает внутренний контур, и чистая площадь теряет смысл.
  const inner = roomInnerPolygon(layout, room);
  if (signedArea(inner) <= 0 || isSelfIntersecting(inner)) {
    report('degenerate-room', room.id, 'Местами комната уже толщины стен');
  }
}

/** Узлы этажа внутри рёбер контура. Контур обязан проходить через них, иначе потеряет стену. */
function skippedVertices(layout: Layout, polygon: readonly Vertex[]): Vertex[] {
  const levelId = polygon[0]?.levelId;
  const levelVertices = Object.values(layout.vertices).filter(
    (vertex) => vertex.levelId === levelId,
  );
  return cyclicPairs(polygon).flatMap(([from, to]) =>
    levelVertices.filter((vertex) => isInsideSegment(vertex, from, to)),
  );
}

function checkItems(layout: Layout, report: Report): void {
  for (const item of Object.values(layout.items)) {
    checkLevelRef(layout, item.id, item.levelId, report);
  }
}

function checkUnderlays(layout: Layout, report: Report): void {
  for (const underlay of Object.values(layout.underlays)) {
    checkLevelRef(layout, underlay.id, underlay.levelId, report);
  }
}

/**
 * Привязка фото ссылается на существующую стену или этаж. Точки за краем стены законны:
 * фото грани привязано к одной стене, а снимает соседние на той же прямой (ADR 0006).
 */
function checkPhotos(layout: Layout, report: Report): void {
  for (const { id, anchor } of Object.values(layout.photos)) {
    if (anchor?.surface === 'wall' && !findEntity(layout.walls, anchor.wallId)) {
      report('missing-reference', id, `Стена ${anchor.wallId} не найдена`);
    } else if (anchor?.surface === 'floor') {
      checkLevelRef(layout, id, anchor.levelId, report);
    }
  }
}

/** Участок стороны стены: края вдоль оси и по высоте, мм. */
interface WallPatch {
  wallId: string;
  side: WallSide;
  along: readonly number[];
  heights: readonly number[];
}

function checkEngineering(layout: Layout, report: Report): void {
  // Контуры только по стенам с целыми ссылками: о битых уже сообщила checkWalls.
  const measurable = Object.values(layout.walls).filter((wall) => isMeasurable(layout, wall));
  const footprints = wallFootprints({
    ...layout,
    walls: Object.fromEntries(measurable.map((wall) => [wall.id, wall])),
  });
  const checkWallPatch = (entityId: string, patch: WallPatch, message: string): void => {
    const wall = findEntity(layout.walls, patch.wallId);
    if (!wall) {
      report('missing-reference', entityId, `Стена ${patch.wallId} не найдена`);
      return;
    }
    const footprint = footprints.get(wall.id);
    if (footprint && !fitsWall(layout, wall, footprint, patch)) {
      report('out-of-wall', entityId, message);
    }
  };

  for (const route of Object.values(layout.routes)) {
    if (route.surface === 'wall') {
      checkWallPatch(
        route.id,
        {
          ...route,
          along: route.points.map(({ u }) => u),
          heights: route.points.map(({ v }) => v),
        },
        'Трасса выходит за грань стены',
      );
    } else {
      checkLevelRef(layout, route.id, route.levelId, report);
    }
    if (route.points.some((_, index) => repeatsPrevious(route, index))) {
      report('degenerate-route', route.id, 'У трассы отрезок нулевой длины');
    }
  }

  for (const outlet of Object.values(layout.outlets)) {
    if (outlet.surface === 'wall') {
      const { u, v } = outlet.position;
      checkWallPatch(outlet.id, { ...outlet, along: [u], heights: [v] }, 'Вывод за гранью стены');
    } else {
      checkLevelRef(layout, outlet.id, outlet.levelId, report);
    }
  }

  for (const collector of Object.values(layout.collectors)) {
    const { offset, width, elevation, height } = collector;
    checkWallPatch(
      collector.id,
      { ...collector, along: [offset, offset + width], heights: [elevation, elevation + height] },
      'Коллектор выходит за грань стены',
    );
  }
}

/**
 * Лежит ли участок на стороне стены: вдоль оси — между углами её контура, по высоте — не выше
 * стены. Ниже чистого пола — стяжка, туда трубы уходят законно.
 */
function fitsWall(layout: Layout, wall: Wall, footprint: WallFootprint, patch: WallPatch): boolean {
  const { from, to } = sideRange(footprint, wallFrame(layout, wall), patch.side);
  return (
    Math.min(...patch.along) >= roundMillimeters(from) &&
    Math.max(...patch.along) <= roundMillimeters(to) &&
    Math.max(...patch.heights) <= wallHeight(layout, wall)
  );
}

function checkLevelRef(layout: Layout, entityId: string, levelId: string, report: Report): void {
  if (!findEntity(layout.levels, levelId)) {
    report('missing-reference', entityId, `Этаж ${levelId} не найден`);
  }
}

/** Сообщает о ненайденных узлах. Возвращает true, если нашлись все. */
function checkVertexRefs(
  layout: Layout,
  entityId: string,
  vertexIds: readonly string[],
  report: Report,
): boolean {
  let allFound = true;
  for (const vertexId of vertexIds) {
    if (!findEntity(layout.vertices, vertexId)) {
      report('missing-reference', entityId, `Узел ${vertexId} не найден`);
      allFound = false;
    }
  }
  return allFound;
}

/** Хватает ли ссылок, чтобы посчитать длину и высоту стены. */
function isMeasurable(layout: Layout, wall: Wall): boolean {
  const start = findEntity(layout.vertices, wall.start);
  return (
    start !== undefined &&
    findEntity(layout.vertices, wall.end) !== undefined &&
    findEntity(layout.levels, start.levelId) !== undefined
  );
}

/** Ключ пары узлов без учёта направления стены. */
function vertexPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function openingEnd(opening: Opening): number {
  return opening.offset + opening.width;
}

function idMismatch(key: string): string {
  return `Ключ словаря ${key} не совпадает с id`;
}
