import { add, cross, dot, perpendicular, roundMillimeters, scale, subtract } from './geometry';
import { getEntity, wallEndpoints } from './layout';
import type { Layout, Point, UVPoint, Wall, WallSide } from './schema';
import { wallFootprints, wallFrame, type WallFootprint, type WallFrame } from './walls';

// Грани стен и замеры чек-листа съёмки (ADR 0005).
//
// Мастер стоит лицом к стене и меряет по грани: длину — от левого угла, высоты — от чистого
// пола. Модель хранит точку стороны стены как (u, v): u — по оси от начального узла,
// v — от чистого пола. Высоты совпадают, длины переводит грань: она начинается в углу
// контура стены, а не в узле, и может тянуться через несколько стен на одной прямой.

/** Участок оси, напротив которого лежит сторона стены: `u` краёв у начального и у конечного узла, мм. */
export interface SideRange {
  from: number;
  to: number;
}

/** На внутреннем углу сторона короче оси, на внешнем — длиннее, на свободном конце обрывается в узле. */
export function sideRange(footprint: WallFootprint, frame: WallFrame, side: WallSide): SideRange {
  const along = (corner: Point) => dot(subtract(corner, frame.origin), frame.direction);
  return side === 'left'
    ? { from: along(footprint.startLeft), to: along(footprint.endLeft) }
    : { from: along(footprint.startRight), to: along(footprint.endRight) };
}

/** Участок грани — сторона одной стены. */
export interface FacePart {
  wallId: string;
  side: WallSide;
  /** От левого угла грани до левого края участка, мм. */
  start: number;
  length: number;
  /** `u` левого края участка. */
  u: number;
  /** Как меняется `u` слева направо: на правой стороне растёт, на левой убывает. */
  direction: 1 | -1;
}

/**
 * Грань — плоский участок стены в одной комнате, от угла до угла. Это стороны стен
 * одной толщины на одной прямой, пока в узел между ними не упирается стена с той же стороны.
 */
export interface WallFace {
  /** Слева направо, если стоять лицом к грани. */
  parts: [FacePart, ...FacePart[]];
  length: number;
}

/** Грань, в которую входит сторона `side` стены `wallId`. */
export function wallFace(layout: Layout, wallId: string, side: WallSide): WallFace {
  const footprints = wallFootprints(layout);
  const first: WallSideRef = { wall: getEntity(layout.walls, wallId), side };
  const sides = [
    ...walkFace(layout, first, 'left').toReversed(),
    first,
    ...walkFace(layout, first, 'right'),
  ];

  let start = 0;
  const parts = sides.map(({ wall, side: partSide }): FacePart => {
    const footprint = footprints.get(wall.id);
    if (!footprint) {
      throw new Error(`Стена ${wall.id} нулевой длины`);
    }
    const { from, to } = sideRange(footprint, wallFrame(layout, wall), partSide);
    const part: FacePart =
      partSide === 'right'
        ? { wallId: wall.id, side: partSide, start, length: to - from, u: from, direction: 1 }
        : { wallId: wall.id, side: partSide, start, length: to - from, u: to, direction: -1 };
    start += part.length;
    return part;
  });
  return { parts: parts as WallFace['parts'], length: start };
}

/** Точка стороны стены в `s` мм от левого угла грани. За краями грани продолжается крайний участок. */
export function faceToWall(
  face: WallFace,
  s: number,
): { wallId: string; side: WallSide; u: number } {
  const part = face.parts[partIndexAt(face, s)] ?? face.parts[0];
  return { wallId: part.wallId, side: part.side, u: alongPart(part, s) };
}

/** Сколько мм от левого угла грани до точки `u` стороны стены; undefined — сторона не из этой грани. */
export function wallToFace(
  face: WallFace,
  wallId: string,
  side: WallSide,
  u: number,
): number | undefined {
  const part = face.parts.find(
    (candidate) => candidate.wallId === wallId && candidate.side === side,
  );
  return part && part.start + part.direction * (u - part.u);
}

/**
 * `u` стороны стены в `s` мм от левого угла грани; за краями участка продолжается его прямая.
 * undefined — сторона не из этой грани.
 */
export function faceToSide(
  face: WallFace,
  wallId: string,
  side: WallSide,
  s: number,
): number | undefined {
  const part = face.parts.find(
    (candidate) => candidate.wallId === wallId && candidate.side === side,
  );
  return part && alongPart(part, s);
}

/** Точка плоскости стороны `side` в `u` мм от начального узла по оси, координаты плана. */
export function sideToPlan(layout: Layout, wall: Wall, side: WallSide, u: number): Point {
  const frame = wallFrame(layout, wall);
  const half = side === 'left' ? wall.thickness / 2 : -wall.thickness / 2;
  return add(add(frame.origin, scale(frame.direction, u)), scale(frame.leftNormal, half));
}

