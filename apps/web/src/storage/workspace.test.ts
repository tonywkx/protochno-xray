import 'fake-indexeddb/auto';
import { calibrateUnderlay, getEntity, moveVertex, type CommandContext } from '@pps/model';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { baseLayout, createDemoProject } from '../editor/project';
import { createEditorStore } from '../editor/store';
import { openDatabase } from './db';
import { ProjectFileError } from './project-file';
import { createWorkspace, StorageError } from './workspace';

let context: CommandContext;
let clock: number;
/** Срабатывает при следующем чтении часов: так правка попадает внутрь открытия проекта. */
let onClock: (() => void) | undefined;

beforeEach(() => {
  let count = 0;
  context = { newId: () => `id${String(++count)}` };
  clock = 0;
  onClock = undefined;
});

/** Рабочее место поверх базы: новый вызов с той же базой — как перезагрузка страницы. */
function startWorkspace(database: Promise<IDBDatabase>) {
  const project = createDemoProject(context);
  const editor = createEditorStore(baseLayout(project), context);
  const images = {
    load: (blob: Blob) =>
      blob.type === 'image/heic'
        ? Promise.reject(new Error('HEIC'))
        : Promise.resolve({ blob, width: 1200, height: 800 }),
    show: vi.fn(),
  };
  const workspace = createWorkspace({
    project,
    editor,
    database,
    images,
    context,
    now: () => {
      const hook = onClock;
      onClock = undefined;
      hook?.();
      return ++clock;
    },
    delay: 10_000,
  });
  return { workspace, editor, images };
}

function moveCorner({ editor }: ReturnType<typeof startWorkspace>, x: number) {
  editor.getState().execute(moveVertex('a', { x, y: 0 }));
}

function cornerX({ editor }: ReturnType<typeof startWorkspace>): number {
  return getEntity(editor.getState().layout.vertices, 'a').x;
}

/** Калибрует картинку плана: отрезок в 1000 мм объявляется длиной `length`. */
function calibrate({ editor }: ReturnType<typeof startWorkspace>, length: number) {
  const [underlay] = Object.values(editor.getState().layout.underlays);
  editor
    .getState()
    .execute(calibrateUnderlay(underlay?.id ?? '', { x: 0, y: 0 }, { x: 1000, y: 0 }, length));
}

function planScale({ editor }: ReturnType<typeof startWorkspace>): number | undefined {
  return Object.values(editor.getState().layout.underlays)[0]?.scale;
}

const plan = new Blob(['png'], { type: 'image/png' });

