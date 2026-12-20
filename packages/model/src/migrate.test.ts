import { describe, expect, it } from 'vitest';
import { migrateProject } from './migrate';
import { ProjectSchema, SCHEMA_VERSION } from './schema';
import { createStudioProject, createStudioProjectV1, createStudioProjectV2 } from './test-fixtures';

describe('migrateProject', () => {
  it('приводит v1 к текущей версии: пустой инженерный слой и фото в каждом варианте', () => {
    const migrated = migrateProject(createStudioProjectV1());
    expect(ProjectSchema.parse(migrated)).toEqual(createStudioProject());
  });

  it('приводит v2 к текущей версии: пустые фото в каждом варианте', () => {
    const migrated = migrateProject(createStudioProjectV2());
    expect(ProjectSchema.parse(migrated)).toEqual(createStudioProject());
  });

  it.each([
    ['текущую версию', createStudioProject()],
    ['будущую версию', { ...createStudioProject(), schemaVersion: SCHEMA_VERSION + 1 }],
    ['проект без версии', { name: 'Студия' }],
    ['не объект', 'project'],
  ])('возвращает как есть %s', (_, json) => {
    expect(migrateProject(json)).toBe(json);
  });
});

it('открывает v3 без изменения геометрии и исходного проекта', () => {
  const old = { ...createStudioProject(), schemaVersion: 3 };
  const current = ProjectSchema.parse(migrateProject(old));
  expect(current).toEqual(createStudioProject());
  expect(old.schemaVersion).toBe(3);
});
