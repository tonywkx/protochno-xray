import { RoomKindSchema, type RoomKind } from '@pps/model';
import { useState, type ChangeEvent, type ReactNode } from 'react';
import type { OpeningKind } from '../editor/opening-draft';
import type { PlanMode, RectSize } from '../editor/rect-place';
import { ROOM_KIND_LABELS } from '../editor/rooms';
import type { TraceTool } from '../scene/Tracer';
import { RectSizeFields } from './MillimetersInput';

export type Tool = 'select' | 'xray' | TraceTool['kind'];

/** Толщины стен в новостройках, мм: перегородки, межкомнатные, наружные и межквартирные. */
const THICKNESSES = [80, 100, 120, 160, 200, 250, 300, 400];

/** Настройки конструктора комнат. */
export interface PlanSettings {
  mode: PlanMode;
  roomKind: RoomKind;
  size: RectSize;
}

const TOOLS: readonly { tool: Tool; label: string }[] = [
  { tool: 'plan', label: 'План' },
  { tool: 'select', label: 'Узлы' },
  { tool: 'calibrate', label: 'Масштаб' },
  { tool: 'walls', label: 'Стены' },
  { tool: 'opening', label: 'Проём' },
  { tool: 'rooms', label: 'Комнаты' },
  { tool: 'photos', label: 'Фото разводки' },
  { tool: 'routes', label: 'Трассы' },
  { tool: 'xray', label: 'Рентген' },
];

const OPENING_KINDS: readonly { kind: OpeningKind; label: string }[] = [
  { kind: 'door', label: 'Дверь' },
  { kind: 'window', label: 'Окно' },
  { kind: 'passage', label: 'Проход' },
];

const HINTS: Readonly<Record<Tool, string>> = {
  plan: 'Введите размеры с рулетки и кликните на плане. У стены комната прилипает к ней и делит её с соседом.',
  select: 'Тяните узлы мышью или пальцем.',
  calibrate: 'Отметьте концы подписанного размера.',
  walls: 'Кликайте по углам. Повторный клик или Esc — закончить.',
  opening:
    'Кликните по стене у одного края проёма, потом у другого. У двери первый клик — петли, второй — куда открывается.',
  rooms: 'Кликните внутри замкнутых стен — появится комната. Клик по комнате выбирает её.',
  photos:
    'Добавьте фото труб на стенах и полу, затем привяжите каждое к стене или полу и отметьте точки.',
  routes:
    'Кликните у стены — откроется её развёртка, внутри комнаты — пол. На них рисуются трассы, выводы и коллекторы.',
  xray: 'Стены прозрачные, трубы — цветом системы. Тап по стене или полу открывает развёртку с фото и размерами.',
};

const EXTEND_HINT =
  'Поставьте пристройку стороной на внутреннюю грань стены комнаты: участок стены уберётся, комната станет Г-образной.';

/** Фото привязываются к стенам: без плана их некуда привязать. */
const PLAN_FIRST_HINT =
  'Сначала план: соберите комнаты в «Плане» или обведите картинку, потом фото труб.';

/** Картинки, которые принимаем: HEIC открывает Safari, в остальных браузерах — понятная ошибка. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif';

interface ToolbarProps {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  plan: PlanSettings;
  onPlanChange: (plan: PlanSettings) => void;
  /** На плане ещё нет стен. */
  planEmpty: boolean;
  /** Новый проект без картинки. */
  onNewPlan: () => void;
  /** Можно ли калибровать: есть ли подложка. */
  canCalibrate: boolean;
  thickness: number;
  onThicknessChange: (thickness: number) => void;
  loadBearing: boolean;
  onLoadBearingChange: (loadBearing: boolean) => void;
  openingKind: OpeningKind;
  onOpeningKindChange: (kind: OpeningKind) => void;
  topDown: boolean;
  onTopDownChange: (topDown: boolean) => void;
  /** Непрозрачность подложки; undefined — подложки нет. */
  opacity: number | undefined;
  onOpacityChange: (opacity: number) => void;
  /** Отрезок калибровки отмечен и ждёт длины. */
  measuring: boolean;
  /** Длина отмеченного отрезка в мм от человека. */
  onCalibrate: (length: number) => void;
  onImage: (file: File) => void;
  /** Ошибка правки или подсказка о промахе; вместо неё — подсказка инструмента. */
  message: string | undefined;
  /** Панель проекта над инструментами. */
  header?: ReactNode;
  /** Панель инструмента под его настройками. */
  children?: ReactNode;
}

