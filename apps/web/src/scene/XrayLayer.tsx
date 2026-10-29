import type { Layout } from '@pps/model';
import { useMemo } from 'react';
import { BoxGeometry, CylinderGeometry, Quaternion, SphereGeometry, Vector3 } from 'three/webgpu';
import { xrayScene, type Vec3 } from '../xray/scene';
import { toonMaterial } from './materials';

// Инженерный слой поверх прозрачных стен: трубы — цилиндры по отрезкам со сферами в изломах,
// выводы — сферы, коллекторы — короба. Геометрии единичные и общие, размер задаёт масштаб.

const CYLINDER = new CylinderGeometry(1, 1, 1, 12);
const SPHERE = new SphereGeometry(1, 12, 8);
const BOX = new BoxGeometry(1, 1, 1);
/** Ось цилиндра three.js. */
const UP = new Vector3(0, 1, 0);

interface Segment {
  key: string;
  color: string;
  position: Vec3;
  quaternion: Quaternion;
  scale: Vec3;
}

interface Joint {
  key: string;
  color: string;
  position: Vec3;
  radius: number;
}

export function XrayLayer({ layout }: { layout: Layout }) {
  const { segments, joints, collectors } = useMemo(() => {
    const scene = xrayScene(layout);
    const segments: Segment[] = [];
    const joints: Joint[] = scene.outlets.map(({ id, color, radius, at }) => ({
      key: `outlet:${id}`,
      color,
      position: at,
      radius,
    }));
    for (const { id, color, radius, points } of scene.pipes) {
      points.forEach((point, index) => {
        joints.push({ key: `joint:${id}:${String(index)}`, color, position: point, radius });
        const next = points[index + 1];
        if (!next) {
          return;
        }
        const from = new Vector3(...point);
        const along = new Vector3(...next).sub(from);
        const length = along.length();
        if (length === 0) {
          return;
        }
        segments.push({
          key: `${id}:${String(index)}`,
          color,
          position: from.addScaledVector(along, 0.5).toArray(),
          quaternion: new Quaternion().setFromUnitVectors(UP, along.clone().normalize()),
          scale: [radius, length, radius],
        });
      });
    }
    return { segments, joints, collectors: scene.collectors };
  }, [layout]);

  return (
    <>
      {segments.map(({ key, color, position, quaternion, scale }) => (
        <mesh
          key={key}
          geometry={CYLINDER}
          material={toonMaterial(color)}
          position={position}
          quaternion={quaternion}
          scale={scale}
        />
      ))}
      {joints.map(({ key, color, position, radius }) => (
        <mesh
          key={key}
          geometry={SPHERE}
          material={toonMaterial(color)}
          position={position}
          scale={radius}
        />
      ))}
      {collectors.map(({ id, color, center, size, rotation }) => (
        <mesh
          key={id}
          geometry={BOX}
          material={toonMaterial(color)}
          position={center}
          rotation={[0, rotation, 0]}
          scale={size}
        />
      ))}
    </>
  );
}
