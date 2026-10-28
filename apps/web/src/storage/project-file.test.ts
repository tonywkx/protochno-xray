import { getEntity, SCHEMA_VERSION, validateProject, type Project } from '@pps/model';
import { createStudioProject, createStudioProjectV1 } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { projectFileName, readProjectFile, writeProjectFile } from './project-file';
import { readZip, writeZip } from './zip';

/** Студия с картинкой `plan` под этажом. */
function projectWithPlan(): Project {
  const project = createStudioProject();
  const base = getEntity(project.variants, project.baseVariantId);
  const levelId = Object.keys(base.layout.levels)[0] ?? '';
  const underlay = {
    id: 'underlay',
    levelId,
    image: 'plan',
    width: 1200,
    height: 800,
    origin: { x: 0, y: 8000 },
    scale: 10,
  };
  return {
    ...project,
    variants: {
      [base.id]: { ...base, layout: { ...base.layout, underlays: { underlay } } },
    },
  };
}

const plan = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

/** Подменяет одну запись готового архива. */
async function replaceEntry(archive: Blob, name: string, data: string | null): Promise<Blob> {
  const entries = [...(await readZip(archive))]
    .filter(([entryName]) => entryName !== name)
    .map(([entryName, blob]) => ({ name: entryName, data: blob }));
  return writeZip(data === null ? entries : [...entries, { name, data: new Blob([data]) }]);
}

describe('файл проекта', () => {
  it('переносит проект и его файлы с типом', async () => {
    const project = projectWithPlan();
    const file = await writeProjectFile({ project, files: new Map([['plan', plan]]) });
    const result = await readProjectFile(file);

    expect(result.project).toEqual(project);
    const image = result.files.get('plan');
    expect(image?.type).toBe('image/png');
    expect(new Uint8Array(await (image ?? new Blob()).arrayBuffer())).toEqual(
      new Uint8Array([137, 80, 78, 71]),
    );
  });

  it('не берёт файлы, на которые проект не ссылается', async () => {
    const file = await writeProjectFile({
      project: projectWithPlan(),
      files: new Map([
        ['plan', plan],
        ['old-plan', plan],
      ]),
    });

    expect([...(await readZip(file)).keys()]).toEqual([
      'manifest.json',
      'project.json',
      'files/plan',
    ]);
  });

  it('не упаковывает проект без его файла', async () => {
    await expect(
      writeProjectFile({ project: projectWithPlan(), files: new Map() }),
    ).rejects.toThrow('Нет файла plan');
  });

  it('не открывает файл без картинки, на которую ссылается проект', async () => {
    const file = await writeProjectFile({
      project: projectWithPlan(),
      files: new Map([['plan', plan]]),
    });

    await expect(readProjectFile(await replaceEntry(file, 'files/plan', null))).rejects.toThrow(
      'В файле проекта нет файла plan',
    );
  });

  it('отличает чужой архив, битый JSON и файл из новой версии', async () => {
    const file = await writeProjectFile({
      project: projectWithPlan(),
      files: new Map([['plan', plan]]),
    });
    const project = await (await readZip(file)).get('project.json')?.text();

    await expect(readProjectFile(await writeZip([]))).rejects.toThrow('Это не файл проекта');
    await expect(
      readProjectFile(await replaceEntry(file, 'manifest.json', '{"format":"other"')),
    ).rejects.toThrow('Файл проекта повреждён');
    await expect(
      readProjectFile(
        await replaceEntry(
          file,
          'manifest.json',
          '{"format":"xray-project","version":2,"files":{}}',
        ),
      ),
    ).rejects.toThrow('более новой версией');
    await expect(
      readProjectFile(
        await replaceEntry(
          file,
          'project.json',
          (project ?? '').replace(
            `"schemaVersion":${String(SCHEMA_VERSION)}`,
            `"schemaVersion":${String(SCHEMA_VERSION + 1)}`,
          ),
        ),
      ),
    ).rejects.toThrow('более новой версией');
    await expect(
      readProjectFile(await replaceEntry(file, 'project.json', '{"schemaVersion":1}')),
    ).rejects.toThrow('Проект в файле не по формату');
    await expect(readProjectFile(new Blob(['не архив']))).rejects.toThrow('Это не архив проекта');
  });

  it('приводит проект прошлой версии к текущей', async () => {
    const file = await writeProjectFile({ project: createStudioProject(), files: new Map() });
    const old = await replaceEntry(file, 'project.json', JSON.stringify(createStudioProjectV1()));
    expect((await readProjectFile(old)).project).toEqual(createStudioProject());
  });

  it('открывает проект с нарушенными инвариантами', async () => {
    const project = projectWithPlan();
    const base = getEntity(project.variants, project.baseVariantId);
    const underlay = getEntity(base.layout.underlays, 'underlay');
    const broken: Project = {
      ...project,
      variants: {
        [base.id]: {
          ...base,
          layout: { ...base.layout, underlays: { underlay: { ...underlay, levelId: 'missing' } } },
        },
      },
    };
    const result = await readProjectFile(
      await writeProjectFile({ project: broken, files: new Map([['plan', plan]]) }),
    );

    expect(result.project).toEqual(broken);
    expect(validateProject(result.project).map(({ code }) => code)).toEqual(['missing-reference']);
  });

  it('не открывает проект без базового варианта', async () => {
    const project = { ...projectWithPlan(), baseVariantId: 'missing' };
    const file = await writeProjectFile({ project, files: new Map([['plan', plan]]) });

    await expect(readProjectFile(file)).rejects.toThrow('нет базового варианта');
  });
});

describe('projectFileName', () => {
  it('заменяет запрещённые символы и не оставляет имя пустым', () => {
    expect(projectFileName('ЖК «Ромашка», кв. 45')).toBe('ЖК «Ромашка», кв. 45.xray');
    expect(projectFileName(' a/b:c? ')).toBe('a_b_c_.xray');
    expect(projectFileName('  ')).toBe('Проект.xray');
  });
});
