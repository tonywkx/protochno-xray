import {
  add,
  faceToWall,
  getEntity,
  isPointInPolygon,
  roomInnerPolygon,
  roomLevel,
  scale,
  sideToPlan,
  wallFootprints,
  wallFrame,
  wallLevel,
  wallSolids,
  type EngineeringSystem,
  type Layout,
  type Photo,
  type Point,
  type WallFace,
} from '@pps/model';
import { formatArea, roomList } from '../editor/rooms';
import { boundsOf, expand, MARGIN, type Bounds } from '../photos/frame';
import { centroid } from '../photos/surface';
import { rectCorners } from '../xray/collector';
import { floorDimensions, wallDimensions, type Dimension } from '../xray/dimensions';
import { markupView, type MarkupView } from '../xray/surface';
import { SYSTEMS } from '../xray/systems';

// Листы паспорта разводки (ADR 0007) из модели квартиры: план пола каждого этажа и развёртки
// граней стен с трассами, выводами, коллекторами или фото. Чертёж — в мм модели, ось Y вверх:
// на стене это развёртка грани (s, v), на полу — координаты плана.

export interface DrawnPhoto {
  photo: Photo;
  /** Куда ложится выпрямленное фото: оно выпрямляется ровно в эту рамку. */
  bounds: Bounds;
  /** Только на плане: фото пола обрезается по комнате, чтобы не залезать в соседние. */
  clip?: Point[];
}

export interface DrawnRoute {
  points: Point[];
  system: EngineeringSystem;
  diameter?: number;
}

export interface DrawnOutlet {
  at: Point;
  system: EngineeringSystem;
  name?: string;
}

export interface DrawnCollector {
  corners: Point[];
  systems: EngineeringSystem[];
  name?: string;
}

export interface DrawnWall {
  polygon: Point[];
  /** Участок стены до пола; без него — над проёмом или под окном, рисуется светлее. */
  solid: boolean;
}

export interface Label {
  at: Point;
  lines: string[];
  /** Метка грани на плане: «С1» в кружке. */
  mark?: boolean;
}

export interface Drawing {
  bounds: Bounds;
  photos: DrawnPhoto[];
  walls: DrawnWall[];
  outlines: Point[][];
  routes: DrawnRoute[];
  outlets: DrawnOutlet[];
  collectors: DrawnCollector[];
  labels: Label[];
  dimensions: Dimension[];
}

export interface Sheet {
  kind: 'plan' | 'wall';
  title: string;
  drawing: Drawing;
}

export interface LegendEntry {
  system: EngineeringSystem;
  label: string;
  color: string;
  /** Диаметры этой системы на объекте по возрастанию, мм. */
  diameters: number[];
}

export interface Passport {
  sheets: Sheet[];
  legend: LegendEntry[];
}

/** Насколько метка грани отходит от неё в комнату, мм. */
const MARK_INSET = 350;

/** Поле вокруг трасс, вышедших за рамку развёртки, мм. */
const OVERFLOW = 150;

/** Листы паспорта: планы этажей, затем грани стен, помеченные на плане «С1», «С2»… */
export function passportSheets(layout: Layout): Passport {
  const faces = documentedFaces(layout);
  const levels = Object.values(layout.levels).toSorted((a, b) => a.elevation - b.elevation);
  const plans = levels.flatMap((level) => {
    const drawing = planDrawing(
      layout,
      level.id,
      faces.filter((face) => face.levelId === level.id),
    );
    return drawing ? [{ kind: 'plan' as const, title: `План пола · ${level.name}`, drawing }] : [];
  });
  const walls = faces.map(({ mark, view }) => ({
    kind: 'wall' as const,
    title: `${mark} · ${view.title}`,
    drawing: wallDrawing(view),
  }));
  return { sheets: [...plans, ...walls], legend: legend(layout) };
}

interface DocumentedFace {
  mark: string;
  levelId: string;
  view: MarkupView & { wall: { face: WallFace } };
}

/** Грани, на которых есть что показать, по одной на грань, в порядке этажей и стен. */
function documentedFaces(layout: Layout): DocumentedFace[] {
  const seen = new Set<string>();
  const faces: Omit<DocumentedFace, 'mark'>[] = [];
  for (const wall of Object.values(layout.walls)) {
    for (const side of ['left', 'right'] as const) {
      const view = markupView(layout, { surface: 'wall', wallId: wall.id, side });
      if (!view?.wall) {
        continue;
      }
      const [first] = view.wall.face.parts;
      const key = `${first.wallId}:${first.side}`;
      const isEmpty =
        view.routes.length + view.outlets.length + view.collectors.length + view.photos.length ===
        0;
      if (seen.has(key) || isEmpty) {
        continue;
      }
      seen.add(key);
      faces.push({
        levelId: wallLevel(layout, wall).id,
        view: view as DocumentedFace['view'],
      });
    }
  }
  const order = new Map(
    Object.values(layout.levels)
      .toSorted((a, b) => a.elevation - b.elevation)
      .map((level, index) => [level.id, index]),
  );
  return faces
    .toSorted((a, b) => (order.get(a.levelId) ?? 0) - (order.get(b.levelId) ?? 0))
    .map((face, index) => ({ ...face, mark: `С${String(index + 1)}` }));
}

