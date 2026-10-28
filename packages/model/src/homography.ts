import type { Point } from './schema';

// Гомография — проективное отображение плоскости на плоскость (ADR 0006): переводит пиксели
// фото стены или пола в миллиметры поверхности. Матрица 3 × 3 по строкам: точка (x, y)
// переходит в ((h0·x + h1·y + h2) / w, (h3·x + h4·y + h5) / w), где w = h6·x + h7·y + h8.

export type Homography = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** Опорная пара: точка `from` переходит в `to`. */
export interface PointPair {
  from: Point;
  to: Point;
}

/** Меньше четырёх пар гомографию не задают. */
export const MIN_HOMOGRAPHY_PAIRS = 4;

/** Порог вырождения в нормированных координатах: там величины порядка единицы. */
const EPSILON = 1e-9;

/**
 * Гомография, которая переводит `from` каждой пары в `to`: по четырём парам — точно, по большему
 * числу — наименьшими квадратами (нормированный DLT). undefined — пар меньше четырёх, точки
 * вырождены (совпадают, три из четырёх на одной прямой) или пары не снимок плоскости:
 * часть точек оказалась бы позади камеры. Знак выбран так, что `w > 0` во всех `from`.
 */
export function solveHomography(pairs: readonly PointPair[]): Homography | undefined {
  if (pairs.length < MIN_HOMOGRAPHY_PAIRS) {
    return undefined;
  }
  // Нормировка Хартли: центр точек в нуле, среднее расстояние до него √2.
  // Без неё пиксели в тысячах и их произведения портят точность решения.
  const source = similarityToUnit(pairs.map(({ from }) => from));
  const target = similarityToUnit(pairs.map(({ to }) => to));
  if (!source || !target) {
    return undefined;
  }

  // Неизвестные — h0…h7 при h8 = 1: центр нормированных `from` лежит среди видимых точек
  // и не уходит в бесконечность. Каждая пара даёт два уравнения, по ним — нормальные уравнения.
  const normal = Array.from({ length: 8 }, () => new Array<number>(9).fill(0));
  const addRow = (row: readonly number[], value: number) => {
    for (let i = 0; i < 8; i++) {
      const equation = normal[i] as number[];
      for (let j = 0; j < 8; j++) {
        equation[j] = (equation[j] as number) + (row[i] as number) * (row[j] as number);
      }
      equation[8] = (equation[8] as number) + (row[i] as number) * value;
    }
  };
  for (const { from, to } of pairs) {
    const { x, y } = applyHomography(source.forward, from);
    const { x: X, y: Y } = applyHomography(target.forward, to);
    addRow([x, y, 1, 0, 0, 0, -x * X, -y * X], X);
    addRow([0, 0, 0, x, y, 1, -x * Y, -y * Y], Y);
  }
  const solution = solveLinearSystem(normal);
  if (!solution) {
    return undefined;
  }
  const normalized = [...solution, 1] as unknown as Homography;
  // Три точки на прямой при неколлинеарных целях дают решение, которое сжимает прямую в точку.
  if (Math.abs(determinant(normalized)) < EPSILON) {
    return undefined;
  }
  const h = multiplyHomographies(target.inverse, multiplyHomographies(normalized, source.forward));

  const weights = pairs.map(({ from }) => weight(h, from));
  const scale = Math.hypot(...h);
  const sign = Math.sign(weights[0] ?? 0);
  if (weights.some((w) => Math.sign(w) !== sign || Math.abs(w) / scale < EPSILON)) {
    return undefined;
  }
  return h.map((value) => (sign * value) / scale) as unknown as Homography;
}

