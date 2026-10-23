import { normalize, type Layout } from '@pps/model';
import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { cutawayWallIds } from './cutaway';

/** Взгляд с юго-востока на северо-запад: X на плане — восток, Y — север. */
const fromSouthEast = normalize({ x: -1, y: 1 });
const fromNorthWest = normalize({ x: 1, y: -1 });

/** Студия 6 × 4 м, разделённая перегородкой `middle` по x = 3000 на две комнаты. */
function createTwoRoomLayout(): Layout {
  const layout = createStudioLayout();
  layout.vertices.m1 = { id: 'm1', levelId: 'first', x: 3000, y: 0 };
  layout.vertices.m2 = { id: 'm2', levelId: 'first', x: 3000, y: 4000 };
  layout.walls = {
    southWest: {
      id: 'southWest',
      start: 'a',
      end: 'm1',
      thickness: 200,
      loadBearing: true,
      finishes: {},
    },
    southEast: {
      id: 'southEast',
      start: 'm1',
      end: 'b',
      thickness: 200,
      loadBearing: true,
      finishes: {},
    },
    east: { id: 'east', start: 'b', end: 'c', thickness: 200, loadBearing: true, finishes: {} },
    northEast: {
      id: 'northEast',
      start: 'c',
      end: 'm2',
      thickness: 200,
      loadBearing: true,
      finishes: {},
    },
    northWest: {
      id: 'northWest',
      start: 'm2',
      end: 'd',
      thickness: 200,
      loadBearing: true,
      finishes: {},
    },
    west: { id: 'west', start: 'd', end: 'a', thickness: 200, loadBearing: true, finishes: {} },
    middle: {
      id: 'middle',
      start: 'm1',
      end: 'm2',
      thickness: 100,
      loadBearing: false,
      finishes: {},
    },
  };
  layout.openings = {};
  layout.rooms = {
    left: { id: 'left', kind: 'bedroom', boundary: ['a', 'm1', 'm2', 'd'] },
    right: { id: 'right', kind: 'kitchen-living', boundary: ['m1', 'b', 'c', 'm2'] },
  };
  return layout;
}

describe('cutawayWallIds', () => {
  it('срезает стены, обращённые к камере, и оставляет задние', () => {
    const layout = createStudioLayout();
    expect(cutawayWallIds(layout, fromSouthEast)).toEqual(new Set(['south', 'east']));
    expect(cutawayWallIds(layout, fromNorthWest)).toEqual(new Set(['north', 'west']));
  });

  it('не зависит от направления обхода контура комнаты', () => {
    const layout = createStudioLayout();
    layout.rooms.studio?.boundary.reverse();
    expect(cutawayWallIds(layout, fromSouthEast)).toEqual(new Set(['south', 'east']));
  });

  it('не срезает стены вдоль взгляда', () => {
    const layout = createStudioLayout();
    expect(cutawayWallIds(layout, { x: 0, y: 1 })).toEqual(new Set(['south']));
  });

  it('срезает перегородку, которая закрывает дальнюю комнату', () => {
    const layout = createTwoRoomLayout();
    expect(cutawayWallIds(layout, fromSouthEast)).toEqual(
      new Set(['southWest', 'southEast', 'east', 'middle']),
    );
  });

  it('не срезает стены вне контуров комнат', () => {
    const layout = createStudioLayout();
    layout.rooms = {};
    expect(cutawayWallIds(layout, fromSouthEast)).toEqual(new Set());
  });
});
