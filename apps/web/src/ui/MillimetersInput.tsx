import { useState } from 'react';
import type { RectSize } from '../editor/rect-place';

interface MillimetersInputProps {
  label: string;
  value: number;
  /** Целые миллиметры больше нуля по Enter или уходу из поля. */
  onCommit: (value: number) => void;
}

/** Поле размера в мм. Набранное уходит одним значением: одна правка на число, а не на цифру. */
export function MillimetersInput({ label, value, onCommit }: MillimetersInputProps) {
  /** Набранное до сохранения. Без него поле показывает значение: правку, отмену, повтор. */
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    const parsed = Number(draft);
    if (draft !== undefined && Number.isInteger(parsed) && parsed > 0 && parsed !== value) {
      onCommit(parsed);
    }
    setDraft(undefined);
  };

  return (
    <label>
      {label}{' '}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={draft ?? value}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
          }
        }}
      />{' '}
      мм
    </label>
  );
}

/** Чистые размеры прямоугольника: ширина по X плана и длина по Y. */
export function RectSizeFields({
  size,
  onChange,
}: {
  size: RectSize;
  onChange: (changes: Partial<RectSize>) => void;
}) {
  return (
    <>
      <MillimetersInput
        label="Ширина ↔"
        value={size.width}
        onCommit={(width) => {
          onChange({ width });
        }}
      />
      <MillimetersInput
        label="Длина ↕"
        value={size.depth}
        onCommit={(depth) => {
          onChange({ depth });
        }}
      />
    </>
  );
}
