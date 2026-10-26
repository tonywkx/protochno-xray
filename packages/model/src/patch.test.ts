import { describe, expect, it } from 'vitest';
import { added, applyPatch, changed, composePatches, invertPatch, type Patch } from './patch';
import type { Vertex } from './schema';
import { createStudioLayout } from './test-fixtures';

const extraVertex: Vertex = { id: 'e', levelId: 'first', x: 3000, y: 2000 };

describe('applyPatch', () => {
  it('возвращает ту же раскладку для пустого патча', () => {
    const layout = createStudioLayout();
    expect(applyPatch(layout, [])).toBe(layout);
  });

  it('копирует только затронутые словари и не меняет исходную раскладку', () => {
    const layout = createStudioLayout();
    const next = applyPatch(layout, [added('vertices', extraVertex)]);

    expect(next.vertices.e).toBe(extraVertex);
    expect(next.vertices.a).toBe(layout.vertices.a);
    expect(next.walls).toBe(layout.walls);
    expect(layout.vertices).not.toHaveProperty('e');
  });

  it('удаляет сущность, у которой нет `after`', () => {
    const layout = createStudioLayout();
    const sofa = layout.items.sofa;
    if (!sofa) throw new Error('Нет дивана в фикстуре');

    const next = applyPatch(layout, invertPatch([added('items', sofa)]));
    expect(next.items).not.toHaveProperty('sofa');
  });
});

describe('invertPatch', () => {
  it('возвращает исходную раскладку и исходные объекты', () => {
    const layout = createStudioLayout();
    const a = layout.vertices.a;
    if (!a) throw new Error('Нет узла a в фикстуре');
    const patch: Patch = [added('vertices', extraVertex), changed('vertices', a, { ...a, x: 100 })];

    const restored = applyPatch(applyPatch(layout, patch), invertPatch(patch));
    expect(restored).toEqual(layout);
    expect(restored.vertices.a).toBe(a);
    expect(restored.vertices).not.toHaveProperty('e');
  });

  it('отменяет изменения одной сущности в обратном порядке', () => {
    const layout = createStudioLayout();
    const a = layout.vertices.a;
    if (!a) throw new Error('Нет узла a в фикстуре');
    const moved = { ...a, x: 100 };
    const patch: Patch = [
      changed('vertices', a, moved),
      changed('vertices', moved, { ...a, x: 200 }),
    ];

    expect(applyPatch(applyPatch(layout, patch), invertPatch(patch)).vertices.a).toBe(a);
  });
});

describe('composePatches', () => {
  it('оставляет одно изменение на сущность: первое `before` и последнее `after`', () => {
    const layout = createStudioLayout();
    const a = layout.vertices.a;
    if (!a) throw new Error('Нет узла a в фикстуре');
    const first = { ...a, x: 100 };
    const second = { ...a, x: 200 };

    const composed = composePatches(
      [changed('vertices', a, first)],
      [added('vertices', extraVertex), changed('vertices', first, second)],
    );
    expect(composed).toEqual([changed('vertices', a, second), added('vertices', extraVertex)]);
  });

  it('выбрасывает сущности, которые вернулись к исходной ссылке', () => {
    const composed = composePatches(
      [added('vertices', extraVertex)],
      invertPatch([added('vertices', extraVertex)]),
    );
    expect(composed).toEqual([]);
  });

  it('не путает одинаковые id в разных словарях', () => {
    const layout = createStudioLayout();
    const level = layout.levels.first;
    if (!level) throw new Error('Нет этажа в фикстуре');
    const vertex: Vertex = { ...extraVertex, id: 'first' };
    const raised = changed('levels', level, { ...level, height: 3000 });

    expect(composePatches([added('vertices', vertex)], [raised])).toEqual([
      added('vertices', vertex),
      raised,
    ]);
  });
});
