import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { nearestWall, snapPoint, snapRef, straighten } from './snap';

const options = { levelId: 'first', radius: 150 };

describe('snapPoint', () => {
  it('притягивает к узлу в радиусе', () => {
    expect(snapPoint(createStudioLayout(), { x: 6100, y: 90 }, options)).toEqual({
      kind: 'vertex',
      vertexId: 'b',
      point: { x: 6000, y: 0 },
    });
  });

  it('узел важнее стены', () => {
    expect(snapPoint(createStudioLayout(), { x: 120, y: 30 }, options)).toMatchObject({
      kind: 'vertex',
      vertexId: 'a',
    });
  });

  it('притягивает к оси стены с целым отступом от её начала', () => {
    expect(snapPoint(createStudioLayout(), { x: 3000.4, y: 4100 }, options)).toEqual({
      kind: 'wall',
      wallId: 'north',
      // Северная стена идёт от c (6000, 4000) к d (0, 4000).
      offset: 3000,
      point: { x: 3000, y: 4000 },
    });
  });

  it('вне радиуса оставляет точку свободной и округляет до мм', () => {
    expect(snapPoint(createStudioLayout(), { x: 2000.6, y: 2000.2 }, options)).toEqual({
      kind: 'free',
      point: { x: 2001, y: 2000 },
    });
  });

  it('выпрямляет отрезок от предыдущей точки, а потом ищет стену', () => {
    const snap = snapPoint(
      createStudioLayout(),
      { x: 5900, y: 2300 },
      { ...options, from: { x: 3000, y: 2000 } },
    );
    expect(snap).toEqual({
      kind: 'wall',
      wallId: 'east',
      offset: 2000,
      point: { x: 6000, y: 2000 },
    });
  });

  it('находит узел, на который пришла выпрямленная точка', () => {
    // От курсора до b 180 мм, но вертикаль от предыдущей точки приходит точно в b.
    expect(
      snapPoint(
        createStudioLayout(),
        { x: 6180, y: 0 },
        { ...options, from: { x: 6000, y: -2000 } },
      ),
    ).toMatchObject({ kind: 'vertex', vertexId: 'b' });
  });

  it('не берёт узлы и стены другого этажа', () => {
    expect(
      snapPoint(createStudioLayout(), { x: 6000, y: 0 }, { ...options, levelId: 'second' }),
    ).toEqual({ kind: 'free', point: { x: 6000, y: 0 } });
  });
});

describe('straighten', () => {
  it('выпрямляет почти горизонталь и почти вертикаль', () => {
    expect(straighten({ x: 0, y: 0 }, { x: 1000, y: 100 })).toEqual({ x: 1000, y: 0 });
    expect(straighten({ x: 0, y: 0 }, { x: -100, y: -1000 })).toEqual({ x: 0, y: -1000 });
  });

  it('не трогает явную диагональ', () => {
    expect(straighten({ x: 0, y: 0 }, { x: 1000, y: 200 })).toEqual({ x: 1000, y: 200 });
  });
});

describe('nearestWall', () => {
  it('прижимает проекцию к концам стены', () => {
    expect(nearestWall(createStudioLayout(), 'first', { x: -100, y: -50 }, 200)).toMatchObject({
      offset: 0,
    });
  });
});

describe('snapRef', () => {
  it('превращает привязку в конец стены для addWall', () => {
    const point = { x: 1, y: 2 };
    expect(snapRef({ kind: 'vertex', vertexId: 'a', point })).toBe('a');
    expect(snapRef({ kind: 'wall', wallId: 'south', offset: 10, point })).toEqual({
      wallId: 'south',
      offset: 10,
    });
    expect(snapRef({ kind: 'free', point })).toBe(point);
  });
});
