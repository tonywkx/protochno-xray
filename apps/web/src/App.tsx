import {
  addRoom,
  calibrateUnderlay,
  CommandError,
  findEnclosure,
  findEntity,
  getEntity,
  moveVertex,
  polygonArea,
  removePhoto,
  removeRoom,
  resizeRectRoom,
  roomAt,
  roomAxialArea,
  updatePhoto,
  updateRoom,
  type Command,
  type Layout,
  type PhotoAnchor,
  type Point,
} from '@pps/model';
import { Canvas } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { WebGPURenderer } from 'three/webgpu';
import { useStore } from 'zustand';
import { historyAction, isEditable } from './editor/hotkeys';
import { ImageFormatError } from './editor/image-format';
import { loadImage, showImages, shrinkImage } from './editor/images';
import type { OpeningKind } from './editor/opening-draft';
import { baseLayout, createDemoProject, nameFromFile } from './editor/project';
import { roomTitle } from './editor/rooms';
import { browserContext, createEditorStore } from './editor/store';
import { EMPTY_CONTRACTOR, parseContractor, type Contractor } from './passport/contractor';
import { isSameSurface, pickSurface, surfaceKey } from './photos/surface';
import { LayoutScene } from './scene/LayoutScene';
import { SceneCapture, type CaptureScene } from './scene/SceneCapture';
import { Tracer, type TraceTool } from './scene/Tracer';
import { openDatabase, readSetting, writeSetting } from './storage/db';
import { ProjectFileError, projectFileName } from './storage/project-file';
import { createWorkspace, StorageError } from './storage/workspace';
import { PassportPanel } from './ui/PassportPanel';
import { PhotoEditor } from './ui/PhotoEditor';
import { PhotosPanel } from './ui/PhotosPanel';
import { ProjectPanel } from './ui/ProjectPanel';
import { RoomsPanel } from './ui/RoomsPanel';
import { RoutesEditor } from './ui/RoutesEditor';
import { Toolbar, type PlanSettings, type Tool } from './ui/Toolbar';
import { markupOfPhoto, pickMarkup, pickXray, type MarkupSurface } from './xray/surface';

let persistenceRequested = false;

/** Просит браузер не стирать базу при нехватке места. Firefox спрашивает человека, поэтому один раз. */
function requestPersistence() {
  // Вне безопасного контекста, например по http с телефона в локальной сети, StorageManager нет.
  if (!persistenceRequested && 'storage' in navigator) {
    persistenceRequested = true;
    navigator.storage.persist().catch(() => undefined);
  }
}

const demo = createDemoProject(browserContext);
const editor = createEditorStore(baseLayout(demo));
const database = openDatabase();
const workspace = createWorkspace({
  project: demo,
  editor,
  database,
  images: { load: loadImage, show: showImages },
  context: browserContext,
  persist: requestPersistence,
});
void workspace.getState().start();

// `?webgl` в адресе включает фолбэк, чтобы проверить WebGL 2 в браузере с WebGPU.
const forceWebGL = new URLSearchParams(window.location.search).has('webgl');

type Backend = 'WebGPU' | 'WebGL 2';

/** Все переносы за одно перетаскивание — один шаг истории. */
function handleVertexMove(vertexId: string, to: Point, dragId: string) {
  editor.getState().execute(moveVertex(vertexId, to), { mergeKey: dragId });
}

/** Отдаёт файл на скачивание. */
function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Сразу освобождать нельзя: Safari ещё не начал скачивание.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/** Ключ контактов подрядчика в настройках устройства (ADR 0007). */
const CONTRACTOR_SETTING = 'contractor';

/** Длинная сторона кадра 3D на обложке паспорта, пиксели. */
const COVER_SIDE = 2000;

