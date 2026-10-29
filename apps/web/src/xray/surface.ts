import {
  faceToSide,
  findEntity,
  getEntity,
  fitPhoto,
  roomAt,
  roomInnerPolygon,
  wallFace,
  wallHeight,
  wallToFace,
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
    photos,
  };
}
