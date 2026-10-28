import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  areaScale,
  invertHomography,
  multiplyHomographies,
  residuals,
  solveHomography,
  type Homography,
  type PointPair,
} from './homography';
import type { Point } from './schema';

/** Фото стены 4000 × 3000 px под углом: стена 3000 × 2700 мм, пиксели → мм, ось Y фото вниз. */
const PERSPECTIVE: Homography = [0.9, 0.05, -120, -0.02, -1.1, 2900, 0.00004, 0.00002, 1];

const CORNERS: Point[] = [
  { x: 300, y: 250 },
  { x: 3700, y: 400 },
  { x: 3500, y: 2800 },
  { x: 450, y: 2600 },
];

function pairsThrough(h: Homography, pixels: readonly Point[]): PointPair[] {
  return pixels.map((from) => ({ from, to: applyHomography(h, from) }));
}

function expectClose(actual: Point, expected: Point, digits = 6) {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

describe('solveHomography', () => {
  it('по четырём точкам восстанавливает перспективу точно и в любой точке фото', () => {
    const h = solveHomography(pairsThrough(PERSPECTIVE, CORNERS));
    if (!h) {
      throw new Error('Гомография не найдена');
    }
    for (const pixel of [...CORNERS, { x: 2000, y: 1500 }, { x: 0, y: 0 }, { x: 4000, y: 3000 }]) {
      expectClose(applyHomography(h, pixel), applyHomography(PERSPECTIVE, pixel));
    }
  });

  it('переводит точки и в масштабе плана: пиксели в миллиметры', () => {
    const pairs: PointPair[] = [
      { from: { x: 0, y: 0 }, to: { x: 0, y: 2700 } },
      { from: { x: 3000, y: 0 }, to: { x: 3000, y: 2700 } },
      { from: { x: 3000, y: 2700 }, to: { x: 3000, y: 0 } },
      { from: { x: 0, y: 2700 }, to: { x: 0, y: 0 } },
    ];
    const h = solveHomography(pairs);
    if (!h) {
      throw new Error('Гомография не найдена');
    }
    expectClose(applyHomography(h, { x: 1500, y: 700 }), { x: 1500, y: 2000 });
  });

  it('по шести точкам с шумом — наименьшие квадраты: невязки малы, но не нулевые', () => {
    const pixels = [...CORNERS, { x: 2000, y: 300 }, { x: 1900, y: 2700 }];
    const noise = [3, -2, 1, -3, 2, -1];
    const pairs = pairsThrough(PERSPECTIVE, pixels).map(({ from, to }, index) => ({
      from,
      to: { x: to.x + (noise[index] ?? 0), y: to.y - (noise[index] ?? 0) },
    }));
    const h = solveHomography(pairs);
    if (!h) {
      throw new Error('Гомография не найдена');
    }
    const errors = residuals(h, pairs);
    expect(Math.max(...errors)).toBeLessThan(5);
    expect(Math.max(...errors)).toBeGreaterThan(0.1);
    // Внутри опорных точек перспектива почти та же.
    const center = { x: 2000, y: 1500 };
    const fitted = applyHomography(h, center);
    const exact = applyHomography(PERSPECTIVE, center);
    expect(Math.hypot(fitted.x - exact.x, fitted.y - exact.y)).toBeLessThan(5);
  });

  it('точки на двух вертикалях, по три на каждой, — не вырождение', () => {
    const pixels = [
      { x: 300, y: 250 },
      { x: 320, y: 1500 },
      { x: 340, y: 2700 },
      { x: 3700, y: 400 },
      { x: 3650, y: 1600 },
      { x: 3600, y: 2800 },
    ];
    const h = solveHomography(pairsThrough(PERSPECTIVE, pixels));
    if (!h) {
      throw new Error('Гомография не найдена');
    }
    expect(Math.max(...residuals(h, pairsThrough(PERSPECTIVE, pixels)))).toBeLessThan(1e-6);
  });

  it.each([
    ['меньше четырёх точек', CORNERS.slice(0, 3)],
    [
      'три из четырёх на одной прямой',
      [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 2000, y: 0 },
        { x: 500, y: 900 },
      ],
    ],
    ['все на одной прямой', [0, 1, 2, 3, 4].map((i) => ({ x: i * 500, y: i * 300 }))],
    ['совпадающие точки', [CORNERS[0], CORNERS[0], CORNERS[1], CORNERS[2]] as Point[]],
  ])('%s — гомографии нет', (_, pixels) => {
    expect(solveHomography(pairsThrough(PERSPECTIVE, pixels))).toBeUndefined();
  });

  it('три из четырёх целей на одной прямой — гомографии нет', () => {
    const targets = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 2000, y: 0 },
      { x: 1000, y: 1000 },
    ];
    expect(
      solveHomography(CORNERS.map((from, index) => ({ from, to: targets[index] as Point }))),
    ).toBeUndefined();
  });

  it('вывернутый четырёхугольник — не снимок плоскости, гомографии нет', () => {
    // Цели обходят квадрат «бантиком»: часть точек оказалась бы позади камеры.
    const targets = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 0, y: 1000 },
      { x: 1000, y: 1000 },
    ];
    expect(
      solveHomography(CORNERS.map((from, index) => ({ from, to: targets[index] as Point }))),
    ).toBeUndefined();
  });
});

describe('invertHomography и multiplyHomographies', () => {
  it('обратная возвращает точку на место, произведение — композиция', () => {
    const inverse = invertHomography(PERSPECTIVE);
    if (!inverse) {
      throw new Error('Обратной нет');
    }
    const pixel = { x: 1234, y: 2345 };
    expectClose(applyHomography(inverse, applyHomography(PERSPECTIVE, pixel)), pixel);
    expectClose(applyHomography(multiplyHomographies(inverse, PERSPECTIVE), pixel), pixel);

    const shift: Homography = [1, 0, 10, 0, 1, -20, 0, 0, 1];
    expectClose(
      applyHomography(multiplyHomographies(shift, PERSPECTIVE), pixel),
      (({ x, y }) => ({ x: x + 10, y: y - 20 }))(applyHomography(PERSPECTIVE, pixel)),
    );
  });

  it('у вырожденной матрицы обратной нет', () => {
    expect(invertHomography([1, 2, 3, 2, 4, 6, 0, 0, 1])).toBeUndefined();
  });
});

describe('areaScale', () => {
  it('знак — ориентация: отражение оси Y фото даёт минус', () => {
    expect(areaScale([2, 0, 0, 0, 3, 0, 0, 0, 1], { x: 5, y: 5 })).toBeCloseTo(6);
    expect(areaScale([1, 0, 0, 0, -1, 0, 0, 0, 1], { x: 5, y: 5 })).toBeCloseTo(-1);
    expect(areaScale(PERSPECTIVE, { x: 2000, y: 1500 })).toBeLessThan(0);
  });
});
