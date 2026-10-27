import {
  distance,
  getEntity,
  roomLevel,
  roomPolygon,
  wallFootprints,
  wallLevel,
  wallSolids,
  type Layout,
  type Point,
  type Room,
  type Wall,
  type WallFootprint,
} from '@pps/model';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { type DirectionalLight, Vector3 } from 'three/webgpu';
import { CUT_WALL_HEIGHT, cutawayWallIds } from './cutaway';
import { IsometricControls } from './IsometricControls';
import { floorColor, highlightColor, toonMaterial, WALL_COLOR, WALL_TOP_COLOR } from './materials';
import {
  createFloorGeometry,
  createSolidGeometry,
  toMeters,
  toScenePosition,
} from './scene-geometry';
import { UnderlayImage } from './UnderlayImage';
import { VertexHandles } from './VertexHandles';
import { layoutBounds } from './view';

const BACKGROUND_COLOR = '#f3ece2';
const SKY_COLOR = '#fff4e2';
const GROUND_COLOR = '#b8a48c';
/** Солнце с юго-запада: при стартовом виде с юго-востока задние стены получают разный тон. */
const SUN_DIRECTION = new Vector3(-1, 2.5, 1.5).normalize();
/** Наименьший радиус сцены, м: у пустой раскладки камера и солнце не совпадают с целью. */
const MIN_RADIUS_METERS = 1;
/** Порядок групп `ExtrudeGeometry`: сначала верх и низ призмы, потом боковые грани. */
const TOP_CAP_MATERIALS = [toonMaterial(WALL_TOP_COLOR), toonMaterial(WALL_COLOR)];
const PLAIN_WALL_MATERIAL = toonMaterial(WALL_COLOR);

interface LayoutSceneProps {
  layout: Layout;
  /** Перенос узла ручкой. Без него ручек нет: только просмотр. */
  onVertexMove?: (vertexId: string, to: Point, dragId: string) => void;
  /** Вид строго сверху без среза стен. */
  topDown?: boolean;
  /** Непрозрачность картинок-подложек, 0 — скрыты. */
  underlayOpacity?: number;
  /** Комната, пол которой подсвечен. */
  selectedRoomId?: string;
  /** Слой инструментов в координатах плана. */
  children?: ReactNode;
}

/** Раскладка в изометрии: полы комнат и стены с проёмами, передние стены срезаны. */
export function LayoutScene({
  layout,
  onVertexMove,
  topDown = false,
  underlayOpacity = 1,
  selectedRoomId,
  children,
}: LayoutSceneProps) {
  const footprints = useMemo(() => wallFootprints(layout), [layout]);
  // Кадр — по раскладке при открытии: правки не сдвигают и не сбрасывают вид.
  const [frame] = useState(() => layoutBounds(layout));
  const planRadius = Math.max(toMeters(frame.radius), MIN_RADIUS_METERS);
  const [centerX, , centerZ] = toScenePosition(frame.center, 0);
  // Тени покрывают текущую раскладку вместе с высотой стен: правки выходят за кадр.
  const bounds = layoutBounds(layout);
  const shadowRadius = Math.hypot(
    Math.max(toMeters(distance(frame.center, bounds.center) + bounds.radius), MIN_RADIUS_METERS),
    toMeters(bounds.top),
  );
  const sun = useRef<DirectionalLight>(null);
  const [viewDirection, setViewDirection] = useState<Point>();
  // Срез — производная раскладки и взгляда: правка сразу получает верный срез.
  // Геометрия стены перестраивается, только когда меняется её флаг `cut`.
  // Сверху стены не загораживают план: срезать нечего.
  const cutWallIds = useMemo(
    () => (viewDirection && !topDown ? cutawayWallIds(layout, viewDirection) : new Set<string>()),
    [layout, viewDirection, topDown],
  );

  // Проекцию теневой камеры three.js сам считает только при настройке теней.
  useEffect(() => {
    sun.current?.shadow.camera.updateProjectionMatrix();
  }, [shadowRadius]);

  return (
    <>
      <color attach="background" args={[BACKGROUND_COLOR]} />
      <hemisphereLight args={[SKY_COLOR, GROUND_COLOR, 1.8]} />
      <directionalLight
        ref={sun}
        position={SUN_DIRECTION.clone().multiplyScalar(shadowRadius * 2)}
        intensity={2.2}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-shadowRadius}
        shadow-camera-right={shadowRadius}
        shadow-camera-top={shadowRadius}
        shadow-camera-bottom={-shadowRadius}
        shadow-normalBias={0.02}
      />
      <IsometricControls radius={planRadius} topDown={topDown} onViewChange={setViewDirection} />

      {/* Центр раскладки — в начале координат: туда смотрят камера и солнце. */}
      <group position={[-centerX, 0, -centerZ]}>
        {Object.values(layout.rooms).map((room) => (
          <RoomFloor
            key={room.id}
            layout={layout}
            room={room}
            selected={room.id === selectedRoomId}
          />
        ))}
        {Object.values(layout.walls).map((wall) => {
          const footprint = footprints.get(wall.id);
          return (
            footprint && (
              <WallMesh
                key={wall.id}
                layout={layout}
                wall={wall}
                footprint={footprint}
                cut={cutWallIds.has(wall.id)}
              />
            )
          );
        })}
        {underlayOpacity > 0 &&
          Object.values(layout.underlays).map((underlay) => (
            <UnderlayImage
              key={underlay.id}
              underlay={underlay}
              elevation={getEntity(layout.levels, underlay.levelId).elevation}
              opacity={underlayOpacity}
            />
          ))}
        {onVertexMove && <VertexHandles layout={layout} onMove={onVertexMove} />}
        {children}
      </group>
    </>
  );
}

interface WallMeshProps {
  layout: Layout;
  wall: Wall;
  footprint: WallFootprint;
  cut: boolean;
}

function WallMesh({ layout, wall, footprint, cut }: WallMeshProps) {
  const parts = useMemo(() => {
    const { elevation } = wallLevel(layout, wall);
    const solids = wallSolids(layout, wall, footprint, cut ? CUT_WALL_HEIGHT : undefined);
    // Тёмный верх только у призм до верха стены: подоконник остаётся цвета стены.
    const wallTop = Math.max(...solids.map(({ top }) => top));
    return solids.map((solid) => ({
      geometry: createSolidGeometry(solid, elevation),
      material: solid.top === wallTop ? TOP_CAP_MATERIALS : PLAIN_WALL_MATERIAL,
    }));
  }, [layout, wall, footprint, cut]);

  useEffect(
    () => () => {
      for (const { geometry } of parts) {
        geometry.dispose();
      }
    },
    [parts],
  );

  return parts.map(({ geometry, material }) => (
    <mesh key={geometry.uuid} geometry={geometry} material={material} castShadow receiveShadow />
  ));
}

interface RoomFloorProps {
  layout: Layout;
  room: Room;
  selected: boolean;
}

/** Пол по осевому контуру: под проёмами дверей нет щели до соседней комнаты. */
function RoomFloor({ layout, room, selected }: RoomFloorProps) {
  const geometry = useMemo(
    () => createFloorGeometry(roomPolygon(layout, room), roomLevel(layout, room).elevation),
    [layout, room],
  );

  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );

  return (
    <mesh
      geometry={geometry}
      material={toonMaterial(selected ? highlightColor(floorColor(room)) : floorColor(room))}
      receiveShadow
    />
  );
}