describe('рабочее место', () => {
  let database: Promise<IDBDatabase>;

  beforeEach(() => {
    database = openDatabase(new IDBFactory());
  });

  it('демо без правок не сохраняется, с правкой — открывается после перезагрузки', async () => {
    const first = startWorkspace(database);
    await first.workspace.getState().start();
    expect(first.workspace.getState().status).toEqual({ kind: 'new' });

    moveCorner(first, -500);
    expect(first.workspace.getState().status).toEqual({ kind: 'saving' });
    await first.workspace.getState().flush();
    expect(first.workspace.getState().status.kind).toBe('saved');

    const second = startWorkspace(database);
    await second.workspace.getState().start();
    expect(second.workspace.getState().project.id).toBe(first.workspace.getState().project.id);
    expect(cornerX(second)).toBe(-500);
    // Открытие проекта — не правка: история пуста, записи нет.
    expect(second.editor.getState().past).toEqual([]);
    expect(second.workspace.getState().status.kind).toBe('saved');
  });

  it('новый план хранит картинку, другой проект открывается с записанными правками', async () => {
    const session = startWorkspace(database);
    const { workspace } = session;
    await workspace.getState().newPlan(plan, 'Иванов');
    const planId = workspace.getState().project.id;
    expect(workspace.getState().files.size).toBe(1);
    expect(session.images.show).toHaveBeenLastCalledWith(workspace.getState().files);

    await workspace.getState().newPlan(plan, 'Петров');
    workspace.getState().rename('Петров, кв. 12');
    await workspace.getState().open(planId);

    expect(workspace.getState().project.name).toBe('Иванов');
    expect(
      workspace
        .getState()
        .saved.map(({ name }) => name)
        .toSorted(),
    ).toEqual(['Иванов', 'Петров, кв. 12']);
    const [image] = workspace.getState().files.values();
    expect(await image?.text()).toBe('png');
  });

  it('новый план без картинки — пустой этаж без файлов', async () => {
    const { workspace, editor } = startWorkspace(database);
    await workspace.getState().newPlan(undefined, 'Сидоров');
    expect(workspace.getState().project.name).toBe('Сидоров');
    expect(workspace.getState().files.size).toBe(0);
    const { layout } = editor.getState();
    expect(Object.keys(layout.levels)).toHaveLength(1);
    expect(layout.underlays).toEqual({});
    expect(layout.walls).toEqual({});
  });

  it('фото ложатся в базу одним шагом истории, неоткрывшиеся возвращаются', async () => {
    const session = startWorkspace(database);
    const { workspace, editor } = session;
    await workspace.getState().newPlan(plan, 'Иванов');
    const failed = await workspace
      .getState()
      .addPhotos([
        new File(['wall'], 'IMG_1.jpg', { type: 'image/jpeg' }),
        new File(['heic'], 'IMG_2.HEIC', { type: 'image/heic' }),
        new File(['floor'], 'IMG_3.jpg', { type: 'image/jpeg' }),
      ]);

    expect(failed.map(({ name }) => name)).toEqual(['IMG_2.HEIC']);
    const photos = Object.values(editor.getState().layout.photos);
    expect(photos.map(({ name, width }) => [name, width])).toEqual([
      ['IMG_1.jpg', 1200],
      ['IMG_3.jpg', 1200],
    ]);
    expect(editor.getState().past).toHaveLength(1);
    expect(session.images.show).toHaveBeenLastCalledWith(workspace.getState().files);
    await workspace.getState().flush();

    const reloaded = startWorkspace(database);
    await reloaded.workspace.getState().start();
    const files = reloaded.workspace.getState().files;
    expect(await files.get(photos[1]?.image ?? '')?.text()).toBe('floor');
    expect(files.size).toBe(3);
  });

  it('файл проекта переносит проект на другое устройство', async () => {
    const phone = startWorkspace(database);
    await phone.workspace.getState().newPlan(plan, 'Иванов');
    calibrate(phone, 2000);
    const file = await phone.workspace.getState().exportFile();

    const laptop = startWorkspace(openDatabase(new IDBFactory()));
    await laptop.workspace.getState().start();
    expect(await laptop.workspace.getState().importFile(file, () => false)).toBe(true);
    expect(laptop.workspace.getState().project).toEqual(phone.workspace.getState().project);
    expect(planScale(laptop)).toBe(20);

    // Тот же проект ещё раз: без согласия не заменяем.
    calibrate(laptop, 3000);
    const confirm = vi.fn(() => false);
    expect(await laptop.workspace.getState().importFile(file, confirm)).toBe(false);
    expect(confirm).toHaveBeenCalledWith('Иванов');
    expect(planScale(laptop)).toBe(60);

    await laptop.workspace.getState().importFile(file, () => true);
    expect(planScale(laptop)).toBe(20);
  });

  it('старт не подменяет план, выбранный, пока открывалась база', async () => {
    const first = startWorkspace(database);
    await first.workspace.getState().newPlan(plan, 'Иванов');

    const second = startWorkspace(database);
    const started = second.workspace.getState().start();
    const planned = second.workspace.getState().newPlan(plan, 'Петров');
    await Promise.all([started, planned]);

    expect(second.workspace.getState().project.name).toBe('Петров');
  });

  it('старт не подменяет демо, которое начали править, пока открывалась база', async () => {
    const first = startWorkspace(database);
    await first.workspace.getState().newPlan(plan, 'Иванов');

    const second = startWorkspace(database);
    onClock = () => {
      moveCorner(second, -500);
    };
    await second.workspace.getState().start();

    expect(second.workspace.getState().project.name).toBe('Демо: студия');
    expect(cornerX(second)).toBe(-500);
  });

  it('правка, сделанная пока открывается другой проект, остаётся в прежнем', async () => {
    const session = startWorkspace(database);
    const { workspace } = session;
    await workspace.getState().newPlan(plan, 'Иванов');
    const first = workspace.getState().project.id;
    await workspace.getState().newPlan(plan, 'Петров');

    // Open читает часы, когда отложенное уже записано, а проект ещё не подменён.
    onClock = () => {
      calibrate(session, 2000);
    };
    await workspace.getState().open(first);
    await workspace.getState().flush();
    expect(workspace.getState().project.name).toBe('Иванов');

    await workspace.getState().open(workspace.getState().saved[1]?.id ?? '');
    expect(workspace.getState().project.name).toBe('Петров');
    expect(planScale(session)).toBe(20);
  });

  it('не открывает чужой файл', async () => {
    const { workspace } = startWorkspace(database);
    await expect(workspace.getState().importFile(new Blob(['x']), () => true)).rejects.toThrow(
      ProjectFileError,
    );
  });

  it('после удаления открывает следующий проект, а без проектов — демо', async () => {
    const { workspace } = startWorkspace(database);
    await workspace.getState().newPlan(plan, 'Иванов');
    await workspace.getState().newPlan(plan, 'Петров');
    workspace.getState().rename('Петров, кв. 12');

    await workspace.getState().remove();
    expect(workspace.getState().project.name).toBe('Иванов');
    expect(workspace.getState().saved.map(({ name }) => name)).toEqual(['Иванов']);

    await workspace.getState().remove();
    expect(workspace.getState().project.name).toBe('Демо: студия');
    expect(workspace.getState().saved).toEqual([]);
    expect(workspace.getState().status).toEqual({ kind: 'new' });
  });

  it('без базы работает в памяти, показывает ошибку и отдаёт файл', async () => {
    const session = startWorkspace(Promise.reject(new Error('SecurityError')));
    const { workspace } = session;
    await workspace.getState().start();
    expect(workspace.getState().status).toEqual({
      kind: 'error',
      message: 'браузер не даёт сохранять',
    });

    await workspace.getState().newPlan(plan, 'Иванов');
    calibrate(session, 2000);
    await workspace.getState().flush();

    expect(workspace.getState().status.kind).toBe('error');
    expect(workspace.getState().project.name).toBe('Иванов');
    expect((await workspace.getState().exportFile()).size).toBeGreaterThan(0);

    // Фото без базы не добавляются: проект ссылался бы на файлы, которых нет.
    const failed = await workspace
      .getState()
      .addPhotos([new File(['wall'], 'IMG_1.jpg', { type: 'image/jpeg' })]);
    expect(failed).toEqual([{ name: 'IMG_1.jpg', error: expect.any(StorageError) as unknown }]);
    expect(session.editor.getState().layout.photos).toEqual({});
  });
});
