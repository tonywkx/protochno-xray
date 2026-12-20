import { z } from 'zod';
import {
  add,
  distance,
  dot,
  isSamePoint,
  roundMillimeters,
  roundPoint,
  scale,
  subtract,
} from './geometry';
import { splitAlongFace, type WallFace } from './faces';
import { findEntity, repeatsPrevious, wallEndpoints } from './layout';
import {
  added,
  applyPatch,
  changed,
  composePatches,
  removed,
  type EntityChange,
  type EntityOf,
  type Patch,
} from './patch';
import {
  CollectorSchema,
  OpeningSchema,
  OutletSchema,
  PhotoSchema,
  RoomSchema,
  RouteSchema,
  UnderlaySchema,
  VertexSchema,
  WallSchema,
  type Collector,
  type Layout,
  type Opening,
  type Outlet,
  type Photo,
  type PhotoAnchor,
  type Point,
  type Room,
  type RoomKind,
  type Route,
  type Underlay,
  type UVPoint,
  type Wall,
} from './schema';
import { wallFrame } from './walls';

// Команды редактора (ADR 0002): чистые функции, которые по раскладке возвращают патч.
// Команда гарантирует формат схемы и целые ссылки, иначе бросает CommandError.
// Геометрические конфликты — проём за краем стены, перекрытие — остаются
// предупреждениями validateLayout и правку не блокируют.

export class CommandError extends Error {
  override name = 'CommandError';
}

export interface CommandContext {
  /** Новый уникальный id сущности. */
  newId: () => string;
}

export type Command = (layout: Layout, context: CommandContext) => Patch;

/** Перенести узел в точку плана, мм. Примыкающие стены и контуры комнат следуют за ним. */
export function moveVertex(vertexId: string, to: Point): Command {
  return (layout) => {
    const vertex = requireEntity(layout.vertices, vertexId);
    if (vertex.x === to.x && vertex.y === to.y) {
      return [];
    }
    return [changed('vertices', vertex, parse(VertexSchema, { ...vertex, x: to.x, y: to.y }))];
  };
}

/** Точка на оси существующей стены, `offset` мм от её начального узла. */
export interface WallPoint {
  wallId: string;
  offset: number;
}

/** Конец стены: id существующего узла, точка плана для нового узла или точка на стене. */
export type VertexRef = string | Point | WallPoint;

export interface AddWallParams {
  levelId: string;
  start: VertexRef;
  end: VertexRef;
  thickness: number;
  loadBearing: boolean;
  /** Не задана — стена до потолка этажа. */
  height?: number;
}

/**
 * Добавить стену. Для концов-точек создаются новые узлы на этаже `levelId`.
 * Стена под концом-точкой на стене делится в ней, так получается Т-примыкание.
 */
export function addWall({ levelId, start, end, height, ...rest }: AddWallParams): Command {
  return (layout, context) => {
    const newId = idSource(context);
    requireEntity(layout.levels, levelId);
    if (isWallPoint(start) && isWallPoint(end) && start.wallId === end.wallId) {
      throw new CommandError(`Оба конца новой стены лежат на стене ${start.wallId}`);
    }

    // Сначала делим стены под концами: дальше такие концы — обычные узлы.
    const splits: Patch[] = [];
    let current = layout;
    const anchor = (ref: VertexRef): string | Point => {
      if (!isWallPoint(ref)) {
        return ref;
      }
      const split = divideWall(current, newId, ref.wallId, ref.offset);
      splits.push(split.patch);
      current = applyPatch(current, split.patch);
      return split.vertexId;
    };
    const [startRef, endRef] = [anchor(start), anchor(end)];

    const newVertices: EntityChange[] = [];
    const resolve = (ref: string | Point): string => {
      if (typeof ref === 'string') {
        if (requireEntity(current.vertices, ref).levelId !== levelId) {
          throw new CommandError(`Узел ${ref} на другом этаже`);
        }
        return ref;
      }
      const id = newId(current.vertices);
      newVertices.push(added('vertices', parse(VertexSchema, { id, levelId, x: ref.x, y: ref.y })));
      return id;
    };

    const wall = parse(WallSchema, {
      ...rest,
      ...(height === undefined ? {} : { height }),
      id: newId(current.walls),
      start: resolve(startRef),
      end: resolve(endRef),
      finishes: {},
    });
    return composePatches(...splits, [...newVertices, added('walls', wall)]);
  };
}

