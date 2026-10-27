import type { ChangeEvent } from 'react';
import type { SavedProject } from '../storage/db';
import type { SaveStatus } from '../storage/workspace';

interface ProjectPanelProps {
  id: string;
  name: string;
  status: SaveStatus;
  /** Проекты в браузере. Открытый может в нём отсутствовать: демо без правок. */
  saved: readonly SavedProject[];
  onRename: (name: string) => void;
  onOpen: (id: string) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onRemove: () => void;
}

function statusText(status: SaveStatus): string {
  switch (status.kind) {
    case 'new':
      return 'не сохранён';
    case 'saving':
      return 'сохраняю…';
    case 'saved':
      return `сохранён ${new Date(status.at).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    case 'error':
      return `не сохранён: ${status.message}`;
  }
}

/** Имя проекта, статус сохранения, переключение проектов и файл проекта. */
export function ProjectPanel(props: ProjectPanelProps) {
  const { id, name, status, saved } = props;
  const options = saved.some((project) => project.id === id) ? saved : [{ id, name }, ...saved];

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Сброс значения: тот же файл можно выбрать снова.
    event.target.value = '';
    if (file) {
      props.onImport(file);
    }
  };

  return (
    <details className="project-panel">
      <summary>
        {name || 'Без названия'} · <span data-status={status.kind}>{statusText(status)}</span>
      </summary>
      <div className="toolbar-row">
        <input
          type="text"
          aria-label="Название проекта"
          value={name}
          onChange={(event) => {
            props.onRename(event.target.value);
          }}
        />
        {options.length > 1 && (
          <select
            aria-label="Открыть проект"
            value={id}
            onChange={(event) => {
              props.onOpen(event.target.value);
            }}
          >
            {options.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name || 'Без названия'}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="toolbar-row">
        <button type="button" onClick={props.onExport}>
          Скачать файл
        </button>
        <label className="button">
          Открыть файл…
          {/* Без accept: на iOS незнакомое расширение делает файл недоступным для выбора. */}
          <input type="file" hidden onChange={handleFile} />
        </label>
        <button type="button" onClick={props.onRemove}>
          Удалить
        </button>
      </div>
      <p className="toolbar-hint">
        Проект хранится в этом браузере, и браузер может его стереть. Скачайте файл, чтобы не
        потерять проект или перенести на другое устройство.
      </p>
    </details>
  );
}
