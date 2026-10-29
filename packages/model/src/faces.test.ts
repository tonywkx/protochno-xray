import { describe, expect, it } from 'vitest';
import {
  faceToSide,
  faceToWall,
  sideOf,
  sideToPlan,
  splitAlongFace,
  wallFace,
  wallToFace,
} from './faces';
import { getEntity } from './layout';
import { createStudioLayout, createWallLayout } from './test-fixtures';

/** Стена p–r вдоль оси X, разделённая узлом q. Перегородка q–s уходит вниз, на правую сторону. */
function createCorridor(second: [start: string, end: string, thickness?: number] = ['q', 'r']) {
  return createWallLayout(
    { p: [0, 0], q: [3000, 0], r: [6000, 0], s: [3000, -2000] },
    { first: ['p', 'q'], second, partition: ['q', 's'] },
  );
}

describe('wallFace', () => {
  it('на внутренней грани комнаты отсчитывает от угла, а не от узла', () => {
    // Внутри студии — левая сторона южной стены. Лицом к ней левый угол на востоке.
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(face).toEqual({
      parts: [{ wallId: 'south', side: 'left', start: 0, length: 5800, u: 5900, direction: -1 }],
      length: 5800,
    });
  });

  it('на внешней грани угол дальше узла, а левый угол — у начального узла', () => {
    const face = wallFace(createStudioLayout(), 'south', 'right');
    expect(face).toEqual({
      parts: [{ wallId: 'south', side: 'right', start: 0, length: 6200, u: -100, direction: 1 }],
      length: 6200,
    });
  });

  it('продолжается через узел, в который стена упирается с другой стороны', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    expect(face).toEqual({
      parts: [
        { wallId: 'second', side: 'left', start: 0, length: 3000, u: 3000, direction: -1 },
        { wallId: 'first', side: 'left', start: 3000, length: 3000, u: 3000, direction: -1 },
      ],
      length: 6000,
    });
  });

  it('кончается в углу, где стена упирается с той же стороны', () => {
    const face = wallFace(createCorridor(), 'first', 'right');
    expect(face).toEqual({
      parts: [{ wallId: 'first', side: 'right', start: 0, length: 2900, u: 0, direction: 1 }],
      length: 2900,
    });
  });

  it('переходит на другую сторону соседней стены, направленной навстречу', () => {
    const face = wallFace(createCorridor(['r', 'q']), 'first', 'left');
    expect(face.parts).toEqual([
      { wallId: 'second', side: 'right', start: 0, length: 3000, u: 0, direction: 1 },
      { wallId: 'first', side: 'left', start: 3000, length: 3000, u: 3000, direction: -1 },
    ]);
  });

  it('кончается на смене толщины: там выступ', () => {
    const face = wallFace(createCorridor(['q', 'r', 300]), 'first', 'left');
    expect(face.parts.map(({ wallId }) => wallId)).toEqual(['first']);
  });
});

describe('замеры по грани', () => {
  it('переводят расстояние от левого угла в u стены и обратно', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    expect(faceToWall(face, 1000)).toEqual({ wallId: 'second', side: 'left', u: 2000 });
    expect(faceToWall(face, 4000)).toEqual({ wallId: 'first', side: 'left', u: 2000 });
    expect(wallToFace(face, 'first', 'left', 2000)).toBe(4000);
    expect(wallToFace(face, 'second', 'left', 2000)).toBe(1000);
  });

  it('за краями грани продолжают крайний участок', () => {
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(faceToWall(face, -50)).toEqual({ wallId: 'south', side: 'left', u: 5950 });
    expect(faceToWall(face, 6000)).toEqual({ wallId: 'south', side: 'left', u: -100 });
  });

  it('переводят расстояние в u заданной стороны и за краем её участка', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    expect(faceToSide(face, 'second', 'left', 3500)).toBe(-500);
    expect(faceToSide(face, 'first', 'left', 3500)).toBe(2500);
    expect(faceToSide(face, 'first', 'right', 3500)).toBeUndefined();
  });

  it('не переводят точку стороны, которой нет в грани', () => {
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(wallToFace(face, 'south', 'right', 1000)).toBeUndefined();
  });
});

