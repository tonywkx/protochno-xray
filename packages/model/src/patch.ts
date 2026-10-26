import type { Layout } from './schema';

// Патч — изменения сущностей раскладки по id (ADR 0002). Раскладка неизменяемая:
// применение патча копирует только затронутые словари, остальное переходит по ссылке.

export type Collection = keyof Layout;
export type EntityOf<C extends Collection> = Layout[C][string];

/** Изменение одной сущности. `undefined` — сущности нет: до добавления или после удаления. */
export type EntityChange = {
  [C in Collection]: {
    collection: C;
    id: string;
    before: EntityOf<C> | undefined;
    after: EntityOf<C> | undefined;
  };
}[Collection];

export type Patch = readonly EntityChange[];

export function added<C extends Collection>(collection: C, entity: EntityOf<C>): EntityChange {
  return { collection, id: entity.id, before: undefined, after: entity } as EntityChange;
}

export function changed<C extends Collection>(
  collection: C,
  before: EntityOf<C>,
  after: EntityOf<C>,
): EntityChange {
  return { collection, id: before.id, before, after } as EntityChange;
}

export function removed<C extends Collection>(collection: C, entity: EntityOf<C>): EntityChange {
  return { collection, id: entity.id, before: entity, after: undefined } as EntityChange;
}

/** Новая раскладка с изменениями патча. Изменения применяются по порядку. */
export function applyPatch(layout: Layout, patch: Patch): Layout {
  if (patch.length === 0) {
    return layout;
  }
  const next: Record<Collection, Record<string, unknown>> = { ...layout };
  const copied = new Set<Collection>();

  for (const { collection, id, after } of patch) {
    if (!copied.has(collection)) {
      next[collection] = { ...next[collection] };
      copied.add(collection);
    }
    const entities = next[collection];
    if (after === undefined) {
      Reflect.deleteProperty(entities, id);
    } else {
      entities[id] = after;
    }
  }
  return next as Layout;
}

/** Патч, который отменяет `patch`. */
export function invertPatch(patch: Patch): Patch {
  return patch
    .map((change) => ({ ...change, before: change.after, after: change.before }) as EntityChange)
    .toReversed();
}

/**
 * Один патч вместо нескольких подряд: по одному изменению на сущность, с первым `before`
 * и последним `after`. Сущности, которые вернулись к исходной ссылке, выпадают.
 */
export function composePatches(...patches: readonly Patch[]): Patch {
  const changes = new Map<string, EntityChange>();
  for (const change of patches.flat()) {
    // В именах словарей нет `|`, поэтому ключ однозначен при любом id.
    const key = `${change.collection}|${change.id}`;
    const earlier = changes.get(key);
    changes.set(key, earlier ? ({ ...earlier, after: change.after } as EntityChange) : change);
  }
  return [...changes.values()].filter(({ before, after }) => before !== after);
}
