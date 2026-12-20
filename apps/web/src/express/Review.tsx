import { useEffect, useState } from 'react';
import { type Survey } from '@pps/model';
import { useStore } from 'zustand';
import { database, workspace } from '../session';
import { readSetting, writeSetting } from '../storage/db';
import { parseContractor, type Contractor } from '../passport/contractor';
import { baseLayout } from '../editor/project';
import { inspect } from './survey';
import { Icon } from './Icon';

export function Review({
  survey,
  openTask,
  run,
}: {
  survey: Survey;
  openTask: (id: string) => void;
  run: (message: string, action: (progress: (text: string) => void) => Promise<void>) => void;
}) {
  const project = useStore(workspace, (s) => s.project);
  const files = useStore(workspace, (s) => s.files);
  const photos = Object.values(baseLayout(project).photos);
  const { included, assigned, pending, unassigned, canExport, missing } = inspect(
    survey,
    photos,
    files,
  );
  const [contractor, setContractor] = useState<Contractor>({
    name: 'ПроТочно',
    phone: '',
    site: '',
  });
  const [logo, setLogo] = useState<Blob>();
  const [result, setResult] = useState<File>();
  const [url, setUrl] = useState('');
  const [warning, setWarning] = useState('');
  useEffect(() => {
    let active = true;
    void database
      .then((db) =>
        Promise.all([readSetting(db, 'contractor'), readSetting(db, 'contractor-logo')]),
      )
      .then(([data, brand]) => {
        if (active && brand instanceof Blob) setLogo(brand);
        if (active && data) setContractor(parseContractor(data));
      })
      .catch(() => {
        if (active) setWarning('Контакты недоступны на устройстве');
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  function build() {
    if (
      (pending.length || unassigned.length) &&
      !confirm(
        'В паспорте есть незаполненные разделы или фото без раздела. Выпустить с указанными пропусками?',
      )
    )
      return;
    run('Готовим паспорт…', async (progress) => {
      try {
        await writeSetting(await database, 'contractor', contractor);
        await writeSetting(await database, 'contractor-logo', logo ?? null);
      } catch {
        setWarning('Контакты не сохранились для следующих объектов');
      }
      const { expressPdf } = await import('./pdf');
      const file = await expressPdf(
        project.site.address ?? project.name,
        survey,
        photos,
        files,
        contractor,
        progress,
        logo,
      );
      if (project !== workspace.getState().project) return;
      setUrl(URL.createObjectURL(file));
      setResult(file);
      workspace.getState().updateSurvey({ ...survey, issuedAt: Date.now() });
      await workspace.getState().flush();
    });
  }
  return (
    <>
      <h1>Проверка и PDF</h1>
      <p>{project.site.address ?? project.name}</p>
      <strong>
        Разделов: {included.length} · Фото: {assigned.length} · Отметок:{' '}
        {assigned.reduce((sum, p) => sum + (p.marks?.length ?? 0), 0)}
      </strong>
      {pending.map(({ task, issues }) => (
        <button
          key={task.id}
          className="row"
          onClick={() => {
            openTask(task.id);
          }}
        >
          <span>
            {task.title}
            <small>{issues.join(' · ')}</small>
          </span>
          <Icon name="right" />
        </button>
      ))}
      {!!unassigned.length && (
        <p className="notice">
          В PDF не попадут фото без раздела ({unassigned.length}). Назначьте раздел в чек-листе.
        </p>
      )}
      {!!missing.length && (
        <p role="alert">
          Файлы недоступны ({missing.length}). Восстановите проект из копии или замените снимки.
        </p>
      )}
      {!assigned.length && <p className="notice">Добавьте хотя бы одно фото в раздел объекта.</p>}
      <h2>Подрядчик</h2>
      {(['name', 'phone', 'site'] as const).map((key) => (
        <label key={key}>
          {{ name: 'Название', phone: 'Телефон', site: 'Сайт или мессенджер' }[key]}
          <input
            maxLength={90}
            type={key === 'phone' ? 'tel' : 'text'}
            value={contractor[key]}
            onChange={(e) => {
              setResult(undefined);
              setContractor({ ...contractor, [key]: e.target.value });
            }}
          />
        </label>
      ))}
      <div className="line">
        <label className="action">
          <Icon name="image" />
          {logo ? 'Заменить логотип' : 'Добавить логотип'}
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                run('Читаем логотип…', async () => {
                  const bitmap = await createImageBitmap(file);
                  try {
                    const canvas = document.createElement('canvas');
                    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
                    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
                    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
                    const ctx = canvas.getContext('2d');
                    if (!ctx) throw new Error('Не удалось подготовить логотип');
                    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
                    setLogo(
                      await new Promise<Blob>((resolve, reject) => {
                        canvas.toBlob((blob) => {
                          if (blob) resolve(blob);
                          else reject(new Error('Ошибка при обработке логотипа'));
                        });
                      }),
                    );
                    setResult(undefined);
                  } finally {
                    bitmap.close();
                  }
                });
            }}
          />
        </label>
        {logo && (
          <button
            onClick={() => {
              setLogo(undefined);
              setResult(undefined);
            }}
          >
            Убрать
          </button>
        )}
      </div>
      <p>{warning || 'Контакты сохраняются на этом устройстве при сборке PDF.'}</p>
      {result && url ? (
        <section>
          <h2>Паспорт готов</h2>
          <a className="action primary" href={url} target="_blank" rel="noreferrer">
            Предпросмотр PDF
          </a>
          <div className="line">
            <a className="action" download={result.name} href={url}>
              <Icon name="download" />
              Скачать
            </a>
            {'canShare' in navigator && navigator.canShare({ files: [result] }) && (
              <button
                onClick={() => {
                  void navigator.share({ files: [result] }).catch((e: unknown) => {
                    if (!(e instanceof DOMException && e.name === 'AbortError'))
                      setWarning('Скачайте файл и отправьте вручную');
                  });
                }}
              >
                Отправить
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="dock">
          <button className="primary" disabled={!canExport} onClick={build}>
            <Icon name="file" />
            Собрать PDF
          </button>
        </div>
      )}
    </>
  );
}
