import 'fake-indexeddb/auto';
import { getEntity, type Project } from '@pps/model';
import { createStudioProject, createStudioProjectV1 } from '@pps/model/fixtures';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteProject,
  hasProject,
  listProjects,
  openDatabase,
  openProject,
  readSetting,
  replaceProject,
  saveFiles,
  saveProject,
  writeSetting,
} from './db';

/** Проект `id` с картинкой `image` под этажом студии. */
function projectWith(id: string, image: string): Project {
  const project = createStudioProject();
  const base = getEntity(project.variants, project.baseVariantId);
  const levelId = Object.keys(base.layout.levels)[0] ?? '';
  const underlay = {
    id: 'underlay',
    levelId,
    image,
    width: 100,
    height: 100,
    origin: { x: 0, y: 1000 },
    scale: 10,
  };
  return {
    ...project,
    id,
    name: `Проект ${id}`,
    variants: { [base.id]: { ...base, layout: { ...base.layout, underlays: { underlay } } } },
  };
}

const blob = (text: string) => new Blob([text], { type: 'image/png' });

let db: IDBDatabase;

beforeEach(async () => {
  db = await openDatabase(new IDBFactory());
});

describe('база проектов', () => {
  it('открывает проект с файлами, которые записал replaceProject', async () => {
    const project = projectWith('a', 'plan');
    await replaceProject(db, { project, files: new Map([['plan', blob('png')]]) }, 1);

    const opened = await openProject(db, 'a', 2);
    expect(opened?.project).toEqual(project);
    expect(await opened?.files.get('plan')?.text()).toBe('png');
    expect(opened?.files.get('plan')?.type).toBe('image/png');
    expect(await openProject(db, 'missing', 2)).toBeUndefined();
  });

  it('приводит проект прошлой версии к текущей', async () => {
    const old = createStudioProjectV1() as Project;
    await replaceProject(db, { project: old, files: new Map() }, 1);
    expect((await openProject(db, old.id, 2))?.project).toEqual(createStudioProject());
  });

  it('при открытии удаляет файлы, на которые проект больше не ссылается', async () => {
    await replaceProject(
      db,
      {
        project: projectWith('a', 'old'),
        files: new Map([
          ['old', blob('old')],
          ['new', blob('new')],
        ]),
      },
      1,
    );
    await saveProject(db, projectWith('a', 'new'), 2);

    expect([...((await openProject(db, 'a', 3))?.files.keys() ?? [])]).toEqual(['new']);
    // Удалённое не вернуть: проект снова ссылается на old, но файла уже нет.
    await saveProject(db, projectWith('a', 'old'), 4);
    expect((await openProject(db, 'a', 5))?.files.size).toBe(0);
  });

  it('saveFiles дописывает файлы к записанным, проект с ними открывается', async () => {
    const project = projectWith('a', 'plan');
    await replaceProject(db, { project, files: new Map([['plan', blob('plan')]]) }, 1);
    await saveFiles(db, 'a', new Map([['photo', blob('photo')]]));

    const base = getEntity(project.variants, project.baseVariantId);
    const photo = { id: 'p', image: 'photo', width: 10, height: 10 };
    const withPhoto: Project = {
      ...project,
      variants: { [base.id]: { ...base, layout: { ...base.layout, photos: { p: photo } } } },
    };
    await saveProject(db, withPhoto, 2);
    const files = (await openProject(db, 'a', 3))?.files;
    expect(await files?.get('plan')?.text()).toBe('plan');
    expect(await files?.get('photo')?.text()).toBe('photo');
  });

  it('replaceProject заменяет все файлы проекта и не трогает чужие', async () => {
    await replaceProject(
      db,
      { project: projectWith('a', 'plan'), files: new Map([['plan', blob('a1')]]) },
      1,
    );
    await replaceProject(
      db,
      { project: projectWith('b', 'plan'), files: new Map([['plan', blob('b')]]) },
      1,
    );
    await replaceProject(
      db,
      { project: projectWith('a', 'plan'), files: new Map([['plan', blob('a2')]]) },
      2,
    );

    expect(await (await openProject(db, 'a', 3))?.files.get('plan')?.text()).toBe('a2');
    expect(await (await openProject(db, 'b', 3))?.files.get('plan')?.text()).toBe('b');
  });

  it('список — последний открытый первым; запись не меняет время открытия', async () => {
    await saveProject(db, projectWith('a', 'plan'), 1);
    await saveProject(db, projectWith('b', 'plan'), 2);
    await openProject(db, 'a', 3);
    await saveProject(db, { ...projectWith('b', 'plan'), name: 'Иванов' }, 4);

    expect(await listProjects(db)).toEqual([
      { id: 'a', name: 'Проект a', updatedAt: 1, openedAt: 3 },
      { id: 'b', name: 'Иванов', updatedAt: 4, openedAt: 2 },
    ]);
  });

  it('удаляет проект вместе с файлами', async () => {
    await replaceProject(
      db,
      { project: projectWith('a', 'plan'), files: new Map([['plan', blob('a')]]) },
      1,
    );
    await deleteProject(db, 'a');

    expect(await hasProject(db, 'a')).toBe(false);
    await saveProject(db, projectWith('a', 'plan'), 2);
    expect(await hasProject(db, 'a')).toBe(true);
    expect((await openProject(db, 'a', 3))?.files.size).toBe(0);
  });
});

describe('настройки устройства', () => {
  it('записывает и читает настройку по ключу', async () => {
    expect(await readSetting(db, 'contractor')).toBeUndefined();
    await writeSetting(db, 'contractor', { name: 'ПроТочно' });
    expect(await readSetting(db, 'contractor')).toEqual({ name: 'ПроТочно' });
  });

  it('база первой версии получает настройки и сохраняет проекты', async () => {
    const factory = new IDBFactory();
    const open = factory.open('pps', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('projects', { keyPath: 'id' });
      open.result.createObjectStore('files', { keyPath: ['projectId', 'id'] });
    };
    await new Promise((resolve) => {
      open.onsuccess = resolve;
    });
    const first = open.result;
    await replaceProject(first, { project: projectWith('a', 'plan'), files: new Map() }, 1);
    first.close();

    const upgraded = await openDatabase(factory);
    expect(await hasProject(upgraded, 'a')).toBe(true);
    await writeSetting(upgraded, 'contractor', { name: 'ПроТочно' });
    expect(await readSetting(upgraded, 'contractor')).toEqual({ name: 'ПроТочно' });
  });
});
