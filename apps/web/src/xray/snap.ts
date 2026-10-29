import { distance, type Point } from '@pps/model';

// Привязка точки трассы на развёртке стены или пола. Трубы идут по горизонтали и вертикали,
// упираются в углы, в пол и в другие трубы. Все расстояния — мм развёртки.

export interface TraceSnapOptions {
  /** Узлы, в которые точка встаёт целиком: точки трасс, выводы, углы грани. */
  nodes: readonly Point[];
  /** Прямые x = const и y = const, к которым тянется точка: края грани, чистый пол. */
  lines: { x: readonly number[]; y: readonly number[] };
  /** Предыдущая точка трассы: от неё отрезок выпрямляется по осям. */
  from?: Point;
  /** Радиус привязки. */
  radius: number;
}

/** Отклонение от оси, которое ещё выпрямляется: тангенс 10°. */
const AXIS_TOLERANCE = Math.tan((10 * Math.PI) / 180);

/** Свободная координата округляется до шага, мм: замеры у мастера с точностью до сантиметра. */
export const TRACE_GRID = 10;

export function snapTrace(raw: Point, { nodes, lines, from, radius }: TraceSnapOptions): Point {
  let node: Point | undefined;
  for (const candidate of nodes) {
    if (
      distance(candidate, raw) <= radius &&
      (!node || distance(candidate, raw) < distance(node, raw))
    ) {
      node = candidate;
    }
  }
  if (node) {
    return node;
  }

  if (!from) {
    return { x: snapAxis(raw.x, lines.x, radius), y: snapAxis(raw.y, lines.y, radius) };
  }
  const dx = Math.abs(raw.x - from.x);
  const dy = Math.abs(raw.y - from.y);
  const lockX = dx <= dy * AXIS_TOLERANCE;
  const lockY = !lockX && dy <= dx * AXIS_TOLERANCE;
  return {
    x: lockX ? from.x : snapAxis(raw.x, lines.x, radius),
    y: lockY ? from.y : snapAxis(raw.y, lines.y, radius),
  };
}

function snapAxis(value: number, lines: readonly number[], radius: number): number {
  let best: number | undefined;
  for (const line of lines) {
    if (
      Math.abs(line - value) <= radius &&
      (best === undefined || Math.abs(line - value) < Math.abs(best - value))
    ) {
      best = line;
    }
  }
  return best ?? Math.round(value / TRACE_GRID) * TRACE_GRID;
}
