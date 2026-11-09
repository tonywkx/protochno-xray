import { fitPhoto, type Layout } from '@pps/model';
import { useState, type ChangeEvent } from 'react';
import { photoResiduals, residualReportText, summarizeResiduals } from '../photos/residuals';
import { fitBadge } from '../photos/status';
import { surfaceTitle } from '../photos/surface';
import { IMAGE_ACCEPT } from './Toolbar';

interface PhotosPanelProps {
  layout: Layout;
  /** Фото, которое ждёт клика на плане для привязки. */
  binding: string | undefined;
  onAdd: (files: File[]) => void;
  onBind: (photoId: string | undefined) => void;
  onEdit: (photoId: string) => void;
  /** Разметка трасс на поверхности фото. */
  onMarkup: (photoId: string) => void;
  onRemove: (photoId: string) => void;
}

/** Фото проекта: добавить пачкой, привязать к стене или полу, отметить точки. */
export function PhotosPanel({
  layout,
  binding,
  onAdd,
  onBind,
  onEdit,
  onMarkup,
  onRemove,
}: PhotosPanelProps) {
  const photos = Object.values(layout.photos);

  const handleFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    // Сброс значения: те же файлы можно выбрать снова.
    event.target.value = '';
    if (files.length > 0) {
      onAdd(files);
    }
  };

  return (
    <>
      <div className="toolbar-row">
        <label className="button">
          Добавить фото…
          <input type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={handleFiles} />
        </label>
      </div>
      {photos.length > 0 && (
        <ul className="photo-list">
          {photos.map((photo) => (
            <li key={photo.id}>
              <span className="photo-title">
                {photo.name ?? 'Фото'}
                <small>
                  {photo.anchor && `${surfaceTitle(layout, photo.anchor)} · `}
                  {fitBadge(photo.anchor && fitPhoto(photo.anchor))}
                </small>
              </span>
              <span className="photo-actions">
                <button
                  type="button"
                  aria-pressed={binding === photo.id}
                  onClick={() => {
                    onBind(binding === photo.id ? undefined : photo.id);
                  }}
                >
                  Привязать
                </button>
                <button
                  type="button"
                  disabled={!photo.anchor}
                  onClick={() => {
                    onEdit(photo.id);
                  }}
                >
                  Точки
                </button>
                <button
                  type="button"
                  disabled={!photo.anchor || fitPhoto(photo.anchor).kind !== 'fitted'}
                  onClick={() => {
                    onMarkup(photo.id);
                  }}
                >
                  Трассы
                </button>
                <button
                  type="button"
                  aria-label={`Удалить ${photo.name ?? 'фото'}`}
                  onClick={() => {
                    onRemove(photo.id);
                  }}
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <ResidualsSummary layout={layout} />
    </>
  );
}

/** Невязки по всем фото для пилота: у края кадра или в центре (ADR 0006). */
function ResidualsSummary({ layout }: { layout: Layout }) {
  /** Последний скопированный текст: «Скопировано» гаснет, когда невязки меняются. */
  const [copied, setCopied] = useState<{ text: string; ok: boolean }>();
  const reports = Object.values(layout.photos).flatMap((photo) => {
    const report = photoResiduals(layout, photo);
    return report ? [report] : [];
  });
  if (reports.length === 0) {
    return null;
  }
  const summary = summarizeResiduals(reports);
  const text = residualReportText(reports, summary);
  const copy = () => {
    // Вне HTTPS, например по адресу в локальной сети с телефона, буфера обмена нет.
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => {
          setCopied({ text, ok: true });
        },
        () => {
          setCopied({ text, ok: false });
        },
      );
  };
  return (
    <details className="residuals-summary">
      <summary>
        Невязки: {String(summary.edgeBad + summary.centerBad)} точек за допуском из{' '}
        {String(summary.points)}
      </summary>
      <p className="toolbar-hint">{summary.verdict}</p>
      <div className="toolbar-row">
        <button type="button" onClick={copy}>
          Скопировать для протокола
        </button>
        {copied?.text === text && (
          <span className="toolbar-hint" role="status">
            {copied.ok ? 'Скопировано' : 'Не удалось скопировать'}
          </span>
        )}
      </div>
    </details>
  );
}
