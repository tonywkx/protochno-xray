import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';

/** Кадр сцены как сейчас на экране, PNG; null — браузер не отдал картинку. */
export type CaptureScene = () => Promise<Blob | null>;

/** Отдаёт снимок сцены для обложки паспорта (ADR 0007). */
export function SceneCapture({ onReady }: { onReady: (capture?: CaptureScene) => void }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    onReady(() => {
      // Буфер кадра не сохраняется между кадрами: рисуем и читаем холст в одной задаче.
      gl.render(scene, camera);
      return new Promise((resolve) => {
        gl.domElement.toBlob(resolve, 'image/png');
      });
    });
    return () => {
      onReady(undefined);
    };
  }, [gl, scene, camera, onReady]);
  return null;
}
