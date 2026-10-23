import {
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
import { useEffect, useMemo, useState } from 'react';
import { Vector3 } from 'three/webgpu';
import { CUT_WALL_HEIGHT, cutawayWallIds } from './cutaway';
import { IsometricControls } from './IsometricControls';
import { finishColor, FLOOR_COLOR, toonMaterial, WALL_COLOR, WALL_TOP_COLOR } from './materials';
import {
  createFloorGeometry,
  createSolidGeometry,
  toMeters,
  toScenePosition,
} from './scene-geometry';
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
}

/** Раскладка в изометрии: полы комнат и стены с проёмами, передние стены срезаны. */
export function LayoutScene({ layout }: LayoutSceneProps) {
  const footprints = useMemo(() => wallFootprints(layout), [layout]);
  const bounds = layoutBounds(layout);
  const planRadius = Math.max(toMeters(bounds.radius), MIN_RADIUS_METERS);
  // Тени должны покрыть сцену целиком, вместе с высотой стен.
  const sceneRadius = Math.hypot(planRadius, toMeters(bounds.top));
  const [centerX, , centerZ] = toScenePosition(bounds.center, 0);
  const [cutWallIds, setCutWallIds] = useState<ReadonlySet<string>>(() => new Set());

  const handleViewChange = (viewDirection: Point) => {
    const next = cutawayWallIds(layout, viewDirection);
    // Пока набор срезанных стен тот же, вращение не перестраивает геометрию.
    setCutWallIds((previous) => (haveSameIds(previous, next) ? previous : next));
  };

  return (
    <>
      <color attach="background" args={[BACKGROUND_COLOR]} />
      <hemisphereLight args={[SKY_COLOR, GROUND_COLOR, 1.8]} />
      <directionalLight
        position={SUN_DIRECTION.clone().multiplyScalar(sceneRadius * 2)}
        intensity={2.2}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-sceneRadius}
        shadow-camera-right={sceneRadius}
        shadow-camera-top={sceneRadius}
        shadow-camera-bottom={-sceneRadius}
        shadow-normalBias={0.02}
      />
      <IsometricControls radius={planRadius} onViewChange={handleViewChange} />

      {/* Центр раскладки — в начале координат: туда смотрят камера и солнце. */}
      <group position={[-centerX, 0, -centerZ]}>
        {Object.values(layout.rooms).map((room) => (
          <RoomFloor key={room.id} layout={layout} room={room} />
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
}

/** Пол по осевому контуру: под проёмами дверей нет щели до соседней комнаты. */
function RoomFloor({ layout, room }: RoomFloorProps) {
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
      material={toonMaterial(finishColor(room.floorMaterial, FLOOR_COLOR))}
      receiveShadow
    />
  );
}

function haveSameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}
