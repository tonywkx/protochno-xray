import {
  fitPhoto,
  MIN_HOMOGRAPHY_PAIRS,
  roomInnerPolygon,
  type Layout,
  type Photo,
  type PhotoAnchor,
  type Pixel,
  type Point,
} from '@pps/model';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { surfaceFrame, type FramePoint, type SurfaceFrame } from '../photos/frame';
import { fitMessage, RESIDUAL_TOLERANCE } from '../photos/status';
import { surfaceTitle } from '../photos/surface';
import {
  DEFAULT_LINE,
  floorTargets,
  guessTape,
  tapeLines,
  tapeWarnings,
  wallTargets,
  type Tape,
  type Target,
} from '../photos/targets';
import { isEditable } from '../editor/hotkeys';
import { usePanZoom, type DragPhase } from './usePanZoom';
import { useOpenedPhoto, useRectified } from './useRectified';

// Редактор опорных точек фото (ADR 0006): слева фото, справа развёртка стены или план
// комнаты с узлами. Тап по фото ставит точку, тап по узлу говорит, где она на самом деле.

interface PhotoEditorProps {
  layout: Layout;
  photo: Photo;
  anchor: PhotoAnchor;
  file: Blob | undefined;
  /** Клик на плане, которым фото привязали: на полу показывается эта комната. */
  focus: Point | undefined;
  /** Ошибка последней правки. */
  message: string | undefined;
  /** Записывает привязку; false — правка не прошла. */
  onChange: (anchor: PhotoAnchor) => boolean;
  onClose: () => void;
}

export function PhotoEditor(props: PhotoEditorProps) {
  const frame = surfaceFrame(props.layout, props.anchor, props.focus);
  if (!frame) {
    return (
      <div className="photo-editor">
        <header className="photo-editor-bar">
          <p>Стены или этажа, к которым привязано фото, больше нет. Привяжите его заново.</p>
          <button type="button" onClick={props.onClose}>
            Закрыть
          </button>
        </header>
      </div>
    );
  }
  return <PointsEditor {...props} frame={frame} />;
}

