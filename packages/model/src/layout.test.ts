import { describe, expect, it } from 'vitest';
import { findEntity, getEntity, roomAxialArea, roomLevel, wallHeight, wallLength } from './layout';
import { createStudioLayout } from './test-fixtures';

describe('findEntity', () => {
  it('находит сущность по id', () => {
    const layout = createStudioLayout();
    expect(findEntity(layout.walls, 'south')?.start).toBe('a');
  });

  it('не принимает ключи прототипа за сущности', () => {
    expect(findEntity(createStudioLayout().walls, 'constructor')).toBeUndefined();
  });
});

describe('getEntity', () => {
  it('бросает исключение, если сущности нет', () => {
    expect(() => getEntity(createStudioLayout().walls, 'missing')).toThrow('missing');
  });
});

describe('wallLength', () => {
  it('считает длину по оси стены', () => {
    const layout = createStudioLayout();
    expect(wallLength(layout, getEntity(layout.walls, 'south'))).toBe(6000);
    expect(wallLength(layout, getEntity(layout.walls, 'east'))).toBe(4000);
  });

  it('считает длину косой стены', () => {
    const layout = createStudioLayout();
    const wall = { ...getEntity(layout.walls, 'south'), id: 'diagonal', end: 'c' };
    expect(wallLength(layout, wall)).toBeCloseTo(Math.hypot(6000, 4000));
  });
});

describe('wallHeight', () => {
  it('без своей высоты стена доходит до потолка этажа', () => {
    const layout = createStudioLayout();
    expect(wallHeight(layout, getEntity(layout.walls, 'south'))).toBe(2700);
  });

  it('своя высота важнее высоты этажа', () => {
    const layout = createStudioLayout();
    const wall = { ...getEntity(layout.walls, 'south'), height: 1200 };
    expect(wallHeight(layout, wall)).toBe(1200);
  });
});

describe('roomAxialArea', () => {
  it('считает площадь по осям стен', () => {
    const layout = createStudioLayout();
    expect(roomAxialArea(layout, getEntity(layout.rooms, 'studio'))).toBe(24_000_000);
  });
});

describe('roomLevel', () => {
  it('берёт этаж узлов контура', () => {
    const layout = createStudioLayout();
    expect(roomLevel(layout, getEntity(layout.rooms, 'studio')).id).toBe('first');
  });
});
