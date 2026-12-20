import {
  addPhotos,
  retakePhoto,
  SurveySchema,
  type Survey,
  type CommandContext,
  type PhotoDraft,
  type Project,
} from '@pps/model';
import type { StoreApi } from 'zustand';
import { createStore } from 'zustand/vanilla';
import {
  baseLayout,
  createDemoProject,
  createPlanProject,
  withBaseLayout,
} from '../editor/project';
import type { EditorStore } from '../editor/store';
import { createAutosave } from './autosave';
import {
  deleteProject,
  hasProject,
  listProjects,
  openProject,
  projectSummary,
  replaceProject,
  saveFiles,
  saveProject,
  type SavedProject,
} from './db';
import { readProjectFile, writeProjectFile, type ProjectBundle } from './project-file';

// Открытый проект, его сохранение в браузере и перенос файлом (ADR 0004).

export type SaveStatus =
  /** Проект ещё не записан: демо без правок. */
  | { kind: 'new' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: number }
  | { kind: 'error'; message: string };

/** Картинка, готовая лечь в проект: файл в формате, который открывают браузеры, и размер в пикселях. */
export interface LoadedImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Файлы не записались в базу браузера; сообщение — для человека. */
export class StorageError extends Error {
  override name = 'StorageError';
}

/** Фото, которое не удалось добавить. */
export interface PhotoFailure {
  name: string;
  error: unknown;
}

/** Картинки для сцены. В браузере — `editor/images.ts`. */
export interface ImageRegistry {
  /** Открывает картинку: HEIC переводит в JPEG, если браузер его читает. Битый файл — ошибка. */
  load: (file: Blob) => Promise<LoadedImage>;
  /** Делает доступными файлы открытого проекта, прежние освобождает. */
  show: (files: ReadonlyMap<string, Blob>) => void;
}

export interface WorkspaceOptions {
  /** Проект до первого открытия из базы. Раскладка его базового варианта — в редакторе. */
  project: Project;
  editor: StoreApi<EditorStore>;
  /** База; если браузер её не даёт, проект живёт в памяти и уходит только файлом. */
  database: Promise<IDBDatabase>;
  images: ImageRegistry;
  context: CommandContext;
  now?: () => number;
  /** Пауза автосохранения после правки, мс. */
  delay?: number;
  /** Просит браузер не стирать базу. */
  persist?: () => void;
}

export interface WorkspaceStore {
  /** Открытый проект. Раскладка базового варианта всегда та, что в редакторе. */
  project: Project;
  /** Файлы открытого проекта по id. */
  files: ReadonlyMap<string, Blob>;
  /** Проекты в браузере, последний открытый первым. */
  saved: readonly SavedProject[];
  status: SaveStatus;
  /** Номер открытия: другой проект пересоздаёт сцену, и камера берёт новый кадр. */
  opened: number;
  /** Открывает последний проект из базы. */
  start: () => Promise<void>;
  rename: (name: string) => void;
  newSurvey: (address: string, survey: Survey) => Promise<void>;
  updateSurvey: (survey: Survey) => void;
  /** Новый проект по картинке планировки или без неё — пустой план. Битая картинка — ошибка. */
  newPlan: (file: Blob | undefined, name: string) => Promise<void>;
  /**
   * Добавляет фото в открытый проект одним шагом истории, файлы сразу пишет в базу.
   * Возвращает фото, которые не открылись: остальные добавлены. Если база файлы не приняла,
   * не добавляется ни одно — ошибка у каждого `StorageError`.
   */
  addPhotos: (
    files: readonly File[],
    capture?: PhotoDraft['capture'],
    replaceId?: string,
  ) => Promise<PhotoFailure[]>;
  open: (id: string) => Promise<void>;
  /**
   * Открывает файл проекта. Проект с тем же id заменяется, только если `confirmReplace`
   * согласен; иначе false. Ошибка формата — ProjectFileError.
   */
  importFile: (file: Blob, confirmReplace: (name: string) => boolean) => Promise<boolean>;
  exportFile: () => Promise<Blob>;
  /** Удаляет открытый проект и открывает следующий. */
  remove: () => Promise<void>;
  /** Записывает отложенное сразу: вкладку прячут или закрывают. */
  flush: () => Promise<void>;
}

