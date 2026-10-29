import {
  addFaceRoute,
  addOutlet,
  addRoute,
  faceToWall,
  fitPhoto,
  isSamePoint,
  removeOutlet,
  removeRoute,
  roundPoint,
  updateOutlet,
  updateRoute,
  type Command,
  type EngineeringSystem,
  type Layout,
  type Outlet,
  type Photo,
  type Point,
  type Route,
} from '@pps/model';
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from 'react';
import { isEditable } from '../editor/hotkeys';
import { surfaceFrame, type Bounds } from '../photos/frame';
import { floorDimensions, wallDimensions, type Dimension } from '../xray/dimensions';
import { snapTrace } from '../xray/snap';
import {
  markupView,
  toWallPoint,
  type MarkupSurface,
  type MarkupView,
  type ViewOutlet,
  type ViewRoute,
} from '../xray/surface';
import { DIAMETERS, SYSTEMS, systemColor, systemLabel } from '../xray/systems';
import { usePanZoom, type DragPhase } from './usePanZoom';
import { useOpenedPhoto, useRectified } from './useRectified';

// Разметка трасс (шаг 12): развёртка грани стены или пол комнаты поверх выпрямленных фото.
// Трасса — тапы по точкам с привязками, вывод — один тап. Размеры — от углов и чистого пола.

/** Радиус привязки, пиксели экрана. */
const SNAP_RADIUS = 12;

type Mode = 'route' | 'outlet' | 'select';

const MODES: readonly { mode: Mode; label: string }[] = [
  { mode: 'route', label: 'Трасса' },
  { mode: 'outlet', label: 'Вывод' },
  { mode: 'select', label: 'Выбор' },
];

const HINTS: Readonly<Record<Mode, string>> = {
  route:
    'Тапайте по точкам трассы: она тянется к углам, полу и другим трубам. Второй тап в последнюю точку или Enter — закончить, Esc — отменить.',
  outlet: 'Тап — вывод к прибору. Тап по выводу выбирает его: можно подписать.',
  select: 'Тап по трассе или выводу выбирает их. Точки выбранного тяните, Delete — удалить.',
};

interface Selection {
  kind: 'route' | 'outlet';
  id: string;
}

interface RoutesEditorProps {
  layout: Layout;
  surface: MarkupSurface;
  files: ReadonlyMap<string, Blob>;
  /** Ошибка последней правки. */
  message: string | undefined;
  /** Выполняет команду; false — правка не прошла. */
  onCommand: (command: Command) => boolean;
  onClose: () => void;
}

export function RoutesEditor(props: RoutesEditorProps) {
  const view = markupView(props.layout, props.surface);
  if (!view) {
    return (
      <div className="photo-editor">
        <header className="photo-editor-bar">
          <p>Стены или комнаты для разметки больше нет. Выберите поверхность заново.</p>
          <button type="button" onClick={props.onClose}>
            Закрыть
          </button>
        </header>
      </div>
    );
  }
  return <Markup {...props} view={view} />;
}

