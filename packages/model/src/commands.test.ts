import { describe, expect, it } from 'vitest';
import {
  addWall,
  CommandError,
  moveVertex,
  placeOpening,
  splitWall,
  type Command,
  type CommandContext,
} from './commands';
import { getEntity, roomAxialArea, wallLength } from './layout';
import { applyPatch, invertPatch } from './patch';
import type { Layout } from './schema';
import { createStudioLayout, createWallLayout } from './test-fixtures';
import { validateLayout } from './validate';

/** Предсказуемые id: n1, n2, … */
function sequentialIds(): CommandContext {
  let counter = 0;
  return { newId: () => `n${String(++counter)}` };
}

/** Применяет команду и проверяет, что обратный патч возвращает исходную раскладку. */
function run(layout: Layout, command: Command, context = sequentialIds()): Layout {
  const before = structuredClone(layout);
  const patch = command(layout, context);
  const next = applyPatch(layout, patch);

  expect(layout, 'команда не меняет исходную раскладку').toEqual(before);
  expect(applyPatch(next, invertPatch(patch))).toEqual(before);
  return next;
}

function codes(layout: Layout): string[] {
  return validateLayout(layout).map(({ code }) => code);
}

describe('moveVertex', () => {
  it('переносит узел вместе с примыкающими стенами и контуром комнаты', () => {
    const next = run(createStudioLayout(), moveVertex('b', { x: 7000, y: 0 }));

    expect(getEntity(next.vertices, 'b')).toMatchObject({ x: 7000, y: 0 });
    expect(wallLength(next, getEntity(next.walls, 'south'))).toBe(7000);
    // Трапеция с основаниями 7 и 6 м и высотой 4 м.
    expect(roomAxialArea(next, getEntity(next.rooms, 'studio'))).toBe(26_000_000);
  });

  it('возвращает пустой патч, если узел уже в этой точке', () => {
    expect(moveVertex('b', { x: 6000, y: 0 })(createStudioLayout(), sequentialIds())).toEqual([]);
  });

  it('не блокирует геометрический конфликт: проём за краем стены — предупреждение', () => {
    const next = run(createStudioLayout(), moveVertex('b', { x: 3000, y: 0 }));
    expect(codes(next)).toContain('opening-out-of-wall');
  });

  it.each([
    ['дробные миллиметры', 'b', { x: 6000.5, y: 0 }],
    ['несуществующий узел', 'missing', { x: 0, y: 0 }],
    ['ключ из прототипа', 'constructor', { x: 0, y: 0 }],
  ])('отказывает: %s', (_, vertexId, to) => {
    expect(() => moveVertex(vertexId, to)(createStudioLayout(), sequentialIds())).toThrow(
      CommandError,
    );
  });
});

describe('addWall', () => {
  const params = { levelId: 'first', thickness: 100, loadBearing: false };

  it('соединяет существующие узлы', () => {
    const next = run(createStudioLayout(), addWall({ ...params, start: 'a', end: 'c' }));

    expect(next.walls.n1).toEqual({
      id: 'n1',
      start: 'a',
      end: 'c',
      thickness: 100,
      loadBearing: false,
      finishes: {},
    });
    expect(next.vertices).toEqual(createStudioLayout().vertices);
  });

  it('создаёт узлы для концов-точек на заданном этаже', () => {
    const next = run(
      createStudioLayout(),
      addWall({ ...params, start: 'b', end: { x: 8000, y: 0 }, height: 1000 }),
    );

    expect(next.vertices.n2).toEqual({ id: 'n2', levelId: 'first', x: 8000, y: 0 });
    expect(next.walls.n1).toMatchObject({ start: 'b', end: 'n2', height: 1000 });
    expect(codes(next)).toEqual([]);
  });

  it('создаёт оба узла, если оба конца — точки', () => {
    const next = run(
      createWallLayout({}, {}),
      addWall({ ...params, start: { x: 0, y: 0 }, end: { x: 0, y: 3000 } }),
    );
    expect(Object.keys(next.vertices)).toEqual(['n2', 'n3']);
    expect(next.walls.n1).toMatchObject({ start: 'n2', end: 'n3' });
  });

  it('не блокирует вырожденную стену: о ней сообщает валидация', () => {
    const next = run(createStudioLayout(), addWall({ ...params, start: 'a', end: 'a' }));
    expect(codes(next)).toContain('degenerate-wall');
  });

  it('отказывает, если узел на другом этаже', () => {
    const layout = createStudioLayout();
    layout.levels.second = { id: 'second', name: '2 этаж', elevation: 3000, height: 2700 };
    layout.vertices.up = { id: 'up', levelId: 'second', x: 0, y: 0 };

    expect(() => addWall({ ...params, start: 'a', end: 'up' })(layout, sequentialIds())).toThrow(
      CommandError,
    );
  });

  it.each([
    ['несуществующий этаж', { ...params, levelId: 'missing', start: 'a', end: 'c' }],
    ['несуществующий узел', { ...params, start: 'a', end: 'missing' }],
    ['нулевая толщина', { ...params, thickness: 0, start: 'a', end: 'c' }],
    ['дробная точка', { ...params, start: 'a', end: { x: 0.5, y: 0 } }],
  ])('отказывает: %s', (_, wallParams) => {
    expect(() => addWall(wallParams)(createStudioLayout(), sequentialIds())).toThrow(CommandError);
  });

  it('отказывает, если контекст выдал занятый id', () => {
    const context = { newId: () => 'south' };
    expect(() =>
      addWall({ ...params, start: 'a', end: 'c' })(createStudioLayout(), context),
    ).toThrow(CommandError);
  });

  it('отказывает, если контекст повторил id внутри команды', () => {
    const context = { newId: () => 'same' };
    const command = addWall({ ...params, start: { x: 0, y: 0 }, end: { x: 1000, y: 0 } });
    expect(() => command(createWallLayout({}, {}), context)).toThrow(CommandError);
  });
});

