import { describe, it, expect } from 'vitest';
import type { Survey, Photo } from '@pps/model';
import { inspect, initialTasks } from './survey';
const survey: Survey = {
  type: 'Дом',
  systems: ['cold-water'],
  tasks: [
    { kind: 'room', title: 'Кухня', id: 'a' },
    { kind: 'manifold', title: 'ХВС', id: 'b', ports: ['Раковина', ''] },
  ],
};
const photo: Photo = {
  id: 'p',
  image: 'blob',
  width: 100,
  height: 200,
  capture: { taskId: 'a', subject: 'Пол' },
};
const files = new Map([['blob', new Blob()]]);
describe('Экспресс-паспорт', () => {
  it('не выпускает пустой паспорт, фото без раздела и недоступные файлы', () => {
    expect(inspect(survey, [], files).canExport).toBe(false);
    expect(inspect(survey, [{ ...photo, capture: undefined }], files).canExport).toBe(false);
    expect(inspect(survey, [photo], new Map()).canExport).toBe(false);
  });
  it('показывает незаполненные выходы и пропуски', () => {
    const info = inspect(survey, [photo], files);
    expect(info.canExport).toBe(true);
    expect(info.pending.map((s) => s.task.id)).toEqual(['b']);
    expect(info.pending[0]?.issues).toHaveLength(2);
  });
  it('исключает только пропущенные разделы без фото', () => {
    const skipped = { ...survey, tasks: survey.tasks.map((t) => ({ ...t, skipped: true })) };
    expect(inspect(skipped, [photo], files).included.map((s) => s.task.id)).toEqual(['a']);
  });
  it('создаёт задания по системам', () => {
    let id = 0;
    const tasks = initialTasks(['Ванная'], ['sewer', 'floor-heating', 'heating'], () =>
      String(++id),
    );
    expect(tasks.map((t) => t.kind)).toEqual([
      'room',
      'manifold',
      'circuit',
      'manifold',
      'radiator',
    ]);
  });
});