/**
 * Разделить стену новым узлом в `offset` мм от начального узла.
 * Первая часть сохраняет id стены, вторая получает новый. Проёмы переходят на свою часть,
 * узел встаёт в контуры комнат на этой стене. Делить сквозь проём нельзя.
 * Фото остаются на первой части: их `u` продолжается за её край по той же прямой (ADR 0006).
 */
export function splitWall(wallId: string, offset: number): Command {
  return (layout, context) => divideWall(layout, idSource(context), wallId, offset).patch;
}

/** Omit по каждому варианту объединения: иначе теряются поля двери. */
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

/** Проём без id: id выдаёт команда. */
export type OpeningDraft = WithoutId<Opening>;

/** Поставить проём на стену. */
export function placeOpening(draft: OpeningDraft): Command {
  return (layout, context) => {
    const newId = idSource(context);
    requireEntity(layout.walls, draft.wallId);
    return [added('openings', parse(OpeningSchema, { ...draft, id: newId(layout.openings) }))];
  };
}

/** Комната без id: id выдаёт команда. */
export type RoomDraft = Omit<Room, 'id'>;

/** Добавить комнату по контуру из узлов. Вторую комнату на тех же узлах не ставим. */
export function addRoom(draft: RoomDraft): Command {
  return (layout, context) => {
    const newId = idSource(context);
    for (const vertexId of draft.boundary) {
      requireEntity(layout.vertices, vertexId);
    }
    const vertexIds = new Set(draft.boundary);
    const twin = Object.values(layout.rooms).find(
      ({ boundary }) =>
        boundary.length === draft.boundary.length && boundary.every((id) => vertexIds.has(id)),
    );
    if (twin) {
      throw new CommandError('На этом контуре уже есть комната');
    }
    return [added('rooms', parse(RoomSchema, { ...draft, id: newId(layout.rooms) }))];
  };
}

export interface RoomChanges {
  kind?: RoomKind;
  /** Подпись; пустая или из пробелов убирает её, и комната называется по типу. */
  name?: string;
}

/** Поменять тип и подпись комнаты. */
export function updateRoom(roomId: string, changes: RoomChanges): Command {
  return (layout) => {
    const room = requireEntity(layout.rooms, roomId);
    const next: Room = { ...room, kind: changes.kind ?? room.kind };
    const name = (changes.name ?? room.name)?.trim();
    if (name) {
      next.name = name;
    } else {
      delete next.name;
    }
    if (next.kind === room.kind && next.name === room.name) {
      return [];
    }
    return [changed('rooms', room, parse(RoomSchema, next))];
  };
}

/** Убрать комнату. Стены и узлы её контура остаются. */
export function removeRoom(roomId: string): Command {
  return (layout) => [removed('rooms', requireEntity(layout.rooms, roomId))];
}

/** Подложка без id: id выдаёт команда. */
export type UnderlayDraft = Omit<Underlay, 'id'>;

/** Положить картинку под этаж. Прежняя подложка этажа убирается: на этаже одна подложка. */
export function placeUnderlay(draft: UnderlayDraft): Command {
  return (layout, context) => {
    const newId = idSource(context);
    requireEntity(layout.levels, draft.levelId);
    const underlay = parse(UnderlaySchema, { ...draft, id: newId(layout.underlays) });
    return [
      ...Object.values(layout.underlays)
        .filter(({ levelId }) => levelId === draft.levelId)
        .map((previous) => removed('underlays', previous)),
      added('underlays', underlay),
    ];
  };
}

/**
 * Откалибровать масштаб подложки: отрезок `a`–`b` на плане на самом деле длиной `length` мм.
 * Подложка и всё на её этаже — узлы, проёмы, мебель, трассы, выводы, коллекторы и опорные
 * точки фото — растягиваются вокруг угла картинки, поэтому обводка остаётся на своих местах.
 * Толщины, высоты и размеры мебели и коллекторов не меняются.
 */
