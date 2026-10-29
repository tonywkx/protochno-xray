import {
  add,
  dot,
  faceToSide,
  findEntity,
  getEntity,
  fitPhoto,
  roomAt,
  roomInnerPolygon,
  roomLevel,
  scale,
  sideOf,
  subtract,
  wallFace,
  wallFrame,
  wallHeight,
  wallLevel,
  wallToFace,
  type Collector,
  type Layout,
  type Outlet,
  type Photo,
  type PhotoAnchor,
  type Point,
  type Route,
  type UVPoint,
  type WallFace,
  type WallSide,
} from '@pps/model';
import { roomTitle } from '../editor/rooms';
import { boundsOf, expand, MARGIN, type Bounds } from '../photos/frame';
import { centroid, pickSurface, surfaceTitle } from '../photos/surface';
import { collectorRect, type FaceRect } from './collector';

// Поверхность разметки трасс (шаг 12): грань стены в замерах (s, v) от левого угла и чистого
// пола или пол комнаты в координатах плана. Трассы и выводы всех стен грани — на одной развёртке.

export type MarkupSurface =
  | { surface: 'wall'; wallId: string; side: WallSide }
  | { surface: 'floor'; levelId: string; roomId: string };

export interface ViewRoute {
  route: Route;
  /** Точки в координатах развёртки. */
  points: Point[];
}

export interface ViewOutlet {
  outlet: Outlet;
  at: Point;
}

export interface ViewCollector {
  collector: Collector;
  rect: FaceRect;
}

export interface MarkupView {
  title: string;
  /** Контур грани или комнаты. */
  outline: Point[];
  /** Что показать, мм. */
  bounds: Bounds;
  /** Только у стены: грань и высота стены, по которой её рисуем. */
  wall?: { face: WallFace; height: number };
  routes: ViewRoute[];
  outlets: ViewOutlet[];
  /** Коллекторы бывают только на стенах. */
  collectors: ViewCollector[];
  /** Фото этой поверхности, которые уже выпрямляются. */
  photos: Photo[];
}

/** Поверхность под кликом на плане: грань у стены, иначе пол комнаты. */
export function pickMarkup(
  layout: Layout,
  levelId: string,
  point: Point,
): MarkupSurface | undefined {
  const picked = pickSurface(layout, levelId, point);
  if (picked?.surface === 'floor') {
    const room = roomAt(layout, levelId, point);
    return room && { surface: 'floor', levelId, roomId: room.id };
  }
  return picked;
}

/** Объект под тапом в 3D-рентгене; `point` — точка плана на стене. */
export type XrayHit =
  { kind: 'wall'; wallId: string; point: Point } | { kind: 'floor'; roomId: string };

/** Насколько отойти от стороны стены, чтобы проверить, есть ли за ней комната, мм. */
const ROOM_PROBE = 50;

/**
 * Поверхность под тапом в рентгене. `hits` — от ближнего к дальнему. Стены прозрачные и не
 * срезаны: передняя стена закрывает пол и задние стены, а её наружная сторона без комнаты
 * не интересна, поэтому такие стороны пропускаются. Если ничего другого под тапом нет —
 * берётся ближайшая сторона.
 */
export function pickXray(layout: Layout, hits: readonly XrayHit[]): MarkupSurface | undefined {
  let fallback: MarkupSurface | undefined;
  for (const hit of hits) {
    if (hit.kind === 'floor') {
      const room = findEntity(layout.rooms, hit.roomId);
      if (room) {
        return { surface: 'floor', levelId: roomLevel(layout, room).id, roomId: room.id };
      }
      continue;
    }
    const wall = findEntity(layout.walls, hit.wallId);
    const frame = wall && wallFrame(layout, wall);
    if (!wall || !frame || frame.length === 0) {
      continue;
    }
    const side = sideOf(layout, wall, hit.point);
    const outward = scale(frame.leftNormal, side === 'left' ? 1 : -1);
    const along = scale(frame.direction, dot(subtract(hit.point, frame.origin), frame.direction));
    const probe = add(add(frame.origin, along), scale(outward, wall.thickness / 2 + ROOM_PROBE));
    const surface: MarkupSurface = { surface: 'wall', wallId: wall.id, side };
    if (roomAt(layout, wallLevel(layout, wall).id, probe)) {
      return surface;
    }
    fallback ??= surface;
  }
  return fallback;
}

/** Поверхность разметки фото: его грань или комната, в которой стоят его точки. */
export function markupOfPhoto(layout: Layout, anchor: PhotoAnchor): MarkupSurface | undefined {
  if (anchor.surface === 'wall') {
    return { surface: 'wall', wallId: anchor.wallId, side: anchor.side };
  }
  const room =
    anchor.points.length > 0
      ? roomAt(layout, anchor.levelId, centroid(anchor.points.map(({ at }) => at)))
      : undefined;
  return room && { surface: 'floor', levelId: anchor.levelId, roomId: room.id };
}