/** Сторона стены, с которой лежит точка плана; на оси — левая. */
export function sideOf(layout: Layout, wall: Wall, point: Point): WallSide {
  const frame = wallFrame(layout, wall);
  return dot(subtract(point, frame.origin), frame.leftNormal) >= 0 ? 'left' : 'right';
}

/** Кусок ломаной грани на стороне одной стены. */
export interface FacePiece {
  wallId: string;
  side: WallSide;
  points: UVPoint[];
}

/**
 * Ломаная на грани в замерах `(s, v)` — по куску на сторону каждой стены, в `(u, v)` и целых мм.
 * На стыке участков ломаная режется: точка на стыке кончает один кусок и начинает следующий.
 * Точки за краями грани уходят в крайние участки. Куски без отрезка ненулевой длины отбрасываются.
 */
export function splitAlongFace(face: WallFace, points: readonly Point[]): FacePiece[] {
  const [first, ...rest] = points;
  if (!first) {
    return [];
  }
  const pieces: { part: number; points: Point[] }[] = [];
  let current = { part: partIndexAt(face, first.x), points: [first] };
  let previous = first;
  for (const point of rest) {
    const target = partIndexAt(face, point.x);
    while (current.part !== target) {
      // Стык к следующему участку в сторону точки: начало правого из двух.
      const step = target > current.part ? 1 : -1;
      const boundary = face.parts[step === 1 ? current.part + 1 : current.part]?.start ?? 0;
      const t = (boundary - previous.x) / (point.x - previous.x);
      const cut = { x: boundary, y: previous.y + (point.y - previous.y) * t };
      current.points.push(cut);
      pieces.push(current);
      current = { part: current.part + step, points: [cut] };
    }
    current.points.push(point);
    previous = point;
  }
  pieces.push(current);

  return pieces.flatMap(({ part: index, points: piece }) => {
    const part = face.parts[index] ?? face.parts[0];
    const converted: UVPoint[] = [];
    for (const { x: s, y: v } of piece) {
      const point = {
        u: roundMillimeters(alongPart(part, s)),
        v: roundMillimeters(v),
      };
      const last = converted.at(-1);
      if (!last || last.u !== point.u || last.v !== point.v) {
        converted.push(point);
      }
    }
    return converted.length < 2
      ? []
      : [{ wallId: part.wallId, side: part.side, points: converted }];
  });
}

/** Номер участка грани под точкой `s`; левее грани — первый. */
function partIndexAt(face: WallFace, s: number): number {
  return Math.max(
    0,
    face.parts.findLastIndex(({ start }) => start <= s),
  );
}

/** `u` в `s` мм от левого угла грани по прямой участка `part`. */
function alongPart(part: FacePart, s: number): number {
  return part.u + part.direction * (s - part.start);
}

interface WallSideRef {
  wall: Wall;
  side: WallSide;
}

/** Продолжение грани за стороной `from` в направлении `toward`, от ближнего участка к дальнему. */
function walkFace(layout: Layout, from: WallSideRef, toward: 'left' | 'right'): WallSideRef[] {
  const found: WallSideRef[] = [];
  const visited = new Set([from.wall.id]);
  for (let next = nextAlongFace(layout, from, toward); next;) {
    if (visited.has(next.wall.id)) {
      break;
    }
    visited.add(next.wall.id);
    found.push(next);
    next = nextAlongFace(layout, next, toward);
  }
  return found;
}

/** Соседний участок грани через узел стены; undefined — грань кончается в углу или торце. */
function nextAlongFace(
  layout: Layout,
  { wall, side }: WallSideRef,
  toward: 'left' | 'right',
): WallSideRef | undefined {
  const [start, end] = wallEndpoints(layout, wall);
  // Лицом к правой стороне начальный узел слева, лицом к левой — справа.
  const [vertex, far] = (side === 'right') === (toward === 'left') ? [start, end] : [end, start];
  const onward = subtract(vertex, far);
  // Нормаль из стороны в комнату. Сравнения точные: узлы в целых мм.
  const facing = perpendicular(side === 'left' ? subtract(end, start) : subtract(start, end));

  let next: WallSideRef | undefined;
  for (const neighbour of Object.values(layout.walls)) {
    if (
      neighbour.id === wall.id ||
      (neighbour.start !== vertex.id && neighbour.end !== vertex.id)
    ) {
      continue;
    }
    const [neighbourStart, neighbourEnd] = wallEndpoints(layout, neighbour);
    const away =
      neighbour.start === vertex.id
        ? subtract(neighbourEnd, neighbourStart)
        : subtract(neighbourStart, neighbourEnd);
    if (dot(away, facing) > 0) {
      // Стена со стороны грани — угол комнаты.
      return undefined;
    }
    if (
      cross(onward, away) === 0 &&
      dot(onward, away) > 0 &&
      neighbour.thickness === wall.thickness
    ) {
      const sameDirection = dot(subtract(end, start), subtract(neighbourEnd, neighbourStart)) > 0;
      next = { wall: neighbour, side: sameDirection ? side : side === 'left' ? 'right' : 'left' };
    }
  }
  return next;
}
