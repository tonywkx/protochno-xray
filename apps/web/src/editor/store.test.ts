import { addWall, CommandError, moveVertex } from '@pps/model';
import { createStudioLayout, createWallLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { createEditorStore } from './store';

function codes(store: ReturnType<typeof createEditorStore>): string[] {
  return store.getState().issues.map(({ code }) => code);
}

describe('стор редактора', () => {
  it('выполняет команды, отменяет их и пересчитывает предупреждения', () => {
    const store = createEditorStore(createStudioLayout());
    expect(codes(store)).toEqual([]);

    // Южная стена короче окна.
    store.getState().execute(moveVertex('b', { x: 3000, y: 0 }));
    expect(codes(store)).toContain('opening-out-of-wall');

    store.getState().undo();
    expect(store.getState().layout).toEqual(createStudioLayout());
    expect(codes(store)).toEqual([]);

    store.getState().redo();
    expect(codes(store)).toContain('opening-out-of-wall');
  });

  it('открывает другую раскладку с чистой историей', () => {
    const store = createEditorStore(createStudioLayout());
    store.getState().execute(moveVertex('b', { x: 3000, y: 0 }));

    const layout = createWallLayout({ a: [0, 0] }, {});
    store.getState().load(layout);
    expect(store.getState()).toMatchObject({ layout, past: [], future: [], issues: [] });

    store.getState().undo();
    expect(store.getState().layout).toBe(layout);
  });

  it('берёт новые id из контекста', () => {
    const store = createEditorStore(createStudioLayout(), { newId: () => 'diagonal' });
    store
      .getState()
      .execute(
        addWall({ levelId: 'first', start: 'a', end: 'c', thickness: 100, loadBearing: false }),
      );
    expect(store.getState().layout.walls).toHaveProperty('diagonal');
  });

  it('пробрасывает CommandError и не меняет состояние', () => {
    const store = createEditorStore(createStudioLayout());
    const before = store.getState();

    expect(() => {
      store.getState().execute(moveVertex('missing', { x: 0, y: 0 }));
    }).toThrow(CommandError);
    expect(store.getState()).toBe(before);
  });
});
