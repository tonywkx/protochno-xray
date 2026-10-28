import {
  findEntity,
  migrateProject,
  ProjectSchema,
  projectFileIds,
  SCHEMA_VERSION,
  type Project,
} from '@pps/model';
import { z } from 'zod';
import { readZip, writeZip, ZipError } from './zip';

// Файл проекта для переноса между устройствами (ADR 0004).

/** Расширение файла проекта. Не `.zip`: Safari на Mac сам распаковывает zip при скачивании. */
export const PROJECT_FILE_EXTENSION = '.xray';

const FORMAT = 'xray-project';
const VERSION = 1;
const MANIFEST = 'manifest.json';
const PROJECT = 'project.json';

const ManifestSchema = z.object({
  format: z.string(),
  version: z.int().positive(),
  files: z.record(z.string(), z.object({ type: z.string() })),
});

/** Проект и его файлы по id. */
export interface ProjectBundle {
  project: Project;
  files: ReadonlyMap<string, Blob>;
}

/** Файл проекта не открыть. Сообщение — для человека. */
export class ProjectFileError extends Error {
  override name = 'ProjectFileError';
}

/** Упаковывает проект с файлами, на которые он ссылается. Лишние файлы не берёт. */
export async function writeProjectFile(
  { project, files }: ProjectBundle,
  modified?: Date,
): Promise<Blob> {
  const used = [...projectFileIds(project)].map((id) => {
    const blob = files.get(id);
    if (!blob) {
      throw new ProjectFileError(`Нет файла ${id}, на который ссылается проект`);
    }
    return { id, blob };
  });
  const manifest: z.infer<typeof ManifestSchema> = {
    format: FORMAT,
    version: VERSION,
    files: Object.fromEntries(used.map(({ id, blob }) => [id, { type: blob.type }])),
  };
  return writeZip(
    [
      { name: MANIFEST, data: new Blob([JSON.stringify(manifest)]) },
      { name: PROJECT, data: new Blob([JSON.stringify(project)]) },
      ...used.map(({ id, blob }) => ({ name: `files/${id}`, data: blob })),
    ],
    modified,
  );
}

/** Имя файла для скачивания: без символов, запрещённых в именах файлов Windows и macOS. */
export function projectFileName(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return `${safe || 'Проект'}${PROJECT_FILE_EXTENSION}`;
}

async function readJson(entries: ReadonlyMap<string, Blob>, name: string): Promise<unknown> {
  const entry = entries.get(name);
  if (!entry) {
    throw new ProjectFileError('Это не файл проекта');
  }
  try {
    return JSON.parse(await entry.text());
  } catch {
    throw new ProjectFileError('Файл проекта повреждён');
  }
}

const NEWER = 'Файл сохранён более новой версией приложения: обновите страницу';

/**
 * Читает файл проекта. Структура проверяется схемой. Нарушенные инварианты не мешают
 * открыть проект: их покажет редактор.
 */
export async function readProjectFile(file: Blob): Promise<ProjectBundle> {
  let entries: Map<string, Blob>;
  try {
    entries = await readZip(file);
  } catch (error) {
    throw error instanceof ZipError ? new ProjectFileError(error.message) : error;
  }

  const manifest = ManifestSchema.safeParse(await readJson(entries, MANIFEST));
  if (!manifest.success || manifest.data.format !== FORMAT) {
    throw new ProjectFileError('Это не файл проекта');
  }
  if (manifest.data.version > VERSION) {
    throw new ProjectFileError(NEWER);
  }

  const json = await readJson(entries, PROJECT);
  const parsed = ProjectSchema.safeParse(migrateProject(json));
  if (!parsed.success) {
    const version = z.object({ schemaVersion: z.number() }).safeParse(json);
    if (version.success && version.data.schemaVersion > SCHEMA_VERSION) {
      throw new ProjectFileError(NEWER);
    }
    const [issue] = parsed.error.issues;
    throw new ProjectFileError(
      `Проект в файле не по формату${issue ? `: ${issue.path.join('.')} — ${issue.message}` : ''}`,
    );
  }
  const project = parsed.data;
  // Редактор правит базовый вариант: без него проект не открыть.
  if (!findEntity(project.variants, project.baseVariantId)) {
    throw new ProjectFileError('В проекте нет базового варианта');
  }

  const files = new Map<string, Blob>();
  for (const id of projectFileIds(project)) {
    const entry = entries.get(`files/${id}`);
    if (!entry) {
      throw new ProjectFileError(`В файле проекта нет файла ${id}`);
    }
    files.set(id, new Blob([entry], { type: manifest.data.files[id]?.type ?? '' }));
  }

  return { project, files };
}
