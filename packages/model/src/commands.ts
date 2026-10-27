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
import { findEntity, wallEndpoints } from './layout';
import {
  added,
  applyPatch,
  changed,
  composePatches,
  removed,
  type EntityChange,
  type Patch,
} from './patch';
import {
  OpeningSchema,
  RoomSchema,
  UnderlaySchema,
  VertexSchema,
  WallSchema,
  type Layout,
  type Opening,
  type Point,
  type Room,
  type RoomKind,
  type Underlay,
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
 * Подложка и всё на её этаже — узлы, проёмы, мебель — растягиваются вокруг угла картинки,
 * поэтому обводка остаётся на своих местах на картинке. Толщины, высоты и размеры мебели
 * не меняются.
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
    return changes;
  };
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
  ];
  return { patch, vertexId: vertex.id };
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