export function calibrateUnderlay(underlayId: string, a: Point, b: Point, length: number): Command {
  return (layout) => {
    const underlay = requireEntity(layout.underlays, underlayId);
    if (!Number.isInteger(length) || length <= 0) {
      throw new CommandError(`Длина ${String(length)} мм должна быть целой и положительной`);
    }
    const measured = distance(a, b);
    if (measured === 0) {
      throw new CommandError('Концы отрезка калибровки совпадают');
    }
    const factor = length / measured;
    if (factor === 1) {
      return [];
    }

    const { levelId, origin } = underlay;
    const stretch = (point: Point) =>
      roundPoint(add(origin, scale(subtract(point, origin), factor)));
    const vertices = Object.values(layout.vertices).filter((vertex) => vertex.levelId === levelId);
    const levelVertexIds = new Set(vertices.map(({ id }) => id));
    /** Длины стен этажа до и после растяжения. */
    const wallLengths = new Map(
      Object.values(layout.walls)
        .filter((wall) => levelVertexIds.has(wall.start))
        .map((wall) => {
          const [start, end] = wallEndpoints(layout, wall);
          return [
            wall.id,
            { before: distance(start, end), after: distance(stretch(start), stretch(end)) },
          ];
        }),
    );
    const changes: EntityChange[] = [
      changed(
        'underlays',
        underlay,
        parse(UnderlaySchema, { ...underlay, scale: underlay.scale * factor }),
      ),
    ];

    for (const vertex of vertices) {
      const point = stretch(vertex);
      if (!isSamePoint(point, vertex)) {
        changes.push(changed('vertices', vertex, { ...vertex, ...point }));
      }
    }
    for (const opening of Object.values(layout.openings)) {
      const lengths = wallLengths.get(opening.wallId);
      if (!lengths) {
        continue;
      }
      const offset = roundMillimeters(opening.offset * factor);
      const end = opening.offset + opening.width;
      // После округления узлов стена бывает на миллиметр короче: проём, который
      // помещался в стену, не должен выйти за её край.
      const stretchedEnd =
        end <= lengths.before
          ? Math.min(roundMillimeters(end * factor), Math.floor(lengths.after))
          : roundMillimeters(end * factor);
      changes.push(
        changed('openings', opening, {
          ...opening,
          offset,
          width: Math.max(1, stretchedEnd - offset),
        }),
      );
    }
    for (const item of Object.values(layout.items)) {
      if (item.levelId === levelId) {
        changes.push(changed('items', item, { ...item, position: stretch(item.position) }));
      }
    }

    // На стенах вдоль оси растягивается только `u`, высоты остаются.
    const stretchAlong = ({ u, v }: UVPoint): UVPoint => ({ u: roundMillimeters(u * factor), v });
    for (const route of Object.values(layout.routes)) {
      if (route.surface === 'floor' && route.levelId === levelId) {
        changes.push(changed('routes', route, { ...route, points: route.points.map(stretch) }));
      } else if (route.surface === 'wall' && wallLengths.has(route.wallId)) {
        changes.push(
          changed('routes', route, { ...route, points: route.points.map(stretchAlong) }),
        );
      }
    }
    for (const outlet of Object.values(layout.outlets)) {
      if (outlet.surface === 'floor' && outlet.levelId === levelId) {
        changes.push(changed('outlets', outlet, { ...outlet, position: stretch(outlet.position) }));
      } else if (outlet.surface === 'wall' && wallLengths.has(outlet.wallId)) {
        changes.push(
          changed('outlets', outlet, { ...outlet, position: stretchAlong(outlet.position) }),
        );
      }
    }
    for (const collector of Object.values(layout.collectors)) {
      if (wallLengths.has(collector.wallId)) {
        changes.push(
          changed('collectors', collector, {
            ...collector,
            offset: roundMillimeters(collector.offset * factor),
          }),
        );
      }
    }
    for (const photo of Object.values(layout.photos)) {
      const { anchor } = photo;
      if (anchor?.surface === 'floor' && anchor.levelId === levelId) {
        const points = anchor.points.map((point) => ({ ...point, at: stretch(point.at) }));
        changes.push(changed('photos', photo, { ...photo, anchor: { ...anchor, points } }));
      } else if (anchor?.surface === 'wall' && wallLengths.has(anchor.wallId)) {
        const points = anchor.points.map((point) => ({ ...point, at: stretchAlong(point.at) }));
        changes.push(changed('photos', photo, { ...photo, anchor: { ...anchor, points } }));
      }
    }
    return changes;
  };
}

// Инженерный слой (ADR 0005). Поле правки со значением undefined убирает необязательное поле.

/** Трасса без id: id выдаёт команда. */
export type RouteDraft = WithoutId<Route>;
export type OutletDraft = WithoutId<Outlet>;
export type CollectorDraft = Omit<Collector, 'id'>;

