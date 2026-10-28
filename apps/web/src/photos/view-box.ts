import type { Point } from '@pps/model';

// Видимая область SVG при масштабировании колесом, щипком и сдвиге пальцем.

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Пределы ширины видимой области в единицах содержимого. */
export interface ZoomLimits {
  min: number;
  max: number;
}

/** Увеличение в `factor` раз вокруг точки `at`: она остаётся на том же месте экрана. */
export function zoomViewBox(view: ViewBox, at: Point, factor: number, limits: ZoomLimits): ViewBox {
  const width = Math.min(Math.max(view.width / factor, limits.min), limits.max);
  const ratio = width / view.width;
  return {
    x: at.x - (at.x - view.x) * ratio,
    y: at.y - (at.y - view.y) * ratio,
    width,
    height: view.height * ratio,
  };
}

/** Сдвиг содержимого на `delta` единиц: область сдвигается навстречу. */
export function panViewBox(view: ViewBox, delta: Point): ViewBox {
  return { ...view, x: view.x - delta.x, y: view.y - delta.y };
}

/** Область с полями `margin` от размера вокруг прямоугольника. */
export function viewBoxAround(view: ViewBox, margin: number): ViewBox {
  return {
    x: view.x - view.width * margin,
    y: view.y - view.height * margin,
    width: view.width * (1 + 2 * margin),
    height: view.height * (1 + 2 * margin),
  };
}
