import type { Photo, Point } from '@pps/model';
import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import {
  frameRadius,
  photoResiduals,
  residualReportText,
  summarizeResiduals,
  type PhotoResiduals,
} from './residuals';

/** Фото пола студии сверху: 1 пиксель — 10 мм, ось Y фото вниз. */
const pixelOf = ({ x, y }: Point) => ({ x: x / 10, y: (4000 - y) / 10 });

const floorPhoto = (points: { at: Point; shift?: Point }[]): Photo => ({
  id: 'p1',
  image: 'f1',
  width: 600,
  height: 400,
  name: 'IMG_1.jpg',
  anchor: {
    surface: 'floor',
    levelId: 'first',
    points: points.map(({ at, shift }) => {
      const pixel = pixelOf(at);
      return { at, pixel: shift ? { x: pixel.x + shift.x, y: pixel.y + shift.y } : pixel };
    }),
  },
});

const corners = [
  { x: 100, y: 100 },
  { x: 5900, y: 100 },
  { x: 5900, y: 3900 },
  { x: 100, y: 3900 },
  { x: 3000, y: 100 },
  { x: 3000, y: 3900 },
  { x: 100, y: 2000 },
  { x: 5900, y: 2000 },
].map((at) => ({ at }));

describe('frameRadius', () => {
  it('0 в центре кадра, 1 в углу', () => {
    expect(frameRadius({ x: 300, y: 200 }, 600, 400)).toBe(0);
    expect(frameRadius({ x: 0, y: 0 }, 600, 400)).toBe(1);
    expect(frameRadius({ x: 600, y: 200 }, 600, 400)).toBeCloseTo(300 / Math.hypot(300, 200));
  });
});

describe('photoResiduals', () => {
  it('без привязки и по четырём точкам невязок нет', () => {
    const layout = createStudioLayout();
    expect(photoResiduals(layout, { ...floorPhoto([]), anchor: undefined })).toBeUndefined();
    expect(photoResiduals(layout, floorPhoto(corners.slice(0, 4)))).toBeUndefined();
  });

  it('точка не на своём узле в центре — худшая и в центре кадра', () => {
    const photo = floorPhoto([...corners, { at: { x: 3000, y: 2000 }, shift: { x: 8, y: 0 } }]);
    const report = photoResiduals(createStudioLayout(), photo);
    const worst = report?.points.find(({ residual }) => residual === report.worst);
    expect(report?.title).toBe('IMG_1.jpg · Пол · Кухня-гостиная');
    expect(report?.points).toHaveLength(9);
    expect(worst?.number).toBe(9);
    expect(worst?.radius).toBeLessThan(0.1);
    expect(report?.worst).toBeGreaterThan(30);
  });
});

const report = (points: [number, number][]): PhotoResiduals => ({
  photoId: 'p',
  title: 'IMG_1.jpg · Пол · Санузел',
  points: points.map(([residual, radius], index) => ({ number: index + 1, residual, radius })),
  worst: Math.max(...points.map(([residual]) => residual)),
});

describe('summarizeResiduals', () => {
  it('без выпрямленных фото — не с чем сравнить', () => {
    expect(summarizeResiduals([]).verdict).toMatch(/не с чем сравнить/);
  });

  it('всё в допуске', () => {
    const summary = summarizeResiduals([
      report([
        [5, 0.9],
        [12, 0.2],
      ]),
    ]);
    expect(summary).toMatchObject({ points: 2, edgeMean: 5, centerMean: 12, edgeBad: 0 });
    expect(summary.verdict).toMatch(/не мешает/);
  });

  it('невязки у края — похоже на ширик', () => {
    const summary = summarizeResiduals([
      report([
        [45, 0.9],
        [60, 0.8],
      ]),
      report([[8, 0.1]]),
    ]);
    expect(summary).toMatchObject({ photos: 2, edgeBad: 2, centerBad: 0, edgeMean: 52.5 });
    expect(summary.verdict).toMatch(/дисторсию ширика/);
  });

  it('сравнивает доли, а не число точек', () => {
    // У края 3 из 20 за допуском, в центре 2 из 2: хуже центр.
    const edge = Array.from({ length: 20 }, (_, index): [number, number] => [
      index < 3 ? 45 : 5,
      0.9,
    ]);
    const summary = summarizeResiduals([report([...edge, [50, 0.1], [40, 0.2]])]);
    expect(summary).toMatchObject({ edgeBad: 3, centerBad: 2 });
    expect(summary.verdict).toMatch(/не на своём узле/);
  });

  it('невязки в центре — точка не на узле', () => {
    expect(
      summarizeResiduals([
        report([
          [45, 0.1],
          [5, 0.9],
        ]),
      ]).verdict,
    ).toMatch(/не на своём узле/);
  });
});

describe('residualReportText', () => {
  it('итог и строка на фото с точками за допуском', () => {
    const reports = [
      report([
        [45, 0.9],
        [7, 0.2],
        [3, 0.5],
        [2, 0.7],
        [1, 0.3],
      ]),
    ];
    const text = residualReportText(reports, summarizeResiduals(reports));
    expect(text.split('\n')).toEqual([
      'Фото: 1, точек: 5.',
      'Средняя невязка: у края 24 мм, в центре 4 мм.',
      'За допуском 30 мм: у края 1, в центре 0.',
      'Точки за допуском в основном у края кадра: похоже на дисторсию ширика. Сравните фото 1× и 0,5×.',
      '- IMG_1.jpg · Пол · Санузел: 5 точек, до 45 мм (1: 45 мм, край)',
    ]);
  });
});