describe('splitAlongFace', () => {
  it('на грани из одной стены переводит ломаную в u целиком', () => {
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(
      splitAlongFace(face, [
        { x: 100, y: 300 },
        { x: 1500.4, y: 300 },
        { x: 1500.4, y: -40 },
      ]),
    ).toEqual([
      {
        wallId: 'south',
        side: 'left',
        points: [
          { u: 5800, v: 300 },
          { u: 4400, v: 300 },
          { u: 4400, v: -40 },
        ],
      },
    ]);
  });

  it('режет ломаную на стыке стен, высоту на стыке берёт с отрезка', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    expect(
      splitAlongFace(face, [
        { x: 2000, y: 0 },
        { x: 4000, y: 1000 },
        { x: 4000, y: 2000 },
      ]),
    ).toEqual([
      {
        wallId: 'second',
        side: 'left',
        points: [
          { u: 1000, v: 0 },
          { u: 0, v: 500 },
        ],
      },
      {
        wallId: 'first',
        side: 'left',
        points: [
          { u: 3000, v: 500 },
          { u: 2000, v: 1000 },
          { u: 2000, v: 2000 },
        ],
      },
    ]);
  });

  it('режет и в обратную сторону, а точка на самом стыке не даёт пустого куска', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    const pieces = splitAlongFace(face, [
      { x: 3000, y: 200 },
      { x: 1000, y: 200 },
    ]);
    expect(pieces).toEqual([
      {
        wallId: 'second',
        side: 'left',
        points: [
          { u: 0, v: 200 },
          { u: 2000, v: 200 },
        ],
      },
    ]);
  });

  it('точки за краями грани отдаёт крайним участкам', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    const pieces = splitAlongFace(face, [
      { x: -100, y: 0 },
      { x: 6100, y: 0 },
    ]);
    expect(pieces.map(({ wallId, points }) => [wallId, points])).toEqual([
      [
        'second',
        [
          { u: 3100, v: 0 },
          { u: 0, v: 0 },
        ],
      ],
      [
        'first',
        [
          { u: 3000, v: 0 },
          { u: -100, v: 0 },
        ],
      ],
    ]);
  });

  it('отбрасывает куски без длины', () => {
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(splitAlongFace(face, [{ x: 100, y: 100 }])).toEqual([]);
    expect(
      splitAlongFace(face, [
        { x: 100, y: 100 },
        { x: 100.2, y: 100 },
      ]),
    ).toEqual([]);
  });
});

describe('sideToPlan', () => {
  it('кладёт точку на плоскость стороны, в половине толщины от оси', () => {
    const layout = createStudioLayout();
    const south = getEntity(layout.walls, 'south');
    expect(sideToPlan(layout, south, 'left', 4500)).toEqual({ x: 4500, y: 100 });
    expect(sideToPlan(layout, south, 'right', 4500)).toEqual({ x: 4500, y: -100 });
  });

  it('отсчитывает `u` от начального узла по направлению стены', () => {
    const layout = createStudioLayout();
    // Восточная стена идёт с юга на север, левая сторона смотрит в комнату, на запад.
    const point = sideToPlan(layout, getEntity(layout.walls, 'east'), 'left', 1000);
    expect(point.x).toBeCloseTo(5900);
    expect(point.y).toBeCloseTo(1000);
  });
});

describe('sideOf', () => {
  it('различает стороны по нормали к оси', () => {
    const layout = createStudioLayout();
    const south = getEntity(layout.walls, 'south');
    expect(sideOf(layout, south, { x: 3000, y: 60 })).toBe('left');
    expect(sideOf(layout, south, { x: 3000, y: -60 })).toBe('right');
  });
});
