import type { Point } from './schema';

const SQUARE_MM_IN_SQUARE_M = 1_000_000;

/** Расстояние между точками, мм. */
export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Знаковая площадь многоугольника по формуле шнурования, мм².
 * Положительна при обходе против часовой стрелки.
 */
export function signedArea(polygon: readonly Point[]): number {
  let doubledArea = 0;
  let previous = polygon.at(-1);
  for (const current of polygon) {
    if (previous) {
      doubledArea += previous.x * current.y - current.x * previous.y;
    }
    previous = current;
  }
  return doubledArea / 2;
}

/** Площадь многоугольника без учёта направления обхода, мм². */
export function polygonArea(polygon: readonly Point[]): number {
  return Math.abs(signedArea(polygon));
}

export function toSquareMeters(squareMillimeters: number): number {
  return squareMillimeters / SQUARE_MM_IN_SQUARE_M;
}
