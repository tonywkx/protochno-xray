import { getEntity, type Layout, type Point, type Vertex } from '@pps/model';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useRef } from 'react';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Matrix4, MeshBasicNodeMaterial, Plane, Vector3 } from 'three/webgpu';
import { toMeters, toPlanPoint, toScenePosition } from './scene-geometry';

/** Радиус ручки, м. */
const HANDLE_RADIUS = 0.12;
const UP = new Vector3(0, 1, 0);
// Узел почти всегда внутри стены, поэтому ручка рисуется поверх всего. Прозрачная
// очередь рисуется после непрозрачной: иначе ручку закроет полупрозрачная подложка.
const HANDLE_MATERIAL = new MeshBasicNodeMaterial({
  color: '#d9734e',
  transparent: true,
  depthTest: false,
  depthWrite: false,
});

/**
 * Счётчик перетаскиваний на все ручки. У ручки свой счётчик начинался бы заново
 * после её пересоздания, и новое перетаскивание склеилось бы со старым шагом истории.
 */
let dragCount = 0;

interface VertexHandlesProps {
  layout: Layout;
  /** Перенос узла в точку плана, мм. `dragId` один на все переносы одного перетаскивания. */
  onMove: (vertexId: string, to: Point, dragId: string) => void;
}

/** Ручки узлов: узел перетаскивается мышью или пальцем по плоскости своего этажа. */
export function VertexHandles({ layout, onMove }: VertexHandlesProps) {
  return Object.values(layout.vertices).map((vertex) => (
    <VertexHandle
      key={vertex.id}
      vertex={vertex}
      elevation={getEntity(layout.levels, vertex.levelId).elevation}
      onMove={onMove}
    />
  ));
}

interface VertexHandleProps {
  vertex: Vertex;
  /** Отметка пола этажа, мм. */
  elevation: number;
  onMove: VertexHandlesProps['onMove'];
}

interface Drag {
  id: string;
  /** От точки захвата на полу до узла, м: узел не прыгает под курсор, если ручку взяли не по центру. */
  grabOffset: Vector3;
}

function VertexHandle({ vertex, elevation, onMove }: VertexHandleProps) {
  // Камеру и холст меняем через хранилище R3F: значения из хуков менять нельзя.
  const getState = useThree((state) => state.get);
  /** Текущее перетаскивание; undefined — ручку не тащат. */
  const drag = useRef<Drag>(undefined);

  const setCameraEnabled = (enabled: boolean) => {
    const { controls } = getState();
    if (controls instanceof OrbitControls) {
      controls.enabled = enabled;
    }
  };
  const setCursor = (cursor: string) => {
    getState().gl.domElement.style.cursor = cursor;
  };

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    // Правая и средняя кнопки остаются камере.
    const grabbed = event.button === 0 ? floorPoint(event, elevation) : undefined;
    if (!grabbed) {
      return;
    }
    // Иначе потянутся и ручки, которые лежат под этой.
    event.stopPropagation();
    (event.target as Element).setPointerCapture(event.pointerId);
    // OrbitControls уже получил это нажатие, но с `enabled = false` не двигает камеру.
    setCameraEnabled(false);
    dragCount += 1;
    drag.current = {
      id: `${vertex.id}:${String(dragCount)}`,
      grabOffset: new Vector3(...toScenePosition(vertex, elevation)).sub(grabbed),
    };
    setCursor('grabbing');
  };

  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current;
    const point = current && floorPoint(event, elevation);
    if (current && point) {
      onMove(vertex.id, toPlanPoint(point.add(current.grabOffset)), current.id);
    }
  };

  const handlePointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!drag.current) {
      return;
    }
    (event.target as Element).releasePointerCapture(event.pointerId);
    drag.current = undefined;
    setCameraEnabled(true);
    // Ручка шла за курсором, поэтому он и сейчас над ней.
    setCursor('grab');
  };

  return (
    <mesh
      position={toScenePosition(vertex, elevation)}
      material={HANDLE_MATERIAL}
      // После стен и полов: без проверки глубины ручку иначе перекроет то, что рисуется позже.
      renderOrder={1}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerOver={() => {
        if (!drag.current) setCursor('grab');
      }}
      onPointerOut={() => {
        if (!drag.current) setCursor('');
      }}
    >
      <sphereGeometry args={[HANDLE_RADIUS, 16, 12]} />
    </mesh>
  );
}

/**
 * Точка под указателем на полу этажа в координатах родителя ручки, м:
 * ручка стоит в них, и плоскость этажа задана в них же.
 */
function floorPoint(event: ThreeEvent<PointerEvent>, elevation: number): Vector3 | undefined {
  const parent = event.eventObject.parent;
  if (!parent) {
    return undefined;
  }
  const ray = event.ray.clone().applyMatrix4(new Matrix4().copy(parent.matrixWorld).invert());
  return ray.intersectPlane(new Plane(UP, -toMeters(elevation)), new Vector3()) ?? undefined;
}