describe('splitWall', () => {
  it('делит стену узлом и вставляет его в контур комнаты', () => {
    const next = run(createStudioLayout(), splitWall('south', 1000));

    expect(next.vertices.n1).toEqual({ id: 'n1', levelId: 'first', x: 1000, y: 0 });
    expect(next.walls.south).toMatchObject({ start: 'a', end: 'n1' });
    expect(next.walls.n2).toEqual({ ...createStudioLayout().walls.south, id: 'n2', start: 'n1' });
    expect(getEntity(next.rooms, 'studio').boundary).toEqual(['a', 'n1', 'b', 'c', 'd']);
    expect(codes(next)).toEqual([]);
  });

  it('переносит проёмы второй части и пересчитывает их отступ', () => {
    const next = run(createStudioLayout(), splitWall('south', 1000));
    expect(next.openings.window).toMatchObject({ wallId: 'n2', offset: 1000 });
  });

  it('оставляет проёмы первой части на месте', () => {
    const next = run(createStudioLayout(), splitWall('south', 4000));
    expect(next.openings.window).toEqual(createStudioLayout().openings.window);
  });

  it.each([
    ['по ближнему краю проёма', 2000, 'n2', 0],
    ['по дальнему краю проёма', 3500, 'south', 2000],
  ])('делит %s', (_, offset, wallId, openingOffset) => {
    const next = run(createStudioLayout(), splitWall('south', offset));
    expect(next.openings.window).toMatchObject({ wallId, offset: openingOffset });
    expect(codes(next)).toEqual([]);
  });

  it('вставляет узел и в ребро против направления стены, и в замыкающее ребро контура', () => {
    // Северная стена идёт c → d, западная d → a: ребро d–a замыкает контур.
    const north = run(createStudioLayout(), splitWall('north', 2000));
    expect(getEntity(north.rooms, 'studio').boundary).toEqual(['a', 'b', 'c', 'n1', 'd']);

    const west = run(createStudioLayout(), splitWall('west', 2000));
    expect(getEntity(west.rooms, 'studio').boundary).toEqual(['a', 'b', 'c', 'd', 'n1']);
    expect(codes(west)).toEqual([]);
  });

  it('округляет узел на наклонной стене до миллиметра и отсчитывает проём от него', () => {
    const layout = createWallLayout({ p: [0, 0], q: [1000, 3000] }, { w: ['p', 'q'] });
    layout.openings.door = {
      id: 'door',
      kind: 'passage',
      wallId: 'w',
      offset: 1500,
      width: 800,
      height: 2000,
      sill: 0,
    };

    const next = run(layout, splitWall('w', 1000));
    expect(next.vertices.n1).toMatchObject({ x: 316, y: 949 });
    expect(next.openings.door).toMatchObject({ wallId: 'n2', offset: 500 });
  });

  it.each([
    ['сквозь проём', 'south', 3000],
    ['в начальном узле', 'south', 0],
    ['в конечном узле', 'south', 6000],
    ['за стеной', 'south', 7000],
    ['в дробной точке', 'south', 1000.5],
    ['несуществующую стену', 'missing', 1000],
  ])('отказывает делить %s', (_, wallId, offset) => {
    expect(() => splitWall(wallId, offset)(createStudioLayout(), sequentialIds())).toThrow(
      CommandError,
    );
  });

  it('отказывает, если после округления узел совпал бы с концом стены', () => {
    const layout = createWallLayout({ p: [0, 0], q: [1, 1] }, { w: ['p', 'q'] });
    expect(() => splitWall('w', 1)(layout, sequentialIds())).toThrow(CommandError);
  });
});

describe('placeOpening', () => {
  const door = {
    kind: 'door',
    wallId: 'east',
    offset: 1000,
    width: 900,
    height: 2100,
    sill: 0,
    hinge: 'end',
    swing: 'left',
  } as const;

  it('ставит проём на стену', () => {
    const next = run(createStudioLayout(), placeOpening(door));
    expect(next.openings.n1).toEqual({ ...door, id: 'n1' });
    expect(codes(next)).toEqual([]);
  });

  it('не блокирует перекрытие проёмов: о нём сообщает валидация', () => {
    const next = run(
      createStudioLayout(),
      placeOpening({ ...door, wallId: 'south', offset: 2500 }),
    );
    expect(codes(next)).toContain('openings-overlap');
  });

  it.each([
    ['несуществующая стена', { ...door, wallId: 'missing' }],
    ['нулевая ширина', { ...door, width: 0 }],
    ['отрицательный отступ', { ...door, offset: -1 }],
  ])('отказывает: %s', (_, draft) => {
    expect(() => placeOpening(draft)(createStudioLayout(), sequentialIds())).toThrow(CommandError);
  });
});