/** Проложить трассу. Повторы соседних точек — двойной тап — схлопываются. */
export function addRoute(draft: RouteDraft): Command {
  return addOnSurface('routes', parseRoute, draft);
}

/**
 * Проложить трассу по грани стены, точки — в замерах `(s, v)` от левого угла и чистого пола.
 * На каждой стене грани трасса — свой кусок (ADR 0005, пункт 4).
 */
export function addFaceRoute(
  face: WallFace,
  points: readonly Point[],
  fields: Pick<Route, 'system' | 'diameter'>,
): Command {
  return (layout, context) => {
    const pieces = splitAlongFace(face, points);
    if (pieces.length === 0) {
      throw new CommandError('У трассы нет ни одного отрезка');
    }
    let next = layout;
    const patches = pieces.map((piece) => {
      const patch = addRoute({ ...fields, surface: 'wall', ...piece })(next, context);
      next = applyPatch(next, patch);
      return patch;
    });
    return composePatches(...patches);
  };
}

/** Поправить трассу: систему, диаметр, точки или поверхность. */
export function updateRoute(routeId: string, changes: Partial<RouteDraft>): Command {
  return updateOnSurface('routes', parseRoute, routeId, changes);
}

export function removeRoute(routeId: string): Command {
  return (layout) => [removed('routes', requireEntity(layout.routes, routeId))];
}

export function addOutlet(draft: OutletDraft): Command {
  return addOnSurface('outlets', (value) => parse(OutletSchema, value), draft);
}

export function updateOutlet(outletId: string, changes: Partial<OutletDraft>): Command {
  return updateOnSurface('outlets', (value) => parse(OutletSchema, value), outletId, changes);
}

export function removeOutlet(outletId: string): Command {
  return (layout) => [removed('outlets', requireEntity(layout.outlets, outletId))];
}

export function addCollector(draft: CollectorDraft): Command {
  return addOnSurface('collectors', (value) => parse(CollectorSchema, value), draft);
}

export function updateCollector(collectorId: string, changes: Partial<CollectorDraft>): Command {
  return updateOnSurface(
    'collectors',
    (value) => parse(CollectorSchema, value),
    collectorId,
    changes,
  );
}

export function removeCollector(collectorId: string): Command {
  return (layout) => [removed('collectors', requireEntity(layout.collectors, collectorId))];
}

// Фото стен и пола (ADR 0006).

/** Фото без id: id выдаёт команда. */
export type PhotoDraft = Omit<Photo, 'id'>;

/** Добавить фото одним шагом истории. Файлы уже в хранилище проекта. */
export function addPhotos(drafts: readonly PhotoDraft[]): Command {
  return (layout, context) => {
    const newId = idSource(context);
    return drafts.map((draft) =>
      added('photos', parsePhoto(layout, { ...draft, id: newId(layout.photos) })),
    );
  };
}

/** Поправить подпись или привязку фото; `anchor: undefined` снимает привязку. */
export function updatePhoto(
  photoId: string,
  changes: Partial<Pick<Photo, 'name' | 'anchor' | 'marks' | 'capture'>>,
): Command {
  return (layout) => {
    const photo = requireEntity(layout.photos, photoId);
    const merged: Record<string, unknown> = { ...photo, ...changes, id: photo.id };
    const next = parsePhoto(
      layout,
      Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)),
    );
    return isSameJson(next, photo) ? [] : [changed('photos', photo, next)];
  };
}

/** Новая съёмка сохраняет раздел и id. Координаты прошлого кадра больше не применимы. */
export function retakePhoto(photoId: string, draft: PhotoDraft): Command {
  return (layout) => {
    const old = requireEntity(layout.photos, photoId);
    const next = parsePhoto(layout, {
      ...draft,
      id: photoId,
      ...(old.capture && { capture: old.capture }),
    });
    return [changed('photos', old, next)];
  };
}

export function removePhoto(photoId: string): Command {
  return (layout) => [removed('photos', requireEntity(layout.photos, photoId))];
}

/** Фото по схеме: поверхность привязки существует, опорные точки — в кадре. */
function parsePhoto(layout: Layout, value: unknown): Photo {
  const photo = parse(PhotoSchema, value);
  if (photo.anchor) {
    requireSurface(layout, photo.anchor);
    const outside = photo.anchor.points.find(
      ({ pixel: { x, y } }) => x < 0 || y < 0 || x > photo.width || y > photo.height,
    );
    if (outside) {
      throw new CommandError(
        `Точка (${String(outside.pixel.x)}, ${String(outside.pixel.y)}) за краем фото`,
      );
    }
  }
  return photo;
}

