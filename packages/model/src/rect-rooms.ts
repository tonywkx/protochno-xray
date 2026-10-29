import {
  addRoom,
  addWall,
  CommandError,
  splitWall,
  type Command,
  type VertexRef,
} from './commands';
import { clipPolygonToHalfPlane, cyclicPairs, dot, polygonArea, subtract } from './geometry';
import {
  findEntity,
  findWallBetween,
  getEntity,
  roomLevel,
  roomPolygon,
  wallEndpoints,
} from './layout';
import {
  applyPatch,
  changed,
  composePatches,
  removed,
  type EntityChange,
  type Patch,
} from './patch';
import { findEnclosure, roomAt, roomInnerPolygon } from './rooms';
import {
  RoomSchema,
  type Layout,
  type Point,
  type Room,
  type RoomKind,
  type UVPoint,
  type Vertex,
  type Wall,
} from './schema';

// Конструктор комнат: мастер задаёт комнату прямоугольником с размерами с рулетки,
// а стены встают сами. Прямоугольник выровнен по осям плана, размеры — чистые, по
// внутренним граням стен, мм. Ось новой стены лежит снаружи на половине толщины.
// Если сторона ложится на грань существующей стены, комната делит эту стену с соседом.

/** Расхождение грани стены и стороны комнаты, которое ещё считается совпадением, мм. */
const FACE_TOLERANCE = 1;

/** Чистый прямоугольник комнаты: от угла (x, y) на `width` по X и `depth` по Y, мм. */
export interface InnerRect {
  x: number;
  y: number;
  width: number;
  depth: number;
}

export interface RectRoomParams {
  levelId: string;
  inner: InnerRect;
  /** Толщина новых стен, мм. Общие стены и их продолжения сохраняют свою толщину. */
  thickness: number;
}

/** Координата, постоянная на линии стороны или стены: у вертикали — x. */
export type Axis = 'x' | 'y';

/** Сторона прямоугольника. */
interface Side {
  across: Axis;
  /** Направление наружу по `across`. */
  outward: 1 | -1;
  /** Координата чистой грани. */
  face: number;
  /** Отрезок стороны по чистому контуру вдоль линии. */
  from: number;
  to: number;
}

/** Сторона с выбранной осью стены. */
interface ResolvedSide extends Side {
  line: number;
  thickness: number;
  /** Ось взята у существующей стены: общей или убираемой у пристройки. */
  shared: boolean;
}

/** Стена вдоль оси плана: линия её оси и отрезок вдоль линии. */
export interface WallRun {
  wall: Wall;
  across: Axis;
  line: number;
  from: number;
  to: number;
}

/** Добавить комнату прямоугольником со стенами вокруг. */
export function addRectRoom(params: RectRoomParams & { kind: RoomKind }): Command {
  return (layout, context) => {
    const { levelId, inner, thickness, kind } = params;
    requireRect(layout, levelId, inner, thickness);
    const runs = wallRuns(layout, levelId);
    const sides = rectSides(inner).map((side) => resolveSide(runs, side, thickness));
    requireFree(layout, levelId, inner, new Set());
    requireClearSides(runs, sides);

    const build = new Builder(layout, context);
    buildWalls(build, levelId, sides);
    const boundary = findEnclosure(build.layout, levelId, rectCenter(inner));
    if (!boundary) {
      throw new CommandError('Стены вокруг комнаты не замкнулись');
    }
    build.run(addRoom({ kind, boundary }));
    return build.patch();
  };
}

/**
 * Пристроить прямоугольник к комнате: одной стороной он стоит на внутренней грани её стены,
 * участок стены между его углами убирается. Так из прямоугольников собирается Г- или Т-образная
 * комната. На убираемом участке не должно быть проёмов, инженерии и фото.
 */
