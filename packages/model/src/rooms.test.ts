import { describe, expect, it } from 'vitest';
import { signedArea } from './geometry';
import { getEntity } from './layout';
import { findEnclosure, roomAt, roomInnerPolygon, roomNetArea } from './rooms';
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

/** Контур с первого по алфавиту узла: сравнение не зависит от того, откуда начат обход. */
function fromFirst(ids: readonly string[] | undefined): string[] | undefined {
  if (!ids) {
    return undefined;
  }
  const first = ids.indexOf(ids.toSorted()[0] ?? '');
  return [...ids.slice(first), ...ids.slice(0, first)];
}

/** Две комнаты 3000 × 4000 через общую стену b–e. */
function createTwoRooms(): Layout {
  return createWallLayout(
    { a: [0, 0], b: [3000, 0], c: [6000, 0], d: [6000, 4000], e: [3000, 4000], f: [0, 4000] },
    {
      ab: ['a', 'b'],
      bc: ['b', 'c'],
      cd: ['c', 'd'],
      de: ['d', 'e'],
      ef: ['e', 'f'],
      fa: ['f', 'a'],
      be: ['b', 'e'],
    },
  );
}

describe('findEnclosure', () => {
  it('находит контур вокруг точки против часовой стрелки', () => {
    const layout = createTwoRooms();
    const ids = findEnclosure(layout, 'first', { x: 1000, y: 1000 });

    expect(fromFirst(ids)).toEqual(['a', 'b', 'e', 'f']);
    const polygon = (ids ?? []).map((id) => getEntity(layout.vertices, id));
    expect(signedArea(polygon)).toBeGreaterThan(0);
  });

  it('у каждой комнаты за общей стеной свой контур', () => {
    expect(fromFirst(findEnclosure(createTwoRooms(), 'first', { x: 4000, y: 1000 }))).toEqual([
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('проходит через узел Т-примыкания и не замечает огрызок перегородки', () => {
    const layout = createWallLayout(
      { a: [0, 0], b: [6000, 0], c: [6000, 4000], m: [3000, 4000], d: [0, 4000], s: [3000, 2500] },
      {
        ab: ['a', 'b'],
        bc: ['b', 'c'],
        cm: ['c', 'm'],
        md: ['m', 'd'],
        da: ['d', 'a'],
        ms: ['m', 's'],
      },
    );

    expect(fromFirst(findEnclosure(layout, 'first', { x: 3000, y: 3000 }))).toEqual([
      'a',
      'b',
      'c',
      'm',
      'd',
    ]);
  });

  it('обходит шахту в углу и находит её саму', () => {
    // Шахта 1000 × 1000 в углу c, примыкает к стенам узлами p и r.
    const layout = createWallLayout(
      {
        a: [0, 0],
        b: [4000, 0],
        r: [4000, 3000],
        c: [4000, 4000],
        p: [3000, 4000],
        d: [0, 4000],
        q: [3000, 3000],
      },
      {
        ab: ['a', 'b'],
        br: ['b', 'r'],
        rc: ['r', 'c'],
        cp: ['c', 'p'],
        pd: ['p', 'd'],
        da: ['d', 'a'],
        pq: ['p', 'q'],
        qr: ['q', 'r'],
      },
    );

    expect(fromFirst(findEnclosure(layout, 'first', { x: 1000, y: 1000 }))).toEqual([
      'a',
      'b',
      'r',
      'q',
      'p',
      'd',
    ]);
    expect(fromFirst(findEnclosure(layout, 'first', { x: 3500, y: 3500 }))).toEqual([
      'c',
      'p',
      'q',
      'r',
    ]);
  });

  it('не находит контур, если стены не замкнуты', () => {
    const layout = createTwoRooms();
    delete layout.walls.fa;

    expect(findEnclosure(layout, 'first', { x: 1000, y: 1000 })).toBeUndefined();
    expect(fromFirst(findEnclosure(layout, 'first', { x: 4000, y: 1000 }))).toEqual([
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('не находит контур снаружи стен и на другом этаже', () => {
    const layout = createTwoRooms();

    expect(findEnclosure(layout, 'first', { x: 7000, y: 1000 })).toBeUndefined();
    expect(findEnclosure(layout, 'second', { x: 1000, y: 1000 })).toBeUndefined();
  });

  it('отказывает, если контур проходит через узел дважды', () => {
    // Стена a–w соединяет внешний контур с отдельным квадратом w–x–y–z посередине.
    const layout = createWallLayout(
      {
        a: [0, 0],
        b: [6000, 0],
        c: [6000, 6000],
        d: [0, 6000],
        w: [2000, 2000],
        x: [4000, 2000],
        y: [4000, 4000],
        z: [2000, 4000],
      },
      {
        ab: ['a', 'b'],
        bc: ['b', 'c'],
        cd: ['c', 'd'],
        da: ['d', 'a'],
        wx: ['w', 'x'],
        xy: ['x', 'y'],
        yz: ['y', 'z'],
        zw: ['z', 'w'],
        aw: ['a', 'w'],
      },
    );

    expect(findEnclosure(layout, 'first', { x: 1000, y: 3000 })).toBeUndefined();
    expect(fromFirst(findEnclosure(layout, 'first', { x: 3000, y: 3000 }))).toEqual([
      'w',
      'x',
      'y',
      'z',
    ]);
  });
});

describe('findEnclosure и стены без общего узла', () => {
  it('отказывает, если контур пересекает стена', () => {
    // Квадраты наложены углами, их стены пересекаются без узлов.
    const layout = createWallLayout(
      {
        a: [0, 0],
        b: [4000, 0],
        c: [4000, 4000],
        d: [0, 4000],
        e: [2000, 2000],
        f: [6000, 2000],
        g: [6000, 6000],
        h: [2000, 6000],
      },
      {
        ab: ['a', 'b'],
        bc: ['b', 'c'],
        cd: ['c', 'd'],
        da: ['d', 'a'],
        ef: ['e', 'f'],
        fg: ['f', 'g'],
        gh: ['g', 'h'],
        he: ['h', 'e'],
      },
    );

    expect(findEnclosure(layout, 'first', { x: 1000, y: 1000 })).toBeUndefined();
    delete layout.walls.ef;
    delete layout.walls.he;
    expect(fromFirst(findEnclosure(layout, 'first', { x: 1000, y: 1000 }))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });
});

describe('roomAt', () => {
  it('находит комнату под точкой', () => {
    const layout = createStudioLayout();

    expect(roomAt(layout, 'first', { x: 3000, y: 2000 })?.id).toBe('studio');
    expect(roomAt(layout, 'first', { x: 7000, y: 2000 })).toBeUndefined();
    expect(roomAt(layout, 'second', { x: 3000, y: 2000 })).toBeUndefined();
  });

  it('из вложенных комнат выбирает меньшую', () => {
    const layout = createTwoRooms();
    layout.rooms.all = { id: 'all', kind: 'other', boundary: ['a', 'c', 'd', 'f'] };
    layout.rooms.left = { id: 'left', kind: 'bedroom', boundary: ['a', 'b', 'e', 'f'] };

    expect(roomAt(layout, 'first', { x: 1000, y: 1000 })?.id).toBe('left');
    expect(roomAt(layout, 'first', { x: 4000, y: 1000 })?.id).toBe('all');
  });
});
