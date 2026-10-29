import { wallRuns, type Axis, type InnerRect, type Layout, type Point } from '@pps/model';

// Где встанет прямоугольник конструктора комнат: по центру под курсором, а у стен
// стороны прилипают к их граням. Грань снаружи комнаты — общая стена с соседом,
// грань изнутри — пристройка. Все расстояния — мм плана.

/** Новая комната или пристройка к комнате за стеной. */
export type PlanMode = 'room' | 'extend';

export interface RectSize {
  /** Чистый размер по X плана. */
  width: number;
  /** Чистый размер по Y плана. */
  depth: number;
}

/** Грань стены вдоль оси плана: прямая `across = line` на отрезке `from`–`to` вдоль неё. */
interface FaceLine {
  across: Axis;
  line: number;
  from: number;
  to: number;
  /** Где тело стены относительно грани: +1 — в сторону роста координаты. */
  wall: 1 | -1;
}

/**
 * Прямоугольник под курсором; каждая ось прилипает к ближайшей грани в пределах `radius`.
 * Новая комната прилипает краем к грани, за которой снаружи стена, пристройка — к грани,
 * чья стена окажется внутри неё и уберётся.
 */
export function placeRect(
  layout: Layout,
  levelId: string,
  cursor: Point,
  size: RectSize,
  radius: number,
  mode: PlanMode,
): InnerRect {
  const faces = faceLines(layout, levelId);
  const x = snapAxis(faces, 'x', cursor.x - size.width / 2, size.width, mode, {
    from: cursor.y - size.depth / 2 - radius,
    to: cursor.y + size.depth / 2 + radius,
    radius,
  });
  // Вторая ось ищет грани уже у прилипшего по первой прямоугольника.
  const y = snapAxis(faces, 'y', cursor.y - size.depth / 2, size.depth, mode, {
    from: x - radius,
    to: x + size.width + radius,
    radius,
  });
  return { x: Math.round(x), y: Math.round(y), ...size };
}

/** Начало стороны по оси после прилипания ближнего или дальнего края к грани. */
function snapAxis(
  faces: readonly FaceLine[],
  across: Axis,
  start: number,
  length: number,
  mode: PlanMode,
  near: { from: number; to: number; radius: number },
): number {
  // У ближнего края наружу — убывание координаты, у дальнего — рост.
  const edges = [
    { at: start, outward: -1 },
    { at: start + length, outward: 1 },
  ];
  let best: number | undefined;
  for (const face of faces) {
    if (face.across !== across || face.to < near.from || face.from > near.to) {
      continue;
    }
    for (const { at, outward } of edges) {
      const fits = mode === 'room' ? face.wall === outward : face.wall === -outward;
      const shift = face.line - at;
      if (
        fits &&
        Math.abs(shift) <= near.radius &&
        (best === undefined || Math.abs(shift) < Math.abs(best))
      ) {
        best = shift;
      }
    }
  }
  return start + (best ?? 0);
}

/** Обе грани каждой стены этажа вдоль осей плана. */
function faceLines(layout: Layout, levelId: string): FaceLine[] {
  return wallRuns(layout, levelId).flatMap(({ wall, across, line, from, to }) => {
    const half = wall.thickness / 2;
    return [
      { across, line: line - half, from, to, wall: 1 as const },
      { across, line: line + half, from, to, wall: -1 as const },
    ];
  });
}
