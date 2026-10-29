import { describe, expect, it } from 'vitest';
import { CommandError, placeOpening, type Command, type CommandContext } from './commands';
import { getEntity } from './layout';
import { applyPatch, invertPatch } from './patch';
import {
  addRectRoom,
  extendRoom,
  resizeRectRoom,
  roomInnerRect,
  type InnerRect,
} from './rect-rooms';
import { roomNetArea } from './rooms';
import type { Layout } from './schema';
import { validateLayout } from './validate';

function sequentialIds(): CommandContext {
  let counter = 0;
  return { newId: () => `n${String(++counter)}` };
}

/** Применяет команду и проверяет, что обратный патч возвращает исходную раскладку. */
function run(layout: Layout, command: Command, context = sequentialIds()): Layout {
  const before = structuredClone(layout);
  const patch = command(layout, context);
  const next = applyPatch(layout, patch);
  expect(applyPatch(next, invertPatch(patch))).toEqual(before);
  return next;
}

function emptyLayout(): Layout {
  return {
    levels: { first: { id: 'first', name: '1 этаж', elevation: 0, height: 2700 } },
    vertices: {},
    walls: {},
    openings: {},
    rooms: {},
    items: {},
    underlays: {},
    routes: {},
    outlets: {},
    collectors: {},
    photos: {},
  };
}

const context = sequentialIds();

function room(layout: Layout, inner: InnerRect, thickness = 200): Layout {
  return run(layout, addRectRoom({ levelId: 'first', inner, thickness, kind: 'bedroom' }), context);
}

function areas(layout: Layout): number[] {
  return Object.values(layout.rooms)
    .map((entry) => Math.round(roomNetArea(layout, entry)))
    .toSorted((a, b) => b - a);
}

/** Комната 3 × 4 м в начале координат со стенами 200 мм. */
const first = () => room(emptyLayout(), { x: 0, y: 0, width: 3000, depth: 4000 });

describe('addRectRoom', () => {
  it('ставит стены снаружи чистого прямоугольника', () => {
    const layout = first();
    const points = Object.values(layout.vertices).map(({ x, y }) => `${String(x)},${String(y)}`);
    expect(points.toSorted()).toEqual(['-100,-100', '-100,4100', '3100,-100', '3100,4100']);
    expect(Object.keys(layout.walls)).toHaveLength(4);
    expect(areas(layout)).toEqual([12_000_000]);
    const [only] = Object.values(layout.rooms);
    expect(only && roomInnerRect(layout, only)).toEqual({ x: 0, y: 0, width: 3000, depth: 4000 });
    expect(validateLayout(layout)).toEqual([]);
  });

  it('делит с соседом стену во всю длину', () => {
    const layout = room(first(), { x: 3200, y: 0, width: 2000, depth: 4000 });
    expect(Object.keys(layout.walls)).toHaveLength(7);
    expect(areas(layout)).toEqual([12_000_000, 8_000_000]);
    expect(validateLayout(layout)).toEqual([]);
  });

  it('встаёт к части стены Т-примыканием', () => {
    const layout = room(first(), { x: 3200, y: 0, width: 2000, depth: 2000 });
    expect(areas(layout)).toEqual([12_000_000, 4_000_000]);
    const big = Object.values(layout.rooms).find((entry) => entry.boundary.length === 5);
    expect(big, 'узел примыкания вошёл в контур большой комнаты').toBeDefined();
    expect(validateLayout(layout)).toEqual([]);
  });

  it('продолжает общую стену её толщиной за край соседа', () => {
    const layout = room(first(), { x: 3200, y: 0, width: 2000, depth: 6000 }, 100);
    expect(areas(layout)).toEqual([12_000_000, 12_000_000]);
    const continuation = Object.values(layout.walls).find((wall) => {
      const start = getEntity(layout.vertices, wall.start);
      const end = getEntity(layout.vertices, wall.end);
      return start.x === 3100 && end.x === 3100 && Math.max(start.y, end.y) === 6050;
    });
    expect(continuation?.thickness).toBe(200);
  });

  it('не пускает в чужую комнату и на стену', () => {
    const layout = first();
    const overlapping = addRectRoom({
      levelId: 'first',
      inner: { x: 2000, y: 0, width: 2000, depth: 2000 },
      thickness: 200,
      kind: 'bedroom',
    });
    expect(() => overlapping(layout, sequentialIds())).toThrow(CommandError);
    // Стена 200 мм влезла бы гранью: ось в 50 мм от стороны.
    const tight = addRectRoom({
      levelId: 'first',
      inner: { x: 3150, y: 0, width: 2000, depth: 2000 },
      thickness: 200,
      kind: 'bedroom',
    });
    expect(() => tight(layout, sequentialIds())).toThrow('Внутри комнаты');
  });

  it('не кладёт свою стену поверх соседней', () => {
    // Зазор 50 мм от внешней грани: своя стена 200 мм легла бы на стену соседа.
    const command = addRectRoom({
      levelId: 'first',
      inner: { x: 3250, y: 0, width: 2000, depth: 2000 },
      thickness: 200,
      kind: 'bedroom',
    });
    expect(() => command(first(), sequentialIds())).toThrow('наползает');
  });

  it('отказывает без размеров', () => {
    const command = addRectRoom({
      levelId: 'first',
      inner: { x: 0, y: 0, width: 0, depth: 1000 },
      thickness: 200,
      kind: 'other',
    });
    expect(() => command(emptyLayout(), sequentialIds())).toThrow(CommandError);
  });
});

