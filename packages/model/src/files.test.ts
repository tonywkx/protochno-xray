import { describe, expect, it } from 'vitest';
import { projectFileIds } from './files';
import type { Project, Underlay } from './schema';
import { createStudioProject } from './test-fixtures';

function underlay(id: string, image: string): Underlay {
  return {
    id,
    levelId: 'first',
    image,
    width: 100,
    height: 100,
    origin: { x: 0, y: 0 },
    scale: 1,
  };
}

describe('projectFileIds', () => {
  it('собирает картинки подложек и фото всех вариантов без повторов', () => {
    const project = createStudioProject();
    const base = project.variants.base;
    if (!base) {
      throw new Error('Нет базового варианта');
    }
    const withImages: Project = {
      ...project,
      variants: {
        base: { ...base, layout: { ...base.layout, underlays: { a: underlay('a', 'plan') } } },
        copy: {
          id: 'copy',
          name: 'Копия',
          layout: {
            ...base.layout,
            underlays: { a: underlay('a', 'plan'), b: underlay('b', 'attic') },
            photos: {
              p: { id: 'p', image: 'bathroom', width: 100, height: 100 },
              q: { id: 'q', image: 'plan', width: 100, height: 100 },
            },
          },
        },
      },
    };

    expect(projectFileIds(withImages)).toEqual(new Set(['plan', 'attic', 'bathroom']));
    expect(projectFileIds(project)).toEqual(new Set());
  });
});
