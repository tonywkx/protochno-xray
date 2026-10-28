import {
  add,
  dot,
  findEntity,
  getEntity,
  roomAt,
  scale,
  subtract,
  wallFace,
  wallFrame,
  wallLevel,
  type Layout,
  type PhotoAnchor,
  type Point,
  type WallSide,
} from '@pps/model';
import { roomTitle } from '../editor/rooms';
import { nearestWall } from '../editor/snap';

// Поверхность, к которой привязывают фото: сторона стены или пол этажа (ADR 0006).

/** Насколько дальше грани стены клик ещё выбирает её сторону, а не пол, мм. */
const FACE_REACH = 400;

export type PhotoSurface =
  { surface: 'wall'; wallId: string; side: WallSide } | { surface: 'floor'; levelId: string };

/** Поверхность под кликом на плане: сторона стены у её грани, иначе пол комнаты. */
export function pickSurface(
  layout: Layout,
  levelId: string,
  point: Point,
): PhotoSurface | undefined {
  const thickest = Math.max(0, ...Object.values(layout.walls).map(({ thickness }) => thickness));
  const hit = nearestWall(layout, levelId, point, thickest / 2 + FACE_REACH);
  if (hit) {
    const wall = getEntity(layout.walls, hit.wallId);
    const frame = wallFrame(layout, wall);
    const across = dot(subtract(point, frame.origin), frame.leftNormal);
    if (Math.abs(across) <= wall.thickness / 2 + FACE_REACH) {
      return { surface: 'wall', wallId: wall.id, side: across > 0 ? 'left' : 'right' };
    }
  }
  return roomAt(layout, levelId, point) ? { surface: 'floor', levelId } : undefined;
}

/** Та же ли поверхность: тогда опорные точки при новой привязке остаются. */
export function isSameSurface(
  anchor: PhotoAnchor | undefined,
  surface: PhotoSurface,
): anchor is PhotoAnchor {
  if (anchor?.surface === 'wall' && surface.surface === 'wall') {
    return anchor.wallId === surface.wallId && anchor.side === surface.side;
  }
  return anchor?.surface === 'floor' && surface.surface === 'floor'
    ? anchor.levelId === surface.levelId
    : false;
}

/** Ключ поверхности: сторона стены или этаж. */
export function surfaceKey(anchor: PhotoAnchor): string {
  return anchor.surface === 'wall'
    ? `wall:${anchor.wallId}:${anchor.side}`
    : `floor:${anchor.levelId}`;
}

/** Подпись поверхности для человека: «Стена 3240 мм · Кухня», «Пол · Санузел». */
export function surfaceTitle(layout: Layout, anchor: PhotoAnchor): string {
  if (anchor.surface === 'floor') {
    const level = findEntity(layout.levels, anchor.levelId);
    const room =
      anchor.points.length > 0
        ? roomAt(layout, anchor.levelId, centroid(anchor.points.map(({ at }) => at)))
        : undefined;
    return `Пол · ${room ? roomTitle(room) : (level?.name ?? 'этаж не найден')}`;
  }
  const wall = findEntity(layout.walls, anchor.wallId);
  if (!wall) {
    return 'Стена не найдена';
  }
  const frame = wallFrame(layout, wall);
  // Чуть в сторону от грани посередине стены — там комната, в которую смотрит сторона.
  const outward = (wall.thickness / 2 + 100) * (anchor.side === 'left' ? 1 : -1);
  const inside = add(
    add(frame.origin, scale(frame.direction, frame.length / 2)),
    scale(frame.leftNormal, outward),
  );
  const room = roomAt(layout, wallLevel(layout, wall).id, inside);
  let length = '';
  try {
    length = ` ${String(Math.round(wallFace(layout, wall.id, anchor.side).length))} мм`;
  } catch {
    // Стена нулевой длины: грани нет, подпись без длины.
  }
  return `Стена${length} · ${room ? roomTitle(room) : 'снаружи'}`;
}

export function centroid(points: readonly Point[]): Point {
  const sum = points.reduce((total, point) => add(total, point), { x: 0, y: 0 });
  return scale(sum, 1 / Math.max(points.length, 1));
}