export function extendRoom(params: RectRoomParams): Command {
  return (layout, context) => {
    const { levelId, inner, thickness } = params;
    requireRect(layout, levelId, inner, thickness);
    const runs = wallRuns(layout, levelId);
    const joins = rectSides(inner).flatMap((side, index) => {
      const run = runs.find(
        (candidate) =>
          candidate.across === side.across &&
          Math.abs(candidate.line - (side.face - (side.outward * candidate.wall.thickness) / 2)) <=
            FACE_TOLERANCE &&
          overlap(candidate, side) > FACE_TOLERANCE,
      );
      return run ? [{ index, run }] : [];
    });
    const [join, ...rest] = joins;
    if (!join) {
      throw new CommandError('Пристройка должна стоять стороной на стене комнаты');
    }
    if (rest.length > 0) {
      throw new CommandError('Пристройка прилегает к стенам несколькими сторонами');
    }

    const side = getSide(inner, join.index);
    const middle = (Math.max(side.from, join.run.from) + Math.min(side.to, join.run.to)) / 2;
    const room = roomAt(layout, levelId, pointOn(side.across, side.face + side.outward, middle));
    if (!room) {
      throw new CommandError('За стеной под пристройкой нет комнаты');
    }
    const open = cyclicPairs(room.boundary).some(([a, b]) => !findWallBetween(layout, a, b));
    if (open) {
      throw new CommandError('К комнате с открытой границей пристраивать нельзя');
    }

    const sides = rectSides(inner).map((current, index) =>
      index === join.index
        ? { ...current, line: join.run.line, thickness: join.run.wall.thickness, shared: true }
        : resolveSide(runs, current, thickness),
    );
    const onJoinLine = (run: WallRun) => run.across === side.across && run.line === join.run.line;
    requireFree(
      layout,
      levelId,
      inner,
      new Set(runs.filter(onJoinLine).map(({ wall }) => wall.id)),
    );
    requireClearSides(runs, sides);

    const build = new Builder(layout, context);
    buildWalls(build, levelId, sides, join.index);
    const joined = sides[join.index];
    if (!joined) {
      throw new Error('Нет стороны пристройки');
    }
    const span = sideSpan(sides, joined);
    removeSpan(build, levelId, joined, span);

    const boundary = findEnclosure(build.layout, levelId, rectCenter(inner));
    if (!boundary) {
      throw new CommandError('Стены вокруг комнаты не замкнулись');
    }
    // Деление стен уже вставило узлы в контур: «было» — комната после них.
    const current = getEntity(build.layout.rooms, room.id);
    build.push([changed('rooms', current, RoomSchema.parse({ ...current, boundary }))]);
    return build.patch();
  };
}

export interface RectSizeChanges {
  /** Чистый размер по X, мм. Меняется правой стороной. */
  width?: number;
  /** Чистый размер по Y, мм. Меняется дальней стороной. */
  depth?: number;
}

/**
 * Поменять чистые размеры прямоугольной комнаты. Сдвигается правая или дальняя сторона
 * вместе с прямой цепочкой стен на её линии: соседняя комната на общей стене меняется тоже.
 */
export function resizeRectRoom(roomId: string, changes: RectSizeChanges): Command {
  return (layout) => {
    const room = findEntity(layout.rooms, roomId);
    if (!room) {
      throw new CommandError(`Сущность ${roomId} не найдена`);
    }
    const rect = roomInnerRect(layout, room);
    if (!rect) {
      throw new CommandError('Размер меняется только у прямоугольной комнаты');
    }
    const levelId = roomLevel(layout, room).id;
    const outline = roomPolygon(layout, room);
    const moved = new Map<string, Vertex>();
    const shift = (across: Axis, target: number | undefined, current: number) => {
      if (target === undefined) {
        return;
      }
      if (!Number.isInteger(target) || target <= 0) {
        throw new CommandError(`Размер ${String(target)} мм должен быть целым и положительным`);
      }
      const delta = Math.round(target - current);
      if (delta === 0) {
        return;
      }
      const line = Math.max(...outline.map((vertex) => vertex[across]));
      const seeds = outline.filter((vertex) => vertex[across] === line);
      for (const vertex of lineChain(layout, levelId, across, seeds)) {
        const base = moved.get(vertex.id) ?? vertex;
        moved.set(vertex.id, { ...base, [across]: base[across] + delta });
      }
    };
    shift('x', changes.width, rect.width);
    shift('y', changes.depth, rect.depth);
    const position = (id: string) => moved.get(id) ?? getEntity(layout.vertices, id);
    const stretched = Object.values(layout.walls).flatMap((wall) => {
      const startMoved = moved.has(wall.start);
      if (startMoved === moved.has(wall.end)) {
        return [];
      }
      const [start, end] = wallEndpoints(layout, wall);
      const before = subtract(end, start);
      const after = subtract(position(wall.end), position(wall.start));
      // Сторона ушла за дальний конец поперечной стены: та схлопнулась или вывернулась.
      if (dot(before, after) <= 0 || (after.x === 0 && after.y === 0)) {
        throw new CommandError('Стена уходит за соседнюю: такой размер не помещается');
      }
      const growth = Math.round(Math.hypot(after.x, after.y) - Math.hypot(before.x, before.y));
      return keepAlong(layout, wall.id, startMoved ? growth : 0, Math.hypot(after.x, after.y));
    });
    return [
      ...[...moved.values()].map((vertex) =>
        changed('vertices', getEntity(layout.vertices, vertex.id), vertex),
      ),
      ...stretched,
    ];
  };
}

