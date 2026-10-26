import type { Layout, Project } from './schema';

/**
 * Студия 6 × 4 м по осям стен: окно на южной стене, входная дверь на северной, диван.
 * Узлы a → b → c → d обходят контур против часовой стрелки.
 * Каждый вызов возвращает новый объект, поэтому тесты могут его менять.
 */
export function createStudioLayout(): Layout {
  return {
    levels: {
      first: { id: 'first', name: '1 этаж', elevation: 0, height: 2700 },
    },
    vertices: {
      a: { id: 'a', levelId: 'first', x: 0, y: 0 },
      b: { id: 'b', levelId: 'first', x: 6000, y: 0 },
      c: { id: 'c', levelId: 'first', x: 6000, y: 4000 },
      d: { id: 'd', levelId: 'first', x: 0, y: 4000 },
    },
    walls: {
      south: { id: 'south', start: 'a', end: 'b', thickness: 200, loadBearing: true, finishes: {} },
      east: { id: 'east', start: 'b', end: 'c', thickness: 200, loadBearing: true, finishes: {} },
      north: {
        id: 'north',
        start: 'c',
        end: 'd',
        thickness: 200,
        loadBearing: true,
        finishes: { right: 'paint-white' },
      },
      west: { id: 'west', start: 'd', end: 'a', thickness: 200, loadBearing: true, finishes: {} },
    },
    openings: {
      window: {
        id: 'window',
        kind: 'window',
        wallId: 'south',
        offset: 2000,
        width: 1500,
        height: 1500,
        sill: 900,
      },
      entrance: {
        id: 'entrance',
        kind: 'door',
        wallId: 'north',
        offset: 500,
        width: 900,
        height: 2100,
        sill: 0,
        hinge: 'start',
        swing: 'right',
      },
    },
    rooms: {
      studio: {
        id: 'studio',
        kind: 'kitchen-living',
        boundary: ['a', 'b', 'c', 'd'],
        floorMaterial: 'oak-laminate',
      },
    },
    items: {
      sofa: {
        id: 'sofa',
        levelId: 'first',
        catalogId: 'sofa-basic',
        position: { x: 3000, y: 2000 },
        elevation: 0,
        rotation: 0,
        size: { width: 2000, depth: 900, height: 800 },
      },
    },
    underlays: {},
  };
}

export function createStudioProject(): Project {
  return {
    schemaVersion: 1,
    id: 'project',
    name: 'Студия',
    site: { complex: 'ЖК Пример', geo: { lat: 56.85, lon: 53.2 }, planNorth: 0 },
    baseVariantId: 'base',
    variants: {
      base: { id: 'base', name: 'Как в планировке', layout: createStudioLayout() },
    },
  };
}

/** Раскладка из узлов и стен на одном этаже — для геометрических тестов. Толщина по умолчанию 200 мм. */
export function createWallLayout(
  vertices: Record<string, [x: number, y: number]>,
  walls: Record<string, [start: string, end: string, thickness?: number]>,
): Layout {
  return {
    levels: { first: { id: 'first', name: '1 этаж', elevation: 0, height: 2700 } },
    vertices: Object.fromEntries(
      Object.entries(vertices).map(([id, [x, y]]) => [id, { id, levelId: 'first', x, y }]),
    ),
    walls: Object.fromEntries(
      Object.entries(walls).map(([id, [start, end, thickness = 200]]) => [
        id,
        { id, start, end, thickness, loadBearing: false, finishes: {} },
      ]),
    ),
    openings: {},
    rooms: {},
    items: {},
    underlays: {},
  };
}
