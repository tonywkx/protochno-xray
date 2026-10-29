import {
  addRectRoom,
  addWall,
  add,
  extendRoom,
  distance,
  findEntity,
  isSamePoint,
  placeOpening,
  scale,
  wallFrame,
  type Command,
  type InnerRect,
  type Layout,
  type Point,
  type RoomKind,
} from '@pps/model';
import { useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  BoxGeometry,
  type Group,
  Matrix4,
  MeshBasicNodeMaterial,
  Plane,
  Raycaster,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { openingDraft, type OpeningKind } from '../editor/opening-draft';
import { placeRect, type PlanMode, type RectSize } from '../editor/rect-place';
import { nearestWall, snapPoint, snapRef, straighten, type Snap } from '../editor/snap';
import { toMeters, toPlanPoint, toScenePosition } from './scene-geometry';

/** Инструмент обводки и его настройки. */
export type TraceTool =
  | { kind: 'plan'; mode: PlanMode; roomKind: RoomKind; size: RectSize; thickness: number }
  | { kind: 'walls'; thickness: number; loadBearing: boolean }
  | { kind: 'opening'; openingKind: OpeningKind }
  | { kind: 'calibrate' }
  | { kind: 'rooms' }
  | { kind: 'photos' }
  | { kind: 'routes' };

/** Радиус привязки, пиксели экрана. */
const SNAP_PIXELS = 12;
/** Сдвиг указателя, пиксели, после которого нажатие — уже перетаскивание камеры, а не клик. */
const CLICK_SLOP = 5;
/** Узел после правки ищется по точке с таким допуском, мм: точка на наклонной стене округлена. */
const ANCHOR_TOLERANCE = 1;
/** Подъём и толщина подсказок над полом, мм. */
const PREVIEW_LIFT = 10;
const PREVIEW_HEIGHT = 20;
/** Ширина линии калибровки и контура будущей комнаты, мм. */
const MEASURE_WIDTH = 40;
/** Запас ширины подсказки проёма над толщиной стены, мм. */
const OPENING_MARGIN = 60;
/** Радиус маркера привязки, м. */
const MARKER_RADIUS = 0.08;

const UP = new Vector3(0, 1, 0);
const UNIT_BOX = new BoxGeometry(1, 1, 1);
const MARKER = new SphereGeometry(MARKER_RADIUS, 16, 12);
const raycaster = new Raycaster();

/** Подсказки рисуются поверх стен: без проверки глубины и после всего прозрачного. */
function previewMaterial(color: string, opacity: number): MeshBasicNodeMaterial {
  return new MeshBasicNodeMaterial({
    color,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
}

const GHOST_WALL = previewMaterial('#d9734e', 0.55);
const GHOST_OPENING = previewMaterial('#e0a43a', 0.8);
const MEASURE = previewMaterial('#2f6fa8', 0.9);
const MARKERS: Record<Snap['kind'], MeshBasicNodeMaterial> = {
  vertex: previewMaterial('#d9734e', 1),
  wall: previewMaterial('#e0a43a', 1),
  free: previewMaterial('#6b5d50', 1),
};

interface TracerProps {
  layout: Layout;
  levelId: string;
  /** Отметка пола этажа, мм. */
  elevation: number;
  tool: TraceTool;
  /** Отрезок калибровки, который ждёт ввода длины. */
  measured?: readonly [Point, Point];
  /** Выполняет правку. False — команда отказала, и шаг инструмента не засчитан. */
  onCommand: (command: Command) => boolean;
  onMeasure: (a: Point, b: Point) => void;
  /** Клик по полу инструментом комнат или фото. */
  onFloorClick: (point: Point) => void;
  /** Подсказка, когда клик не попал туда, куда нужно. */
  onMiss: (message: string) => void;
}

/** Указатель под курсором: точка на полу этажа и радиус привязки при текущем масштабе, мм. */
interface Cursor {
  point: Point;
  radius: number;
}

/**
 * Обводка по клику на полу этажа: прямоугольник конструктора, цепочка стен, проём по двум
 * точкам на стене, отрезок калибровки, комната или привязка фото по клику. Перетаскивание
 * остаётся камере, Esc сбрасывает начатое.
 */
export function Tracer(props: TracerProps) {
  const { layout, levelId, elevation, tool, measured } = props;
  const getState = useThree((state) => state.get);
  /** Начало координат плана в сцене: группа-родитель сдвинута на центр раскладки. */
  const origin = useRef<Group>(null);
  /** Предыдущая точка цепочки стен или первая точка проёма и калибровки. */
  const [anchor, setAnchor] = useState<Point>();
  /** Первая точка цепочки стен: клик в неё замыкает контур и заканчивает цепочку. */
  const [chainStart, setChainStart] = useState<Point>();
  const [openingWallId, setOpeningWallId] = useState<string>();
  const [cursor, setCursor] = useState<Cursor>();

  const reset = () => {
    setAnchor(undefined);
    setChainStart(undefined);
    setOpeningWallId(undefined);
  };

  const cursorAt = (event: PointerEvent): Cursor | undefined => {
    const { camera, gl } = getState();
    const parent = origin.current;
    if (!parent) {
      return undefined;
    }
    // Сцена рисуется по требованию: у только что созданной группы матрица ещё не посчитана.
    parent.updateWorldMatrix(true, false);
    const rect = gl.domElement.getBoundingClientRect();
    raycaster.setFromCamera(
      new Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const ray = raycaster.ray.clone().applyMatrix4(new Matrix4().copy(parent.matrixWorld).invert());
    const hit = ray.intersectPlane(new Plane(UP, -toMeters(elevation)), new Vector3());
    // У ортографической камеры R3F метр сцены — `zoom` пикселей.
    return hit
      ? { point: toPlanPoint(hit), radius: (SNAP_PIXELS / camera.zoom) * 1000 }
      : undefined;
  };

  const clickWalls = ({ point, radius }: Cursor) => {
    if (tool.kind !== 'walls') {
      return;
    }
    const end = snapPoint(layout, point, { levelId, radius, from: anchor });
    if (!anchor) {
      setAnchor(end.point);
      setChainStart(end.point);
      return;
    }
    if (isSamePoint(end.point, anchor)) {
      reset();
      return;
    }
    // Узел прошлого конца уже в раскладке: находим его по точке.
    const start = snapPoint(layout, anchor, { levelId, radius: ANCHOR_TOLERANCE });
    const { thickness, loadBearing } = tool;
    const command = addWall({
      levelId,
      start: snapRef(start),
      end: snapRef(end),
      thickness,
      loadBearing,
    });
    if (!props.onCommand(command)) {
      return;
    }
    if (chainStart && isSamePoint(end.point, chainStart)) {
      reset();
    } else {
      setAnchor(end.point);
    }
  };

  const clickPlan = ({ point, radius }: Cursor) => {
    if (tool.kind !== 'plan') {
      return;
    }
    const inner = placeRect(layout, levelId, point, tool.size, radius, tool.mode);
    const { thickness } = tool;
    props.onCommand(
      tool.mode === 'room'
        ? addRectRoom({ levelId, inner, thickness, kind: tool.roomKind })
        : extendRoom({ levelId, inner, thickness }),
    );
  };

  const clickOpening = ({ point, radius }: Cursor) => {
    if (tool.kind !== 'opening') {
      return;
    }
    const wall = openingWallId === undefined ? undefined : findEntity(layout.walls, openingWallId);
    if (!anchor || !wall) {
      const hit = nearestWall(layout, levelId, point, radius);
      if (!hit) {
        props.onMiss('Кликните по стене');
        return;
      }
      setOpeningWallId(hit.wallId);
      setAnchor(point);
      return;
    }
    const draft = openingDraft(layout, wall.id, tool.openingKind, anchor, point);
    if (draft) {
      props.onCommand(placeOpening(draft));
    }
    reset();
  };

  const clickCalibrate = ({ point }: Cursor) => {
    if (!anchor) {
      setAnchor(point);
      return;
    }
    const end = straighten(anchor, point);
    if (!isSamePoint(end, anchor)) {
      props.onMeasure(anchor, end);
      setAnchor(undefined);
    }
  };

  const handleClick = useEffectEvent((event: PointerEvent) => {
    const at = cursorAt(event);
    if (!at) {
      return;
    }
    if (tool.kind === 'plan') {
      clickPlan(at);
    } else if (tool.kind === 'walls') {
      clickWalls(at);
    } else if (tool.kind === 'opening') {
      clickOpening(at);
    } else if (tool.kind === 'calibrate') {
      clickCalibrate(at);
    } else {
      props.onFloorClick(at.point);
    }
  });
  const handleMove = useEffectEvent((event: PointerEvent | undefined) => {
    setCursor(event && cursorAt(event));
  });
  const handleCancel = useEffectEvent(() => {
    reset();
  });

  useEffect(() => {
    const canvas = getState().gl.domElement;
    let press: { id: number; x: number; y: number } | undefined;

    const handleDown = (event: PointerEvent) => {
      press =
        event.button === 0 && event.isPrimary
          ? { id: event.pointerId, x: event.clientX, y: event.clientY }
          : undefined;
    };
    const handleUp = (event: PointerEvent) => {
      if (
        press?.id === event.pointerId &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP
      ) {
        handleClick(event);
      }
      press = undefined;
    };
    const handlePointerMove = (event: PointerEvent) => {
      handleMove(event);
    };
    const handleLeave = () => {
      handleMove(undefined);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') {
        handleCancel();
      }
    };

    canvas.style.cursor = 'crosshair';
    canvas.addEventListener('pointerdown', handleDown);
    canvas.addEventListener('pointerup', handleUp);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handleLeave);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      canvas.style.cursor = '';
      canvas.removeEventListener('pointerdown', handleDown);
      canvas.removeEventListener('pointerup', handleUp);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handleLeave);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [getState]);

  const lift = elevation + PREVIEW_LIFT;
  return (
    <group ref={origin}>
      {tool.kind === 'plan' && cursor && (
        <RectPreview
          inner={placeRect(layout, levelId, cursor.point, tool.size, cursor.radius, tool.mode)}
          lift={lift}
          material={tool.mode === 'room' ? GHOST_WALL : GHOST_OPENING}
        />
      )}
      {tool.kind === 'walls' && cursor && (
        <WallsPreview
          layout={layout}
          levelId={levelId}
          tool={tool}
          anchor={anchor}
          cursor={cursor}
          lift={lift}
        />
      )}
      {tool.kind === 'opening' && cursor && (
        <OpeningPreview
          layout={layout}
          levelId={levelId}
          kind={tool.openingKind}
          wallId={openingWallId}
          anchor={anchor}
          cursor={cursor}
          lift={lift}
        />
      )}
      {tool.kind === 'calibrate' &&
        (anchor && cursor ? (
          <Strip
            from={anchor}
            to={straighten(anchor, cursor.point)}
            width={MEASURE_WIDTH}
            lift={lift}
            material={MEASURE}
          />
        ) : (
          measured && (
            <Strip
              from={measured[0]}
              to={measured[1]}
              width={MEASURE_WIDTH}
              lift={lift}
              material={MEASURE}
            />
          )
        ))}
    </group>
  );
}

interface PreviewProps {
  layout: Layout;
  levelId: string;
  anchor: Point | undefined;
  cursor: Cursor;
  /** Отметка подсказок, мм. */
  lift: number;
}

/** Будущая стена от предыдущей точки до курсора и маркер привязки. */
function WallsPreview({
  layout,
  levelId,
  tool,
  anchor,
  cursor,
  lift,
}: PreviewProps & { tool: Extract<TraceTool, { kind: 'walls' }> }) {
  const snap = snapPoint(layout, cursor.point, { levelId, radius: cursor.radius, from: anchor });
  return (
    <>
      {anchor && (
        <Strip
          from={anchor}
          to={snap.point}
          width={tool.thickness}
          lift={lift}
          material={GHOST_WALL}
        />
      )}
      <Marker point={snap.point} kind={snap.kind} lift={lift} />
    </>
  );
}

/** Будущий проём на стене или маркер стены под курсором. */
function OpeningPreview({
  layout,
  levelId,
  kind,
  wallId,
  anchor,
  cursor,
  lift,
}: PreviewProps & { kind: OpeningKind; wallId: string | undefined }) {
  const wall = wallId === undefined ? undefined : findEntity(layout.walls, wallId);
  if (!anchor || !wall) {
    const hit = nearestWall(layout, levelId, cursor.point, cursor.radius);
    return hit ? (
      <Marker point={hit.pointAt(hit.offset)} kind="wall" lift={lift} />
    ) : (
      <Marker point={cursor.point} kind="free" lift={lift} />
    );
  }
  const draft = openingDraft(layout, wall.id, kind, anchor, cursor.point);
  if (!draft) {
    return null;
  }
  const frame = wallFrame(layout, wall);
  const at = (offset: number) => add(frame.origin, scale(frame.direction, offset));
  return (
    <Strip
      from={at(draft.offset)}
      to={at(draft.offset + draft.width)}
      width={wall.thickness + OPENING_MARGIN}
      lift={lift}
      material={GHOST_OPENING}
    />
  );
}

interface RectPreviewProps {
  inner: InnerRect;
  lift: number;
  material: MeshBasicNodeMaterial;
}

/**
 * Чистый контур будущей комнаты. Стены не рисуем: общая стена остаётся соседской,
 * а у пристройки стена на стыке уберётся.
 */
function RectPreview({ inner: { x, y, width, depth }, lift, material }: RectPreviewProps) {
  const half = MEASURE_WIDTH / 2;
  const [left, right, bottom, top] = [x + half, x + width - half, y + half, y + depth - half];
  const sides: [Point, Point][] = [
    [
      { x: x, y: bottom },
      { x: x + width, y: bottom },
    ],
    [
      { x: right, y: bottom },
      { x: right, y: top },
    ],
    [
      { x: x + width, y: top },
      { x: x, y: top },
    ],
    [
      { x: left, y: top },
      { x: left, y: bottom },
    ],
  ];
  return sides.map(([from, to], index) => (
    <Strip
      // Стороны прямоугольника не переставляются: номер — устойчивый ключ.
      key={index}
      from={from}
      to={to}
      width={MEASURE_WIDTH}
      lift={lift}
      material={material}
    />
  ));
}

interface StripProps {
  from: Point;
  to: Point;
  /** Ширина поперёк отрезка, мм. */
  width: number;
  lift: number;
  material: MeshBasicNodeMaterial;
}

/** Плоская полоса на полу от `from` до `to`. */
function Strip({ from, to, width, lift, material }: StripProps) {
  const length = distance(from, to);
  if (length === 0) {
    return null;
  }
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  // Поворот вокруг вертикали на угол отрезка: ось X сцены — ось X плана, Z сцены — −Y плана.
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  return (
    <mesh
      geometry={UNIT_BOX}
      material={material}
      position={toScenePosition(middle, lift)}
      rotation={[0, angle, 0]}
      scale={[toMeters(length), toMeters(PREVIEW_HEIGHT), toMeters(width)]}
      renderOrder={2}
    />
  );
}

function Marker({ point, kind, lift }: { point: Point; kind: Snap['kind']; lift: number }) {
  return (
    <mesh
      geometry={MARKER}
      material={MARKERS[kind]}
      position={toScenePosition(point, lift)}
      renderOrder={3}
    />
  );
}