/**
 * Удерживает на месте всё, что стоит на стене, когда её начальный узел сдвинулся на `shift` мм
 * наружу: координаты вдоль стены отсчитываются от него. Проём, который не помещается в новую
 * длину `length`, правку не пускает.
 */
function keepAlong(layout: Layout, wallId: string, shift: number, length: number): EntityChange[] {
  const openings = Object.values(layout.openings).filter((opening) => opening.wallId === wallId);
  const cut = openings.find(
    (opening) => opening.offset + shift < 0 || opening.offset + shift + opening.width > length,
  );
  if (cut) {
    throw new CommandError(`Проём ${cut.id} не помещается в укороченную стену`);
  }
  if (shift === 0) {
    return [];
  }
  const along = ({ u, v }: UVPoint): UVPoint => ({ u: u + shift, v });
  return [
    ...openings.map((opening) =>
      changed('openings', opening, { ...opening, offset: opening.offset + shift }),
    ),
    ...Object.values(layout.collectors)
      .filter((collector) => collector.wallId === wallId)
      .map((collector) =>
        changed('collectors', collector, { ...collector, offset: collector.offset + shift }),
      ),
    ...Object.values(layout.routes).flatMap((route) =>
      route.surface === 'wall' && route.wallId === wallId
        ? [changed('routes', route, { ...route, points: route.points.map(along) })]
        : [],
    ),
    ...Object.values(layout.outlets).flatMap((outlet) =>
      outlet.surface === 'wall' && outlet.wallId === wallId
        ? [changed('outlets', outlet, { ...outlet, position: along(outlet.position) })]
        : [],
    ),
    ...Object.values(layout.photos).flatMap((photo) => {
      const { anchor } = photo;
      if (anchor?.surface !== 'wall' || anchor.wallId !== wallId) {
        return [];
      }
      const points = anchor.points.map((point) => ({ ...point, at: along(point.at) }));
      return [changed('photos', photo, { ...photo, anchor: { ...anchor, points } })];
    }),
  ];
}

/** Чистый прямоугольник комнаты; undefined — комната не прямоугольник по осям плана. */
export function roomInnerRect(layout: Layout, room: Room): InnerRect | undefined {
  const polygon = roomInnerPolygon(layout, room);
  const axisAligned = cyclicPairs(polygon).every(
    ([a, b]) => Math.abs(a.x - b.x) < FACE_TOLERANCE || Math.abs(a.y - b.y) < FACE_TOLERANCE,
  );
  if (!axisAligned || polygon.length < 4) {
    return undefined;
  }
  const xs = polygon.map(({ x }) => x);
  const ys = polygon.map(({ y }) => y);
  const rect = {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...ys) - Math.min(...ys),
  };
  // Г-образная комната по осям тоже из прямых углов, но меньше своего охвата.
  const filled = polygonArea(polygon) / (rect.width * rect.depth);
  return Math.abs(1 - filled) < 1e-6 ? rect : undefined;
}

/** Патчи подкоманд по очереди: каждая видит раскладку после предыдущих. */
class Builder {
  private readonly patches: Patch[] = [];

  constructor(
    public layout: Layout,
    private readonly context: Parameters<Command>[1],
  ) {}

  run(command: Command): void {
    this.push(command(this.layout, this.context));
  }

  push(patch: Patch): void {
    this.patches.push(patch);
    this.layout = applyPatch(this.layout, patch);
  }

  patch(): Patch {
    return composePatches(...this.patches);
  }
}