type EngineeringCollection = 'routes' | 'outlets' | 'collectors';

/** Поля привязки к поверхности. */
const SURFACE_KEYS = new Set(['wallId', 'side', 'levelId']);

function addOnSurface<C extends EngineeringCollection>(
  collection: C,
  parseEntity: (value: unknown) => EntityOf<C>,
  draft: object,
): Command {
  return (layout, context) => {
    const entity = parseEntity({ ...draft, id: idSource(context)(layout[collection]) });
    requireSurface(layout, entity);
    return [added(collection, entity)];
  };
}

function updateOnSurface<C extends EngineeringCollection>(
  collection: C,
  parseEntity: (value: unknown) => EntityOf<C>,
  id: string,
  changes: object,
): Command {
  return (layout) => {
    // TypeScript раскрывает Layout[C] в объединение словарей и теряет связь с C.
    const entities = layout[collection] as Readonly<Record<string, EntityOf<C>>>;
    const entity = requireEntity(entities, id);
    // Со стены на пол и обратно: привязка к прежней поверхности не переносится.
    const switches = 'surface' in changes && changes.surface !== entity.surface;
    const kept = Object.entries(entity).filter(([key]) => !switches || !SURFACE_KEYS.has(key));
    const merged: Record<string, unknown> = {
      ...Object.fromEntries(kept),
      ...changes,
      id: entity.id,
    };
    const next = parseEntity(
      Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)),
    );
    requireSurface(layout, next);
    return isSameJson(next, entity) ? [] : [changed(collection, entity, next)];
  };
}

/** Трасса по схеме, без повторов соседних точек: отрезок нулевой длины ничего не значит. */
function parseRoute(value: unknown): Route {
  const route = parse(RouteSchema, value);
  const points = route.points.filter((_, index) => !repeatsPrevious(route, index));
  return parse(RouteSchema, { ...route, points });
}

/** Стена или этаж под инженерной сущностью или привязкой фото должны существовать. */
function requireSurface(layout: Layout, entity: Route | Outlet | Collector | PhotoAnchor): void {
  if (entity.surface === 'wall') {
    requireEntity(layout.walls, entity.wallId);
  } else {
    requireEntity(layout.levels, entity.levelId);
  }
}

function isWallPoint(ref: VertexRef): ref is WallPoint {
  return typeof ref === 'object' && 'wallId' in ref;
}

/** Патч деления стены и id нового узла. */
function divideWall(
  layout: Layout,
  newId: ReturnType<typeof idSource>,
  wallId: string,
  offset: number,
): { patch: Patch; vertexId: string } {
  const wall = requireEntity(layout.walls, wallId);
  const frame = wallFrame(layout, wall);
  if (!Number.isInteger(offset) || offset <= 0 || offset >= frame.length) {
    throw new CommandError(`Точка деления ${String(offset)} мм вне стены ${wallId}`);
  }

  const openings = Object.values(layout.openings).filter((opening) => opening.wallId === wallId);
  const crossed = openings.find(
    (opening) => opening.offset < offset && offset < opening.offset + opening.width,
  );
  if (crossed) {
    throw new CommandError(`Точка деления попадает в проём ${crossed.id}`);
  }
  const engineering = engineeringBeyond(layout, wallId, offset);

  // На наклонной стене точка округляется до миллиметра и чуть сходит с оси.
  const [start, end] = wallEndpoints(layout, wall);
  const point = roundPoint(add(frame.origin, scale(frame.direction, offset)));
  if (isSamePoint(point, start) || isSamePoint(point, end)) {
    throw new CommandError(`Стена ${wallId} слишком короткая, чтобы делить её здесь`);
  }
  const vertex = parse(VertexSchema, {
    id: newId(layout.vertices),
    levelId: start.levelId,
    ...point,
  });
  const tail: Wall = { ...wall, id: newId(layout.walls), start: vertex.id };
  // Проёмы второй части отсчитываются от нового узла: проекция узла на ось стены.
  const splitAt = dot(subtract(vertex, frame.origin), frame.direction);
  // На наклонной стене узел округлён: то, что начиналось в точке деления, не уходит за него.
  const shift = (u: number) => Math.max(0, roundMillimeters(u - splitAt));

  const patch = [
    added('vertices', vertex),
    changed('walls', wall, { ...wall, end: vertex.id }),
    added('walls', tail),
    ...openings
      .filter((opening) => opening.offset >= offset)
      .map((opening) =>
        changed('openings', opening, {
          ...opening,
          wallId: tail.id,
          offset: Math.max(0, roundMillimeters(opening.offset - splitAt)),
        }),
      ),
    ...Object.values(layout.rooms).flatMap((room) => {
      const boundary = insertBetween(room, wall.start, wall.end, vertex.id);
      return boundary ? [changed('rooms', room, { ...room, boundary })] : [];
    }),
    ...engineering.routes.map((route) =>
      changed('routes', route, {
        ...route,
        wallId: tail.id,
        points: route.points.map(({ u, v }) => ({ u: shift(u), v })),
      }),
    ),
    ...engineering.outlets.map((outlet) =>
      changed('outlets', outlet, {
        ...outlet,
        wallId: tail.id,
        position: { ...outlet.position, u: shift(outlet.position.u) },
      }),
    ),
    ...engineering.collectors.map((collector) =>
      changed('collectors', collector, {
        ...collector,
        wallId: tail.id,
        offset: shift(collector.offset),
      }),
    ),
  ];
  return { patch, vertexId: vertex.id };
}

