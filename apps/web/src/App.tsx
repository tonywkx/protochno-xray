import { getEntity, moveVertex, type Point } from '@pps/model';
import { createStudioProject } from '@pps/model/fixtures';
import { Canvas } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { WebGPURenderer } from 'three/webgpu';
import { useStore } from 'zustand';
import { historyAction } from './editor/hotkeys';
import { createEditorStore } from './editor/store';
import { LayoutScene } from './scene/LayoutScene';

const project = createStudioProject();
const editor = createEditorStore(getEntity(project.variants, project.baseVariantId).layout);

// `?webgl` в адресе включает фолбэк, чтобы проверить WebGL 2 в браузере с WebGPU.
const forceWebGL = new URLSearchParams(window.location.search).has('webgl');

type Backend = 'WebGPU' | 'WebGL 2';

/** Все переносы за одно перетаскивание — один шаг истории. */
function handleVertexMove(vertexId: string, to: Point, dragId: string) {
  editor.getState().execute(moveVertex(vertexId, to), { mergeKey: dragId });
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

export function App() {
  const [backend, setBackend] = useState<Backend>();
  const layout = useStore(editor, (state) => state.layout);
  const issues = useStore(editor, (state) => state.issues);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = historyAction(event);
      // В поле ввода ⌘Z отменяет набранный текст, а не правку раскладки.
      if (action && !isEditable(event.target)) {
        event.preventDefault();
        editor.getState()[action]();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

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
        <LayoutScene layout={layout} onVertexMove={handleVertexMove} />
      </Canvas>
      {issues.length > 0 && (
        <ul className="issues">
          {issues.map(({ code, entityId, message }) => (
            <li key={`${code}|${entityId}|${message}`}>{message}</li>
          ))}
        </ul>
      )}
      {backend && <div className="backend">{backend}</div>}
    </>
  );
}
