import { fitPhoto, MIN_HOMOGRAPHY_PAIRS, type Layout, type Photo } from '@pps/model';
import { RESIDUAL_TOLERANCE } from './status';
import { surfaceTitle } from './surface';

// Сводка невязок по фото проекта для пилота: мешает ли остаточная дисторсия ширика (ADR 0006).
// Дисторсия растёт к краю кадра, а ошибка мастера — точка не на своём узле — от места не зависит.

/** Удаление от центра кадра в долях полудиагонали, после которого точка у края. */
export const EDGE_RADIUS = 0.6;

export interface ResidualPoint {
  /** Номер опорной точки с единицы, как на развёртке. */
  number: number;
  /** Невязка, мм. */
  residual: number;
  /** От центра кадра: 0 — центр, 1 — угол кадра. */
  radius: number;
}

export interface PhotoResiduals {
  photoId: string;
  title: string;
  points: ResidualPoint[];
  worst: number;
}

/** Невязки выпрямленного фото. undefined — не выпрямлено или точек четыре: невязки нулевые. */
export function photoResiduals(layout: Layout, photo: Photo): PhotoResiduals | undefined {
  if (!photo.anchor) {
    return undefined;
  }
  const fit = fitPhoto(photo.anchor);
  if (fit.kind !== 'fitted' || fit.residuals.length <= MIN_HOMOGRAPHY_PAIRS) {
    return undefined;
  }
  const points = photo.anchor.points.map(({ pixel }, index) => ({
    number: index + 1,
    residual: fit.residuals[index] ?? 0,
    radius: frameRadius(pixel, photo.width, photo.height),
  }));
  return {
    photoId: photo.id,
    title: `${photo.name ?? 'Фото'} · ${surfaceTitle(layout, photo.anchor)}`,
    points,
    worst: Math.max(...points.map(({ residual }) => residual)),
  };
}

/** Удаление пикселя от центра кадра в долях полудиагонали. */
export function frameRadius(
  pixel: { x: number; y: number },
  width: number,
  height: number,
): number {
  return Math.hypot(pixel.x - width / 2, pixel.y - height / 2) / Math.hypot(width / 2, height / 2);
}

export interface ResidualSummary {
  photos: number;
  points: number;
  /** Средняя невязка у края и в центре кадра, мм. undefined — точек там нет. */
  edgeMean: number | undefined;
  centerMean: number | undefined;
  /** Точки за допуском у края и в центре. */
  edgeBad: number;
  centerBad: number;
  verdict: string;
}

/** Итог по всем фото: где копятся невязки и что это значит. */
export function summarizeResiduals(reports: readonly PhotoResiduals[]): ResidualSummary {
  const points = reports.flatMap((report) => report.points);
  const edge = points.filter(({ radius }) => radius > EDGE_RADIUS);
  const center = points.filter(({ radius }) => radius <= EDGE_RADIUS);
  const isBad = ({ residual }: ResidualPoint) => residual > RESIDUAL_TOLERANCE;
  const edgeBad = edge.filter(isBad).length;
  const centerBad = center.filter(isBad).length;
  return {
    photos: reports.length,
    points: points.length,
    edgeMean: mean(edge),
    centerMean: mean(center),
    edgeBad,
    centerBad,
    verdict: verdict(points.length, rate(edgeBad, edge.length), rate(centerBad, center.length)),
  };
}

/** Доля точек за допуском, от 0 до 1. Точек нет — 0. */
function rate(bad: number, total: number): number {
  return total === 0 ? 0 : bad / total;
}

/**
 * Сравниваем доли, а не число точек: у края их обычно больше. Ширик — когда у края
 * за допуском заметно чаще, чем в центре.
 */
function verdict(points: number, edgeRate: number, centerRate: number): string {
  if (points === 0) {
    return 'Пока не с чем сравнить: нужно фото, выпрямленное по пяти точкам и больше.';
  }
  if (edgeRate === 0 && centerRate === 0) {
    return `Все точки в допуске ${String(RESIDUAL_TOLERANCE)} мм: дисторсия ширика не мешает.`;
  }
  if (edgeRate > 2 * centerRate) {
    return 'Точки за допуском в основном у края кадра: похоже на дисторсию ширика. Сравните фото 1× и 0,5×.';
  }
  return 'Точки за допуском и в центре кадра: скорее точка не на своём узле, проверьте их.';
}

function mean(points: readonly ResidualPoint[]): number | undefined {
  return points.length === 0
    ? undefined
    : points.reduce((sum, { residual }) => sum + residual, 0) / points.length;
}

/** Сводка текстом для протокола пилота (`docs/xray/pilot-log.md`). */
export function residualReportText(
  reports: readonly PhotoResiduals[],
  summary: ResidualSummary,
): string {
  const millimeters = (value: number | undefined) =>
    value === undefined ? '—' : `${String(Math.round(value))} мм`;
  const lines = reports.map(({ title, points, worst }) => {
    const bad = points
      .filter(({ residual }) => residual > RESIDUAL_TOLERANCE)
      .map(
        ({ number, residual, radius }) =>
          `${String(number)}: ${String(Math.round(residual))} мм, ${radius > EDGE_RADIUS ? 'край' : 'центр'}`,
      );
    return `- ${title}: ${String(points.length)} точек, до ${String(Math.round(worst))} мм${bad.length > 0 ? ` (${bad.join('; ')})` : ''}`;
  });
  return [
    `Фото: ${String(summary.photos)}, точек: ${String(summary.points)}.`,
    `Средняя невязка: у края ${millimeters(summary.edgeMean)}, в центре ${millimeters(summary.centerMean)}.`,
    `За допуском ${String(RESIDUAL_TOLERANCE)} мм: у края ${String(summary.edgeBad)}, в центре ${String(summary.centerBad)}.`,
    summary.verdict,
    ...lines,
  ].join('\n');
}
