import { describe, expect, it } from 'vitest';
import {
  addCollector,
  addOutlet,
  addFaceRoute,
  addPhotos,
  addRoom,
  addRoute,
  addWall,
  calibrateUnderlay,
  CommandError,
  moveVertex,
  placeOpening,
  placeUnderlay,
  removeCollector,
  removeOutlet,
  removePhoto,
  removeRoom,
  removeRoute,
  splitWall,
  updateCollector,
  updateOutlet,
  updatePhoto,
  updateRoom,
  updateRoute,
  type Command,
  type CommandContext,
  type PhotoDraft,
  type RouteDraft,
  type UnderlayDraft,
} from './commands';
import { wallFace } from './faces';
import { getEntity, roomAxialArea, wallLength } from './layout';
import { applyPatch, invertPatch } from './patch';
import type { Layout, PhotoAnchor, Underlay } from './schema';
import { createPlumbedStudioLayout, createStudioLayout, createWallLayout } from './test-fixtures';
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

describe('addWall с концами на стенах', () => {
  const params = { levelId: 'first', thickness: 100, loadBearing: false };

  it('делит стены под концами: перегородка поперёк студии', () => {
    const next = run(
      createStudioLayout(),
      addWall({
        ...params,
        start: { wallId: 'south', offset: 1000 },
        end: { wallId: 'north', offset: 5000 },
      }),
    );

    expect(next.vertices.n1).toMatchObject({ x: 1000, y: 0 });
    expect(next.vertices.n3).toMatchObject({ x: 1000, y: 4000 });
    expect(next.walls.n5).toMatchObject({ start: 'n1', end: 'n3' });
    expect(getEntity(next.walls, 'south').end).toBe('n1');
    expect(getEntity(next.rooms, 'studio').boundary).toEqual(['a', 'n1', 'b', 'c', 'n3', 'd']);
    expect(codes(next)).toEqual([]);
  });

  it('соединяет точку на стене с новой точкой', () => {
    const next = run(
      createStudioLayout(),
      addWall({ ...params, start: { wallId: 'east', offset: 2000 }, end: { x: 8000, y: 2000 } }),
    );
    expect(next.walls.n3).toMatchObject({ start: 'n1', end: 'n4' });
    expect(next.vertices.n4).toMatchObject({ x: 8000, y: 2000 });
  });

  it.each([
    [
      'оба конца на одной стене',
      { wallId: 'south', offset: 1000 },
      { wallId: 'south', offset: 4000 },
    ],
    ['деление сквозь проём', { wallId: 'south', offset: 2500 }, 'c'],
    ['точка за краем стены', { wallId: 'south', offset: 6000 }, 'c'],
  ])('отказывает: %s', (_, start, end) => {
    expect(() => addWall({ ...params, start, end })(createStudioLayout(), sequentialIds())).toThrow(
      CommandError,
    );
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

describe('addRoom', () => {
  it('ставит комнату на контур', () => {
    const layout = createStudioLayout();
    delete layout.rooms.studio;

    const next = run(layout, addRoom({ kind: 'bedroom', boundary: ['a', 'b', 'c', 'd'] }));
    expect(next.rooms.n1).toEqual({ id: 'n1', kind: 'bedroom', boundary: ['a', 'b', 'c', 'd'] });
    expect(codes(next)).toEqual([]);
  });

  it.each([
    ['на контуре уже есть комната', ['c', 'd', 'a', 'b']],
    ['несуществующий узел', ['a', 'b', 'missing']],
    ['меньше трёх узлов', ['a', 'b']],
  ])('отказывает: %s', (_, boundary) => {
    expect(() =>
      addRoom({ kind: 'other', boundary })(createStudioLayout(), sequentialIds()),
    ).toThrow(CommandError);
  });
});

describe('updateRoom', () => {
  it('меняет тип и подпись без пробелов по краям', () => {
    const next = run(createStudioLayout(), updateRoom('studio', { kind: 'living', name: ' Зал ' }));
    expect(next.rooms.studio).toMatchObject({ kind: 'living', name: 'Зал' });
  });

  it('пустая подпись убирает подпись', () => {
    const layout = createStudioLayout();
    getEntity(layout.rooms, 'studio').name = 'Зал';

    const next = run(layout, updateRoom('studio', { name: '  ' }));
    expect(next.rooms.studio).not.toHaveProperty('name');
  });

  it('без изменений даёт пустой патч', () => {
    const layout = createStudioLayout();
    expect(updateRoom('studio', { kind: 'kitchen-living' })(layout, sequentialIds())).toEqual([]);
    expect(updateRoom('studio', { name: '' })(layout, sequentialIds())).toEqual([]);
  });

  it('отказывает для несуществующей комнаты', () => {
    expect(() =>
      updateRoom('missing', { kind: 'living' })(createStudioLayout(), sequentialIds()),
    ).toThrow(CommandError);
  });
});

describe('removeRoom', () => {
  it('убирает комнату, стены остаются', () => {
    const layout = createStudioLayout();
    const next = run(layout, removeRoom('studio'));

    expect(next.rooms).toEqual({});
    expect(next.walls).toEqual(layout.walls);
  });

  it('отказывает для несуществующей комнаты', () => {
    expect(() => removeRoom('missing')(createStudioLayout(), sequentialIds())).toThrow(
      CommandError,
    );
  });
});

/** Картинка 1200 × 800 пикселей по 5 мм: верхний левый угол в северо-западном углу студии. */
const PLAN_DRAFT: UnderlayDraft = {
  levelId: 'first',
  image: 'image',
  width: 1200,
  height: 800,
  origin: { x: 0, y: 4000 },
  scale: 5,
};

function planUnderlay(changes: Partial<Underlay> = {}): Underlay {
  return { id: 'plan', ...PLAN_DRAFT, ...changes };
}

function studioWithUnderlay(): Layout {
  const layout = createStudioLayout();
  layout.underlays.plan = planUnderlay();
  return layout;
}

describe('placeUnderlay', () => {
  const draft = PLAN_DRAFT;

  it('кладёт картинку под этаж', () => {
    const next = run(createStudioLayout(), placeUnderlay(draft));
    expect(next.underlays).toEqual({ n1: { ...draft, id: 'n1' } });
    expect(codes(next)).toEqual([]);
  });

  it('заменяет прежнюю подложку этажа и не трогает подложки других этажей', () => {
    const layout = studioWithUnderlay();
    layout.levels.second = { id: 'second', name: '2 этаж', elevation: 3000, height: 2700 };
    layout.underlays.upstairs = planUnderlay({ id: 'upstairs', levelId: 'second' });

    const next = run(layout, placeUnderlay({ ...draft, image: 'other' }));
    expect(Object.keys(next.underlays)).toEqual(['upstairs', 'n1']);
    expect(next.underlays.n1).toMatchObject({ image: 'other' });
  });

  it.each([
    ['несуществующий этаж', { ...draft, levelId: 'missing' }],
    ['нулевой масштаб', { ...draft, scale: 0 }],
    ['дробная ширина картинки', { ...draft, width: 10.5 }],
  ])('отказывает: %s', (_, underlayDraft) => {
    expect(() => placeUnderlay(underlayDraft)(createStudioLayout(), sequentialIds())).toThrow(
      CommandError,
    );
  });
});

describe('calibrateUnderlay', () => {
  it('растягивает подложку и обводку её этажа вокруг угла картинки', () => {
    // Южная стена по картинке 6 м, а подписано 3 м: всё вдвое меньше.
    const next = run(
      studioWithUnderlay(),
      calibrateUnderlay('plan', { x: 0, y: 0 }, { x: 6000, y: 0 }, 3000),
    );

    expect(getEntity(next.underlays, 'plan').scale).toBe(2.5);
    expect(next.vertices).toMatchObject({
      a: { x: 0, y: 2000 },
      b: { x: 3000, y: 2000 },
      c: { x: 3000, y: 4000 },
      d: { x: 0, y: 4000 },
    });
    expect(wallLength(next, getEntity(next.walls, 'south'))).toBe(3000);
    expect(getEntity(next.walls, 'south').thickness).toBe(200);
    expect(next.openings.window).toMatchObject({ offset: 1000, width: 750 });
    expect(next.openings.entrance).toMatchObject({ offset: 250, width: 450 });
    expect(next.items.sofa).toMatchObject({
      position: { x: 1500, y: 3000 },
      size: { width: 2000 },
    });
    expect(codes(next)).toEqual([]);
  });

  it('не выпускает проём у края наклонной стены за стену после округления', () => {
    // Узел b после растяжения в 0,7 раза округляется, и стена укорачивается до 3544,7 мм,
    // а край проёма без ограничения попал бы на 3545 мм.
    const layout = createWallLayout({ a: [0, 0], b: [3001, 4079] }, { slope: ['a', 'b'] });
    layout.openings.flush = {
      id: 'flush',
      kind: 'passage',
      wallId: 'slope',
      offset: 4000,
      width: 1064,
      height: 2100,
      sill: 0,
    };
    layout.underlays.plan = planUnderlay({ origin: { x: 0, y: 0 } });
    expect(codes(layout)).toEqual([]);

    const next = run(layout, calibrateUnderlay('plan', { x: 0, y: 0 }, { x: 0, y: 1000 }, 700));
    expect(codes(next)).toEqual([]);
  });

  it('не трогает другие этажи', () => {
    const layout = studioWithUnderlay();
    layout.levels.second = { id: 'second', name: '2 этаж', elevation: 3000, height: 2700 };
    layout.vertices.up = { id: 'up', levelId: 'second', x: 6000, y: 0 };

    const next = run(layout, calibrateUnderlay('plan', { x: 0, y: 0 }, { x: 6000, y: 0 }, 3000));
    expect(next.vertices.up).toBe(layout.vertices.up);
  });

  it('возвращает пустой патч, если масштаб уже верный', () => {
    const command = calibrateUnderlay('plan', { x: 0, y: 0 }, { x: 0, y: 4000 }, 4000);
    expect(command(studioWithUnderlay(), sequentialIds())).toEqual([]);
  });

  it.each([
    ['совпадающие концы', 'plan', { x: 100, y: 100 }, 1000],
    ['нулевая длина', 'plan', { x: 6000, y: 0 }, 0],
    ['дробная длина', 'plan', { x: 6000, y: 0 }, 2999.5],
    ['несуществующая подложка', 'missing', { x: 6000, y: 0 }, 3000],
  ])('отказывает: %s', (_, underlayId, b, length) => {
    const command = calibrateUnderlay(underlayId, { x: 100, y: 100 }, b, length);
    expect(() => command(studioWithUnderlay(), sequentialIds())).toThrow(CommandError);
  });
});

describe('calibrateUnderlay и разводка', () => {
  it('растягивает точки на полу и вдоль стен, а высоты и размеры оставляет', () => {
    const layout = createPlumbedStudioLayout();
    layout.underlays.plan = planUnderlay();

    const next = run(layout, calibrateUnderlay('plan', { x: 0, y: 0 }, { x: 6000, y: 0 }, 3000));
    expect(getEntity(next.routes, 'screed').points).toEqual([
      { x: 2950, y: 2650 },
      { x: 2250, y: 2650 },
      { x: 2250, y: 2050 },
    ]);
    expect(getEntity(next.routes, 'riser').points).toEqual([
      { u: 2250, v: -60 },
      { u: 2250, v: 600 },
    ]);
    expect(next.outlets.washer).toMatchObject({ position: { u: 2250, v: 600 } });
    expect(next.collectors.manifold).toMatchObject({ offset: 500, width: 500, elevation: 300 });
    expect(codes(next)).toEqual([]);
  });
});

describe('splitWall и разводка', () => {
  it.each([
    ['переносит на вторую часть', 4000, 'n2', 500],
    ['оставляет на первой части', 5000, 'south', 4500],
  ])('%s трассы и выводы', (_, offset, wallId, u) => {
    const next = run(createPlumbedStudioLayout(), splitWall('south', offset));
    expect(next.routes.riser).toMatchObject({
      wallId,
      points: [
        { u, v: -60 },
        { u, v: 600 },
      ],
    });
    expect(next.outlets.washer).toMatchObject({ wallId, position: { u, v: 600 } });
    expect(codes(next)).toEqual([]);
  });

  it('не уводит в минус то, что начиналось в точке деления наклонной стены', () => {
    const layout = createWallLayout({ p: [0, 0], q: [1000, 3000] }, { w: ['p', 'q'] });
    layout.outlets.tap = {
      id: 'tap',
      system: 'cold-water',
      surface: 'wall',
      wallId: 'w',
      side: 'left',
      position: { u: 1000, v: 500 },
    };
    const next = run(layout, splitWall('w', 1000));
    expect(next.outlets.tap).toMatchObject({ wallId: 'n2', position: { u: 0, v: 500 } });
  });

  it('переносит коллектор на вторую часть', () => {
    const next = run(createPlumbedStudioLayout(), splitWall('east', 800));
    expect(next.collectors.manifold).toMatchObject({ wallId: 'n2', offset: 200 });
  });

  it.each([
    ['трассу', 'south', 4200],
    ['коллектор', 'east', 1200],
  ])('отказывает резать %s поперёк', (_, wallId, offset) => {
    const layout = createPlumbedStudioLayout();
    layout.routes.hot = {
      id: 'hot',
      system: 'hot-water',
      surface: 'wall',
      wallId: 'south',
      side: 'left',
      points: [
        { u: 3800, v: 300 },
        { u: 5200, v: 300 },
      ],
    };
    expect(() => splitWall(wallId, offset)(layout, sequentialIds())).toThrow(CommandError);
  });
});

describe('addFaceRoute', () => {
  /** Стена p–r, разделённая узлом q, и перегородка q–s справа: грань слева тянется через обе. */
  const corridor = () =>
    createWallLayout(
      { p: [0, 0], q: [3000, 0], r: [6000, 0], s: [3000, -2000] },
      { first: ['p', 'q'], second: ['q', 'r'], partition: ['q', 's'] },
    );

  it('кладёт на каждую стену грани свой кусок трассы', () => {
    const layout = corridor();
    const face = wallFace(layout, 'first', 'left');
    const next = run(
      layout,
      addFaceRoute(
        face,
        [
          { x: 2000, y: 300 },
          { x: 4000, y: 300 },
        ],
        { system: 'hot-water', diameter: 20 },
      ),
    );
    expect(Object.values(next.routes)).toEqual([
      {
        id: 'n1',
        system: 'hot-water',
        diameter: 20,
        surface: 'wall',
        wallId: 'second',
        side: 'left',
        points: [
          { u: 1000, v: 300 },
          { u: 0, v: 300 },
        ],
      },
      {
        id: 'n2',
        system: 'hot-water',
        diameter: 20,
        surface: 'wall',
        wallId: 'first',
        side: 'left',
        points: [
          { u: 3000, v: 300 },
          { u: 2000, v: 300 },
        ],
      },
    ]);
    expect(codes(next)).toEqual([]);
  });

  it('отказывает трассе без отрезков', () => {
    const layout = corridor();
    const face = wallFace(layout, 'first', 'left');
    expect(() =>
      addFaceRoute(face, [{ x: 100, y: 0 }], { system: 'sewer' })(layout, sequentialIds()),
    ).toThrow(CommandError);
  });
});

describe('трассы', () => {
  const draft: RouteDraft = {
    system: 'sewer',
    diameter: 50,
    surface: 'wall',
    wallId: 'west',
    side: 'left',
    points: [
      { u: 1000, v: 0 },
      { u: 1000, v: 0 },
      { u: 2000, v: 0 },
    ],
  };

  it('прокладывает трассу и схлопывает повтор соседней точки', () => {
    const next = run(createStudioLayout(), addRoute(draft));
    expect(next.routes.n1).toEqual({
      ...draft,
      id: 'n1',
      points: [
        { u: 1000, v: 0 },
        { u: 2000, v: 0 },
      ],
    });
    expect(codes(next)).toEqual([]);
  });

  it.each<[string, Partial<RouteDraft>]>([
    [
      'трассу из одной точки',
      {
        points: [
          { u: 1000, v: 0 },
          { u: 1000, v: 0 },
        ],
      },
    ],
    ['трассу на несуществующей стене', { wallId: 'missing' }],
    [
      'точки плана на стене',
      {
        points: [
          { x: 0, y: 0 },
          { x: 1000, y: 0 },
        ],
      },
    ],
    [
      'дробные миллиметры',
      {
        points: [
          { u: 0, v: 0 },
          { u: 0.5, v: 0 },
        ],
      },
    ],
  ])('отказывает класть %s', (_, changes) => {
    const command = addRoute({ ...draft, ...changes } as RouteDraft);
    expect(() => command(createStudioLayout(), sequentialIds())).toThrow(CommandError);
  });

  it('правит точки и убирает диаметр', () => {
    const points = [
      { u: 4400, v: 0 },
      { u: 4400, v: 700 },
    ];
    const next = run(
      createPlumbedStudioLayout(),
      updateRoute('riser', { diameter: undefined, points }),
    );
    const riser = getEntity(next.routes, 'riser');
    expect(riser).toMatchObject({ id: 'riser', system: 'cold-water', points });
    expect(riser).not.toHaveProperty('diameter');
  });

  it('возвращает пустой патч, если ничего не изменилось', () => {
    const command = updateRoute('riser', {
      system: 'cold-water',
      points: [
        { v: -60, u: 4500 },
        { u: 4500, v: 600 },
      ],
    });
    expect(command(createPlumbedStudioLayout(), sequentialIds())).toEqual([]);
  });

  it('переносит трассу со стены на пол без прежней привязки', () => {
    const points = [
      { x: 4500, y: 100 },
      { x: 4500, y: 900 },
    ];
    const next = run(
      createPlumbedStudioLayout(),
      updateRoute('riser', { surface: 'floor', levelId: 'first', points }),
    );
    expect(next.routes.riser).toEqual({
      id: 'riser',
      system: 'cold-water',
      diameter: 20,
      surface: 'floor',
      levelId: 'first',
      points,
    });
  });

  it('отказывает переносить трассу на несуществующий этаж', () => {
    const command = updateRoute('screed', { levelId: 'attic' });
    expect(() => command(createPlumbedStudioLayout(), sequentialIds())).toThrow(CommandError);
  });

  it('убирает трассу', () => {
    const next = run(createPlumbedStudioLayout(), removeRoute('riser'));
    expect(Object.keys(next.routes)).toEqual(['screed']);
  });
});

describe('выводы и коллекторы', () => {
  it('ставит, правит и убирает вывод', () => {
    const placed = run(
      createStudioLayout(),
      addOutlet({
        system: 'heating',
        diameter: 16,
        surface: 'floor',
        levelId: 'first',
        position: { x: 3000, y: 200 },
        name: 'Радиатор',
      }),
    );
    expect(placed.outlets.n1).toMatchObject({ id: 'n1', name: 'Радиатор' });

    const renamed = run(placed, updateOutlet('n1', { name: undefined }));
    expect(renamed.outlets.n1).not.toHaveProperty('name');
    expect(run(renamed, removeOutlet('n1')).outlets).toEqual({});
  });

  it('ставит, правит и убирает коллектор', () => {
    const placed = run(
      createStudioLayout(),
      addCollector({
        surface: 'wall',
        wallId: 'north',
        side: 'left',
        systems: ['heating'],
        offset: 3000,
        width: 600,
        elevation: 200,
        height: 700,
      }),
    );
    expect(placed.collectors.n1).toMatchObject({ id: 'n1', systems: ['heating'] });
    expect(codes(placed)).toEqual([]);

    const moved = run(placed, updateCollector('n1', { offset: 3500 }));
    expect(moved.collectors.n1).toMatchObject({ offset: 3500 });
    expect(run(moved, removeCollector('n1')).collectors).toEqual({});
  });

  it('отказывает ставить коллектор без систем', () => {
    const command = updateCollector('manifold', { systems: [] });
    expect(() => command(createPlumbedStudioLayout(), sequentialIds())).toThrow(CommandError);
  });
});

describe('фото', () => {
  const draft: PhotoDraft = { image: 'img', width: 4000, height: 3000, name: 'IMG_0001.jpg' };
  const wallAnchor: PhotoAnchor = {
    surface: 'wall',
    wallId: 'south',
    side: 'left',
    points: [
      { pixel: { x: 300.5, y: 250 }, at: { u: 5900, v: 2700 } },
      { pixel: { x: 3700, y: 400 }, at: { u: 100, v: 2700 } },
    ],
  };
  const floorAnchor: PhotoAnchor = {
    surface: 'floor',
    levelId: 'first',
    points: [{ pixel: { x: 2000, y: 1500 }, at: { x: 100, y: 3900 } }],
  };

  it('добавляет пачку фото одним патчем, привязку можно задать сразу', () => {
    const next = run(
      createStudioLayout(),
      addPhotos([draft, { ...draft, image: 'img2', anchor: floorAnchor }]),
    );
    expect(next.photos).toEqual({
      n1: { ...draft, id: 'n1' },
      n2: { ...draft, id: 'n2', image: 'img2', anchor: floorAnchor },
    });
  });

  it('привязывает, переносит точки и снимает привязку', () => {
    const layout = run(createStudioLayout(), addPhotos([draft]));
    const bound = run(layout, updatePhoto('n1', { anchor: wallAnchor }));
    expect(bound.photos.n1).toEqual({ ...draft, id: 'n1', anchor: wallAnchor });

    const moved = run(bound, updatePhoto('n1', { anchor: floorAnchor }));
    expect(moved.photos.n1?.anchor).toEqual(floorAnchor);

    const unbound = run(moved, updatePhoto('n1', { anchor: undefined, name: undefined }));
    expect(unbound.photos.n1).toEqual({ id: 'n1', image: 'img', width: 4000, height: 3000 });
    expect(updatePhoto('n1', { name: 'IMG_0001.jpg' })(layout, sequentialIds())).toEqual([]);
  });

  it('убирает фото', () => {
    const layout = run(createStudioLayout(), addPhotos([draft]));
    expect(run(layout, removePhoto('n1')).photos).toEqual({});
  });

  it.each([
    ['стену, которой нет', { ...wallAnchor, wallId: 'nope' }],
    ['этаж, которого нет', { ...floorAnchor, levelId: 'nope' }],
    [
      'точку за краем фото',
      { ...floorAnchor, points: [{ pixel: { x: 4001, y: 10 }, at: { x: 0, y: 0 } }] },
    ],
    [
      'дробные миллиметры',
      { ...floorAnchor, points: [{ pixel: { x: 10, y: 10 }, at: { x: 0.5, y: 0 } }] },
    ],
  ])('отказывает в привязке на %s', (_, anchor) => {
    const layout = run(createStudioLayout(), addPhotos([draft]));
    expect(() => updatePhoto('n1', { anchor })(layout, sequentialIds())).toThrow(CommandError);
    expect(() => addPhotos([{ ...draft, anchor }])(layout, sequentialIds())).toThrow(CommandError);
  });

  it('калибровка растягивает точки привязки на полу и вдоль стены, пиксели и высоты не трогает', () => {
    const layout = run(
      createStudioLayout(),
      addPhotos([
        { ...draft, anchor: wallAnchor },
        { ...draft, anchor: floorAnchor },
      ]),
    );
    layout.underlays.plan = planUnderlay();

    const next = run(layout, calibrateUnderlay('plan', { x: 0, y: 0 }, { x: 6000, y: 0 }, 3000));
    expect(next.photos.n1?.anchor?.points).toEqual([
      { pixel: { x: 300.5, y: 250 }, at: { u: 2950, v: 2700 } },
      { pixel: { x: 3700, y: 400 }, at: { u: 50, v: 2700 } },
    ]);
    expect(next.photos.n2?.anchor?.points).toEqual([
      { pixel: { x: 2000, y: 1500 }, at: { x: 50, y: 3950 } },
    ]);
  });

  it('деление стены оставляет фото на первой части: u продолжается по той же прямой', () => {
    const layout = run(createStudioLayout(), addPhotos([{ ...draft, anchor: wallAnchor }]));
    const next = run(layout, splitWall('south', 4000), sequentialIds());
    expect(next.photos).toBe(layout.photos);
  });
});
