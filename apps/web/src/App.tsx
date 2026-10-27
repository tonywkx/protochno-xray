import {
  addRoom,
  calibrateUnderlay,
  CommandError,
  findEnclosure,
  findEntity,
  getEntity,
  moveVertex,
  polygonArea,
  removeRoom,
  roomAt,
  roomAxialArea,
  updateRoom,
  type Command,
  type Layout,
  type Point,
} from '@pps/model';
import { createStudioProject } from '@pps/model/fixtures';
import { Canvas } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { WebGPURenderer } from 'three/webgpu';
import { useStore } from 'zustand';
import { historyAction } from './editor/hotkeys';
import { addImage, releaseImagesExcept } from './editor/images';
import { createPlanLayout } from './editor/new-plan';
import type { OpeningKind } from './editor/opening-draft';
import { roomTitle } from './editor/rooms';
import { browserContext, createEditorStore } from './editor/store';
import { LayoutScene } from './scene/LayoutScene';
import { Tracer, type TraceTool } from './scene/Tracer';
import { RoomsPanel } from './ui/RoomsPanel';
import { Toolbar, type Tool } from './ui/Toolbar';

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

/** Этаж, который обводим: этаж подложки, а без неё — самый нижний. */
function tracedLevel(layout: Layout) {
  const underlay = Object.values(layout.underlays)[0];
  if (underlay) {
    return getEntity(layout.levels, underlay.levelId);
  }
  return Object.values(layout.levels).toSorted((a, b) => a.elevation - b.elevation)[0];
}

