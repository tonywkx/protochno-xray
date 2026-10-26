import { describe, expect, it } from 'vitest';
import {
  createFloorGeometry,
  createSolidGeometry,
  toPlanPoint,
  toScenePosition,
} from './scene-geometry';

const rectangle = [
  { x: 0, y: -100 },
  { x: 4000, y: -100 },
  { x: 4000, y: 100 },
  { x: 0, y: 100 },
];

describe('toScenePosition', () => {
  it('переводит миллиметры в метры, отметку — в Y, север плана — в −Z', () => {
    expect(toScenePosition({ x: 1000, y: 2000 }, 3000)).toEqual([1, 3, -2]);
  });
});

describe('toPlanPoint', () => {
  it('обращает toScenePosition и округляет до миллиметра', () => {
    const [x, , z] = toScenePosition({ x: 1250, y: -730 }, 3000);
    expect(toPlanPoint({ x, z })).toEqual({ x: 1250, y: -730 });
    expect(toPlanPoint({ x: 1.2346, z: -0.0004 })).toEqual({ x: 1235, y: 0 });
  });

  it('не возвращает −0', () => {
    expect(Object.is(toPlanPoint({ x: -0.0001, z: 0.0001 }).x, 0)).toBe(true);
    expect(Object.is(toPlanPoint({ x: -0.0001, z: 0.0001 }).y, 0)).toBe(true);
  });
});

describe('createSolidGeometry', () => {
  it('ставит призму на отметку этажа и выдавливает вверх', () => {
    const geometry = createSolidGeometry({ polygon: rectangle, bottom: 900, top: 2400 }, 3000);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    expect(box?.min.toArray().map(round)).toEqual([0, 3.9, -0.1]);
    expect(box?.max.toArray().map(round)).toEqual([4, 5.4, 0.1]);
  });
});

describe('createFloorGeometry', () => {
  it('кладёт пол на отметку лицом вверх', () => {
    const geometry = createFloorGeometry(rectangle, 0);
    const normals = geometry.getAttribute('normal');
    expect(round(normals.getY(0))).toBe(1);
    geometry.computeBoundingBox();
    expect(round(geometry.boundingBox?.min.y ?? NaN)).toBe(0);
    expect(round(geometry.boundingBox?.max.y ?? NaN)).toBe(0);
  });
});

/** Округление до миллиметра в метрах: без шума float и −0. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}
