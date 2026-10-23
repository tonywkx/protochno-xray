import { describe, expect, it } from 'vitest';
import { distance, isSelfIntersecting, polygonArea } from './geometry';
import { getEntity } from './layout';
import type { Point } from './schema';
import { createStudioLayout, createWallLayout } from './test-fixtures';
import { wallFootprints, wallFrame, type WallFootprint } from './walls';

/** Координаты с округлением до микрона: ожидания читаются как точки, без шума float и −0. */
function coordinates(points: readonly Point[]): [number, number][] {
  return points.map(({ x, y }) => [roundToMicron(x), roundToMicron(y)]);
}

function roundToMicron(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}

function footprintOf(footprints: Map<string, WallFootprint>, wallId: string): WallFootprint {
  const footprint = footprints.get(wallId);
  if (!footprint) {
    throw new Error(`Нет контура стены ${wallId}`);
  }
  return footprint;
}

/** Сумма площадей контуров равна площади фигуры, только если стены не перекрываются и нет щелей. */
function totalArea(footprints: Map<string, WallFootprint>): number {
  return [...footprints.values()].reduce((sum, { polygon }) => sum + polygonArea(polygon), 0);
}

describe('wallFrame', () => {
  it('направляет ось от начала стены к концу, нормаль — влево', () => {
    const layout = createStudioLayout();
    expect(wallFrame(layout, getEntity(layout.walls, 'east'))).toEqual({
      origin: { x: 6000, y: 0 },
      direction: { x: 0, y: 1 },
      leftNormal: { x: -1, y: 0 },
      length: 4000,
    });
  });
});

describe('wallFootprints', () => {
  it('у отдельной стены торцы на концах', () => {
    const layout = createWallLayout({ a: [0, 0], b: [1000, 0] }, { wall: ['a', 'b'] });
    expect(coordinates(footprintOf(wallFootprints(layout), 'wall').polygon)).toEqual([
      [0, -100],
      [1000, -100],
      [1000, 100],
      [0, 100],
    ]);
  });

  it('в углу сводит стены по биссектрисе и проходит через узел', () => {
    const footprint = footprintOf(wallFootprints(createStudioLayout()), 'south');
    expect(coordinates(footprint.polygon)).toEqual([
      [-100, -100],
      [6100, -100],
      [6000, 0],
      [5900, 100],
      [100, 100],
      [0, 0],
    ]);
  });

  it('стены замкнутого контура покрывают его без щелей и наложений', () => {
    // Наружный прямоугольник 6200 × 4200 минус внутренний 5800 × 3800.
    expect(totalArea(wallFootprints(createStudioLayout()))).toBeCloseTo(4_000_000);
  });

  it('в Т-примыкании стены сходятся без щели посередине', () => {
    const layout = createWallLayout(
      { o: [0, 0], e: [1000, 0], w: [-1000, 0], n: [0, 1000] },
      { east: ['o', 'e'], west: ['w', 'o'], north: ['o', 'n'] },
    );
    const footprints = wallFootprints(layout);

    expect(coordinates(footprintOf(footprints, 'east').polygon)).toEqual([
      [0, -100],
      [1000, -100],
      [1000, 100],
      [100, 100],
      [0, 0],
    ]);
    // Горизонтальная полоса 2000 × 200 и вертикальная 200 × 900 над ней.
    expect(totalArea(footprints)).toBeCloseTo(580_000);
  });

  it('на одной прямой стены разной толщины стыкуются ступенькой', () => {
    const layout = createWallLayout(
      { a: [0, 0], m: [1000, 0], b: [2000, 0] },
      { thin: ['a', 'm', 200], thick: ['m', 'b', 400] },
    );
    const footprints = wallFootprints(layout);
    const thin = footprintOf(footprints, 'thin');
    const thick = footprintOf(footprints, 'thick');

    expect(coordinates([thin.endLeft, thin.endRight])).toEqual([
      [1000, 100],
      [1000, -100],
    ]);
    expect(coordinates([thick.startLeft, thick.startRight])).toEqual([
      [1000, 200],
      [1000, -200],
    ]);
    expect(totalArea(footprints)).toBeCloseTo(600_000);
  });

  it('при остром угле не уносит угол дальше предела', () => {
    // Стены расходятся примерно на 10°: общий угол оказался бы в 1,1 м от узла.
    const layout = createWallLayout(
      { o: [0, 0], a: [1000, 0], b: [985, 174] },
      { first: ['o', 'a'], second: ['o', 'b'] },
    );

    for (const footprint of wallFootprints(layout).values()) {
      expect(distance(footprint.startLeft, { x: 0, y: 0 })).toBeLessThanOrEqual(400);
      expect(distance(footprint.startRight, { x: 0, y: 0 })).toBeLessThanOrEqual(400);
    }
  });

  it('не выносит угол за дальний конец короткой стены', () => {
    // Возврат 50 мм при толщине 200: внутренний угол лёг бы в 100 мм от узла.
    const layout = createWallLayout(
      { o: [0, 0], e: [1000, 0], s: [0, 50] },
      { long: ['o', 'e'], stub: ['o', 's'] },
    );
    const stub = footprintOf(wallFootprints(layout), 'stub');
    expect(isSelfIntersecting(stub.polygon)).toBe(false);
  });

  it('пропускает стены нулевой длины, не задевая соседей', () => {
    const layout = createStudioLayout();
    layout.walls.stub = { ...getEntity(layout.walls, 'south'), id: 'stub', end: 'a' };
    const footprints = wallFootprints(layout);

    expect(footprints.has('stub')).toBe(false);
    expect(totalArea(footprints)).toBeCloseTo(4_000_000);
  });
});
