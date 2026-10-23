import {
  cyclicPairs,
  dot,
  findWallBetween,
  normalize,
  perpendicular,
  roomPolygon,
  signedArea,
  subtract,
  type Layout,
  type Point,
} from '@pps/model';

// Срез стен как у кукольного домика: стена мешает заглянуть в комнату, если камера
// смотрит на неё снаружи этой комнаты. Задние стены комнат остаются целыми, передние
// опускаются. Перегородка между комнатами снаружи для одной из них, поэтому срезается,
// если только не стоит почти вдоль взгляда. Стены вне контуров комнат не срезаются.

/** Косинус между взглядом и нормалью стены, ниже которого стена стоит почти вдоль взгляда и не мешает. */
const FACING_THRESHOLD = 0.05;

/** Высота срезанной стены, мм: видно, где стена, но она не закрывает комнату. */
export const CUT_WALL_HEIGHT = 300;

/**
 * Id стен, которые срезаются при взгляде вдоль `viewDirection` — единичного
 * горизонтального направления от камеры к цели в координатах плана.
 */
export function cutawayWallIds(layout: Layout, viewDirection: Point): Set<string> {
  const cut = new Set<string>();
  for (const room of Object.values(layout.rooms)) {
    const polygon = roomPolygon(layout, room);
    const counterClockwise = signedArea(polygon) > 0 ? polygon : polygon.toReversed();

    for (const [from, to] of cyclicPairs(counterClockwise)) {
      const wall = findWallBetween(layout, from.id, to.id);
      // При обходе против часовой стрелки комната лежит слева от ребра.
      const inward = perpendicular(normalize(subtract(to, from)));
      if (wall && dot(inward, viewDirection) > FACING_THRESHOLD) {
        cut.add(wall.id);
      }
    }
  }
  return cut;
}
