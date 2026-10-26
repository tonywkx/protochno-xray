import { underlayRect, type Underlay } from '@pps/model';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { MeshBasicNodeMaterial, SRGBColorSpace, TextureLoader } from 'three/webgpu';
import { imageUrl } from '../editor/images';
import { toMeters, toScenePosition } from './scene-geometry';

/** Подъём над полом, мм: картинка ложится поверх пола комнаты без z-fighting. */
const LIFT = 2;

interface UnderlayImageProps {
  underlay: Underlay;
  /** Отметка пола этажа, мм. */
  elevation: number;
  opacity: number;
}

/** Картинка планировки на полу этажа. Полупрозрачная, поэтому её видно и сквозь пол комнат. */
export function UnderlayImage({ underlay, elevation, opacity }: UnderlayImageProps) {
  const invalidate = useThree((state) => state.invalidate);
  const url = imageUrl(underlay.image);
  // Сцена рисуется по требованию: кадр после загрузки картинки нужно запросить.
  const material = useMemo(() => {
    const map = url
      ? new TextureLoader().load(url, () => {
          invalidate();
        })
      : null;
    if (map) {
      map.colorSpace = SRGBColorSpace;
    }
    return new MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false });
  }, [url, invalidate]);

  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );

  if (!url) {
    return null;
  }
  const { min, max } = underlayRect(underlay);
  const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
  return (
    // Плоскость XY поворачивается на пол: верх картинки смотрит на +Y плана.
    <mesh position={toScenePosition(center, elevation + LIFT)} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[toMeters(max.x - min.x), toMeters(max.y - min.y)]} />
      <primitive object={material} attach="material" opacity={opacity} />
    </mesh>
  );
}