/** Отдаёт файл в «Поделиться» телефона: оттуда — в мессенджер. Отказ человека — не ошибка. */
async function share(file: File) {
  try {
    await navigator.share({ files: [file], title: file.name });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      download(file, file.name);
    }
  }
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
  const project = useStore(workspace, (state) => state.project);
  const files = useStore(workspace, (state) => state.files);
  const saved = useStore(workspace, (state) => state.saved);
  const saveStatus = useStore(workspace, (state) => state.status);
  /** Номер открытия: другой проект пересоздаёт сцену, и камера берёт новый кадр. */
  const opened = useStore(workspace, (state) => state.opened);
  const [tool, setTool] = useState<Tool>('select');
  const [thickness, setThickness] = useState(200);
  const [loadBearing, setLoadBearing] = useState(false);
  const [openingKind, setOpeningKind] = useState<OpeningKind>('door');
  const [plan, setPlan] = useState<PlanSettings>({
    mode: 'room',
    roomKind: 'bedroom',
    size: { width: 3000, depth: 4000 },
  });
  const [topDown, setTopDown] = useState(false);
  const [opacity, setOpacity] = useState(0.6);
  const [measured, setMeasured] = useState<readonly [Point, Point]>();
  /** Номер шага истории для инструмента: отмена и повтор сбрасывают начатую обводку. */
  const [historyStep, setHistoryStep] = useState(0);
  const [message, setMessage] = useState<string>();
  const [selectedRoomId, setSelectedRoomId] = useState<string>();
  /** Фото, которое ждёт клика на плане, чтобы привязаться к стене или полу. */
  const [bindingPhotoId, setBindingPhotoId] = useState<string>();
  /** Фото в редакторе точек и клик на плане, которым его привязали. */
  const [editing, setEditing] = useState<{ photoId: string; focus?: Point }>();
  /** Поверхность в разметке трасс. */
  const [markup, setMarkup] = useState<MarkupSurface>();
  const [contractor, setContractor] = useState<Contractor>(EMPTY_CONTRACTOR);
  /** Что сейчас делает сборка паспорта. */
  const [passportProgress, setPassportProgress] = useState<string>();
  /** Собранный паспорт и то, из чего он собран. */
  const [passport, setPassport] = useState<{
    file: File;
    layout: Layout;
    name: string;
    contractor: Contractor;
  }>();
  const captureScene = useRef<CaptureScene>(undefined);

  const level = tracedLevel(layout);
  // Отмена может убрать выбранную комнату: тогда выбора нет.
  const selectedRoom =
    selectedRoomId === undefined ? undefined : findEntity(layout.rooms, selectedRoomId);
  const editingPhoto = editing && findEntity(layout.photos, editing.photoId);
  // Отмена убрала фото или его привязку: редактор закрывается и не всплывает от повтора.
  if (editing && !editingPhoto?.anchor) {
    setEditing(undefined);
  }
  const underlay = Object.values(layout.underlays).find(({ levelId }) => levelId === level?.id);
  const traceTool: TraceTool | undefined =
    tool === 'plan'
      ? { kind: 'plan', ...plan, thickness }
      : tool === 'walls'
        ? { kind: 'walls', thickness, loadBearing }
        : tool === 'opening'
          ? { kind: 'opening', openingKind }
          : tool === 'calibrate' && underlay
            ? { kind: 'calibrate' }
            : tool === 'rooms'
              ? { kind: 'rooms' }
              : tool === 'photos' && bindingPhotoId !== undefined
                ? { kind: 'photos' }
                : tool === 'routes'
                  ? { kind: 'routes' }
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
    // Вкладку прячут или закрывают: отложенная запись уходит сразу.
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void workspace.getState().flush();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    database
      .then((db) => readSetting(db, CONTRACTOR_SETTING))
      .then(
        (value) => {
          // Человек мог начать вводить раньше, чем прочиталась база: его ввод важнее.
          if (active) {
            setContractor((current) =>
              current === EMPTY_CONTRACTOR ? parseContractor(value) : current,
            );
          }
        },
        () => undefined,
      );
    return () => {
      active = false;
    };
  }, []);

  const changeContractor = (next: Contractor) => {
    setContractor(next);
    database
      .then((db) => writeSetting(db, CONTRACTOR_SETTING, next))
      .catch(() => {
        setMessage('Контакты подрядчика не сохранились в браузере');
      });
  };

  const buildPassport = async () => {
    setPassportProgress('Снимаем 3D…');
    setMessage(undefined);
    try {
      const frame = await captureScene.current?.();
      const cover = frame ? await shrinkImage(frame, COVER_SIDE) : undefined;
      const { buildPassport: build } = await import('./passport/build');
      const file = await build({
        layout,
        title: project.name || 'Без названия',
        address: project.site.address,
        files,
        cover,
        contractor,
        now: new Date(),
        onProgress: setPassportProgress,
      });
      // Делиться файлом без нового нажатия браузер не даст: на телефоне — кнопка «Отправить».
      if ('canShare' in navigator && navigator.canShare({ files: [file] })) {
        setPassport({ file, layout, name: project.name, contractor });
      } else {
        setPassport(undefined);
        download(file, file.name);
      }
    } catch {
      setMessage('Не получилось собрать паспорт. Попробуйте ещё раз.');
    } finally {
      setPassportProgress(undefined);
    }
  };
  // Паспорт собран из прежнего плана или с прежними контактами: отправлять его уже нельзя.
  const readyPassport =
    passport?.layout === layout &&
    passport.name === project.name &&
    passport.contractor === contractor
      ? passport.file
      : undefined;

  const changeTool = (next: Tool) => {
    setTool(next);
    setMeasured(undefined);
    setMessage(undefined);
    setBindingPhotoId(undefined);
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

  /** Прежний проект остаётся в браузере. Если его записать не удалось, уйти с него — потерять правки. */
  const confirmLeave = () =>
    workspace.getState().status.kind !== 'error' ||
    window.confirm('Текущий проект не сохранён в браузере, правки пропадут. Всё равно продолжить?');

  const openImage = async (file: File) => {
    if (!confirmLeave()) {
      return;
    }
    try {
      await workspace.getState().newPlan(file, nameFromFile(file.name));
    } catch (error) {
      setMessage(
        error instanceof ImageFormatError ? error.message : 'Не получилось открыть картинку',
      );
      return;
    }
    setTopDown(true);
    changeTool('calibrate');
  };

  const newPlan = async () => {
    if (!confirmLeave()) {
      return;
    }
    try {
      await workspace.getState().newPlan(undefined, 'Новый объект');
    } catch {
      setMessage('Не получилось создать новый план');
      return;
    }
    setTopDown(true);
    changeTool('plan');
  };

  const openProject = async (id: string) => {
    if (!confirmLeave()) {
      return;
    }
    await workspace.getState().open(id);
    changeTool('select');
  };

  const importProject = async (file: File) => {
    if (!confirmLeave()) {
      return;
    }
    try {
      const imported = await workspace
        .getState()
        .importFile(file, (name) =>
          window.confirm(`Проект «${name}» уже есть в браузере. Заменить его версией из файла?`),
        );
      if (imported) {
        changeTool('select');
      }
    } catch (error) {
      setMessage(
        error instanceof ProjectFileError ? error.message : 'Не получилось открыть файл проекта',
      );
    }
  };

  const exportProject = async () => {
    try {
      download(await workspace.getState().exportFile(), projectFileName(project.name));
    } catch (error) {
      setMessage(
        error instanceof ProjectFileError ? error.message : 'Не получилось собрать файл проекта',
      );
    }
  };

  const removeProject = async () => {
    if (
      window.confirm(
        `Удалить проект «${project.name}» из браузера? Без скачанного файла его не вернуть.`,
      )
    ) {
      await workspace.getState().remove();
      changeTool('select');
    }
  };

  /** Клик у стены открывает разметку её грани, внутри комнаты — разметку пола. */
  const openMarkup = (point: Point) => {
    const surface = level && pickMarkup(layout, level.id, point);
    if (surface) {
      setMessage(undefined);
      setMarkup(surface);
    } else {
      setMessage('Кликните у стены или внутри комнаты');
    }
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

  const addPhotos = async (photos: File[]) => {
    const failed = await workspace.getState().addPhotos(photos);
    const reason = failed
      .map(({ error }) => error)
      .find((error) => error instanceof ImageFormatError || error instanceof StorageError);
    setMessage(
      failed.length === 0
        ? undefined
        : `Не добавлены: ${failed.map(({ name }) => name).join(', ')}. ${
            reason instanceof Error ? reason.message : 'Файлы не открылись.'
          }`,
    );
  };

  /** Клик на плане привязывает фото к стороне стены у клика или к полу комнаты. */
  const bindPhoto = (point: Point) => {
    const photo =
      bindingPhotoId === undefined ? undefined : findEntity(layout.photos, bindingPhotoId);
    const surface = level && pickSurface(layout, level.id, point);
    if (!photo) {
      setBindingPhotoId(undefined);
      return;
    }
    if (!surface) {
      setMessage('Кликните у стены — фото привяжется к её стороне, или внутри комнаты — к полу');
      return;
    }
    // Та же поверхность — точки остаются, другая — их координаты уже не годятся.
    const anchor: PhotoAnchor = isSameSurface(photo.anchor, surface)
      ? photo.anchor
      : { ...surface, points: [] };
    if (anchor === photo.anchor || execute(updatePhoto(photo.id, { anchor }))) {
      setBindingPhotoId(undefined);
      setMessage(undefined);
      setEditing({ photoId: photo.id, focus: point });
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
          key={opened}
          layout={layout}
          onVertexMove={tool === 'select' ? handleVertexMove : undefined}
          topDown={topDown}
          underlayOpacity={opacity}
          selectedRoomId={tool === 'rooms' ? selectedRoom?.id : undefined}
          xray={
            tool === 'xray'
              ? {
                  onPick: (hits) => {
                    const surface = pickXray(layout, hits);
                    setMessage(surface ? undefined : 'Тапните по стене или полу комнаты');
                    setMarkup(surface);
                  },
                }
              : undefined
          }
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
              onFloorClick={
                tool === 'photos' ? bindPhoto : tool === 'routes' ? openMarkup : pickRoom
              }
              onMiss={setMessage}
            />
          )}
        </LayoutScene>
        <SceneCapture
          onReady={(capture) => {
            captureScene.current = capture;
          }}
        />
      </Canvas>
      <Toolbar
        tool={tool}
        onToolChange={changeTool}
        plan={plan}
        onPlanChange={setPlan}
        planEmpty={Object.keys(layout.walls).length === 0}
        onNewPlan={() => {
          void newPlan();
        }}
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
        header={
          <ProjectPanel
            id={project.id}
            name={project.name}
            status={saveStatus}
            saved={saved}
            onRename={workspace.getState().rename}
            onOpen={(id) => {
              void openProject(id);
            }}
            onExport={() => {
              void exportProject();
            }}
            onImport={(file) => {
              void importProject(file);
            }}
            onRemove={() => {
              void removeProject();
            }}
          />
        }
      >
        {tool === 'rooms' && (
          <RoomsPanel
            layout={layout}
            selected={selectedRoom}
            onSelect={setSelectedRoomId}
            onChange={(roomId, changes) => {
              execute(updateRoom(roomId, changes));
            }}
            onResize={(roomId, changes) => {
              execute(resizeRectRoom(roomId, changes));
            }}
            onRemove={(roomId) => {
              execute(removeRoom(roomId));
            }}
          />
        )}
        {tool === 'xray' && (
          <PassportPanel
            contractor={contractor}
            onContractorChange={changeContractor}
            progress={passportProgress}
            onBuild={() => {
              void buildPassport();
            }}
            ready={readyPassport}
            onShare={
              readyPassport &&
              (() => {
                void share(readyPassport);
              })
            }
            onDownload={() => {
              if (readyPassport) {
                download(readyPassport, readyPassport.name);
              }
            }}
          />
        )}
        {tool === 'photos' && (
          <PhotosPanel
            layout={layout}
            binding={bindingPhotoId}
            onAdd={(photos) => {
              void addPhotos(photos);
            }}
            onBind={(photoId) => {
              setBindingPhotoId(photoId);
              setMessage(
                photoId &&
                  'Кликните на плане у стены — фото её стороны, или внутри комнаты — фото пола.',
              );
            }}
            onEdit={(photoId) => {
              setMessage(undefined);
              setEditing({ photoId });
            }}
            onMarkup={(photoId) => {
              const anchor = findEntity(layout.photos, photoId)?.anchor;
              const surface = anchor && markupOfPhoto(layout, anchor);
              setMessage(surface ? undefined : 'Фото пола не попало ни в одну комнату');
              setMarkup(surface);
            }}
            onRemove={(photoId) => {
              execute(removePhoto(photoId));
            }}
          />
        )}
      </Toolbar>
      {editingPhoto?.anchor && (
        <PhotoEditor
          // Отмена и повтор могут сменить поверхность: скотч и выбор от прежней не годятся.
          key={`${editingPhoto.id}:${surfaceKey(editingPhoto.anchor)}`}
          layout={layout}
          photo={editingPhoto}
          anchor={editingPhoto.anchor}
          file={files.get(editingPhoto.image)}
          focus={editing?.focus}
          message={message}
          onChange={(anchor) => execute(updatePhoto(editingPhoto.id, { anchor }))}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
      {markup && (
        <RoutesEditor
          layout={layout}
          surface={markup}
          // Из рентгена развёртку открывают посмотреть: сначала выбор, а не новая трасса.
          initialMode={tool === 'xray' ? 'select' : 'route'}
          files={files}
          message={message}
          onCommand={execute}
          onClose={() => {
            setMarkup(undefined);
            setMessage(undefined);
          }}
        />
      )}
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
