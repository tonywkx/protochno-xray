import type { Project } from './schema';

/**
 * Id файлов хранилища, на которые ссылается проект: картинки подложек и фото
 * во всех вариантах (ADR 0004, ADR 0006).
 */
export function projectFileIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const { layout } of Object.values(project.variants)) {
    for (const { image } of [...Object.values(layout.underlays), ...Object.values(layout.photos)]) {
      ids.add(image);
    }
  }
  return ids;
}
