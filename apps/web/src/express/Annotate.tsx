import { useEffect, useRef, useState } from 'react';
import { updatePhoto, type Photo, type PhotoMark } from '@pps/model';
import { editor } from '../session';
import { SYSTEMS } from '../xray/systems';
import { renderShot } from './marks';
import { Icon } from './Icon';
type Position = PhotoMark['from'];
const modes = { size: 'Размер', arrow: 'Стрелка', text: 'Текст' } as const;
export function Annotate({ photo, file, done }: { photo: Photo; file: Blob; done: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [kind, setKind] = useState<PhotoMark['kind']>('size');
  const [system, setSystem] = useState<PhotoMark['system']>(
    photo.marks?.at(-1)?.system ?? 'cold-water',
  );
  const [first, setFirst] = useState<Position>();
  const [value, setValue] = useState('');
  const [zoom, setZoom] = useState(false);
  const [error, setError] = useState(false);
  const [future, setFuture] = useState<PhotoMark[]>([]);
  const [end, setEnd] = useState<Position>();
  const marks = photo.marks ?? [];
  useEffect(() => {
    let active = true;
    const tmp = document.createElement('canvas');
    void renderShot(tmp, file, photo.marks ?? [])
      .then(() => {
        const canvas = ref.current;
        if (active && canvas) {
          canvas.width = tmp.width;
          canvas.height = tmp.height;
          canvas.getContext('2d')?.drawImage(tmp, 0, 0);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [file, photo.marks]);
  function reset() {
    setFirst(undefined);
    setEnd(undefined);
    setValue('');
  }
  function save(next: PhotoMark[]) {
    editor.getState().execute(updatePhoto(photo.id, { marks: next }));
    reset();
  }
  function place(at: Position) {
    if (end) return;
    if (kind === 'text') {
      setFirst(at);
      setEnd(at);
    } else if (!first) setFirst(at);
    else if (kind === 'arrow') {
      save([...marks, { kind, from: first, to: at, label: '', system }]);
      setFuture([]);
    } else setEnd(at);
  }
  return (
    <>
      <div className="line">
        <h1>Отметки</h1>
        <button
          onClick={() => {
            setZoom(!zoom);
          }}
        >
          {zoom ? '1×' : '2×'}
        </button>
      </div>
      <div className="choices">
        {(Object.keys(modes) as PhotoMark['kind'][]).map((m) => (
          <button
            key={m}
            aria-pressed={kind === m}
            onClick={() => {
              setKind(m);
              reset();
            }}
          >
            {modes[m]}
          </button>
        ))}
      </div>
      <div className="choices swatches">
        {SYSTEMS.map((s) => (
          <button
            key={s.system}
            aria-label={s.label}
            title={s.label}
            aria-pressed={s.system === system}
            onClick={() => {
              setSystem(s.system);
            }}
          >
            <i style={{ background: s.color }} />
            {s.system === system && s.label}
          </button>
        ))}
      </div>
      <p>
        {error
          ? 'Не удалось открыть снимок'
          : end
            ? 'Проверьте положение отметки'
            : kind === 'text'
              ? 'Нажмите на место для подписи'
              : first
                ? 'Укажите конец линии'
                : 'Коснитесь начала линии, затем конца'}
      </p>
      <div className="zoom">
        <div
          className="picture"
          style={{ width: zoom ? '200%' : '100%', aspectRatio: String(photo.width / photo.height) }}
        >
          <canvas
            ref={ref}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              place({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
            }}
          />
          {first && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <line
                x1={first.x * 100}
                y1={first.y * 100}
                x2={(end ?? first).x * 100}
                y2={(end ?? first).y * 100}
                stroke="white"
                strokeWidth="1.5"
              />
              <circle
                cx={first.x * 100}
                cy={first.y * 100}
                r="1.6"
                fill="#ec5725"
                stroke="white"
                strokeWidth=".5"
              />
            </svg>
          )}
        </div>
      </div>
      {end && first && (
        <form
          className="line"
          onSubmit={(e) => {
            e.preventDefault();
            if (!value.trim()) return;
            save([
              ...marks,
              {
                kind,
                system,
                from: first,
                to: end,
                label: kind === 'size' ? value + ' мм' : value.trim(),
              },
            ]);
            setFuture([]);
          }}
        >
          <input
            autoFocus
            required
            aria-label={kind === 'size' ? 'Размер, мм' : 'Подпись'}
            placeholder={kind === 'size' ? 'Замер, мм' : 'Подпись'}
            inputMode={kind === 'size' ? 'numeric' : 'text'}
            pattern={kind === 'size' ? '[1-9][0-9]*' : undefined}
            maxLength={kind === 'size' ? 6 : 48}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
            }}
          />
          <button className="primary">Нанести</button>
        </form>
      )}
      <div className="line">
        <button
          disabled={!first && !marks.length}
          onClick={() => {
            if (first) {
              reset();
              return;
            }
            const last = marks.at(-1);
            if (last) {
              setFuture([...future, last]);
              save(marks.slice(0, -1));
            }
          }}
        >
          Отменить
        </button>
        <button
          disabled={!!first || !future.length}
          onClick={() => {
            const last = future.at(-1);
            if (last) {
              save([...marks, last]);
              setFuture(future.slice(0, -1));
            }
          }}
        >
          Повторить
        </button>
      </div>
      <div className="dock">
        <button disabled={!!first} className="primary" onClick={done}>
          <Icon name="check" />
          Готово
        </button>
      </div>
    </>
  );
}