describe('extendRoom', () => {
  const niche = { x: 3000, y: 1000, width: 1500, depth: 2000 };

  it('убирает участок стены и собирает Г-образную комнату', () => {
    const layout = run(first(), extendRoom({ levelId: 'first', inner: niche, thickness: 200 }));
    expect(Object.keys(layout.rooms)).toHaveLength(1);
    expect(areas(layout)).toEqual([15_000_000]);
    const [only] = Object.values(layout.rooms);
    expect(only && roomInnerRect(layout, only)).toBeUndefined();
    expect(validateLayout(layout)).toEqual([]);
  });

  it('не убирает стену с проёмом', () => {
    const base = first();
    const east = Object.values(base.walls).find(
      (wall) =>
        getEntity(base.vertices, wall.start).x === 3100 &&
        getEntity(base.vertices, wall.end).x === 3100,
    );
    if (!east) {
      throw new Error('Нет восточной стены');
    }
    const withWindow = run(
      base,
      placeOpening({
        kind: 'window',
        wallId: east.id,
        offset: 1500,
        width: 800,
        height: 1400,
        sill: 900,
      }),
    );
    const command = extendRoom({ levelId: 'first', inner: niche, thickness: 200 });
    expect(() => command(withWindow, sequentialIds())).toThrow('проём');
  });

  it('требует стену комнаты под стороной', () => {
    const command = extendRoom({
      levelId: 'first',
      inner: { x: 5000, y: 0, width: 1000, depth: 1000 },
      thickness: 200,
    });
    expect(() => command(first(), sequentialIds())).toThrow(CommandError);
  });
});

describe('resizeRectRoom', () => {
  it('двигает правую и дальнюю стороны', () => {
    const base = first();
    const [only] = Object.values(base.rooms);
    if (!only) {
      throw new Error('Нет комнаты');
    }
    const layout = run(base, resizeRectRoom(only.id, { width: 3500, depth: 3600 }));
    expect(roomInnerRect(layout, only)).toEqual({ x: 0, y: 0, width: 3500, depth: 3600 });
  });

  it('тянет за общей стеной и соседа', () => {
    const base = room(first(), { x: 3200, y: 0, width: 2000, depth: 4000 });
    const left = Object.values(base.rooms).find((entry) => roomInnerRect(base, entry)?.x === 0);
    if (!left) {
      throw new Error('Нет левой комнаты');
    }
    const layout = run(base, resizeRectRoom(left.id, { width: 3500 }));
    expect(areas(layout)).toEqual([14_000_000, 6_000_000]);
  });

  it('держит проём поперечной стены на месте', () => {
    const base = room(first(), { x: 3200, y: 0, width: 2000, depth: 4000 });
    const left = Object.values(base.rooms).find((entry) => roomInnerRect(base, entry)?.x === 0);
    // Нижняя стена соседа идёт от общей стены: её проёмы отсчитываются от сдвигаемого узла.
    const bottom = Object.values(base.walls).find((wall) => {
      const start = getEntity(base.vertices, wall.start);
      const end = getEntity(base.vertices, wall.end);
      return start.x === 3100 && start.y === -100 && end.y === -100;
    });
    if (!left || !bottom) {
      throw new Error('Нет комнаты или нижней стены соседа');
    }
    const passage = {
      kind: 'passage',
      wallId: bottom.id,
      offset: 1000,
      width: 800,
      height: 2100,
      sill: 0,
    } as const;
    const withPassage = run(base, placeOpening(passage), sequentialIds());
    const layout = run(withPassage, resizeRectRoom(left.id, { width: 2500 }));
    const [opening] = Object.values(layout.openings);
    expect(opening?.offset).toBe(1500);
    expect(areas(layout)).toEqual([10_000_000, 10_000_000]);
  });

  it('не пускает сторону за дальнюю стену соседа', () => {
    const base = room(first(), { x: 3200, y: 0, width: 2000, depth: 4000 });
    const left = Object.values(base.rooms).find((entry) => roomInnerRect(base, entry)?.x === 0);
    if (!left) {
      throw new Error('Нет левой комнаты');
    }
    expect(() => resizeRectRoom(left.id, { width: 5500 })(base, sequentialIds())).toThrow(
      CommandError,
    );
  });

  it('отказывает непрямоугольной комнате', () => {
    const layout = run(
      first(),
      extendRoom({
        levelId: 'first',
        inner: { x: 3000, y: 1000, width: 1500, depth: 2000 },
        thickness: 200,
      }),
    );
    const [only] = Object.values(layout.rooms);
    if (!only) {
      throw new Error('Нет комнаты');
    }
    expect(() => resizeRectRoom(only.id, { width: 1000 })(layout, sequentialIds())).toThrow(
      'прямоугольной',
    );
  });
});

describe('двушка из прямоугольников', () => {
  it('собирается без замечаний валидации', () => {
    const rooms: InnerRect[] = [
      { x: 0, y: 0, width: 4000, depth: 4000 },
      { x: 4200, y: 0, width: 3000, depth: 4000 },
      { x: 0, y: 4200, width: 2000, depth: 1800 },
      { x: 2200, y: 4200, width: 1800, depth: 1800 },
      { x: 4200, y: 4200, width: 3000, depth: 1800 },
    ];
    const layout = rooms.reduce((current, inner) => room(current, inner), emptyLayout());
    expect(areas(layout)).toEqual([16_000_000, 12_000_000, 5_400_000, 3_600_000, 3_240_000]);
    expect(validateLayout(layout)).toEqual([]);
  });
});
