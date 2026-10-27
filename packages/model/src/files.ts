import type { Project } from './schema';

/** Id файлов хранилища, на которые ссылается проект: картинки подложек во всех вариантах (ADR 0004). */
export function projectFileIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const { layout } of Object.values(project.variants)) {
    for (const { image } of Object.values(layout.underlays)) {
      ids.add(image);
    }
  }
  return ids;
}