function requireRect(layout: Layout, levelId: string, inner: InnerRect, thickness: number): void {
  if (!findEntity(layout.levels, levelId)) {
    throw new CommandError(`Сущность ${levelId} не найдена`);
  }
  if (inner.width <= 0 || inner.depth <= 0) {
    throw new CommandError('Размеры комнаты должны быть больше нуля');
  }
  if (!Number.isInteger(thickness) || thickness <= 0) {
    throw new CommandError(`Толщина ${String(thickness)} мм должна быть целой и положительной`);
  }
}

/** Стороны против часовой стрелки: нижняя, правая, верхняя, левая. */
function rectSides({ x, y, width, depth }: InnerRect): Side[] {
  return [
    { across: 'y', outward: -1, face: y, from: x, to: x + width },
    { across: 'x', outward: 1, face: x + width, from: y, to: y + depth },
    { across: 'y', outward: 1, face: y + depth, from: x, to: x + width },
    { across: 'x', outward: -1, face: x, from: y, to: y + depth },
  ];
}

function getSide(inner: InnerRect, index: number): Side {
  const side = rectSides(inner)[index];
  if (!side) {
    throw new Error(`Нет стороны ${String(index)}`);
  }
  return side;
}

function rectCenter({ x, y, width, depth }: InnerRect): Point {
  return { x: x + width / 2, y: y + depth / 2 };
}

/**
 * Ось стены стороны. Грань существующей стены на стороне — общая стена: её ось и толщина.
 * Иначе своя стена снаружи; ось округляется до мм, поэтому при нечётной толщине грань
 * сходит на полмиллиметра.
 */
function resolveSide(runs: readonly WallRun[], side: Side, thickness: number): ResolvedSide {
  const shared = runs.find(
    (run) =>
      run.across === side.across &&
      Math.abs(run.line - (side.face + (side.outward * run.wall.thickness) / 2)) <=
        FACE_TOLERANCE &&
      overlap(run, side) > FACE_TOLERANCE,
  );
  return shared
    ? { ...side, line: shared.line, thickness: shared.wall.thickness, shared: true }
    : {
        ...side,
        line: Math.round(side.face + (side.outward * thickness) / 2),
        thickness,
        shared: false,
      };
}

/** Своя стена стороны не должна наползать телом на параллельную стену рядом. */
function requireClearSides(runs: readonly WallRun[], sides: readonly ResolvedSide[]): void {
  for (const side of sides.filter(({ shared }) => !shared)) {
    const clash = runs.some(
      (run) =>
        run.across === side.across &&
        run.line !== side.line &&
        Math.abs(run.line - side.line) <
          (side.thickness + run.wall.thickness) / 2 - FACE_TOLERANCE &&
        overlap(run, side) > FACE_TOLERANCE,
    );
    if (clash) {
      throw new CommandError('Новая стена наползает на существующую');
    }
  }
}

/** Отрезок оси стороны между осями соседних сторон. */
function sideSpan(sides: readonly ResolvedSide[], side: ResolvedSide): [number, number] {
  const ends = sides.filter(({ across }) => across !== side.across).map(({ line }) => line);
  return [Math.min(...ends), Math.max(...ends)];
}

function overlap(run: WallRun, side: Side): number {
  return Math.min(run.to, side.to) - Math.max(run.from, side.from);
}

function pointOn(across: Axis, line: number, along: number): Point {
  return across === 'x' ? { x: line, y: along } : { x: along, y: line };
}

function alongOf(across: Axis, point: Point): number {
  return across === 'x' ? point.y : point.x;
}

/** Стены этажа вдоль осей плана. Наклонные стены конструктор не делит и не продолжает. */
export function wallRuns(layout: Layout, levelId: string): WallRun[] {
  return Object.values(layout.walls).flatMap((wall): WallRun[] => {
    const start = findEntity(layout.vertices, wall.start);
    const end = findEntity(layout.vertices, wall.end);
    if (start?.levelId !== levelId || end?.levelId !== levelId) {
      return [];
    }
    const across: Axis | undefined = start.x === end.x ? 'x' : start.y === end.y ? 'y' : undefined;
    if (!across) {
      return [];
    }
    const [a, b] = [alongOf(across, start), alongOf(across, end)];
    return [{ wall, across, line: start[across], from: Math.min(a, b), to: Math.max(a, b) }];
  });
}