function Markup({
  layout,
  surface,
  files,
  message,
  view,
  onCommand,
  onClose,
}: RoutesEditorProps & { view: MarkupView }) {
  const [mode, setMode] = useState<Mode>('route');
  const [system, setSystem] = useState<EngineeringSystem>('cold-water');
  const [diameter, setDiameter] = useState<number | undefined>(20);
  /** Начатая трасса в координатах развёртки. */
  const [draft, setDraft] = useState<Point[]>([]);
  const [selection, setSelection] = useState<Selection>();
  /** Точка, которую тянут: в модель уходит, когда палец отпущен. */
  const [drag, setDrag] = useState<{ key: string; at: Point }>();

  // Отмена может убрать выбранное: тогда выбора нет.
  const selectedRoute =
    selection?.kind === 'route'
      ? view.routes.find(({ route }) => route.id === selection.id)
      : undefined;
  const selectedOutlet =
    selection?.kind === 'outlet'
      ? view.outlets.find(({ outlet }) => outlet.id === selection.id)
      : undefined;
  const selected: Route | Outlet | undefined = selectedRoute?.route ?? selectedOutlet?.outlet;

  const face = view.wall?.face;
  const nodes = [
    ...view.outline,
    ...view.routes.flatMap(({ points }) => points),
    ...view.outlets.map(({ at }) => at),
    ...draft,
  ];
  const lines = view.wall
    ? { x: [0, view.wall.face.length], y: [0, view.wall.height] }
    : {
        x: [...new Set(view.outline.map(({ x }) => x))],
        y: [...new Set(view.outline.map(({ y }) => y))],
      };
  /** `from` — предыдущая точка трассы, `moving` — прежнее место точки, которую тянут. */
  const snap = (
    raw: Point,
    unit: number,
    { from, moving }: { from?: Point; moving?: Point } = {},
  ) =>
    snapTrace(raw, {
      // Своё прежнее место не держит точку: иначе её не сдвинуть меньше чем на радиус.
      nodes: moving ? nodes.filter((node) => !isSamePoint(node, moving)) : nodes,
      lines,
      from,
      radius: SNAP_RADIUS * unit,
    });

  const fields = diameter === undefined ? { system } : { system, diameter };

  const finish = () => {
    if (draft.length >= 2) {
      const command = face
        ? addFaceRoute(face, draft, fields)
        : surface.surface === 'floor'
          ? addRoute({
              ...fields,
              surface: 'floor',
              levelId: surface.levelId,
              points: draft.map(roundPoint),
            })
          : undefined;
      if (command && !onCommand(command)) {
        return;
      }
    }
    setDraft([]);
  };

  const placeOutlet = (at: Point) => {
    if (face) {
      const { wallId, side, u } = faceToWall(face, at.x);
      onCommand(
        addOutlet({
          ...fields,
          surface: 'wall',
          wallId,
          side,
          position: { u: Math.round(u), v: Math.round(at.y) },
        }),
      );
    } else if (surface.surface === 'floor') {
      onCommand(
        addOutlet({
          ...fields,
          surface: 'floor',
          levelId: surface.levelId,
          position: roundPoint(at),
        }),
      );
    }
  };

  const select = (next: Selection | undefined) => {
    setSelection(next);
    const entity =
      next?.kind === 'route'
        ? layout.routes[next.id]
        : next?.kind === 'outlet'
          ? layout.outlets[next.id]
          : undefined;
    // Следующая трасса — той же системы, что выбранная.
    if (entity) {
      setSystem(entity.system);
      setDiameter(entity.diameter);
    }
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setDraft([]);
    setSelection(undefined);
  };

  const changeFields = (changes: { system?: EngineeringSystem; diameter?: number | undefined }) => {
    if (changes.system) {
      setSystem(changes.system);
    }
    if ('diameter' in changes) {
      setDiameter(changes.diameter);
    }
    if (selectedRoute) {
      onCommand(updateRoute(selectedRoute.route.id, changes));
    } else if (selectedOutlet) {
      onCommand(updateOutlet(selectedOutlet.outlet.id, changes));
    }
  };

  const removeSelected = () => {
    if (selectedRoute && onCommand(removeRoute(selectedRoute.route.id))) {
      setSelection(undefined);
    } else if (selectedOutlet && onCommand(removeOutlet(selectedOutlet.outlet.id))) {
      setSelection(undefined);
    }
  };

  const handleTap = (point: Point, target: Element, unit: number) => {
    // Ручки выбранной трассы лежат поверх выводов: тап по ручке выбирает вывод под ней.
    const handle = target.closest('.trace-handle')?.getAttribute('data-drag');
    const handled = handle == null ? undefined : selectedRoute?.points[Number(handle)];
    const under = handled && view.outlets.find(({ at }) => isSamePoint(at, handled));
    const hit: Selection | undefined = under
      ? { kind: 'outlet', id: under.outlet.id }
      : handled
        ? selection
        : hitOf(target);
    if (mode === 'route') {
      const last = draft.at(-1);
      const at = snap(point, unit, { from: last });
      if (last && isSamePoint(last, at)) {
        finish();
      } else {
        setDraft([...draft, at]);
      }
    } else if (mode === 'outlet' && hit?.kind !== 'outlet') {
      placeOutlet(snap(point, unit));
    } else {
      select(hit);
    }
  };

  /** Выбранную трассу или вывод тянут за точку: `key` — номер точки трассы или `outlet`. */
  const handleDrag = (key: string, point: Point, phase: DragPhase, unit: number) => {
    const moving = selectedRoute ? selectedRoute.points[Number(key)] : selectedOutlet?.at;
    const at = snap(point, unit, { moving });
    if (phase === 'move') {
      setDrag({ key, at });
      return;
    }
    setDrag(undefined);
    if (phase !== 'end') {
      return;
    }
    const command = selectedRoute
      ? moveRoutePoint(selectedRoute.route, Number(key), at)
      : selectedOutlet && moveOutlet(selectedOutlet.outlet, at);
    if (command) {
      onCommand(command);
    }
  };

  const moveRoutePoint = (route: Route, index: number, at: Point): Command | undefined => {
    if (route.surface === 'floor') {
      return updateRoute(route.id, { points: route.points.with(index, roundPoint(at)) });
    }
    const point = face && toWallPoint(face, route.wallId, route.side, at);
    return point && updateRoute(route.id, { points: route.points.with(index, point) });
  };

  const moveOutlet = (outlet: Outlet, at: Point): Command | undefined => {
    if (outlet.surface === 'floor') {
      return updateOutlet(outlet.id, { position: roundPoint(at) });
    }
    if (!face) {
      return undefined;
    }
    // Вывод — одна точка: переходит на стену грани, на которую его перетащили.
    const { wallId, side, u } = faceToWall(face, at.x);
    return updateOutlet(outlet.id, {
      wallId,
      side,
      position: { u: Math.round(u), v: Math.round(at.y) },
    });
  };

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (isEditable(event.target)) {
      return;
    }
    if (event.key === 'Escape') {
      if (draft.length > 0) {
        setDraft([]);
      } else if (selection) {
        setSelection(undefined);
      } else {
        onClose();
      }
    } else if (event.key === 'Enter') {
      finish();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (draft.length > 0) {
        setDraft(draft.slice(0, -1));
      } else {
        removeSelected();
      }
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      handleKey(event);
    };
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, []);

  // Выбранная трасса с точкой, которую тянут.
  const draggedRoute =
    selectedRoute && drag
      ? selectedRoute.points.with(Number(drag.key), drag.at)
      : selectedRoute?.points;
  const draggedOutlet = selectedOutlet && (drag ? drag.at : selectedOutlet.at);
  const measured = [...(draggedRoute ?? []), ...(draggedOutlet ? [draggedOutlet] : []), ...draft];
  const dimensions = view.wall
    ? wallDimensions(measured, view.wall.face.length)
    : floorDimensions(measured, view.outline);

  const shown = selected ?? { system, diameter };
  return (
    <div className="photo-editor">
      <header className="photo-editor-bar">
        <div className="toolbar-row">
          <strong>Разводка</strong>
          <span>{view.title}</span>
          <span className="photo-editor-actions">
            {draft.length > 0 && (
              <button type="button" onClick={finish}>
                Закончить трассу
              </button>
            )}
            <button type="button" disabled={!selected} onClick={removeSelected}>
              Удалить
            </button>
            <button type="button" onClick={onClose}>
              Готово
            </button>
          </span>
        </div>
        <div className="toolbar-row">
          <div className="segmented" role="group" aria-label="Что размечать">
            {MODES.map(({ mode: value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  changeMode(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Система">
            {SYSTEMS.map(({ system: value, label, color }) => (
              <button
                key={value}
                type="button"
                aria-pressed={shown.system === value}
                style={{ '--system': color } as CSSProperties}
                className="system-button"
                onClick={() => {
                  changeFields({ system: value });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            ⌀{' '}
            <select
              value={shown.diameter ?? ''}
              onChange={(event) => {
                changeFields({
                  diameter: event.target.value === '' ? undefined : Number(event.target.value),
                });
              }}
            >
              <option value="">не знаю</option>
              {/* Диаметр трассы из старого проекта может не быть в списке. */}
              {[...new Set([...DIAMETERS, ...(shown.diameter ? [shown.diameter] : [])])]
                .toSorted((a, b) => a - b)
                .map((value) => (
                  <option key={value} value={value}>
                    {value} мм
                  </option>
                ))}
            </select>
          </label>
          {selectedOutlet && (
            <input
              key={`${selectedOutlet.outlet.id}:${selectedOutlet.outlet.name ?? ''}`}
              type="text"
              placeholder="Подпись, например «Стиральная машина»"
              defaultValue={selectedOutlet.outlet.name ?? ''}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (name !== (selectedOutlet.outlet.name ?? '')) {
                  onCommand(
                    updateOutlet(selectedOutlet.outlet.id, {
                      name: name === '' ? undefined : name,
                    }),
                  );
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
              }}
            />
          )}
        </div>
        <p className="toolbar-hint" role="status">
          {[
            message,
            selected ? systemLabel(selected.system, selected.diameter) : undefined,
            HINTS[mode],
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </header>
      <div className="photo-panes markup-panes">
        <MarkupPane
          layout={layout}
          files={files}
          view={view}
          draft={draft}
          draftColor={systemColor(system)}
          selectedRoute={
            selectedRoute && draggedRoute && { ...selectedRoute, points: draggedRoute }
          }
          selectedOutlet={
            selectedOutlet && draggedOutlet && { ...selectedOutlet, at: draggedOutlet }
          }
          dimensions={dimensions}
          onTap={handleTap}
          onDrag={handleDrag}
        />
      </div>
    </div>
  );
}

/** Трасса или вывод под пальцем. */
function hitOf(target: Element): Selection | undefined {
  const route = target.closest('[data-route]')?.getAttribute('data-route');
  if (route) {
    return { kind: 'route', id: route };
  }
  const outlet = target.closest('[data-outlet]')?.getAttribute('data-outlet');
  return outlet ? { kind: 'outlet', id: outlet } : undefined;
}

interface MarkupPaneProps {
  layout: Layout;
  files: ReadonlyMap<string, Blob>;
  view: MarkupView;
  draft: readonly Point[];
  draftColor: string;
  /** Выбранная трасса с учётом перетаскивания. */
  selectedRoute: ViewRoute | undefined;
  /** Выбранный вывод с учётом перетаскивания. */
  selectedOutlet: ViewOutlet | undefined;
  dimensions: readonly Dimension[];
  onTap: (point: Point, target: Element, unit: number) => void;
  onDrag: (key: string, point: Point, phase: DragPhase, unit: number) => void;
}

/** Развёртка, мм, ось вверх: SVG рисует точку (x, y) в (x, −y). */
function MarkupPane({
  layout,
  files,
  view,
  draft,
  draftColor,
  selectedRoute,
  selectedOutlet,
  dimensions,
  onTap,
  onDrag,
}: MarkupPaneProps) {
  const { bounds } = view;
  const { minX, minY, maxX, maxY } = bounds;
  const svg = useRef<SVGSVGElement>(null);
  const flip = ({ x, y }: Point): Point => ({ x, y: -y });
  const pane = usePanZoom(svg, {
    content: { x: minX, y: -maxY, width: maxX - minX, height: maxY - minY },
    onTap: (point, target) => {
      onTap(flip(point), target, pane.unit);
    },
    onDrag: (key, point, phase) => {
      onDrag(key, flip(point), phase, pane.unit);
    },
  });
  const { unit } = pane;
  const path = (points: readonly Point[]) =>
    points.map(({ x, y }) => `${String(x)},${String(-y)}`).join(' ');

  return (
    <div className="photo-pane">
      <svg ref={svg} viewBox={pane.viewBox} {...pane.handlers}>
        {view.photos.map((photo) => (
          <RectifiedLayer
            key={photo.id}
            layout={layout}
            photo={photo}
            file={files.get(photo.image)}
            bounds={bounds}
          />
        ))}
        <polygon className="surface-outline" points={path(view.outline)} />
        {view.routes.map(({ route, points }) => {
          const isSelected = selectedRoute?.route.id === route.id;
          const shown = isSelected ? selectedRoute.points : points;
          return (
            <g
              key={route.id}
              data-route={route.id}
              className="trace"
              data-selected={isSelected || undefined}
              style={{ '--system': systemColor(route.system) } as CSSProperties}
            >
              <title>{systemLabel(route.system, route.diameter)}</title>
              <polyline className="trace-hit" points={path(shown)} />
              <polyline className="trace-line" points={path(shown)} />
            </g>
          );
        })}
        {view.outlets.map(({ outlet, at }) => {
          const isSelected = selectedOutlet?.outlet.id === outlet.id;
          const shown = isSelected ? selectedOutlet.at : at;
          return (
            <g
              key={outlet.id}
              data-outlet={outlet.id}
              className="outlet"
              data-selected={isSelected || undefined}
              style={{ '--system': systemColor(outlet.system) } as CSSProperties}
            >
              <title>
                {[outlet.name, systemLabel(outlet.system, outlet.diameter)]
                  .filter(Boolean)
                  .join(' · ')}
              </title>
              <circle
                cx={shown.x}
                cy={-shown.y}
                r={9 * unit}
                data-drag={isSelected ? 'outlet' : undefined}
              />
              {outlet.name && (
                <text x={shown.x + 12 * unit} y={-shown.y - 8 * unit} fontSize={12 * unit}>
                  {outlet.name}
                </text>
              )}
            </g>
          );
        })}
        {draft.length > 0 && (
          <g className="trace trace-draft" style={{ '--system': draftColor } as CSSProperties}>
            <polyline className="trace-line" points={path(draft)} />
            {draft.map((point, index) => (
              <circle key={index} cx={point.x} cy={-point.y} r={4 * unit} />
            ))}
          </g>
        )}
        {/* Ручки выбранной трассы поверх выводов: конец трассы часто под выводом. */}
        {selectedRoute && (
          <g style={{ '--system': systemColor(selectedRoute.route.system) } as CSSProperties}>
            {selectedRoute.points.map((point, index) => (
              <circle
                key={index}
                className="trace-handle"
                data-drag={index}
                cx={point.x}
                cy={-point.y}
                r={7 * unit}
              />
            ))}
          </g>
        )}
        {dimensions.map((dimension, index) => (
          <DimensionLine key={index} dimension={dimension} unit={unit} />
        ))}
      </svg>
    </div>
  );
}

/** Размерная линия с засечками и числом посередине. */
function DimensionLine({
  dimension: { from, to, value },
  unit,
}: {
  dimension: Dimension;
  unit: number;
}) {
  const horizontal = from.y === to.y;
  const tick = 5 * unit;
  const [dx, dy] = horizontal ? [0, tick] : [tick, 0];
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  return (
    <g className="dimension">
      <line x1={from.x} y1={-from.y} x2={to.x} y2={-to.y} />
      <line x1={from.x - dx} y1={-from.y - dy} x2={from.x + dx} y2={-from.y + dy} />
      <line x1={to.x - dx} y1={-to.y - dy} x2={to.x + dx} y2={-to.y + dy} />
      <text
        x={middle.x + (horizontal ? 0 : 6 * unit)}
        y={-middle.y - (horizontal ? 6 * unit : 0)}
        fontSize={12 * unit}
        textAnchor={horizontal ? 'middle' : 'start'}
      >
        {value}
      </text>
    </g>
  );
}

/** Выпрямленное фото под развёрткой. Его точки уже дают гомографию: фото пришло из `markupView`. */
function RectifiedLayer({
  layout,
  photo,
  file,
  bounds,
}: {
  layout: Layout;
  photo: Photo;
  file: Blob | undefined;
  bounds: Bounds;
}) {
  const opened = useOpenedPhoto(file);
  const frame = photo.anchor && surfaceFrame(layout, photo.anchor);
  const fit = photo.anchor && fitPhoto(photo.anchor);
  const url = useRectified(
    opened.photo,
    photo,
    frame && { toAnchor: frame.toAnchor, bounds },
    fit?.kind === 'fitted' ? fit.toPhoto : undefined,
  );
  const { minX, minY, maxX, maxY } = bounds;
  return url ? (
    <image
      href={url}
      x={minX}
      y={-maxY}
      width={maxX - minX}
      height={maxY - minY}
      preserveAspectRatio="none"
    />
  ) : null;
}
