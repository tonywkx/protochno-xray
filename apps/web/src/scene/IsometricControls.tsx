import type { Point } from '@pps/model';
import { useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent } from 'react';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Vector3 } from 'three/webgpu';
import { fitZoom, planViewDirection } from './view';

/** Наклон камеры к горизонту как в классической изометрии: atan(1/√2) ≈ 35,26°. */
const ISOMETRIC_ELEVATION = Math.atan(1 / Math.SQRT2);
/** Полярный угол OrbitControls отсчитывается от вертикали. */
const POLAR_ANGLE = Math.PI / 2 - ISOMETRIC_ELEVATION;
/** Стартовый азимут: камера на юго-востоке плана, если север плана вверху. */
const INITIAL_AZIMUTH = Math.PI / 4;
/**
 * Удаление камеры от цели, м. У ортографической камеры оно не меняет масштаб, только отсечение:
 * 100 м с запасом больше квартиры или дома, а глубина в ортографии линейна, точности хватает.
 */
const CAMERA_DISTANCE = 100;
/** Во сколько раз можно приблизить и отдалить относительно стартового вида. */
const ZOOM_RANGE = 4;

interface IsometricControlsProps {
  /** Радиус плана вокруг начала координат, м: по нему подбирается масштаб. */
  radius: number;
  /** Вызывается при каждом повороте с горизонтальным направлением взгляда на плане. */
  onViewChange: (viewDirection: Point) => void;
}

/**
 * Ортографическая камера с фиксированным изометрическим наклоном: вращение по азимуту
 * левой кнопкой, панорама правой, масштаб колесом. Смотрит в начало координат.
 */
export function IsometricControls({ radius, onViewChange }: IsometricControlsProps) {
  // Камеру и холст берём из хранилища R3F внутри эффекта: значения из хуков менять нельзя.
  const getState = useThree((state) => state.get);
  const reportView = useEffectEvent((viewDirection: Point) => {
    onViewChange(viewDirection);
  });

  useEffect(() => {
    const { camera, gl, size, invalidate, set } = getState();
    camera.position.setFromSphericalCoords(CAMERA_DISTANCE, POLAR_ANGLE, INITIAL_AZIMUTH);
    camera.zoom = fitZoom(size, radius);
    camera.updateProjectionMatrix();

    const controls = new OrbitControls(camera, gl.domElement);
    controls.minPolarAngle = POLAR_ANGLE;
    controls.maxPolarAngle = POLAR_ANGLE;
    controls.minZoom = camera.zoom / ZOOM_RANGE;
    controls.maxZoom = camera.zoom * ZOOM_RANGE;
    const handleChange = () => {
      invalidate();
      reportView(planViewDirection(camera.getWorldDirection(new Vector3())));
    };
    controls.addEventListener('change', handleChange);
    controls.update();
    handleChange();
    // Через хранилище R3F ручки узлов отключают камеру, пока их тащат.
    set({ controls });

    return () => {
      set({ controls: null });
      controls.removeEventListener('change', handleChange);
      controls.dispose();
    };
  }, [getState, radius]);

  return null;
}
