import type { Point, WallSolid } from '@pps/model';
import { ExtrudeGeometry, Shape, ShapeGeometry, Vector2 } from 'three/webgpu';

// Переход из плана в сцену по ADR 0001: точка (x, y) на отметке e — это (x, e, −y) / 1000.
// Контуры строятся в плоскости XY и поворачиваются на −90° вокруг X: (x, y, z) → (x, z, −y),
// так выдавливание по Z становится высотой.

const METERS_PER_MILLIMETER = 0.001;

export function toMeters(millimeters: number): number {
  return millimeters * METERS_PER_MILLIMETER;
}

/** Точка плана на отметке `elevation`, мм, в координатах сцены, м. */
export function toScenePosition(point: Point, elevation: number): [number, number, number] {
  return [toMeters(point.x), toMeters(elevation), -toMeters(point.y)];
}

/** Точка плана, целые мм, под точкой сцены, м. Обратно к `toScenePosition`, высота отбрасывается. */
export function toPlanPoint(scenePoint: { x: number; z: number }): Point {
  // `+ 0` превращает −0 в 0.
  return {
    x: Math.round(scenePoint.x / METERS_PER_MILLIMETER) + 0,
    y: Math.round(-scenePoint.z / METERS_PER_MILLIMETER) + 0,
  };
}

/**
 * Призма стены в координатах сцены. `elevation` — отметка пола этажа, мм.
 * Группа 0 у `ExtrudeGeometry` — верх и низ, группа 1 — боковые грани.
 */
export function createSolidGeometry(solid: WallSolid, elevation: number): ExtrudeGeometry {
  const geometry = new ExtrudeGeometry(toShape(solid.polygon), {
    depth: toMeters(solid.top - solid.bottom),
    bevelEnabled: false,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, toMeters(elevation + solid.bottom), 0);
  return geometry;
}

/** Плоский пол по контуру на плане, лицом вверх. */
export function createFloorGeometry(polygon: readonly Point[], elevation: number): ShapeGeometry {
  const geometry = new ShapeGeometry(toShape(polygon));
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, toMeters(elevation), 0);
  return geometry;
}

function toShape(polygon: readonly Point[]): Shape {
  return new Shape(polygon.map(({ x, y }) => new Vector2(toMeters(x), toMeters(y))));
}
