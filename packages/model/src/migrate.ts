// Миграции формата проекта (ADR 0001, пункт 10; ADR 0005, пункт 9; ADR 0006). На вход — JSON как есть:
// проект из базы браузера или из файла. Миграция только достраивает формат, проверяет его схема.

type Json = Record<string, unknown>;

/** v1 → v2: инженерный слой, пустые словари в раскладке каждого варианта (ADR 0005). */
function addEngineeringLayer(project: Json): Json {
  return withLayouts(project, 2, { routes: {}, outlets: {}, collectors: {} });
}

/** v2 → v3: фото стен и пола, пустой словарь в раскладке каждого варианта (ADR 0006). */
function addPhotos(project: Json): Json {
  return withLayouts(project, 3, { photos: {} });
}

/** Проект версии `version`, в раскладке каждого варианта которого есть словари `added`. */
function withLayouts(project: Json, version: number, added: Json): Json {
  const variants = isObject(project.variants) ? project.variants : {};
  return {
    ...project,
    schemaVersion: version,
    variants: Object.fromEntries(
      Object.entries(variants).map(([id, variant]) => [
        id,
        isObject(variant) && isObject(variant.layout)
          ? { ...variant, layout: { ...added, ...variant.layout } }
          : variant,
      ]),
    ),
  };
}

/** Миграция из версии `index + 1` в следующую. */
const MIGRATIONS: readonly ((project: Json) => Json)[] = [
  addEngineeringLayer,
  addPhotos,
  (project) => ({ ...project, schemaVersion: 4 }),
];

/**
 * Проект старой версии, приведённый к текущей. Текущую, будущую и неизвестную версию
 * и не объект возвращает как есть: их судит схема.
 */
export function migrateProject(json: unknown): unknown {
  if (!isObject(json) || typeof json.schemaVersion !== 'number') {
    return json;
  }
  let project = json;
  for (const [index, migrate] of MIGRATIONS.entries()) {
    if (project.schemaVersion === index + 1) {
      project = migrate(project);
    }
  }
  return project;
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