function reopen(project: Project): Project {
  return project.survey?.issuedAt
    ? { ...project, survey: { ...project.survey, issuedAt: undefined } }
    : project;
}

const SAVING: SaveStatus = { kind: 'saving' };

function saveError(error: unknown): string {
  if (error instanceof Error && error.name === 'QuotaExceededError') {
    return 'в браузере не хватает места';
  }
  return 'браузер не даёт сохранять';
}

/** Список после записи проекта: имя и время записи, место в списке прежнее. */
function upsert(saved: readonly SavedProject[], project: Project, at: number): SavedProject[] {
  const existing = saved.find(({ id }) => id === project.id);
  const entry = {
    id: project.id,
    name: project.name,
    ...projectSummary(project),
    updatedAt: at,
    openedAt: existing?.openedAt ?? at,
  };
  return existing
    ? saved.map((item) => (item.id === project.id ? entry : item))
    : [entry, ...saved];
}

export function createWorkspace({
  project,
  editor,
  database,
  images,
  context,
  now = Date.now,
  delay = 500,
  persist = () => undefined,
}: WorkspaceOptions) {
  return createStore<WorkspaceStore>()((set, get) => {
    const fail = (error: unknown) => {
      set({ status: { kind: 'error', message: saveError(error) } });
    };

    const autosave = createAutosave(
      () => get().project,
      async (current) => {
        const db = await database;
        const at = now();
        await saveProject(db, current, at);
        persist();
        set((state) => ({
          saved: upsert(state.saved, current, at),
          // Пока писали, проект поменялся: следующая запись уже отложена.
          status: state.project === current ? { kind: 'saved', at } : state.status,
        }));
      },
      delay,
      fail,
    );

    editor.subscribe(({ layout }) => {
      const { project: current } = get();
      if (layout !== baseLayout(current)) {
        set({ project: withBaseLayout(reopen(current), layout), status: SAVING });
        autosave.schedule();
      }
    });

    /** Действие с базой. Отказ базы показывается статусом, результат — undefined. */
    const withDatabase = async <T>(action: (db: IDBDatabase) => Promise<T>) => {
      try {
        return await action(await database);
      } catch (error) {
        fail(error);
        return undefined;
      }
    };

    /**
     * Действия, которые открывают другой проект, идут по одному: иначе старт, открытый
     * последним, подменил бы новый план, выбранный, пока открывалась база.
     */
    let lock: Promise<unknown> = Promise.resolve();
    const exclusive = <T>(action: () => Promise<T>): Promise<T> => {
      const result = lock.then(action);
      lock = result.catch(() => undefined);
      return result;
    };

    /**
     * Открывает проект в редакторе. Правки прежнего, сделанные пока шло открытие, уходят
     * в запись прежнего. Сначала проект, потом раскладка: подписка не пишет его заново.
     */
    const show = ({ project: next, files }: ProjectBundle, status: SaveStatus) => {
      void autosave.flush();
      images.show(files);
      set((state) => ({ project: next, files, status, opened: state.opened + 1 }));
      editor.getState().load(baseLayout(next));
    };

    /** Записывает новый проект с файлами и открывает его, даже если база отказала. */
    const replace = async (bundle: ProjectBundle) => {
      await autosave.flush();
      const at = now();
      const saved = await withDatabase(async (db) => {
        await replaceProject(db, bundle, at);
        return listProjects(db);
      });
      if (saved) {
        set({ saved });
        persist();
      }
      show(bundle, saved ? { kind: 'saved', at } : get().status);
    };

    const openSaved = async (db: IDBDatabase, id: string) => {
      const opened = await openProject(db, id, now());
      set({ saved: await listProjects(db) });
      return opened;
    };

    return {
      project,
      files: new Map(),
      saved: [],
      status: { kind: 'new' },
      opened: 0,

      start: () =>
        exclusive(async () => {
          // Пока открывалась база, человек мог начать править демо: его не подменяем.
          const untouched = () => get().project === project;
          const opened = await withDatabase(async (db) => {
            const saved = await listProjects(db);
            const last = saved[0];
            if (!last || !untouched()) {
              set({ saved });
              return undefined;
            }
            return openSaved(db, last.id);
          });
          if (opened && untouched()) {
            show(opened, { kind: 'saved', at: opened.updatedAt });
          }
        }),

      rename: (name) => {
        set((state) => ({
          project: {
            ...reopen(state.project),
            name,
            ...(state.project.survey && { site: { ...state.project.site, address: name } }),
          },
          status: SAVING,
        }));
        autosave.schedule();
      },

      newPlan: (file, name) =>
        exclusive(async () => {
          if (!file) {
            await replace({
              project: createPlanProject(undefined, name, context),
              files: new Map(),
            });
            return;
          }
          const { blob, width, height } = await images.load(file);
          const image = { id: context.newId(), width, height };
          await replace({
            project: createPlanProject(image, name, context),
            files: new Map([[image.id, blob]]),
          });
        }),

      newSurvey: (address, survey) =>
        exclusive(async () => {
          const next = createPlanProject(undefined, address, context);
          await replace({
            project: {
              ...next,
              site: { ...next.site, address },
              survey: SurveySchema.parse(survey),
            },
            files: new Map(),
          });
        }),
      updateSurvey: (survey) => {
        set(({ project }) => ({
          project: { ...project, survey: SurveySchema.parse(survey) },
          status: SAVING,
        }));
        autosave.schedule();
      },
      addPhotos: (files, capture, replaceId) =>
        exclusive(async () => {
          if (replaceId && files.length !== 1) throw new Error('Для пересъёмки нужен один файл');
          const failed: PhotoFailure[] = [];
          const drafts: PhotoDraft[] = [];
          const blobs = new Map<string, Blob>();
          for (const file of files) {
            try {
              const { blob, width, height } = await images.load(file);
              const image = context.newId();
              blobs.set(image, blob);
              drafts.push({ ...(capture && { capture }), image, width, height, name: file.name });
            } catch (error) {
              failed.push({ name: file.name, error });
            }
          }
          if (drafts.length === 0) {
            return failed;
          }
          // Сначала файлы, потом ссылки на них: проект в базе не ссылается на то, чего там нет.
          // Иначе следующее автосохранение записало бы проект, а фото пропали бы после перезагрузки.
          try {
            await saveFiles(await database, get().project.id, blobs);
          } catch (error) {
            fail(error);
            const reason = new StorageError(`Браузер не сохранил фото: ${saveError(error)}.`);
            return [...failed, ...drafts.map(({ name }) => ({ name: name ?? '', error: reason }))];
          }
          const merged = new Map([...get().files, ...blobs]);
          images.show(merged);
          set({ files: merged });
          editor
            .getState()
            .execute(
              replaceId && drafts[0] ? retakePhoto(replaceId, drafts[0]) : addPhotos(drafts),
            );
          if (capture) await autosave.flush();
          return failed;
        }),

      open: (id) =>
        exclusive(async () => {
          await autosave.flush();
          const opened = await withDatabase((db) => openSaved(db, id));
          if (opened) {
            show(opened, { kind: 'saved', at: opened.updatedAt });
          }
        }),

      importFile: (file, confirmReplace) =>
        exclusive(async () => {
          const bundle = await readProjectFile(file);
          const exists = await withDatabase((db) => hasProject(db, bundle.project.id));
          if (exists && !confirmReplace(bundle.project.name)) {
            return false;
          }
          await replace(bundle);
          return true;
        }),

      exportFile: () => {
        const { project: current, files } = get();
        return writeProjectFile({ project: current, files });
      },

      remove: () =>
        exclusive(async () => {
          // Отложенное записываем: удаление может не пройти. Правки, сделанные позже,
          // забываем: их запись вернула бы удалённый проект.
          await autosave.flush();
          autosave.cancel();
          const { project: current } = get();
          const result = await withDatabase(async (db) => {
            await deleteProject(db, current.id);
            const next = (await listProjects(db))[0];
            if (!next) {
              set({ saved: [] });
            }
            return { opened: next && (await openSaved(db, next.id)) };
          });
          // База отказала: проект остался открытым, ошибка — в статусе.
          if (!result) {
            return;
          }
          if (result.opened) {
            show(result.opened, { kind: 'saved', at: result.opened.updatedAt });
          } else {
            show({ project: createDemoProject(context), files: new Map() }, { kind: 'new' });
          }
        }),

      flush: () => autosave.flush(),
    };
  });
}
