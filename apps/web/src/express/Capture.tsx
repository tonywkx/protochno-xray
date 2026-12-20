import { useState } from 'react';
import { removePhoto, updatePhoto, type CaptureTask, type Photo } from '@pps/model';
import { Thumbnail } from './Thumbnail';
import { editor, workspace } from '../session';
import { Equipment } from './Equipment';
import { Icon } from './Icon';
import { taskNames } from './survey';
import { SYSTEMS } from '../xray/systems';

interface Props {
  task: CaptureTask;
  rooms: string[];
  shots: Photo[];
  tasks: CaptureTask[];
  edit: (change: Partial<CaptureTask>) => void;
  annotate: (id: string) => void;
  done: () => void;
  next?: CaptureTask;
  jump: (id: string) => void;
  run: (message: string, action: () => Promise<void>) => void;
}
export function Capture({
  task,
  rooms,
  shots,
  tasks,
  edit,
  annotate,
  done,
  run,
  next,
  jump,
}: Props) {
  const subjects =
    task.kind === 'room'
      ? ['Стена', 'Пол', 'Общий вид', 'Узел']
      : ['Общий вид', 'Подключение', 'Маркировка', 'Подводка'];
  const [subject, setSubject] = useState(subjects[0] ?? '');
  const [custom, setCustom] = useState('');
  function add(files: File[], replace?: Photo) {
    if (!files.length) return;
    if (replace && !confirm('Заменить снимок? Отметки и привязка старого кадра будут сброшены.'))
      return;
    run('Сохраняем фото…', async () => {
      const failed = await workspace
        .getState()
        .addPhotos(files, { taskId: task.id, subject: custom.trim() || subject }, replace?.id);
      if (failed.length !== files.length && task.skipped) edit({ skipped: false });
      if (failed.length) {
        const error = failed[0]?.error;
        throw new Error(
          'Не добавлено снимков: ' +
            String(failed.length) +
            '. ' +
            (error instanceof Error ? error.message : 'Проверьте формат.'),
        );
      }
    });
  }
  return (
    <>
      <h1>{task.title}</h1>
      <div className="choices">
        {subjects.map((name) => (
          <button
            key={name}
            aria-pressed={name === subject && !custom}
            onClick={() => {
              setSubject(name);
              setCustom('');
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <input
        aria-label="Подпись к новым фото"
        placeholder={subject + ' · уточните при необходимости'}
        maxLength={80}
        value={custom}
        onChange={(e) => {
          setCustom(e.target.value);
        }}
      />
      <div className="line">
        <label className="primary action">
          <Icon name="camera" />
          Снять
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </label>
        <label className="action">
          <Icon name="image" />
          Галерея
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {shots.length === 0 ? (
        <p>Снимите участок целиком, затем крупно соединения и ориентиры для замеров.</p>
      ) : (
        <p>Нажмите на фото, чтобы нанести размеры.</p>
      )}
      <div className="gallery">
        {shots.map((photo) => (
          <figure key={photo.id}>
            <button
              onClick={() => {
                annotate(photo.id);
              }}
            >
              <Thumbnail photo={photo} />
              <span>
                {photo.capture?.subject}{' '}
                {photo.marks?.length ? ' · ' + String(photo.marks.length) + ' отм.' : ''}
              </span>
            </button>
            <details>
              <summary>Изменить</summary>
              <input
                aria-label="Подпись"
                maxLength={80}
                value={photo.capture?.subject ?? ''}
                onChange={(e) => {
                  editor.getState().execute(
                    updatePhoto(photo.id, {
                      capture: { taskId: task.id, subject: e.target.value },
                    }),
                    { mergeKey: 'caption-' + photo.id },
                  );
                }}
              />
              <select
                aria-label="Раздел снимка"
                value={task.id}
                onChange={(e) => {
                  editor.getState().execute(
                    updatePhoto(photo.id, {
                      capture: { taskId: e.target.value, subject: photo.capture?.subject ?? '' },
                    }),
                  );
                }}
              >
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <label className="action">
                Переснять
                <input
                  type="file"
                  capture="environment"
                  accept="image/*"
                  onChange={(e) => {
                    add(Array.from(e.target.files ?? []), photo);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                className="danger"
                onClick={() => {
                  if (confirm('Убрать снимок вместе с отметками из проекта?'))
                    editor.getState().execute(removePhoto(photo.id));
                }}
              >
                Удалить
              </button>
            </details>
          </figure>
        ))}
      </div>
      <Equipment task={task} rooms={rooms} edit={edit} />
      <label>
        Примечание
        <textarea
          maxLength={500}
          placeholder="Что важно знать владельцу"
          value={task.note ?? ''}
          onChange={(e) => {
            edit({ note: e.target.value });
          }}
        />
      </label>
      {!shots.length && (
        <button
          className="quiet"
          onClick={() => {
            edit({ skipped: !task.skipped });
            done();
          }}
        >
          {task.skipped ? 'Вернуть в чек-лист' : 'Не предусмотрено на объекте'}
        </button>
      )}
      <div className="dock line">
        <button className={next && shots.length > 0 ? '' : 'primary'} onClick={done}>
          К чек-листу
        </button>
        {next && shots.length > 0 && (
          <button
            className="primary"
            onClick={() => {
              jump(next.id);
            }}
            title={next.title}
          >
            Далее <Icon name="right" />
          </button>
        )}
      </div>
    </>
  );
}

export function AddTask({ add }: { add: (task: CaptureTask['kind'], title: string) => void }) {
  const [kind, setKind] = useState<CaptureTask['kind']>('room');
  const [title, setTitle] = useState('');
  return (
    <details>
      <summary>+ Добавить помещение или оборудование</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) add(kind, title.trim());
        }}
      >
        <select
          aria-label="Тип раздела"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as CaptureTask['kind']);
            setTitle('');
          }}
        >
          {Object.entries(taskNames).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
        <input
          list="names"
          maxLength={80}
          required
          aria-label="Название раздела"
          placeholder="Название раздела"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
        {kind === 'manifold' && (
          <datalist id="names">
            {SYSTEMS.filter((s) => s.system !== 'sewer').map((s) => (
              <option key={s.system} value={'Коллектор · ' + s.label} />
            ))}
          </datalist>
        )}
        <button type="submit">Добавить</button>
      </form>
    </details>
  );
}
