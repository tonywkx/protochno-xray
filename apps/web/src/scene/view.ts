import { normalize, underlayRect, type Layout, type Point } from '@pps/model';

/**
 * Охват раскладки, мм: центр и радиус описанной окружности вокруг узлов и подложек на плане,
 * верх самого высокого этажа.
 */
export interface LayoutBounds {
  center: Point;
  radius: number;
  top: number;
}

/** Доля окна, которую раскладка занимает при первом показе. */
const FIT_FILL = 0.85;

export function layoutBounds(layout: Layout): LayoutBounds {
  const points: Point[] = [
    ...Object.values(layout.vertices),
    ...Object.values(layout.underlays).flatMap((underlay) => {
      const { min, max } = underlayRect(underlay);
      return [min, max];
    }),
  ];
  const top = Math.max(
    0,
    ...Object.values(layout.levels).map((level) => level.elevation + level.height),
  );
  if (points.length === 0) {
    return { center: { x: 0, y: 0 }, radius: 0, top };
  }
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  return {
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    radius: Math.hypot(maxX - minX, maxY - minY) / 2,
    top,
  };
}

/**
 * Масштаб ортографической камеры, пикселей на метр, при котором круг радиусом
 * `radiusMeters > 0` помещается в окно. Проекция круга при любом повороте не больше его самого.
 */
export function fitZoom(viewport: { width: number; height: number }, radiusMeters: number): number {
  return (Math.min(viewport.width, viewport.height) * FIT_FILL) / (2 * radiusMeters);
}

/** Горизонтальное направление взгляда на плане по направлению камеры в сцене (`z` сцены — это −`y` плана). */
export function planViewDirection(sceneDirection: { x: number; z: number }): Point {
  return normalize({ x: sceneDirection.x, y: -sceneDirection.z });
}