function vertexAt(layout: Layout, levelId: string, point: Point): Vertex | undefined {
  return Object.values(layout.vertices).find(
    (vertex) => vertex.levelId === levelId && vertex.x === point.x && vertex.y === point.y,
  );
}

/**
 * Прямоугольник не должен залезать в чужую комнату, и внутри него не должно быть стен.
 * Стены из `allowed` — те, что пристройка уберёт.
 */
function requireFree(
  layout: Layout,
  levelId: string,
  inner: InnerRect,
  allowed: ReadonlySet<string>,
): void {
  // Допуск: соседняя грань может разойтись со стороной на миллиметр.
  const margin = FACE_TOLERANCE + 1;
  const box = {
    minX: inner.x + margin,
    minY: inner.y + margin,
    maxX: inner.x + inner.width - margin,
    maxY: inner.y + inner.depth - margin,
  };
  for (const room of Object.values(layout.rooms)) {
    if (
      roomLevel(layout, room).id === levelId &&
      clippedArea(roomInnerPolygon(layout, room), box) > 0
    ) {
      throw new CommandError('Комната залезает на другую комнату');
    }
  }
  for (const wall of Object.values(layout.walls)) {
    const start = getEntity(layout.vertices, wall.start);
    const end = getEntity(layout.vertices, wall.end);
    if (start.levelId !== levelId || allowed.has(wall.id)) {
      continue;
    }
    // Тело стены, а не только ось: грань стены может зайти внутрь, когда ось снаружи.
    const grow = wall.thickness / 2;
    const body = {
      minX: box.minX - grow,
      minY: box.minY - grow,
      maxX: box.maxX + grow,
      maxY: box.maxY + grow,
    };
    if (crossesBox(start, end, body)) {
      throw new CommandError('Внутри комнаты оказалась стена');
    }
  }
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Площадь части многоугольника внутри прямоугольника, мм². */
function clippedArea(polygon: readonly Point[], box: Box): number {
  const clipped = [
    { point: { x: box.minX, y: 0 }, normal: { x: 1, y: 0 } },
    { point: { x: box.maxX, y: 0 }, normal: { x: -1, y: 0 } },
    { point: { x: 0, y: box.minY }, normal: { x: 0, y: 1 } },
    { point: { x: 0, y: box.maxY }, normal: { x: 0, y: -1 } },
  ].reduce<Point[]>(
    (current, { point, normal }) => clipPolygonToHalfPlane(current, point, normal),
    [...polygon],
  );
  return clipped.length < 3 ? 0 : polygonArea(clipped);
}

/** Заходит ли отрезок внутрь прямоугольника, а не только касается его края (Лианг — Барски). */
function crossesBox(a: Point, b: Point, box: Box): boolean {
  let [enter, leave] = [0, 1];
  const delta = { x: b.x - a.x, y: b.y - a.y };
  const bounds: [number, number][] = [
    [-delta.x, a.x - box.minX],
    [delta.x, box.maxX - a.x],
    [-delta.y, a.y - box.minY],
    [delta.y, box.maxY - a.y],
  ];
  for (const [p, q] of bounds) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
    } else if (p < 0) {
      enter = Math.max(enter, q / p);
    } else {
      leave = Math.min(leave, q / p);
    }
  }
  if (enter > leave) {
    return false;
  }
  const t = (enter + leave) / 2;
  const middle = { x: a.x + delta.x * t, y: a.y + delta.y * t };
  return middle.x > box.minX && middle.x < box.maxX && middle.y > box.minY && middle.y < box.maxY;
}

/**
 * Стены по осям сторон, кроме `skip`. Сначала углы встают в стены, на которые попали,
 * потом каждый не занятый стеной отрезок стороны между узлами получает свою стену.
 */