/** Образ точки. Где `w = 0`, точка уходит в бесконечность и координаты не конечны. */
export function applyHomography(h: Homography, { x, y }: Point): Point {
  const w = weight(h, { x, y });
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

/** Знаменатель `w` в точке. Больше нуля — точка перед камерой, если гомография из solveHomography. */
export function weight(h: Homography, { x, y }: Point): number {
  return h[6] * x + h[7] * y + h[8];
}

/**
 * Обратная гомография с тем же знаком `w` у соответствующих точек; undefined — матрица вырождена.
 * Близость к вырождению не проверяем: у пиксельных матриц элементы разного порядка,
 * а гомографии из solveHomography уже проверены в нормированных координатах.
 */
export function invertHomography(h: Homography): Homography | undefined {
  const det = determinant(h);
  if (det === 0 || !Number.isFinite(det)) {
    return undefined;
  }
  const [a, b, c, d, e, f, g, k, l] = h;
  const adjugate = [
    e * l - f * k,
    c * k - b * l,
    b * f - c * e,
    f * g - d * l,
    a * l - c * g,
    c * d - a * f,
    d * k - e * g,
    b * g - a * k,
    a * e - b * d,
  ];
  // Делим на |det| в степени 1/3 с его знаком: масштаб около единицы, а w сохраняет знак.
  const factor = Math.cbrt(det);
  return adjugate.map((value) => value / factor) as unknown as Homography;
}

/** Произведение `a · b`: сначала `b`, потом `a`. */
export function multiplyHomographies(a: Homography, b: Homography): Homography {
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8] = a;
  const [b0, b1, b2, b3, b4, b5, b6, b7, b8] = b;
  return [
    a0 * b0 + a1 * b3 + a2 * b6,
    a0 * b1 + a1 * b4 + a2 * b7,
    a0 * b2 + a1 * b5 + a2 * b8,
    a3 * b0 + a4 * b3 + a5 * b6,
    a3 * b1 + a4 * b4 + a5 * b7,
    a3 * b2 + a4 * b5 + a5 * b8,
    a6 * b0 + a7 * b3 + a8 * b6,
    a6 * b1 + a7 * b4 + a8 * b7,
    a6 * b2 + a7 * b5 + a8 * b8,
  ];
}

/**
 * Во сколько раз гомография растягивает площадь у точки. Знак — ориентация:
 * меньше нуля — образ зеркальный, например ось Y фото вниз, а ось поверхности вверх.
 */
export function areaScale(h: Homography, point: Point): number {
  return determinant(h) / weight(h, point) ** 3;
}

/** Расстояния от образа `from` до `to` для каждой пары, в единицах `to`. */
export function residuals(h: Homography, pairs: readonly PointPair[]): number[] {
  return pairs.map(({ from, to }) => {
    const image = applyHomography(h, from);
    return Math.hypot(image.x - to.x, image.y - to.y);
  });
}

function determinant([a, b, c, d, e, f, g, k, l]: Homography): number {
  return a * (e * l - f * k) - b * (d * l - f * g) + c * (d * k - e * g);
}

/** Подобие, которое переводит центр точек в ноль, а среднее расстояние до него — в √2. */
function similarityToUnit(
  points: readonly Point[],
): { forward: Homography; inverse: Homography } | undefined {
  const cx = points.reduce((sum, { x }) => sum + x, 0) / points.length;
  const cy = points.reduce((sum, { y }) => sum + y, 0) / points.length;
  const spread = points.reduce((sum, { x, y }) => sum + Math.hypot(x - cx, y - cy), 0);
  if (spread === 0) {
    return undefined;
  }
  const s = (Math.SQRT2 * points.length) / spread;
  return {
    forward: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1],
    inverse: [1 / s, 0, cx, 0, 1 / s, cy, 0, 0, 1],
  };
}

/**
 * Решение системы n × n по расширенной матрице n × (n + 1) методом Гаусса с выбором
 * главного элемента. undefined — система вырождена. Матрицу портит.
 */
function solveLinearSystem(augmented: number[][]): number[] | undefined {
  const n = augmented.length;
  const largest = Math.max(...augmented.flatMap((row) => row.slice(0, n).map(Math.abs)));
  for (let column = 0; column < n; column++) {
    let pivot = column;
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(at(augmented, row, column)) > Math.abs(at(augmented, pivot, column))) {
        pivot = row;
      }
    }
    if (Math.abs(at(augmented, pivot, column)) <= EPSILON * largest) {
      return undefined;
    }
    [augmented[column], augmented[pivot]] = [
      augmented[pivot] as number[],
      augmented[column] as number[],
    ];
    const lead = augmented[column] as number[];
    for (let row = column + 1; row < n; row++) {
      const current = augmented[row] as number[];
      const factor = (current[column] as number) / (lead[column] as number);
      for (let k = column; k <= n; k++) {
        current[k] = (current[k] as number) - factor * (lead[k] as number);
      }
    }
  }
  const solution = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = at(augmented, row, n);
    for (let k = row + 1; k < n; k++) {
      sum -= at(augmented, row, k) * (solution[k] as number);
    }
    solution[row] = sum / at(augmented, row, row);
  }
  return solution;
}

function at(matrix: readonly (readonly number[])[], row: number, column: number): number {
  return (matrix[row] as readonly number[])[column] as number;
}