export function Toolbar(props: ToolbarProps) {
  const { tool, measuring } = props;

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Сброс значения: тот же файл можно выбрать снова.
    event.target.value = '';
    if (file) {
      props.onImage(file);
    }
  };

  const thicknessSelect = (
    <label>
      Толщина{' '}
      <select
        value={props.thickness}
        onChange={(event) => {
          props.onThicknessChange(Number(event.target.value));
        }}
      >
        {THICKNESSES.map((thickness) => (
          <option key={thickness} value={thickness}>
            {thickness} мм
          </option>
        ))}
      </select>
    </label>
  );
  const hint =
    tool === 'calibrate' && measuring
      ? 'Какой длины этот размер?'
      : tool === 'plan' && props.plan.mode === 'extend'
        ? EXTEND_HINT
        : (tool === 'photos' || tool === 'routes' || tool === 'xray') && props.planEmpty
          ? PLAN_FIRST_HINT
          : HINTS[tool];

  return (
    <div className="toolbar">
      {props.header}
      <div className="toolbar-row">
        <button type="button" onClick={props.onNewPlan}>
          Новый план
        </button>
        <label className="button">
          Картинка…
          <input type="file" accept={IMAGE_ACCEPT} hidden onChange={handleFile} />
        </label>
        <div className="segmented" role="group" aria-label="Инструмент">
          {TOOLS.map(({ tool: value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={tool === value}
              disabled={value === 'calibrate' && !props.canCalibrate}
              onClick={() => {
                props.onToolChange(value);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={props.topDown}
          onClick={() => {
            props.onTopDownChange(!props.topDown);
          }}
        >
          Сверху
        </button>
      </div>

      {tool === 'plan' && (
        <PlanForm
          plan={props.plan}
          onChange={props.onPlanChange}
          thicknessSelect={thicknessSelect}
        />
      )}

      {tool === 'walls' && (
        <div className="toolbar-row">
          {thicknessSelect}
          <label>
            <input
              type="checkbox"
              checked={props.loadBearing}
              onChange={(event) => {
                props.onLoadBearingChange(event.target.checked);
              }}
            />{' '}
            несущая
          </label>
        </div>
      )}

      {tool === 'opening' && (
        <div className="toolbar-row segmented" role="group" aria-label="Вид проёма">
          {OPENING_KINDS.map(({ kind, label }) => (
            <button
              key={kind}
              type="button"
              aria-pressed={props.openingKind === kind}
              onClick={() => {
                props.onOpeningKindChange(kind);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tool === 'calibrate' && measuring && <LengthForm onSubmit={props.onCalibrate} />}

      {props.children}

      {props.opacity !== undefined && (
        <label className="toolbar-row">
          Подложка{' '}
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={props.opacity}
            onChange={(event) => {
              props.onOpacityChange(Number(event.target.value));
            }}
          />
        </label>
      )}

      <p className="toolbar-hint" role="status">
        {props.message ?? hint}
      </p>
    </div>
  );
}

interface PlanFormProps {
  plan: PlanSettings;
  onChange: (plan: PlanSettings) => void;
  thicknessSelect: ReactNode;
}

/** Комната или пристройка, её тип, чистые размеры с рулетки и толщина новых стен. */
function PlanForm({ plan, onChange, thicknessSelect }: PlanFormProps) {
  const { mode, roomKind, size } = plan;
  return (
    <>
      <div className="toolbar-row">
        <div className="segmented" role="group" aria-label="Что ставим">
          {(
            [
              ['room', 'Комната'],
              ['extend', 'Пристройка'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => {
                onChange({ ...plan, mode: value });
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === 'room' && (
          <select
            aria-label="Тип комнаты"
            value={roomKind}
            onChange={(event) => {
              onChange({ ...plan, roomKind: RoomKindSchema.parse(event.target.value) });
            }}
          >
            {RoomKindSchema.options.map((kind) => (
              <option key={kind} value={kind}>
                {ROOM_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="toolbar-row">
        <RectSizeFields
          size={size}
          onChange={(changes) => {
            onChange({ ...plan, size: { ...size, ...changes } });
          }}
        />
        <button
          type="button"
          onClick={() => {
            onChange({ ...plan, size: { width: size.depth, depth: size.width } });
          }}
        >
          Повернуть
        </button>
      </div>
      <div className="toolbar-row">{thicknessSelect}</div>
    </>
  );
}

/** Поле длины отрезка калибровки. Принимает только целые миллиметры больше нуля. */
function LengthForm({ onSubmit }: { onSubmit: (length: number) => void }) {
  const [value, setValue] = useState('');
  const length = Number(value);
  const valid = Number.isInteger(length) && length > 0;

  return (
    <form
      className="toolbar-row"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) {
          onSubmit(length);
        }
      }}
    >
      <label>
        Длина{' '}
        <input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          required
          autoFocus
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
        />{' '}
        мм
      </label>
      <button type="submit" disabled={!valid}>
        Готово
      </button>
    </form>
  );
}
