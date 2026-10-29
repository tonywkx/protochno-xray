import {
  getEntity,
  SCHEMA_VERSION,
  type CommandContext,
  type Layout,
  type Project,
} from '@pps/model';
import { createStudioProject } from '@pps/model/fixtures';
import { createEmptyLayout, createPlanLayout, type PlanImage } from './new-plan';

// Редактор правит раскладку базового варианта, остальное в проекте — оболочка вокруг неё.

export function baseLayout(project: Project): Layout {
  return getEntity(project.variants, project.baseVariantId).layout;
}

/** Проект с другой раскладкой базового варианта. */
export function withBaseLayout(project: Project, layout: Layout): Project {
  const base = getEntity(project.variants, project.baseVariantId);
  // Ключ, а не `base.id`: в чужом файле они могут разойтись, а читаем по ключу.
  return {
    ...project,
    variants: { ...project.variants, [project.baseVariantId]: { ...base, layout } },
  };
}

/** Имя проекта по имени файла картинки: без расширения. */
export function nameFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, '').trim() || 'Новый проект';
}

/**
 * Новый проект по картинке планировки, один вариант «Как в планировке».
 * Без картинки — пустой план для конструктора комнат, вариант «Как на объекте».
 */
export function createPlanProject(
  image: PlanImage | undefined,
  name: string,
  context: CommandContext,
): Project {
  const id = context.newId();
  const variantId = context.newId();
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    name,
    site: { planNorth: 0 },
    baseVariantId: variantId,
    variants: {
      [variantId]: {
        id: variantId,
        name: image ? 'Как в планировке' : 'Как на объекте',
        layout: image ? createPlanLayout(image, context) : createEmptyLayout(context),
      },
    },
  };
}

/** Демо-студия для первого запуска. Свой id: демо с разных устройств не путаются при импорте. */
export function createDemoProject(context: CommandContext): Project {
  return { ...createStudioProject(), id: context.newId(), name: 'Демо: студия' };
}
