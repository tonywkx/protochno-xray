import { useState, type ChangeEvent, type ReactNode } from 'react';
import type { OpeningKind } from '../editor/opening-draft';
import type { TraceTool } from '../scene/Tracer';

export type Tool = 'select' | TraceTool['kind'];

/** Толщины стен в новостройках, мм: перегородки, межкомнатные, наружные и межквартирные. */
const THICKNESSES = [80, 100, 120, 160, 200, 250, 300, 400];

const TOOLS: readonly { tool: Tool; label: string }[] = [
  { tool: 'select', label: 'Узлы' },
  { tool: 'calibrate', label: 'Масштаб' },
  { tool: 'walls', label: 'Стены' },
  { tool: 'opening', label: 'Проём' },
  { tool: 'rooms', label: 'Комнаты' },
  { tool: 'photos', label: 'Фото' },
];

const OPENING_KINDS: readonly { kind: OpeningKind; label: string }[] = [
  { kind: 'door', label: 'Дверь' },
  { kind: 'window', label: 'Окно' },
  { kind: 'passage', label: 'Проход' },
];

const HINTS: Readonly<Record<Tool, string>> = {
  select: 'Тяните узлы мышью или пальцем.',
  calibrate: 'Отметьте концы подписанного размера.',
  walls: 'Кликайте по углам. Повторный клик или Esc — закончить.',
  opening:
    'Кликните по стене у одного края проёма, потом у другого. У двери первый клик — петли, второй — куда открывается.',
  rooms: 'Кликните внутри замкнутых стен — появится комната. Клик по комнате выбирает её.',
  photos: 'Добавьте фото стен и пола, затем привяжите каждое к стене или полу и отметьте точки.',
};

/** Картинки, которые принимаем: HEIC открывает Safari, в остальных браузерах — понятная ошибка. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif';

interface ToolbarProps {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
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

  return (
    <div className="toolbar">
      {props.header}
      <div className="toolbar-row">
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

      {tool === 'walls' && (
        <div className="toolbar-row">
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
        {props.message ??
          (tool === 'calibrate' && measuring ? 'Какой длины этот размер?' : HINTS[tool])}
      </p>
    </div>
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