function planDrawing(
  layout: Layout,
  levelId: string,
  faces: readonly DocumentedFace[],
): Drawing | undefined {
  const footprints = wallFootprints(layout);
  const walls = Object.values(layout.walls).filter(
    (wall) => wallLevel(layout, wall).id === levelId,
  );
  const drawnWalls = walls.flatMap((wall): DrawnWall[] => {
    const footprint = footprints.get(wall.id);
    if (!footprint) {
      return [];
    }
    const solids = wallSolids(layout, wall, footprint).filter(({ bottom }) => bottom === 0);
    return [
      { polygon: footprint.polygon, solid: false },
      ...solids.map(({ polygon }) => ({ polygon, solid: true })),
    ];
  });
  if (drawnWalls.length === 0) {
    return undefined;
  }

  const rows = new Map(roomList(layout).rows.map((row) => [row.id, row]));
  const rooms = Object.values(layout.rooms)
    .filter((room) => roomLevel(layout, room).id === levelId)
    .map((room) => ({ room, outline: roomInnerPolygon(layout, room) }));
  const routes = Object.values(layout.routes).flatMap((route): DrawnRoute[] =>
    route.surface === 'floor' && route.levelId === levelId
      ? [{ points: route.points, system: route.system, diameter: route.diameter }]
      : [],
  );
  const outlets = Object.values(layout.outlets).flatMap((outlet): DrawnOutlet[] =>
    outlet.surface === 'floor' && outlet.levelId === levelId
      ? [{ at: outlet.position, system: outlet.system, name: outlet.name }]
      : [],
  );
  const measured = [...routes.flatMap(({ points }) => points), ...outlets.map(({ at }) => at)];

  return {
    bounds: expand(
      boundsOf([...drawnWalls.flatMap(({ polygon }) => polygon), ...measured]),
      MARGIN,
    ),
    photos: rooms.flatMap(({ room, outline }) => {
      const view = markupView(layout, { surface: 'floor', levelId, roomId: room.id });
      return view
        ? view.photos.map((photo) => ({ photo, bounds: view.bounds, clip: outline }))
        : [];
    }),
    walls: drawnWalls,
    outlines: [],
    routes,
    outlets,
    collectors: [],
    labels: [
      ...rooms.map(({ room, outline }) => {
        const row = rows.get(room.id);
        return {
          at: centroid(outline),
          lines: row ? [row.title, formatArea(row.area)] : [],
        };
      }),
      ...faces.map((face) => ({
        at: markAt(layout, face.view.wall.face),
        lines: [face.mark],
        mark: true,
      })),
    ],
    // Размеры — до стен той комнаты, в которой точка.
    dimensions: rooms.flatMap(({ outline }) =>
      floorDimensions(
        measured.filter((point) => isPointInPolygon(point, outline)),
        outline,
      ),
    ),
  };
}

/** Метка грани на плане: от середины грани в комнату, куда смотрит её сторона. */
function markAt(layout: Layout, face: WallFace): Point {
  const { wallId, side, u } = faceToWall(face, face.length / 2);
  const wall = getEntity(layout.walls, wallId);
  const inward = scale(wallFrame(layout, wall).leftNormal, side === 'left' ? 1 : -1);
  return add(sideToPlan(layout, wall, side, u), scale(inward, MARK_INSET));
}

function wallDrawing(view: DocumentedFace['view']): Drawing {
  const routes = view.routes.map(({ route, points }) => ({
    points,
    system: route.system,
    diameter: route.diameter,
  }));
  const outlets = view.outlets.map(({ outlet, at }) => ({
    at,
    system: outlet.system,
    name: outlet.name,
  }));
  const collectors = view.collectors.map(({ collector, rect }) => ({
    corners: rectCorners(rect),
    systems: collector.systems,
    name: collector.name,
  }));
  // У коллектора — ближний к полу угол и верх, как в редакторе трасс.
  const measured = [
    ...routes.flatMap(({ points }) => points),
    ...outlets.map(({ at }) => at),
    ...view.collectors.flatMap(({ rect }) => [
      { x: rect.left, y: rect.bottom },
      { x: rect.right, y: rect.top },
    ]),
  ];
  const overflow = expand(boundsOf([...view.outline, ...measured]), OVERFLOW);
  return {
    bounds: {
      minX: Math.min(view.bounds.minX, overflow.minX),
      minY: Math.min(view.bounds.minY, overflow.minY),
      maxX: Math.max(view.bounds.maxX, overflow.maxX),
      maxY: Math.max(view.bounds.maxY, overflow.maxY),
    },
    photos: view.photos.map((photo) => ({ photo, bounds: view.bounds })),
    walls: [],
    outlines: [view.outline],
    routes,
    outlets,
    collectors,
    labels: [],
    dimensions: wallDimensions(measured, view.wall.face.length),
  };
}

/** Системы объекта в порядке справочника, с диаметрами трасс и выводов. */
function legend(layout: Layout): LegendEntry[] {
  const used = new Map<EngineeringSystem, Set<number>>();
  const use = (system: EngineeringSystem, diameter?: number) => {
    const diameters = used.get(system) ?? new Set();
    if (diameter !== undefined) {
      diameters.add(diameter);
    }
    used.set(system, diameters);
  };
  for (const { system, diameter } of [
    ...Object.values(layout.routes),
    ...Object.values(layout.outlets),
  ]) {
    use(system, diameter);
  }
  for (const collector of Object.values(layout.collectors)) {
    collector.systems.forEach((system) => {
      use(system);
    });
  }
  return SYSTEMS.flatMap(({ system, label, color }) => {
    const diameters = used.get(system);
    return diameters
      ? [{ system, label, color, diameters: [...diameters].toSorted((a, b) => a - b) }]
      : [];
  });
}
