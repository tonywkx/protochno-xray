import type { Point } from '@pps/model';
import type { Bounds } from '../photos/frame';

// Лист паспорта (ADR 0007): A4 альбомом, точки PDF с началом в левом нижнем углу.
// Чертёж в мм модели вписывается в поле листа в круглом масштабе, как на бумажном чертеже.

/** A4 альбомом, pt. */
export const PAGE = { width: 841.89, height: 595.28 };

/** Точек PDF в миллиметре бумаги. */
export const PT_PER_MM = 72 / 25.4;

/** Прямоугольник листа, pt. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Масштабы строительных чертежей: знаменатель 1:N. */
export const SCALES: readonly number[] = [10, 20, 25, 50, 75, 100, 200];

export interface Fit {
  /** Знаменатель масштаба 1:N. */
  denominator: number;
  /** Точек листа в мм модели. */
  scale: number;
  /** Точка модели на листе, pt. */
  toPage: (point: Point) => Point;
}

/**
 * Самый крупный круглый масштаб, в котором чертёж `bounds` помещается в `area`, по центру поля.
 * Не влез и в 1:200 — масштаб по размеру поля, знаменатель округлён вверх.
 */
export function fitDrawing(bounds: Bounds, area: Area): Fit {
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);
  const exact = Math.max(width / area.width, height / area.height) * PT_PER_MM;
  const denominator = SCALES.find((candidate) => candidate >= exact) ?? Math.ceil(exact);
  const scale = PT_PER_MM / denominator;
  const left = area.x + (area.width - width * scale) / 2 - bounds.minX * scale;
  const bottom = area.y + (area.height - height * scale) / 2 - bounds.minY * scale;
  return {
    denominator,
    scale,
    toPage: ({ x, y }) => ({ x: left + x * scale, y: bottom + y * scale }),
  };
}

/** Самый большой прямоугольник с пропорциями `width × height` по центру `area`. */
export function fitImage(width: number, height: number, area: Area): Area {
  const factor = Math.min(area.width / width, area.height / height);
  const fitted = { width: width * factor, height: height * factor };
  return {
    x: area.x + (area.width - fitted.width) / 2,
    y: area.y + (area.height - fitted.height) / 2,
    ...fitted,
  };
}
