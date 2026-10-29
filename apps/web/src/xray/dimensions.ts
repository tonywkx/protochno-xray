import { cyclicPairs, distance, type Point } from '@pps/model';

// Размеры трасс и выводов, как в паспорте: на стене — от ближнего угла грани и от чистого
// пола, на полу — до ближайших стен комнаты. Координаты — мм развёртки, ось Y вверх.

export interface Dimension {
  from: Point;
  to: Point;
  /** Длина размера в целых мм. На стене ниже чистого пола — отрицательная. */
  value: number;
}

/** Размеры точек на развёртке грани длиной `length`. */
export function wallDimensions(points: readonly Point[], length: number): Dimension[] {
  return unique(
    points.flatMap((point) => {
      const corner = point.x <= length / 2 ? 0 : length;
      return [
        {
          from: { x: corner, y: point.y },
          to: point,
          value: Math.round(Math.abs(point.x - corner)),
        },
        { from: { x: point.x, y: 0 }, to: point, value: Math.round(point.y) },
      ];
    }),
  );
}

/** Размеры точек на полу до ближайших стен комнаты `outline` по горизонтали и вертикали. */
export function floorDimensions(points: readonly Point[], outline: readonly Point[]): Dimension[] {
  return unique(
    points.flatMap((point) => {
      const hits = [
        nearer(point, cast(point, outline, 'x', -1), cast(point, outline, 'x', 1)),
        nearer(point, cast(point, outline, 'y', -1), cast(point, outline, 'y', 1)),
      ];
      return hits.flatMap((hit) =>
        hit ? [{ from: hit, to: point, value: Math.round(distance(hit, point)) }] : [],
      );
    }),
  );
}

/** Без нулевых размеров и без повторов одного размера у точек на одной прямой. */
function unique(dimensions: readonly Dimension[]): Dimension[] {
  const seen = new Set<string>();
  return dimensions.filter(({ from, to, value }) => {
    const horizontal = from.y === to.y;
    const key = horizontal
      ? `x:${String(from.x)}:${String(to.x)}`
      : `y:${String(from.y)}:${String(to.y)}`;
    if (value === 0 || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** Ближайшее пересечение луча из точки вдоль оси `axis` в сторону `sign` с контуром. */
function cast(
  point: Point,
  outline: readonly Point[],
  axis: 'x' | 'y',
  sign: 1 | -1,
): Point | undefined {
  const across = axis === 'x' ? 'y' : 'x';
  let best: Point | undefined;
  for (const [a, b] of cyclicPairs(outline)) {
    if (a[across] === b[across] || (a[across] - point[across]) * (b[across] - point[across]) > 0) {
      continue;
    }
    const t = (point[across] - a[across]) / (b[across] - a[across]);
    const along = a[axis] + (b[axis] - a[axis]) * t;
    const reach = (along - point[axis]) * sign;
    if (reach >= 0 && (!best || reach < Math.abs(best[axis] - point[axis]))) {
      best = axis === 'x' ? { x: along, y: point.y } : { x: point.x, y: along };
    }
  }
  return best;
}

function nearer(point: Point, a: Point | undefined, b: Point | undefined): Point | undefined {
  if (!a || !b) {
    return a ?? b;
  }
  return distance(a, point) <= distance(b, point) ? a : b;
}
