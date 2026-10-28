import { distance, isSamePoint, polygonArea } from './geometry';
import type { Layout, Level, Room, Route, Vertex, Wall } from './schema';

// Производные величины раскладки. Функции рассчитаны на модель без проблем
// по validateLayout: битая ссылка здесь — ошибка программы, а не данных.

/** Сущность по id. Ключи из прототипа (`constructor` и т. п.) не находятся. */
export function findEntity<T>(entities: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.hasOwn(entities, id) ? entities[id] : undefined;
}

/** Сущность по id; бросает исключение, если её нет. */
export function getEntity<T>(entities: Readonly<Record<string, T>>, id: string): T {
  const entity = findEntity(entities, id);
  if (entity === undefined) {
    throw new Error(`Сущность ${id} не найдена`);
  }
  return entity;
}

export function wallEndpoints(layout: Layout, wall: Wall): [start: Vertex, end: Vertex] {
  return [getEntity(layout.vertices, wall.start), getEntity(layout.vertices, wall.end)];
}

/** Длина стены по оси, мм. */
export function wallLength(layout: Layout, wall: Wall): number {
  const [start, end] = wallEndpoints(layout, wall);
  return distance(start, end);
}

/** Этаж стены — этаж её узлов. */
export function wallLevel(layout: Layout, wall: Wall): Level {
  return getEntity(layout.levels, getEntity(layout.vertices, wall.start).levelId);
}

/** Высота стены, мм. Без своей высоты стена доходит до потолка этажа. */
export function wallHeight(layout: Layout, wall: Wall): number {
  return wall.height ?? wallLevel(layout, wall).height;
}

/** Этаж комнаты — этаж узлов её контура. */
export function roomLevel(layout: Layout, room: Room): Level {
  const firstVertexId = room.boundary[0];
  if (firstVertexId === undefined) {
    throw new Error(`У комнаты ${room.id} пустой контур`);
  }
  return getEntity(layout.levels, getEntity(layout.vertices, firstVertexId).levelId);
}

/** Стена между двумя узлами в любом направлении. */
export function findWallBetween(layout: Layout, a: string, b: string): Wall | undefined {
  return Object.values(layout.walls).find(
    (wall) => (wall.start === a && wall.end === b) || (wall.start === b && wall.end === a),
  );
}

export function roomPolygon(layout: Layout, room: Room): Vertex[] {
  return room.boundary.map((id) => getEntity(layout.vertices, id));
}

/** Площадь комнаты по осям стен, мм². Больше чистой площади на половину толщины стен по периметру. */
export function roomAxialArea(layout: Layout, room: Room): number {
  return polygonArea(roomPolygon(layout, room));
}

/** Совпадает ли точка трассы с предыдущей: между ними отрезок нулевой длины. */
export function repeatsPrevious(route: Route, index: number): boolean {
  if (route.surface === 'wall') {
    const [previous, point] = [route.points[index - 1], route.points[index]];
    return (
      previous !== undefined &&
      point !== undefined &&
      previous.u === point.u &&
      previous.v === point.v
    );
  }
  const [previous, point] = [route.points[index - 1], route.points[index]];
  return previous !== undefined && point !== undefined && isSamePoint(previous, point);
}
