import type { Point, Underlay } from './schema';

/** Прямоугольник картинки на плане, мм: левый нижний и правый верхний углы. Не округляется. */
export interface UnderlayRect {
  min: Point;
  max: Point;
}

export function underlayRect({ origin, width, height, scale }: Underlay): UnderlayRect {
  return {
    min: { x: origin.x, y: origin.y - height * scale },
    max: { x: origin.x + width * scale, y: origin.y },
  };
}