function PointsEditor({
  layout,
  photo,
  anchor,
  file,
  message,
  frame,
  onChange,
  onClose,
}: PhotoEditorProps & { frame: SurfaceFrame }) {
  const opened = useOpenedPhoto(file);
  const fit = fitPhoto(anchor);
  const residuals = fit.kind === 'fitted' ? fit.residuals : [];
  const rectified = useRectified(
    opened.photo,
    photo,
    frame,
    fit.kind === 'fitted' ? fit.toPhoto : undefined,
  );
  const { face, points } = frame;
  const [tape, setTape] = useState<Tape>(() =>
    face
      ? guessTape(
          points.map(({ at }) => at),
          face.height,
        )
      : { line: DEFAULT_LINE },
  );
  /** Точка на фото, которой ещё не сказали, где она на поверхности. */
  const [pending, setPending] = useState<Pixel>();
  const [selection, setSelection] = useState<number>();
  // Отмена может убрать выбранную точку: тогда выбора нет.
  const selected = selection !== undefined && selection < points.length ? selection : undefined;
  /** Точка, которую тянут по фото: в привязку уходит, когда палец отпущен. */
  const [drag, setDrag] = useState<{ index: number; pixel: Pixel }>();

  const anchorSurface = anchor.surface === 'floor' ? anchor.levelId : undefined;
  const targets = face ? wallTargets(face.length, tape) : floorTargets(layout, anchorSurface ?? '');
  const outlines: Point[][] = face
    ? [
        [
          { x: 0, y: 0 },
          { x: face.length, y: 0 },
          { x: face.length, y: face.height },
          { x: 0, y: face.height },
        ],
      ]
    : Object.values(layout.rooms)
        .filter((room) => layout.vertices[room.boundary[0] ?? '']?.levelId === anchorSurface)
        .map((room) => roomInnerPolygon(layout, room));
  // Невязки видны с пятой точки: по четырём гомография проходит через все точно.
  const isBad = (index: number) =>
    residuals.length > MIN_HOMOGRAPHY_PAIRS && (residuals[index] ?? 0) > RESIDUAL_TOLERANCE;

  const commit = (next: readonly FramePoint[]) => onChange(frame.withPoints(next));

  /** Тап по узлу развёртки: ставит туда ждущую или выбранную точку, иначе выбирает точку узла. */
  const assign = (at: Point) => {
    const taken = points.findIndex((point) => isSameSpot(point.at, at));
    const current = selected === undefined ? undefined : points[selected];
    if (pending) {
      const placed = { pixel: pending, at };
      if (commit(taken === -1 ? [...points, placed] : points.with(taken, placed))) {
        setPending(undefined);
        setSelection(undefined);
      }
    } else if (selected !== undefined && current) {
      // На узле одна точка: прежняя с него уходит.
      const next = points
        .with(selected, { ...current, at })
        .filter((_, index) => index === selected || index !== taken);
      if (commit(next)) {
        setSelection(undefined);
      }
    } else if (taken !== -1) {
      setSelection(taken);
    }
  };

  const removeSelected = () => {
    if (selected !== undefined && commit(points.toSpliced(selected, 1))) {
      setSelection(undefined);
    }
  };

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (isEditable(event.target)) {
      return;
    }
    if (event.key === 'Escape') {
      if (pending || selected !== undefined) {
        setPending(undefined);
        setSelection(undefined);
      } else {
        onClose();
      }
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      removeSelected();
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

  const warnings = face ? tapeWarnings(face.length, face.height, tape) : [];
  const hint = pending
    ? 'Теперь тап по узлу на развёртке: где эта точка на самом деле.'
    : selected === undefined
      ? fitMessage(fit)
      : `Точка ${String(selected + 1)}: тяните её по фото или тапните другой узел. Delete — убрать.`;

  return (
    <div className="photo-editor">
      <header className="photo-editor-bar">
        <div className="toolbar-row">
          <strong>{photo.name ?? 'Фото'}</strong>
          <span>{surfaceTitle(layout, anchor)}</span>
          <span className="photo-editor-actions">
            <button type="button" disabled={selected === undefined} onClick={removeSelected}>
              Убрать точку
            </button>
            <button type="button" onClick={onClose}>
              Готово
            </button>
          </span>
        </div>
        {face && <TapeForm tape={tape} onChange={setTape} />}
        {face && (pending || selected !== undefined) && <ManualTarget onSubmit={assign} />}
        <p className="toolbar-hint" role="status">
          {[message, hint, ...warnings].filter(Boolean).join(' ')}
        </p>
      </header>
      <div className="photo-panes">
        <PhotoPane
          photo={photo}
          url={opened.photo?.url}
          error={opened.error}
          points={points.map(({ pixel }, index) => (drag?.index === index ? drag.pixel : pixel))}
          pending={pending}
          selected={selected}
          isBad={isBad}
          onPick={(pixel) => {
            setPending(pixel);
            setSelection(undefined);
          }}
          onSelect={(index) => {
            setPending(undefined);
            setSelection(index);
          }}
          onDrag={(index, pixel, phase) => {
            const point = points[index];
            if (phase === 'move') {
              setDrag({ index, pixel });
              return;
            }
            setDrag(undefined);
            if (phase === 'end' && point) {
              commit(points.with(index, { ...point, pixel }));
            }
          }}
        />
        <SurfacePane
          frame={frame}
          rectified={rectified}
          outlines={outlines}
          guides={face ? tapeGuides(face.length, tape) : []}
          targets={targets}
          points={points.map(({ at }) => at)}
          residuals={residuals}
          selected={selected}
          isBad={isBad}
          onTarget={assign}
        />
      </div>
    </div>
  );
}

interface PhotoPaneProps {
  photo: Photo;
  url: string | undefined;
  error: string | undefined;
  points: readonly Pixel[];
  pending: Pixel | undefined;
  selected: number | undefined;
  isBad: (index: number) => boolean;
  onPick: (pixel: Pixel) => void;
  onSelect: (index: number) => void;
  onDrag: (index: number, pixel: Pixel, phase: DragPhase) => void;
}

/** Фото в пикселях: тап ставит точку, точку можно тянуть, колесо и щипок увеличивают. */
function PhotoPane({
  photo,
  url,
  error,
  points,
  pending,
  selected,
  isBad,
  ...events
}: PhotoPaneProps) {
  const { width, height } = photo;
  const clamp = ({ x, y }: Point): Pixel => ({
    x: Math.min(Math.max(x, 0), width),
    y: Math.min(Math.max(y, 0), height),
  });
  const svg = useRef<SVGSVGElement>(null);
  const pane = usePanZoom(svg, {
    content: { x: 0, y: 0, width, height },
    onTap: (point, target) => {
      const index = target.closest('[data-drag]')?.getAttribute('data-drag');
      if (index != null) {
        events.onSelect(Number(index));
      } else if (point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height) {
        events.onPick(point);
      }
    },
    onDrag: (key, point, phase) => {
      events.onDrag(Number(key), clamp(point), phase);
    },
  });

  return (
    <div className="photo-pane">
      <svg ref={svg} viewBox={pane.viewBox} {...pane.handlers}>
        {url && <image href={url} width={width} height={height} preserveAspectRatio="none" />}
        {points.map((pixel, index) => (
          <Marker
            key={index}
            at={pixel}
            unit={pane.unit}
            label={String(index + 1)}
            state={selected === index ? 'selected' : isBad(index) ? 'bad' : 'placed'}
            drag={index}
          />
        ))}
        {pending && <Marker at={pending} unit={pane.unit} label="?" state="pending" />}
      </svg>
      {!url && <p className="photo-pane-note">{error ?? 'Открываю фото…'}</p>}
    </div>
  );
}

interface SurfacePaneProps {
  frame: SurfaceFrame;
  rectified: string | undefined;
  outlines: readonly (readonly Point[])[];
  guides: readonly Guide[];
  targets: readonly Target[];
  points: readonly Point[];
  residuals: readonly number[];
  selected: number | undefined;
  isBad: (index: number) => boolean;
  onTarget: (at: Point) => void;
}

/** Линия скотча на развёртке стены. */
interface Guide {
  from: Point;
  to: Point;
  label: string;
}

/**
 * Развёртка стены или план комнаты, мм, ось вверх: SVG рисует точку (x, y) в (x, −y).
 * Под узлами — выпрямленное фото, когда точек хватает.
 */
function SurfacePane({
  frame,
  rectified,
  outlines,
  guides,
  targets,
  points,
  residuals,
  selected,
  isBad,
  onTarget,
}: SurfacePaneProps) {
  const { minX, minY, maxX, maxY } = frame.bounds;
  const svg = useRef<SVGSVGElement>(null);
  const pane = usePanZoom(svg, {
    content: { x: minX, y: -maxY, width: maxX - minX, height: maxY - minY },
    onTap: (_, target) => {
      const index = target.closest('[data-target]')?.getAttribute('data-target');
      const hit = index == null ? undefined : targets[Number(index)];
      if (hit) {
        onTarget(hit.at);
      }
    },
  });
  const { unit } = pane;
  const flip = ({ x, y }: Point) => ({ x, y: -y });

  return (
    <div className="photo-pane">
      <svg ref={svg} viewBox={pane.viewBox} {...pane.handlers}>
        {rectified && (
          <image
            href={rectified}
            x={minX}
            y={-maxY}
            width={maxX - minX}
            height={maxY - minY}
            preserveAspectRatio="none"
          />
        )}
        {outlines.map((outline, index) => (
          <polygon
            key={index}
            className="surface-outline"
            points={outline.map((point) => `${String(point.x)},${String(-point.y)}`).join(' ')}
          />
        ))}
        {guides.map(({ from, to, label }) => (
          <g key={label}>
            <line className="surface-guide" x1={from.x} y1={-from.y} x2={to.x} y2={-to.y} />
            <text x={from.x - 6 * unit} y={-from.y} fontSize={12 * unit} textAnchor="end">
              {label}
            </text>
          </g>
        ))}
        {targets.map(({ at, label }, index) => (
          <g key={index} data-target={index} className="surface-target">
            <title>{label}</title>
            {/* Под палец: видимый узел маленький, а попасть можно в круг побольше. */}
            <circle cx={at.x} cy={-at.y} r={14 * unit} fill="transparent" />
            <circle cx={at.x} cy={-at.y} r={4 * unit} />
          </g>
        ))}
        {points.map((at, index) => (
          <Marker
            key={index}
            at={flip(at)}
            unit={unit}
            label={
              residuals.length > MIN_HOMOGRAPHY_PAIRS
                ? `${String(index + 1)} · ${String(Math.round(residuals[index] ?? 0))} мм`
                : String(index + 1)
            }
            state={selected === index ? 'selected' : isBad(index) ? 'bad' : 'placed'}
          />
        ))}
      </svg>
    </div>
  );
}

/** Метка точки одного размера на экране при любом масштабе: кольцо с перекрестием и номер. */
function Marker({
  at,
  unit,
  label,
  state,
  drag,
}: {
  at: Point;
  unit: number;
  label: string;
  state: 'placed' | 'selected' | 'bad' | 'pending';
  drag?: number;
}) {
  const r = 7 * unit;
  return (
    <g className="marker" data-state={state} data-drag={drag}>
      <circle cx={at.x} cy={at.y} r={16 * unit} fill="transparent" stroke="none" />
      <circle cx={at.x} cy={at.y} r={r} />
      <line x1={at.x - 2 * r} y1={at.y} x2={at.x - r / 2} y2={at.y} />
      <line x1={at.x + r / 2} y1={at.y} x2={at.x + 2 * r} y2={at.y} />
      <line x1={at.x} y1={at.y - 2 * r} x2={at.x} y2={at.y - r / 2} />
      <line x1={at.x} y1={at.y + r / 2} x2={at.x} y2={at.y + 2 * r} />
      <text x={at.x + 1.6 * r} y={at.y - 1.6 * r} fontSize={13 * unit}>
        {label}
      </text>
    </g>
  );
}

/** Поля скотча у левого угла: по ним строятся узлы. Пустое поле — значения нет. */
function TapeForm({ tape, onChange }: { tape: Tape; onChange: (tape: Tape) => void }) {
  const field = (key: keyof Tape, label: string): ReactNode => (
    <label>
      {label}{' '}
      <input
        type="number"
        inputMode="numeric"
        step={1}
        value={tape[key] ?? ''}
        onChange={(event) => {
          const value = event.target.valueAsNumber;
          if (key === 'line') {
            if (Number.isInteger(value)) {
              onChange({ ...tape, line: value });
            }
            return;
          }
          const next = { ...tape };
          if (Number.isInteger(value)) {
            next[key] = value;
          } else {
            Reflect.deleteProperty(next, key);
          }
          onChange(next);
        }}
      />
    </label>
  );
  return (
    <div className="toolbar-row">
      {field('line', 'Линия')}
      {field('ceiling', 'До потолка')}
      {field('slab', 'До плиты')}
      {field('length', 'Длина')}
    </div>
  );
}

/** Точка не на узле: расстояние от левого угла и высота от чистого пола. */
function ManualTarget({ onSubmit }: { onSubmit: (at: Point) => void }) {
  const [s, setS] = useState('');
  const [v, setV] = useState('');
  const valid = s !== '' && v !== '' && Number.isInteger(Number(s)) && Number.isInteger(Number(v));
  return (
    <form
      className="toolbar-row"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) {
          onSubmit({ x: Number(s), y: Number(v) });
        }
      }}
    >
      <label>
        От угла{' '}
        <input
          type="number"
          inputMode="numeric"
          step={1}
          value={s}
          onChange={(event) => {
            setS(event.target.value);
          }}
        />
      </label>
      <label>
        Высота{' '}
        <input
          type="number"
          inputMode="numeric"
          step={1}
          value={v}
          onChange={(event) => {
            setV(event.target.value);
          }}
        />
      </label>
      <button type="submit" disabled={!valid}>
        Сюда
      </button>
    </form>
  );
}

/** Горизонтали скотча через всю грань. */
function tapeGuides(length: number, tape: Tape): Guide[] {
  return tapeLines(tape).map(({ v, label }) => ({
    from: { x: 0, y: v },
    to: { x: length, y: v },
    label,
  }));
}

/** Узлы и точки в целых мм, а длина грани — дробная: сравниваем с допуском. */
function isSameSpot(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;
}
