import { z } from 'zod';
import { add, dot, scale, subtract } from './geometry';
import { findEntity, wallEndpoints } from './layout';
import { added, changed, type EntityChange, type Patch } from './patch';
import {
  OpeningSchema,
  VertexSchema,
  WallSchema,
  type Layout,
  type Opening,
  type Point,
  type Room,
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

/** Конец стены: id существующего узла или точка плана для нового узла. */
export type VertexRef = string | Point;

export interface AddWallParams {
  levelId: string;
  start: VertexRef;
  end: VertexRef;
  thickness: number;
  loadBearing: boolean;
  /** Не задана — стена до потолка этажа. */
  height?: number;
}

/** Добавить стену. Для концов-точек создаются новые узлы на этаже `levelId`. */
export function addWall({ levelId, start, end, height, ...rest }: AddWallParams): Command {
  return (layout, context) => {
    const newId = idSource(context);
    requireEntity(layout.levels, levelId);
    const newVertices: EntityChange[] = [];

    const resolve = (ref: VertexRef): string => {
      if (typeof ref === 'string') {
        if (requireEntity(layout.vertices, ref).levelId !== levelId) {
          throw new CommandError(`Узел ${ref} на другом этаже`);
        }
        return ref;
      }
      const id = newId(layout.vertices);
      newVertices.push(added('vertices', parse(VertexSchema, { id, levelId, x: ref.x, y: ref.y })));
      return id;
    };

    const wall = parse(WallSchema, {
      ...rest,
      ...(height === undefined ? {} : { height }),
      id: newId(layout.walls),
      start: resolve(start),
      end: resolve(end),
      finishes: {},
    });
    return [...newVertices, added('walls', wall)];
  };
}

/**
 * Разделить стену новым узлом в `offset` мм от начального узла.
 * Первая часть сохраняет id стены, вторая получает новый. Проёмы переходят на свою часть,
 * узел встаёт в контуры комнат на этой стене. Делить сквозь проём нельзя.
 */
export function splitWall(wallId: string, offset: number): Command {
  return (layout, context) => {
    const newId = idSource(context);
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
    if (samePoint(point, start) || samePoint(point, end)) {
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

    return [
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
  };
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

/** `+ 0` превращает −0 в 0: иначе узел в (−0, 0) не равен (0, 0) при сравнении снимков. */
function roundMillimeters(value: number): number {
  return Math.round(value) + 0;
}

function roundPoint({ x, y }: Point): Point {
  return { x: roundMillimeters(x), y: roundMillimeters(y) };
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}
