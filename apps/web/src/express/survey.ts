import type { CaptureTask, EngineeringSystem, Photo, Survey } from '@pps/model';
import { systemLabel } from '../xray/systems';

export const roomNames = [
  'Ванная',
  'Санузел',
  'Кухня',
  'Прихожая',
  'Спальня',
  'Гостиная',
  'Котельная',
];
export const taskNames = {
  room: 'Помещение',
  manifold: 'Коллектор',
  radiator: 'Радиатор',
  circuit: 'Контур тёплого пола',
};

export function initialTasks(
  rooms: string[],
  systems: EngineeringSystem[],
  newId: () => string,
): CaptureTask[] {
  const tasks: CaptureTask[] = rooms.map((title) => ({ id: newId(), kind: 'room', title }));
  for (const system of systems) {
    if (system === 'sewer') continue;
    tasks.push({
      id: newId(),
      kind: 'manifold',
      title: 'Коллектор · ' + systemLabel(system),
      ports: [],
    });
    if (system === 'heating') tasks.push({ id: newId(), kind: 'radiator', title: 'Радиатор 1' });
    if (system === 'floor-heating') tasks.push({ id: newId(), kind: 'circuit', title: 'Контур 1' });
  }
  return tasks;
}

export function details(task: CaptureTask) {
  return [
    task.room,
    task.connection,
    task.material,
    task.diameter && 'Ø ' + String(task.diameter) + ' мм',
    task.port && 'Выход ' + task.port,
    task.pitch && 'Шаг ' + String(task.pitch) + ' мм',
    task.length && 'Длина ' + String(task.length / 1000) + ' м',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function inspect(survey: Survey, photos: Photo[], files: ReadonlyMap<string, Blob>) {
  const sections = survey.tasks.map((task) => {
    const shots = photos.filter((photo) => photo.capture?.taskId === task.id);
    const omitted = !!task.skipped && !shots.length;
    const issues: string[] = [];
    if (!omitted) {
      if (!shots.length) issues.push('Нет фото');
      if (
        task.kind === 'manifold' &&
        (!task.ports?.length || task.ports.some((port) => !port.trim()))
      )
        issues.push('Укажите назначение выходов');
      if ((task.kind === 'radiator' || task.kind === 'circuit') && !task.room)
        issues.push('Выберите помещение');
    }
    return { task, shots, omitted, issues };
  });
  const included = sections.filter((s) => !s.omitted);
  const assigned = included.flatMap((s) => s.shots);
  const missing = assigned.filter((photo) => !files.has(photo.image));
  const pending = included.filter((s) => s.issues.length);
  return {
    sections,
    included,
    assigned,
    missing,
    pending,
    unassigned: photos.filter((p) => !assigned.includes(p)),
    canExport: assigned.length > 0 && missing.length === 0,
  };
}