export function App() {
  const [backend, setBackend] = useState<Backend>();
  const layout = useStore(editor, (state) => state.layout);
  const issues = useStore(editor, (state) => state.issues);
  const [tool, setTool] = useState<Tool>('select');
  const [thickness, setThickness] = useState(200);
  const [loadBearing, setLoadBearing] = useState(false);
  const [openingKind, setOpeningKind] = useState<OpeningKind>('door');
  const [topDown, setTopDown] = useState(false);
  const [opacity, setOpacity] = useState(0.6);
  /** Номер плана: новый план по картинке пересоздаёт сцену, и камера берёт новый кадр. */
  const [planNumber, setPlanNumber] = useState(0);
  const [measured, setMeasured] = useState<readonly [Point, Point]>();
  /** Номер шага истории для инструмента: отмена и повтор сбрасывают начатую обводку. */
  const [historyStep, setHistoryStep] = useState(0);
  const [message, setMessage] = useState<string>();
  const [selectedRoomId, setSelectedRoomId] = useState<string>();

  const level = tracedLevel(layout);
  // Отмена может убрать выбранную комнату: тогда выбора нет.
  const selectedRoom =
    selectedRoomId === undefined ? undefined : findEntity(layout.rooms, selectedRoomId);
  const underlay = Object.values(layout.underlays).find(({ levelId }) => levelId === level?.id);
  const traceTool: TraceTool | undefined =
    tool === 'walls'
      ? { kind: 'walls', thickness, loadBearing }
      : tool === 'opening'
        ? { kind: 'opening', openingKind }
        : tool === 'calibrate' && underlay
          ? { kind: 'calibrate' }
          : tool === 'rooms'
            ? { kind: 'rooms' }
            : undefined;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = historyAction(event);
      // В поле ввода ⌘Z отменяет набранный текст, а не правку раскладки.
      if (action && !isEditable(event.target)) {
        event.preventDefault();
        editor.getState()[action]();
        setHistoryStep((step) => step + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const changeTool = (next: Tool) => {
    setTool(next);
    setMeasured(undefined);
    setMessage(undefined);
  };

  /** Выполняет правку; отказ команды показывает подсказкой. */
  const execute = (command: Command): boolean => {
    try {
      editor.getState().execute(command);
      setMessage(undefined);
      return true;
    } catch (error) {
      if (error instanceof CommandError) {
        setMessage(error.message);
        return false;
      }
      throw error;
    }
  };

  const openImage = async (file: File) => {
    if (
      editor.getState().past.length > 0 &&
      !window.confirm('Начать новый план по картинке? Текущие правки пропадут.')
    ) {
      return;
    }
    try {
      const image = await addImage(file, browserContext.newId());
      editor.getState().load(createPlanLayout(image, browserContext));
      releaseImagesExcept(image.id);
    } catch {
      setMessage('Не получилось открыть картинку');
      return;
    }
    setPlanNumber((number) => number + 1);
    setTopDown(true);
    changeTool('calibrate');
  };

  /** Клик по комнате выбирает её, клик внутри замкнутых стен без комнаты — создаёт. */
  const pickRoom = (point: Point) => {
    if (!level) {
      return;
    }
    const room = roomAt(layout, level.id, point);
    const boundary = findEnclosure(layout, level.id, point);
    if (room) {
      setSelectedRoomId(room.id);
      // Внутри комнаты дорисовали стены. Делить комнаты научимся позже, пока — заново.
      const inner = boundary?.map((id) => getEntity(layout.vertices, id));
      setMessage(
        inner && polygonArea(inner) < roomAxialArea(layout, room)
          ? `Внутри «${roomTitle(room)}» есть стены: удалите комнату и отметьте части заново`
          : undefined,
      );
      return;
    }
    if (!boundary) {
      setSelectedRoomId(undefined);
      setMessage('Вокруг нет замкнутого контура стен без перемычек и пересечений');
      return;
    }
    const before = new Set(Object.keys(layout.rooms));
    if (execute(addRoom({ kind: 'other', boundary }))) {
      setSelectedRoomId(Object.keys(editor.getState().layout.rooms).find((id) => !before.has(id)));
    }
  };

  const calibrate = (length: number) => {
    if (underlay && measured && execute(calibrateUnderlay(underlay.id, ...measured, length))) {
      changeTool('walls');
    }
  };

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
        <LayoutScene
          key={planNumber}
          layout={layout}
          onVertexMove={tool === 'select' ? handleVertexMove : undefined}
          topDown={topDown}
          underlayOpacity={opacity}
          selectedRoomId={tool === 'rooms' ? selectedRoom?.id : undefined}
        >
          {traceTool && level && (
            <Tracer
              // Смена инструмента, отмена и повтор сбрасывают начатую обводку:
              // точки цепочки могли пропасть из раскладки.
              key={`${traceTool.kind}:${String(historyStep)}`}
              layout={layout}
              levelId={level.id}
              elevation={level.elevation}
              tool={traceTool}
              measured={measured}
              onCommand={execute}
              onMeasure={(a, b) => {
                setMeasured([a, b]);
                setMessage(undefined);
              }}
              onRoomClick={pickRoom}
              onMiss={setMessage}
            />
          )}
        </LayoutScene>
      </Canvas>
      <Toolbar
        tool={tool}
        onToolChange={changeTool}
        canCalibrate={underlay !== undefined}
        thickness={thickness}
        onThicknessChange={setThickness}
        loadBearing={loadBearing}
        onLoadBearingChange={setLoadBearing}
        openingKind={openingKind}
        onOpeningKindChange={setOpeningKind}
        topDown={topDown}
        onTopDownChange={setTopDown}
        opacity={underlay ? opacity : undefined}
        onOpacityChange={setOpacity}
        measuring={measured !== undefined}
        onCalibrate={calibrate}
        onImage={(file) => {
          void openImage(file);
        }}
        message={message}
      >
        {tool === 'rooms' && (
          <RoomsPanel
            layout={layout}
            selected={selectedRoom}
            onSelect={setSelectedRoomId}
            onChange={(roomId, changes) => {
              execute(updateRoom(roomId, changes));
            }}
            onRemove={(roomId) => {
              execute(removeRoom(roomId));
            }}
          />
        )}
      </Toolbar>
      {issues.length > 0 && (
        <ul className="issues">
          {issues.map(({ code, entityId, message: text }) => (
            <li key={`${code}|${entityId}|${text}`}>{text}</li>
          ))}
        </ul>
      )}
      {backend && <div className="backend">{backend}</div>}
    </>
  );
}