function buildWalls(
  build: Builder,
  levelId: string,
  sides: readonly ResolvedSide[],
  skip?: number,
): void {
  const corners = cyclicPairs(sides).map(([previous, next]) =>
    previous.across === 'x'
      ? { x: previous.line, y: next.line }
      : { x: next.line, y: previous.line },
  );
  for (const corner of corners) {
    splitAt(build, levelId, corner);
  }

  sides.forEach((side, index) => {
    if (index === skip) {
      return;
    }
    const [from, to] = sideSpan(sides, side);
    const inside = Object.values(build.layout.vertices)
      .filter((vertex) => vertex.levelId === levelId && vertex[side.across] === side.line)
      .map((vertex) => alongOf(side.across, vertex))
      .filter((along) => along > from && along < to);
    const stops = [...new Set([from, ...inside, to])].toSorted((a, b) => a - b);
    for (const [a, b] of stops.slice(1).map((stop, i) => [stops[i] ?? stop, stop] as const)) {
      const covered = wallRuns(build.layout, levelId).some(
        (run) =>
          run.across === side.across && run.line === side.line && run.from <= a && run.to >= b,
      );
      if (covered) {
        continue;
      }
      const ref = (along: number): VertexRef => {
        const point = pointOn(side.across, side.line, along);
        return vertexAt(build.layout, levelId, point)?.id ?? point;
      };
      build.run(
        addWall({
          levelId,
          start: ref(a),
          end: ref(b),
          thickness: side.thickness,
          loadBearing: false,
        }),
      );
    }
  });
}

/** Узел в точке: если точка внутри стены по оси плана, стена делится в ней. */
function splitAt(build: Builder, levelId: string, point: Point): void {
  if (vertexAt(build.layout, levelId, point)) {
    return;
  }
  const run = wallRuns(build.layout, levelId).find((candidate) => {
    const along = alongOf(candidate.across, point);
    return (
      candidate.line === point[candidate.across] && along > candidate.from && along < candidate.to
    );
  });
  if (run) {
    const start = getEntity(build.layout.vertices, run.wall.start);
    const offset = Math.abs(alongOf(run.across, point) - alongOf(run.across, start));
    build.run(splitWall(run.wall.id, offset));
  }
}

/** Убирает стены на оси стороны в пределах `span` и узлы, которые остались без стен. */
function removeSpan(
  build: Builder,
  levelId: string,
  side: ResolvedSide,
  [from, to]: [number, number],
): void {
  const { layout } = build;
  const walls = wallRuns(layout, levelId)
    .filter(
      (run) =>
        run.across === side.across && run.line === side.line && run.from >= from && run.to <= to,
    )
    .map(({ wall }) => wall);
  const ids = new Set(walls.map(({ id }) => id));
  const used = [
    ...Object.values(layout.openings).map(({ wallId }) => wallId),
    ...Object.values(layout.routes).flatMap((route) =>
      route.surface === 'wall' ? [route.wallId] : [],
    ),
    ...Object.values(layout.outlets).flatMap((outlet) =>
      outlet.surface === 'wall' ? [outlet.wallId] : [],
    ),
    ...Object.values(layout.collectors).map(({ wallId }) => wallId),
    ...Object.values(layout.photos).flatMap(({ anchor }) =>
      anchor?.surface === 'wall' ? [anchor.wallId] : [],
    ),
  ];
  if (used.some((wallId) => ids.has(wallId))) {
    throw new CommandError('На убираемом участке стены есть проём, инженерия или фото');
  }

  const remaining = Object.values(layout.walls).filter(({ id }) => !ids.has(id));
  const orphans = [...new Set(walls.flatMap(({ start, end }) => [start, end]))]
    .filter((id) => !remaining.some(({ start, end }) => start === id || end === id))
    .map((id) => getEntity(layout.vertices, id));
  build.push([
    ...walls.map((wall) => removed('walls', wall)),
    ...orphans.map((vertex) => removed('vertices', vertex)),
  ]);
}

/** Узлы на линии `across = const`, связанные с `seeds` стенами вдоль этой линии. */
function lineChain(
  layout: Layout,
  levelId: string,
  across: Axis,
  seeds: readonly Vertex[],
): Vertex[] {
  const runs = wallRuns(layout, levelId).filter((run) => run.across === across);
  const found = new Map(seeds.map((vertex) => [vertex.id, vertex]));
  const queue = [...seeds];
  for (let vertex = queue.pop(); vertex !== undefined; vertex = queue.pop()) {
    for (const { wall } of runs) {
      const other =
        wall.start === vertex.id ? wall.end : wall.end === vertex.id ? wall.start : undefined;
      if (other !== undefined && !found.has(other)) {
        const next = getEntity(layout.vertices, other);
        found.set(other, next);
        queue.push(next);
      }
    }
  }
  return [...found.values()];
}
