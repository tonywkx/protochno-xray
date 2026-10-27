import { getEntity, type Layout } from '@pps/model';
import { createStudioLayout, createWallLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { formatArea, roomList, roomTitle } from './rooms';

/** Две комнаты 3000 × 4000 по осям через общую стену: внутри 2800 × 3800 = 10,64 м². */
function createTwoRooms(): Layout {
  const layout = createWallLayout(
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
  layout.rooms.left = { id: 'left', kind: 'bedroom', boundary: ['a', 'b', 'e', 'f'] };
  layout.rooms.right = { id: 'right', kind: 'living', boundary: ['b', 'c', 'd', 'e'] };
  return layout;
}

describe('roomTitle', () => {
  it('берёт подпись, а без неё — тип', () => {
    const studio = getEntity(createStudioLayout().rooms, 'studio');
    expect(roomTitle(studio)).toBe('Кухня-гостиная');
    expect(roomTitle({ ...studio, name: 'Студия' })).toBe('Студия');
  });
});

describe('roomList', () => {
  it('даёт чистую площадь до десятой', () => {
    // Внутри 5800 × 3800 = 22,04 м².
    expect(roomList(createStudioLayout())).toEqual({
      rows: [{ id: 'studio', title: 'Кухня-гостиная', area: 22 }],
      total: 22,
    });
  });

  it('складывает округлённые площади: итог сходится со строками', () => {
    const { rows, total } = roomList(createTwoRooms());
    expect(rows.map(({ area }) => area)).toEqual([10.6, 10.6]);
    expect(total).toBe(21.2);
  });

  it('не включает в итог балконы и лоджии', () => {
    const layout = createTwoRooms();
    getEntity(layout.rooms, 'right').kind = 'loggia';
    expect(roomList(layout).total).toBe(10.6);
  });
});

describe('formatArea', () => {
  it('пишет площадь с запятой и одним знаком', () => {
    expect(formatArea(22)).toBe('22,0 м²');
    expect(formatArea(10.6)).toBe('10,6 м²');
  });
});