type WallRoute = Extract<Route, { surface: 'wall' }>;
type WallOutlet = Extract<Outlet, { surface: 'wall' }>;

/**
 * Трассы, выводы и коллекторы стены, которые при делении в `offset` уходят на вторую часть.
 * Как и проём, трассу или коллектор поперёк точки деления не режем.
 */
function engineeringBeyond(
  layout: Layout,
  wallId: string,
  offset: number,
): { routes: WallRoute[]; outlets: WallOutlet[]; collectors: Collector[] } {
  const isBeyond = (entity: string, from: number, to: number): boolean => {
    if (from < offset && offset < to) {
      throw new CommandError(`Точка деления попадает на ${entity}`);
    }
    return from >= offset;
  };
  return {
    routes: Object.values(layout.routes).filter((route): route is WallRoute => {
      if (route.surface !== 'wall' || route.wallId !== wallId) {
        return false;
      }
      const along = route.points.map(({ u }) => u);
      return isBeyond(`трассу ${route.id}`, Math.min(...along), Math.max(...along));
    }),
    outlets: Object.values(layout.outlets).filter(
      (outlet): outlet is WallOutlet =>
        outlet.surface === 'wall' && outlet.wallId === wallId && outlet.position.u >= offset,
    ),
    collectors: Object.values(layout.collectors).filter(
      (collector) =>
        collector.wallId === wallId &&
        isBeyond(`коллектор ${collector.id}`, collector.offset, collector.offset + collector.width),
    ),
  };
}

function requireEntity<T>(entities: Readonly<Record<string, T>>, id: string): T {
  const entity = findEntity(entities, id);
  if (entity === undefined) {
    throw new CommandError(`Сущность ${id} не найдена`);
  }
  return entity;
}

/**
 * Id из контекста, которых нет ни в словаре, ни среди выданных этой командой:
 * повтор затёр бы чужую сущность или замкнул бы стену на один узел.
 */
function idSource(context: CommandContext) {
  const issued = new Set<string>();
  return (entities: Readonly<Record<string, unknown>>): string => {
    const id = context.newId();
    if (Object.hasOwn(entities, id) || issued.has(id)) {
      throw new CommandError(`Id ${id} уже занят`);
    }
    issued.add(id);
    return id;
  };
}

/** Равны ли значения JSON по содержимому, без учёта порядка ключей. */
function isSameJson(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && isSameJson(left[key], right[key]))
  );
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new CommandError(z.prettifyError(result.error));
  }
  return result.data;
}

/** Контур с `vertexId` между соседними `a` и `b`; undefined, если ребра a–b в контуре нет. */
function insertBetween(room: Room, a: string, b: string, vertexId: string): string[] | undefined {
  const { boundary } = room;
  const index = boundary.findIndex((id, i) => {
    const next = boundary[(i + 1) % boundary.length];
    return (id === a && next === b) || (id === b && next === a);
  });
  return index === -1 ? undefined : boundary.toSpliced(index + 1, 0, vertexId);
}
