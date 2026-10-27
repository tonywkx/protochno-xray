import type { Point } from './schema';

// Точки модели — целые миллиметры, а производные (углы стен, внутренние
// контуры) получаются дробными. Функции здесь работают с любыми.

const SQUARE_MM_IN_SQUARE_M = 1_000_000;

/** Синус угла, ниже которого прямые считаем параллельными. */
const PARALLEL_EPSILON = 1e-9;

/**
 * Насколько угол стыка может отойти от узла, в половинах толщины стены.
 * Как stroke-miterlimit в SVG, но вместо фаски стыки дальше предела обрываются торцами.
 */
export const MITER_LIMIT = 4;

/** Прямая через точку `point` вдоль единичного вектора `direction`. */
export interface Line {
  point: Point;
  direction: Point;
}

export function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function subtract(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(vector: Point, factor: number): Point {
  return { x: vector.x * factor, y: vector.y * factor };
}

export function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

/** Векторное произведение: больше нуля, если `b` левее `a`. */
export function cross(a: Point, b: Point): number {
  return a.x * b.y - a.y * b.x;
}

/** Вектор, повёрнутый на 90° против часовой стрелки. */
export function perpendicular(vector: Point): Point {
  return { x: -vector.y, y: vector.x };
}

export function normalize(vector: Point): Point {
  return scale(vector, 1 / Math.hypot(vector.x, vector.y));
}

/** Расстояние между точками, мм. */
export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Целые мм. `+ 0` превращает −0 в 0: иначе узел в (−0, 0) не равен (0, 0) при сравнении снимков. */
export function roundMillimeters(value: number): number {
  return Math.round(value) + 0;
}

export function roundPoint({ x, y }: Point): Point {
  return { x: roundMillimeters(x), y: roundMillimeters(y) };
}

export function isSamePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Пары соседних элементов по кругу: последний с первым, первый со вторым и так далее. */
export function cyclicPairs<T>(items: readonly T[]): [T, T][] {
  const pairs: [T, T][] = [];
  let previous = items.at(-1);
  for (const current of items) {
    if (previous !== undefined) {
      pairs.push([previous, current]);
    }
    previous = current;
  }
  return pairs;
}

/**
 * Знаковая площадь многоугольника по формуле шнурования, мм².
 * Положительна при обходе против часовой стрелки.
 */
export function signedArea(polygon: readonly Point[]): number {
  const doubledArea = cyclicPairs(polygon).reduce((sum, [from, to]) => sum + cross(from, to), 0);
  return doubledArea / 2;
}

/** Площадь многоугольника без учёта направления обхода, мм². */
export function polygonArea(polygon: readonly Point[]): number {
  return Math.abs(signedArea(polygon));
}

export function toSquareMeters(squareMillimeters: number): number {
  return squareMillimeters / SQUARE_MM_IN_SQUARE_M;
}

/** Точка пересечения прямых или `undefined`, если они параллельны. */
export function intersectLines(a: Line, b: Line): Point | undefined {
  const sine = cross(a.direction, b.direction);
  if (Math.abs(sine) < PARALLEL_EPSILON) {
    return undefined;
  }
  const along = cross(subtract(b.point, a.point), b.direction) / sine;
  return add(a.point, scale(a.direction, along));
}

/**
 * Часть многоугольника, где `dot(p − point, normal) ≥ 0` (алгоритм Сазерленда — Ходжмена).
 * Невыпуклый контур тоже годится: лишние рёбра ложатся на прямую отсечения и не дают площади.
 */
export function clipPolygonToHalfPlane(
  polygon: readonly Point[],
  point: Point,
  normal: Point,
): Point[] {
  const side = (vertex: Point) => dot(subtract(vertex, point), normal);
  const clipped: Point[] = [];

  for (const [previous, current] of cyclicPairs(polygon)) {
    const previousSide = side(previous);
    const currentSide = side(current);
    // Только строгое пересечение: вершина на прямой и так попадёт в результат, без дубля.
    if ((previousSide > 0 && currentSide < 0) || (previousSide < 0 && currentSide > 0)) {
      const t = previousSide / (previousSide - currentSide);
      clipped.push(add(previous, scale(subtract(current, previous), t)));
    }
    if (currentSide >= 0) {
      clipped.push(current);
    }
  }
  return clipped;
}

/** Есть ли у отрезков `ab` и `cd` общая точка, включая касание концом и наложение. */
export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const abToC = orientation(a, b, c);
  const abToD = orientation(a, b, d);
  const cdToA = orientation(c, d, a);
  const cdToB = orientation(c, d, b);

  if (abToC !== abToD && cdToA !== cdToB) {
    return true;
  }
  // Остались случаи, когда точка лежит на прямой другого отрезка.
  return (
    (abToC === 0 && isWithinBounds(c, a, b)) ||
    (abToD === 0 && isWithinBounds(d, a, b)) ||
    (cdToA === 0 && isWithinBounds(a, c, d)) ||
    (cdToB === 0 && isWithinBounds(b, c, d))
  );
}

/** Лежит ли точка на отрезке, не совпадая с его концами. */
export function isInsideSegment(point: Point, a: Point, b: Point): boolean {
  return (
    orientation(a, b, point) === 0 &&
    isWithinBounds(point, a, b) &&
    !isSamePoint(point, a) &&
    !isSamePoint(point, b)
  );
}

/** Пересекает ли контур сам себя: общая точка у двух несмежных рёбер. */
export function isSelfIntersecting(polygon: readonly Point[]): boolean {
  const edges = cyclicPairs(polygon);
  const lastIndex = edges.length - 1;

  return edges.some(([a, b], i) =>
    edges.some(([c, d], j) => {
      const adjacent = j <= i + 1 || (i === 0 && j === lastIndex);
      return !adjacent && segmentsIntersect(a, b, c, d);
    }),
  );
}

/**
 * Лежит ли точка внутри многоугольника: луч вправо пересекает контур нечётное число раз.
 * Для точки на самом контуре ответ любой.
 */
export function isPointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  return cyclicPairs(polygon).reduce((inside, [a, b]) => {
    // Ребро учитывается, если концы по разные стороны горизонтали точки; верхний конец не входит.
    if (a.y > point.y === b.y > point.y) {
      return inside;
    }
    const crossingX = a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x);
    return crossingX > point.x ? !inside : inside;
  }, false);
}

/** С какой стороны от прямой `ab` лежит `c`: 1 — слева, −1 — справа, 0 — на прямой. */
function orientation(a: Point, b: Point, c: Point): number {
  return Math.sign(cross(subtract(b, a), subtract(c, a)));
}

/** Лежит ли точка в прямоугольнике, натянутом на отрезок. Для точек на его прямой — на отрезке. */
function isWithinBounds(point: Point, a: Point, b: Point): boolean {
  return (
    point.x >= Math.min(a.x, b.x) &&
    point.x <= Math.max(a.x, b.x) &&
    point.y >= Math.min(a.y, b.y) &&
    point.y <= Math.max(a.y, b.y)
  );
}
