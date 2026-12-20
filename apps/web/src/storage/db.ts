import { migrateProject, projectFileIds, type Project } from '@pps/model';
import type { ProjectBundle } from './project-file';

// Проекты и их файлы в IndexedDB браузера (ADR 0004).

const PROJECTS = 'projects';
const FILES = 'files';
/** Настройки устройства по ключу, например контакты подрядчика для паспорта (ADR 0007). */
const SETTINGS = 'settings';

interface ProjectRecord {
  id: string;
  project: Project;
  /** Время последней записи, мс. */
  updatedAt: number;
  /** Время последнего открытия, мс: при старте открывается самый свежий. */
  openedAt: number;
}

interface FileRecord {
  projectId: string;
  id: string;
  blob: Blob;
}

/** Сохранённый проект в списке. */
export interface SavedProject {
  id: string;
  name: string;
  updatedAt: number;
  openedAt: number;
  express?: boolean;
  issuedAt?: number;
}

export function projectSummary(project: Project) {
  return project.survey ? { express: true, issuedAt: project.survey.issuedAt } : {};
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error('Запрос к базе не выполнен'));
    };
  });
}

/**
 * Выполняет `body` в одной транзакции и ждёт фиксации: ошибка записи, например нехватка
 * места, приходит при фиксации, а не в запросе. Внутри `body` ждать можно только запросы
 * этой транзакции — любое другое ожидание её завершит.
 */
async function run<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  body: (projects: IDBObjectStore, files: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const tx = db.transaction([PROJECTS, FILES], mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error('Запись в базу прервана'));
    };
  });
  const result = body(tx.objectStore(PROJECTS), tx.objectStore(FILES)).catch((error: unknown) => {
    try {
      tx.abort();
    } catch {
      // Транзакция уже завершена.
    }
    throw error;
  });
  const [value] = await Promise.all([result, done]);
  return value;
}

/** Все файлы проекта: ключи `[projectId, id]` идут подряд. */
function projectFiles(projectId: string): IDBKeyRange {
  return IDBKeyRange.bound([projectId], [projectId, []]);
}

export async function openDatabase(
  factory: IDBFactory = indexedDB,
  name = 'pps',
): Promise<IDBDatabase> {
  const open = factory.open(name, 2);
  open.onupgradeneeded = ({ oldVersion }) => {
    if (oldVersion < 1) {
      open.result.createObjectStore(PROJECTS, { keyPath: 'id' });
      open.result.createObjectStore(FILES, { keyPath: ['projectId', 'id'] });
    }
    if (oldVersion < 2) {
      open.result.createObjectStore(SETTINGS);
    }
  };
  const db = await request(open);
  // Другая вкладка обновляет схему: уступаем ей.
  db.onversionchange = () => {
    db.close();
  };
  return db;
}

/** Сохранённые проекты, последний открытый первым. */
export async function listProjects(db: IDBDatabase): Promise<SavedProject[]> {
  const records = await run(db, 'readonly', (projects) =>
    request(projects.getAll() as IDBRequest<ProjectRecord[]>),
  );
  return records
    .map(({ id, project, updatedAt, openedAt }) => ({
      id,
      name: project.name,
      ...projectSummary(project),
      updatedAt,
      openedAt,
    }))
    .toSorted((a, b) => b.openedAt - a.openedAt);
}

export async function hasProject(db: IDBDatabase, id: string): Promise<boolean> {
  const count = await run(db, 'readonly', (projects) => request(projects.count(id)));
  return count > 0;
}

/** Записывает проект, файлы не трогает. */
export async function saveProject(db: IDBDatabase, project: Project, now: number): Promise<void> {
  await run(db, 'readwrite', async (projects) => {
    const stored = (await request(projects.get(project.id))) as ProjectRecord | undefined;
    const record: ProjectRecord = {
      id: project.id,
      project,
      updatedAt: now,
      openedAt: stored?.openedAt ?? now,
    };
    await request(projects.put(record));
  });
}

/** Дописывает файлы открытого проекта, например новые фото. Прежние файлы не трогает. */
export async function saveFiles(
  db: IDBDatabase,
  projectId: string,
  files: ReadonlyMap<string, Blob>,
): Promise<void> {
  await run(db, 'readwrite', async (_projects, store) => {
    for (const [id, blob] of files) {
      const record: FileRecord = { projectId, id, blob };
      await request(store.put(record));
    }
  });
}

/** Записывает проект вместе с файлами вместо прежних: новый план, импорт из файла. */
export async function replaceProject(
  db: IDBDatabase,
  { project, files }: ProjectBundle,
  now: number,
): Promise<void> {
  await run(db, 'readwrite', async (projects, store) => {
    await request(store.delete(projectFiles(project.id)));
    for (const [id, blob] of files) {
      const record: FileRecord = { projectId: project.id, id, blob };
      await request(store.put(record));
    }
    const record: ProjectRecord = { id: project.id, project, updatedAt: now, openedAt: now };
    await request(projects.put(record));
  });
}

/**
 * Открывает проект: отмечает время открытия и удаляет файлы, на которые он больше не
 * ссылается. История правок не сохраняется, поэтому отмена их уже не вернёт.
 */
export async function openProject(
  db: IDBDatabase,
  id: string,
  now: number,
): Promise<(ProjectBundle & { updatedAt: number }) | undefined> {
  return run(db, 'readwrite', async (projects, store) => {
    const stored = (await request(projects.get(id))) as ProjectRecord | undefined;
    if (!stored) {
      return undefined;
    }
    // Проект могла записать прошлая версия приложения: приводим его к текущему формату.
    const project = migrateProject(stored.project) as Project;
    await request(projects.put({ ...stored, project, openedAt: now }));
    const used = projectFileIds(project);
    const records = (await request(store.getAll(projectFiles(id)))) as FileRecord[];
    const files = new Map<string, Blob>();
    for (const record of records) {
      if (used.has(record.id)) {
        files.set(record.id, record.blob);
      } else {
        await request(store.delete([id, record.id]));
      }
    }
    return { project, files, updatedAt: stored.updatedAt };
  });
}

export async function deleteProject(db: IDBDatabase, id: string): Promise<void> {
  await run(db, 'readwrite', async (projects, files) => {
    await request(files.delete(projectFiles(id)));
    await request(projects.delete(id));
  });
}

/** Настройка устройства; undefined — её ещё не сохраняли. */
export function readSetting(db: IDBDatabase, key: string): Promise<unknown> {
  return request(db.transaction(SETTINGS, 'readonly').objectStore(SETTINGS).get(key));
}

export function writeSetting(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(SETTINGS, 'readwrite');
  tx.objectStore(SETTINGS).put(value, key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error('Настройка не сохранена'));
    };
  });
}
