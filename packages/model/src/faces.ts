import { cross, dot, perpendicular, subtract } from './geometry';
import { getEntity, wallEndpoints } from './layout';
import type { Layout, Point, Wall, WallSide } from './schema';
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
  const part = face.parts.findLast((candidate) => candidate.start <= s) ?? face.parts[0];
  return { wallId: part.wallId, side: part.side, u: part.u + part.direction * (s - part.start) };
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
