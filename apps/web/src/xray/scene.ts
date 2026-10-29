import {
  add,
  findEntity,
  getEntity,
  scale,
  sideToPlan,
  wallFrame,
  wallLevel,
  type Collector,
  type Layout,
  type UVPoint,
  type Wall,
  type WallSide,
} from '@pps/model';
import { toMeters, toScenePosition } from '../scene/scene-geometry';
import { systemColor } from './systems';

// Рентген в 3D (шаг 13): трассы, выводы и коллекторы инженерного слоя в координатах сцены, м.
// Стенные трубы лежат на плоскости стороны стены на высоте `v` от чистого пола. Глубину
// в стяжке модель не хранит, поэтому напольные трубы лежат на полу: иначе пол их закроет.

export type Vec3 = [number, number, number];

/** Без диаметра труба рисуется как самая ходовая, мм. */
const DEFAULT_DIAMETER = 20;
/** Тоньше труба в изометрии не видна, мм. */
const MIN_RADIUS = 10;
/** Вывод крупнее своей трубы, чтобы его было видно на конце трассы. */
const OUTLET_SCALE = 2;
/** Короб коллектора выступает из стороны стены, мм. */
const COLLECTOR_DEPTH = 80;
const COLLECTOR_COLOR = '#8f969c';

export interface XrayPipe {
  id: string;
  color: string;
  radius: number;
  points: Vec3[];
}

export interface XrayOutlet {
  id: string;
  color: string;
  radius: number;
  at: Vec3;
}

export interface XrayCollector {
  id: string;
  color: string;
  center: Vec3;
  size: Vec3;
  /** Поворот вокруг вертикали: ось X короба — вдоль стены. */
  rotation: number;
}

export interface XrayScene {
  pipes: XrayPipe[];
  outlets: XrayOutlet[];
  collectors: XrayCollector[];
}

function pipeRadius(diameter: number | undefined): number {
  return Math.max((diameter ?? DEFAULT_DIAMETER) / 2, MIN_RADIUS);
}

/** Стена, на которой можно рисовать: есть в раскладке и не нулевой длины. */
function drawableWall(layout: Layout, wallId: string): Wall | undefined {
  const wall = findEntity(layout.walls, wallId);
  return wall && wallFrame(layout, wall).length > 0 ? wall : undefined;
}

/** Инженерный слой раскладки в координатах сцены. Сущности без своей стены пропускаются. */
export function xrayScene(layout: Layout): XrayScene {
  const onWall = (wall: Wall, side: WallSide, { u, v }: UVPoint): Vec3 =>
    toScenePosition(sideToPlan(layout, wall, side, u), wallLevel(layout, wall).elevation + v);
  const levelElevation = (levelId: string) => getEntity(layout.levels, levelId).elevation;

  const pipes = Object.values(layout.routes).flatMap((route): XrayPipe[] => {
    const radius = pipeRadius(route.diameter);
    let points: Vec3[];
    if (route.surface === 'wall') {
      const wall = drawableWall(layout, route.wallId);
      if (!wall) {
        return [];
      }
      points = route.points.map((point) => onWall(wall, route.side, point));
    } else {
      points = route.points.map((point) =>
        toScenePosition(point, levelElevation(route.levelId) + radius),
      );
    }
    return [{ id: route.id, color: systemColor(route.system), radius: toMeters(radius), points }];
  });

  const outlets = Object.values(layout.outlets).flatMap((outlet): XrayOutlet[] => {
    const radius = pipeRadius(outlet.diameter) * OUTLET_SCALE;
    let at: Vec3;
    if (outlet.surface === 'wall') {
      const wall = drawableWall(layout, outlet.wallId);
      if (!wall) {
        return [];
      }
      at = onWall(wall, outlet.side, outlet.position);
    } else {
      at = toScenePosition(outlet.position, levelElevation(outlet.levelId) + radius);
    }
    return [{ id: outlet.id, color: systemColor(outlet.system), radius: toMeters(radius), at }];
  });

  const collectors = Object.values(layout.collectors).flatMap((collector) => {
    const wall = drawableWall(layout, collector.wallId);
    return wall ? [collectorBox(layout, wall, collector)] : [];
  });

  return { pipes, outlets, collectors };
}

/** Короб коллектора на стороне стены: задней гранью на её плоскости, весь в комнате. */
function collectorBox(layout: Layout, wall: Wall, collector: Collector): XrayCollector {
  const { direction, leftNormal } = wallFrame(layout, wall);
  const outward = scale(leftNormal, collector.side === 'left' ? 1 : -1);
  const face = sideToPlan(layout, wall, collector.side, collector.offset + collector.width / 2);
  const center = add(face, scale(outward, COLLECTOR_DEPTH / 2));
  const elevation = wallLevel(layout, wall).elevation + collector.elevation + collector.height / 2;
  return {
    id: collector.id,
    color: COLLECTOR_COLOR,
    center: toScenePosition(center, elevation),
    size: [toMeters(collector.width), toMeters(collector.height), toMeters(COLLECTOR_DEPTH)],
    // Направление стены (dx, dy) в плане — (dx, 0, −dy) в сцене: это поворот X на atan2(dy, dx).
    rotation: Math.atan2(direction.y, direction.x),
  };
}
