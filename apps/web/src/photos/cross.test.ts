import { roundPoint } from '@pps/model';
import { createStudioLayout, createWallLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { crossPoint, crossRoom, distanceToWall, type FloorEdge } from './cross';

// Внутренний контур студии: 100…5900 × 100…3900 мм.
const bottom: FloorEdge = { from: { x: 100, y: 100 }, to: { x: 5900, y: 100 } };
const left: FloorEdge = { from: { x: 100, y: 3900 }, to: { x: 100, y: 100 } };

describe('crossRoom', () => {
  it('берёт две ближайшие стены комнаты под тапом', () => {
    expect(crossRoom(createStudioLayout(), 'first', { x: 600, y: 500 })?.walls).toEqual([
      bottom,
      left,
    ]);
  });

  it('пропускает параллельную стену, даже если она ближе', () => {
    // До низа 1700, до верха 2100, до левой 2800: вторая — левая, а не верхняя.
    expect(crossRoom(createStudioLayout(), 'first', { x: 2900, y: 1800 })?.walls).toEqual([
      bottom,
      left,
    ]);
  });

  it('в Г-образной комнате у внутреннего угла не берёт продолжение дальнего ребра', () => {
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
    layout.rooms = {
      l: {
        id: 'l',
        kind: 'living',
        boundary: ['a', 'b', 'c', 'd', 'e', 'f'],
        floorMaterial: 'oak-laminate',
      },
    };
    // Ребро внутреннего угла y = 1900 идёт от x = 1900 вправо: перпендикуляр из (1700, 2100)
    // на него не падает. Стены напротив — x = 1900 (200 мм) и верхняя y = 3900 (1800 мм).
    const walls = crossRoom(layout, 'first', { x: 1700, y: 2100 })?.walls;
    expect(walls?.map(({ from, to }) => [roundPoint(from), roundPoint(to)])).toEqual([
      [
        { x: 1900, y: 1900 },
        { x: 1900, y: 3900 },
      ],
      [
        { x: 1900, y: 3900 },
        { x: 100, y: 3900 },
      ],
    ]);
  });

  it('вне комнаты и на другом этаже — undefined', () => {
    expect(crossRoom(createStudioLayout(), 'first', { x: -500, y: 500 })).toBeUndefined();
    expect(crossRoom(createStudioLayout(), 'attic', { x: 600, y: 500 })).toBeUndefined();
  });
});

describe('distanceToWall', () => {
  it('меряет по перпендикуляру к прямой стены', () => {
    expect(distanceToWall({ x: 600, y: 500 }, bottom)).toBeCloseTo(400);
    expect(distanceToWall({ x: 600, y: 500 }, left)).toBeCloseTo(500);
    // За концом отрезка — всё равно до прямой: рулетка меряет до плоскости стены.
    expect(distanceToWall({ x: 7000, y: 500 }, bottom)).toBeCloseTo(400);
  });
});

describe('crossPoint', () => {
  it('ставит точку внутрь комнаты по расстояниям до двух стен', () => {
    const point = crossPoint(bottom, 400, left, 500);
    expect(point?.x).toBeCloseTo(600);
    expect(point?.y).toBeCloseTo(500);
  });

  it('работает со стенами не под прямым углом', () => {
    // Скос от (1000, 0) к (0, 1000): прямая x + y = 1000, комната слева — у начала координат.
    const floor: FloorEdge = { from: { x: 0, y: 0 }, to: { x: 1000, y: 0 } };
    const bevel: FloorEdge = { from: { x: 1000, y: 0 }, to: { x: 0, y: 1000 } };
    const point = crossPoint(floor, 300, bevel, 500 / Math.SQRT2);
    expect(point?.x).toBeCloseTo(200);
    expect(point?.y).toBeCloseTo(300);
  });

  it('у параллельных стен точки нет', () => {
    const top: FloorEdge = { from: { x: 5900, y: 3900 }, to: { x: 100, y: 3900 } };
    expect(crossPoint(bottom, 400, top, 500)).toBeUndefined();
  });
});
