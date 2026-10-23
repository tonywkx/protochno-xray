import { describe, expect, it } from 'vitest';
import { signedArea } from './geometry';
import { getEntity } from './layout';
import { roomInnerPolygon, roomNetArea } from './rooms';
import type { Layout } from './schema';
import { createStudioLayout, createWallLayout } from './test-fixtures';

function studioArea(layout: Layout): number {
  return roomNetArea(layout, getEntity(layout.rooms, 'studio'));
}

describe('roomNetArea', () => {
  it('считает площадь по внутренним граням стен', () => {
    // 6000 × 4000 по осям, стены 200 мм: внутри 5800 × 3800.
    expect(studioArea(createStudioLayout())).toBeCloseTo(22_040_000);
  });

  it('учитывает толщину каждой стены', () => {
    const layout = createStudioLayout();
    getEntity(layout.walls, 'west').thickness = 400;
    expect(studioArea(layout)).toBeCloseTo(5700 * 3800);
  });

  it('не сдвигает ребро без стены', () => {
    const layout = createStudioLayout();
    delete layout.walls.east;
    expect(studioArea(layout)).toBeCloseTo(5900 * 3800);
  });

  it('не зависит от направления обхода контура', () => {
    const layout = createStudioLayout();
    const studio = getEntity(layout.rooms, 'studio');
    studio.boundary.reverse();

    expect(roomNetArea(layout, studio)).toBeCloseTo(22_040_000);
    expect(signedArea(roomInnerPolygon(layout, studio))).toBeGreaterThan(0);
  });

  it('обходит внутренний угол Г-образной комнаты', () => {
    const layout = createWallLayout(
      { a: [0, 0], b: [4000, 0], c: [4000, 2000], d: [2000, 2000], e: [2000, 4000], f: [0, 4000] },
      {
        ab: ['a', 'b'],
        bc: ['b', 'c'],
        cd: ['c', 'd'],
        de: ['d', 'e'],
        ef: ['e', 'f'],
        fa: ['f', 'a'],
      },
    );
    layout.rooms.hall = { id: 'hall', kind: 'living', boundary: ['a', 'b', 'c', 'd', 'e', 'f'] };

    // Внизу 3800 × 1800, сверху 1800 × 2000.
    expect(roomNetArea(layout, getEntity(layout.rooms, 'hall'))).toBeCloseTo(
      3800 * 1800 + 1800 * 2000,
    );
  });

  it('делает ступеньку и при изломе почти на одной прямой', () => {
    // Узел c сдвинут на 1 мм — обычная погрешность обводки. Общий угол граней 100 и 200 мм
    // лёг бы в сотнях метров от узла b.
    const layout = createWallLayout(
      { a: [0, 0], b: [5000, 0], c: [10000, 1], d: [10000, 4000], e: [0, 4000] },
      { ab: ['a', 'b', 200], bc: ['b', 'c', 400], cd: ['c', 'd'], de: ['d', 'e'], ea: ['e', 'a'] },
    );
    layout.rooms.room = { id: 'room', kind: 'living', boundary: ['a', 'b', 'c', 'd', 'e'] };

    const area = roomNetArea(layout, getEntity(layout.rooms, 'room'));
    expect(Math.abs(area - (4900 * 3800 + 4900 * 3700))).toBeLessThan(10_000);
  });

  it('делает ступеньку там, где меняется толщина стены', () => {
    const layout = createWallLayout(
      { a: [0, 0], m: [3000, 0], b: [6000, 0], c: [6000, 4000], d: [0, 4000] },
      { am: ['a', 'm', 200], mb: ['m', 'b', 400], bc: ['b', 'c'], cd: ['c', 'd'], da: ['d', 'a'] },
    );
    layout.rooms.room = { id: 'room', kind: 'bedroom', boundary: ['a', 'm', 'b', 'c', 'd'] };
    const room = getEntity(layout.rooms, 'room');

    expect(roomInnerPolygon(layout, room)).toHaveLength(6);
    expect(roomNetArea(layout, room)).toBeCloseTo(2900 * 3800 + 2900 * 3700);
  });
});
