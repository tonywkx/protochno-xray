import { describe, expect, it } from 'vitest';
import { getEntity } from './layout';
import { ProjectSchema, SCHEMA_VERSION, type Layout, type Project } from './schema';
import { createPlumbedStudioLayout, createStudioProject } from './test-fixtures';

function baseLayout(project: Project): Layout {
  return getEntity(project.variants, 'base').layout;
}

/** Разбирает студию после правки — так в каждом тесте видно только то, что сломано. */
function parseChanged(change: (project: Project) => void) {
  const project = createStudioProject();
  change(project);
  return ProjectSchema.safeParse(project);
}

describe('ProjectSchema', () => {
  it('принимает корректный проект без изменений', () => {
    const project = createStudioProject();
    expect(ProjectSchema.parse(project)).toEqual(project);
  });

  it('принимает разводку', () => {
    const project = createStudioProject();
    getEntity(project.variants, 'base').layout = createPlumbedStudioLayout();
    expect(ProjectSchema.parse(project)).toEqual(project);
  });

  it('не путает точки стены и плана', () => {
    const result = parseChanged((project) => {
      const layout = createPlumbedStudioLayout();
      Object.assign(getEntity(layout.routes, 'screed'), { surface: 'wall', wallId: 'south' });
      getEntity(project.variants, 'base').layout = layout;
    });
    expect(result.success).toBe(false);
  });

  it('принимает только целые миллиметры', () => {
    const result = parseChanged((project) => {
      getEntity(baseLayout(project).vertices, 'a').x = 0.5;
    });
    expect(result.success).toBe(false);
  });

  it('отклоняет стену нулевой толщины', () => {
    const result = parseChanged((project) => {
      getEntity(baseLayout(project).walls, 'south').thickness = 0;
    });
    expect(result.success).toBe(false);
  });

  it('требует у двери сторону петель', () => {
    const result = parseChanged((project) => {
      Reflect.deleteProperty(getEntity(baseLayout(project).openings, 'entrance'), 'hinge');
    });
    expect(result.success).toBe(false);
  });

  it('требует у комнаты хотя бы три узла', () => {
    const result = parseChanged((project) => {
      getEntity(baseLayout(project).rooms, 'studio').boundary = ['a', 'b'];
    });
    expect(result.success).toBe(false);
  });

  it('отклоняет подложку с нулевым масштабом', () => {
    const result = parseChanged((project) => {
      baseLayout(project).underlays.plan = {
        id: 'plan',
        levelId: 'first',
        image: 'image',
        width: 1200,
        height: 800,
        origin: { x: 0, y: 4000 },
        scale: 0,
      };
    });
    expect(result.success).toBe(false);
  });

  it('отклоняет неизвестные поля, чтобы опечатка не терялась молча', () => {
    const result = parseChanged((project) => {
      Object.assign(getEntity(baseLayout(project).walls, 'south'), { heigth: 1200 });
    });
    expect(result.success).toBe(false);
  });

  it('отклоняет неизвестную версию схемы', () => {
    const result = parseChanged((project) => {
      Object.assign(project, { schemaVersion: SCHEMA_VERSION + 1 });
    });
    expect(result.success).toBe(false);
  });
});