/** Развёртка поверхности; undefined — стены, грани или комнаты больше нет. */
export function markupView(layout: Layout, surface: MarkupSurface): MarkupView | undefined {
  return surface.surface === 'wall' ? wallView(layout, surface) : floorView(layout, surface);
}

/**
 * Точка стороны стены из точки развёртки грани, в целых мм. Точка не уходит за край участка
 * этой стороны: за ним — другая стена грани. undefined — сторона не из грани.
 */
export function toWallPoint(
  face: WallFace,
  wallId: string,
  side: WallSide,
  { x, y }: Point,
): UVPoint | undefined {
  const part = face.parts.find(
    (candidate) => candidate.wallId === wallId && candidate.side === side,
  );
  const s = part && Math.min(Math.max(x, part.start), part.start + part.length);
  const u = s === undefined ? undefined : faceToSide(face, wallId, side, s);
  return u === undefined ? undefined : { u: Math.round(u), v: Math.round(y) };
}

function wallView(
  layout: Layout,
  { wallId, side }: Extract<MarkupSurface, { surface: 'wall' }>,
): MarkupView | undefined {
  const wall = findEntity(layout.walls, wallId);
  if (!wall) {
    return undefined;
  }
  let face: WallFace;
  try {
    face = wallFace(layout, wallId, side);
  } catch {
    // Стена нулевой длины: грани нет.
    return undefined;
  }
  // Стены грани бывают разной высоты: рисуем по самой высокой.
  const height = Math.max(
    ...face.parts.map((part) => wallHeight(layout, getEntity(layout.walls, part.wallId))),
  );
  const toView = (on: { wallId: string; side: WallSide }, { u, v }: UVPoint) => {
    const s = wallToFace(face, on.wallId, on.side, u);
    return s === undefined ? undefined : { x: s, y: v };
  };

  const routes = Object.values(layout.routes).flatMap((route): ViewRoute[] => {
    if (route.surface !== 'wall') {
      return [];
    }
    const points = route.points.map((point) => toView(route, point));
    return points.every((point) => point !== undefined) ? [{ route, points }] : [];
  });
  const outlets = Object.values(layout.outlets).flatMap((outlet): ViewOutlet[] => {
    const at = outlet.surface === 'wall' ? toView(outlet, outlet.position) : undefined;
    return at ? [{ outlet, at }] : [];
  });
  const collectors = Object.values(layout.collectors).flatMap((collector): ViewCollector[] => {
    const rect = collectorRect(face, collector);
    return rect ? [{ collector, rect }] : [];
  });
  const photos = Object.values(layout.photos).filter(
    ({ anchor }) =>
      anchor?.surface === 'wall' &&
      face.parts.some((part) => part.wallId === anchor.wallId && part.side === anchor.side) &&
      fitPhoto(anchor).kind === 'fitted',
  );
  const outline = [
    { x: 0, y: 0 },
    { x: face.length, y: 0 },
    { x: face.length, y: height },
    { x: 0, y: height },
  ];
  return {
    title: surfaceTitle(layout, { surface: 'wall', wallId, side, points: [] }),
    outline,
    // Рамка — от грани, а не от трасс: иначе каждая правка за краем выпрямляла бы фото заново.
    bounds: expand(boundsOf(outline), MARGIN),
    wall: { face, height },
    routes,
    outlets,
    collectors,
    photos,
  };
}

function floorView(
  layout: Layout,
  { levelId, roomId }: Extract<MarkupSurface, { surface: 'floor' }>,
): MarkupView | undefined {
  const room = findEntity(layout.rooms, roomId);
  if (!room) {
    return undefined;
  }
  const outline = roomInnerPolygon(layout, room);
  // Трубы в стяжке идут из комнаты в комнату: показываем все трассы этажа.
  const routes = Object.values(layout.routes).flatMap((route): ViewRoute[] =>
    route.surface === 'floor' && route.levelId === levelId ? [{ route, points: route.points }] : [],
  );
  const outlets = Object.values(layout.outlets).flatMap((outlet): ViewOutlet[] =>
    outlet.surface === 'floor' && outlet.levelId === levelId
      ? [{ outlet, at: outlet.position }]
      : [],
  );
  const photos = Object.values(layout.photos).filter(
    ({ anchor }) =>
      anchor?.surface === 'floor' &&
      anchor.levelId === levelId &&
      fitPhoto(anchor).kind === 'fitted' &&
      roomAt(layout, levelId, centroid(anchor.points.map(({ at }) => at)))?.id === roomId,
  );
  return {
    title: `Пол · ${roomTitle(room)}`,
    outline,
    bounds: expand(boundsOf(outline), MARGIN),
    routes,
    outlets,
    collectors: [],
    photos,
  };
}
