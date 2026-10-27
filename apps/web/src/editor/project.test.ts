import { validateProject } from '@pps/model';
import { describe, expect, it } from 'vitest';
import {
  baseLayout,
  createDemoProject,
  createPlanProject,
  nameFromFile,
  withBaseLayout,
} from './project';

function counter() {
  let count = 0;
  return { newId: () => `n${String(++count)}` };
}

describe('проект редактора', () => {
  it('новый проект по картинке — один базовый вариант с картинкой под этажом', () => {
    const project = createPlanProject({ id: 'image', width: 1600, height: 900 }, 'План', counter());

    expect(project).toMatchObject({ id: 'n1', name: 'План', baseVariantId: 'n2' });
    expect(Object.values(baseLayout(project).underlays).map(({ image }) => image)).toEqual([
      'image',
    ]);
    expect(validateProject(project)).toEqual([]);
  });

  it('заменяет раскладку только базового варианта', () => {
    const project = createDemoProject(counter());
    const empty = { ...baseLayout(project), walls: {}, openings: {}, rooms: {} };
    const changed = withBaseLayout(project, empty);

    expect(baseLayout(changed)).toBe(empty);
    expect(changed.id).toBe(project.id);
    expect(Object.keys(changed.variants)).toEqual(Object.keys(project.variants));
  });

  it('пишет раскладку под ключом базового варианта, даже если id варианта другой', () => {
    const project = createDemoProject(counter());
    const base = baseLayout(project);
    const mismatched = {
      ...project,
      variants: { base: { id: 'other', name: 'Вариант', layout: base } },
    };
    const empty = { ...base, walls: {} };

    expect(baseLayout(withBaseLayout(mismatched, empty))).toBe(empty);
  });

  it('берёт имя проекта из имени файла без расширения', () => {
    expect(nameFromFile('ЖК Ромашка, кв. 45.plan.jpg')).toBe('ЖК Ромашка, кв. 45.plan');
    expect(nameFromFile('.png')).toBe('Новый проект');
  });
});
