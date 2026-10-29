import { fitPhoto, type Layout } from '@pps/model';
import type { ChangeEvent } from 'react';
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
    </>
  );
}
