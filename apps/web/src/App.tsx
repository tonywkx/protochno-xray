import { getEntity } from '@pps/model';
import { createStudioProject } from '@pps/model/fixtures';
import { Canvas } from '@react-three/fiber';
import { useState } from 'react';
import { WebGPURenderer } from 'three/webgpu';
import { LayoutScene } from './scene/LayoutScene';

const project = createStudioProject();
const layout = getEntity(project.variants, project.baseVariantId).layout;

// `?webgl` в адресе включает фолбэк, чтобы проверить WebGL 2 в браузере с WebGPU.
const forceWebGL = new URLSearchParams(window.location.search).has('webgl');

type Backend = 'WebGPU' | 'WebGL 2';

export function App() {
  const [backend, setBackend] = useState<Backend>();

  return (
    <>
      <Canvas
        orthographic
        flat
        // PCFSoftShadowMap в WebGPURenderer убрана, мягкая тень — обычная PCF.
        shadows="percentage"
        // Сцена статична: кадр рисуется по изменению состояния или камеры, а не 60 раз в секунду.
        frameloop="demand"
        gl={async ({ canvas }) => {
          // Без WebGPU в браузере рендерер сам переходит на WebGL 2.
          const renderer = new WebGPURenderer({
            canvas: canvas as HTMLCanvasElement,
            antialias: true,
            forceWebGL,
          });
          await renderer.init();
          setBackend('isWebGPUBackend' in renderer.backend ? 'WebGPU' : 'WebGL 2');
          return renderer;
        }}
      >
        <LayoutScene layout={layout} />
      </Canvas>
      {backend && <div className="backend">{backend}</div>}
    </>
  );
}
