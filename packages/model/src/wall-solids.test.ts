import { describe, expect, it } from 'vitest';
import { polygonArea } from './geometry';
import { getEntity } from './layout';
import type { Layout, Opening } from './schema';
import { createStudioLayout, createWallLayout } from './test-fixtures';
import { wallSolids, type WallSolid } from './wall-solids';
import { wallFootprints } from './walls';

/** Стена 4 м вдоль оси X, толщина 200 мм, высота этажа 2700 мм. */
function createStraightWall(...openings: Omit<Opening, 'id' | 'wallId'>[]): Layout {
  const layout = createWallLayout({ a: [0, 0], b: [4000, 0] }, { wall: ['a', 'b'] });
  openings.forEach((opening, index) => {
    const id = `opening-${String(index)}`;
    layout.openings[id] = { ...opening, id, wallId: 'wall' } as Opening;
  });
  return layout;
}

function solidsOf(layout: Layout, wallId: string, topLimit?: number): WallSolid[] {
  const wall = getEntity(layout.walls, wallId);
  const footprint = wallFootprints(layout).get(wallId);
  if (!footprint) {
    throw new Error(`Нет контура стены ${wallId}`);
  }
  return wallSolids(layout, wall, footprint, topLimit);
}

/** Призма как `[минимальный X, максимальный X, низ, верх]` — для стен вдоль оси X. */
function spans(solids: readonly WallSolid[]): [number, number, number, number][] {
  return solids.map(({ polygon, bottom, top }) => {
    const xs = polygon.map(({ x }) => x);
    return [Math.min(...xs), Math.max(...xs), bottom, top];
  });
}

function volume(solids: readonly WallSolid[]): number {
  return solids.reduce(
    (sum, { polygon, bottom, top }) => sum + polygonArea(polygon) * (top - bottom),
    0,
  );
}

const windowOpening = {
  kind: 'window',
  offset: 1000,
  width: 1500,
  sill: 900,
  height: 1500,
} as const;

describe('wallSolids', () => {
  it('без проёмов — одна призма по контуру стены на всю высоту', () => {
    const layout = createStraightWall();
    const footprint = wallFootprints(layout).get('wall');
    expect(solidsOf(layout, 'wall')).toEqual([
      { polygon: footprint?.polygon, bottom: 0, top: 2700 },
    ]);
  });

  it('окно делит стену на простенки, подоконную часть и перемычку', () => {
    expect(spans(solidsOf(createStraightWall(windowOpening), 'wall'))).toEqual([
      [0, 1000, 0, 2700],
      [1000, 2500, 0, 900],
      [1000, 2500, 2400, 2700],
      [2500, 4000, 0, 2700],
    ]);
  });

  it('под дверью без порога призмы нет', () => {
    const door = {
      kind: 'door',
      offset: 500,
      width: 900,
      sill: 0,
      height: 2100,
      hinge: 'start',
      swing: 'left',
    } as const;
    expect(spans(solidsOf(createStraightWall(door), 'wall'))).toEqual([
      [0, 500, 0, 2700],
      [500, 1400, 2100, 2700],
      [1400, 4000, 0, 2700],
    ]);
  });

  it('проход на всю высоту разрывает стену', () => {
    const passage = { kind: 'passage', offset: 1000, width: 1000, sill: 0, height: 2700 } as const;
    expect(spans(solidsOf(createStraightWall(passage), 'wall'))).toEqual([
      [0, 1000, 0, 2700],
      [2000, 4000, 0, 2700],
    ]);
  });

  it('проёмы встык делят стену по общему краю', () => {
    const second = { ...windowOpening, offset: 2500, width: 1000 };
    expect(spans(solidsOf(createStraightWall(windowOpening, second), 'wall'))).toEqual([
      [0, 1000, 0, 2700],
      [1000, 2500, 0, 900],
      [1000, 2500, 2400, 2700],
      [2500, 3500, 0, 900],
      [2500, 3500, 2400, 2700],
      [3500, 4000, 0, 2700],
    ]);
  });

  it('у косой стены проём от торца не оставляет пустых призм', () => {
    const layout = createWallLayout({ a: [0, 0], b: [777, 3333] }, { wall: ['a', 'b'] });
    layout.openings.door = {
      id: 'door',
      wallId: 'wall',
      kind: 'passage',
      offset: 0,
      width: 1000,
      sill: 0,
      height: 2100,
    };
    const solids = solidsOf(layout, 'wall');
    expect(solids.map(({ bottom, top }) => [bottom, top])).toEqual([
      [2100, 2700],
      [0, 2700],
    ]);
  });

  it('срезанная ниже подоконника стена остаётся сплошной', () => {
    const layout = createStraightWall(windowOpening);
    const solids = solidsOf(layout, 'wall', 300);
    expect(solids.every(({ bottom, top }) => bottom === 0 && top === 300)).toBe(true);
    expect(volume(solids)).toBeCloseTo(4000 * 200 * 300);
  });

  it('сохраняет углы стыков и вычитает из объёма ровно проём', () => {
    const layout = createStudioLayout();
    const footprint = wallFootprints(layout).get('south');
    const solids = solidsOf(layout, 'south');

    expect(solids[0]?.polygon).toContainEqual({ x: -100, y: -100 });
    expect(solids.at(-1)?.polygon).toContainEqual({ x: 6100, y: -100 });
    const fullVolume = polygonArea(footprint?.polygon ?? []) * 2700;
    expect(volume(solids)).toBeCloseTo(fullVolume - 1500 * 200 * 1500);
  });
});
