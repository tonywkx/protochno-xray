import { getEntity, moveVertex, type Layout, type Patch } from '@pps/model';
import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { createEditorState, execute, HISTORY_LIMIT, redo, undo, type EditorState } from './history';

const noIds = {
  newId: () => {
    throw new Error('Команде не нужны новые id');
  },
};

function moveA(state: EditorState, x: number): Patch {
  return moveVertex('a', { x, y: 0 })(state.layout, noIds);
}

function xOfA(layout: Layout): number {
  return getEntity(layout.vertices, 'a').x;
}

describe('история правок', () => {
  it('записывает правку и отменяет её до исходных объектов', () => {
    const initial = createEditorState(createStudioLayout());
    const moved = execute(initial, moveA(initial, 100));
    expect(xOfA(moved.layout)).toBe(100);

    const undone = undo(moved);
    expect(undone.layout).toEqual(initial.layout);
    expect(undone.layout.vertices.a).toBe(initial.layout.vertices.a);

    const redone = redo(undone);
    expect(redone.layout).toEqual(moved.layout);
    expect(redone.past).toHaveLength(1);
    expect(redone.future).toHaveLength(0);
  });

  it('не меняет состояние на пустой патч и пустые стеки', () => {
    const initial = createEditorState(createStudioLayout());
    expect(execute(initial, [])).toBe(initial);
    expect(undo(initial)).toBe(initial);
    expect(redo(initial)).toBe(initial);
  });

  it('новая правка очищает повтор', () => {
    let state = createEditorState(createStudioLayout());
    state = execute(state, moveA(state, 100));
    state = undo(state);
    state = execute(state, moveA(state, 200));

    expect(state.future).toHaveLength(0);
    expect(redo(state)).toBe(state);
  });

  it('склеивает правки с одним ключом в один шаг', () => {
    const initial = createEditorState(createStudioLayout());
    let state = initial;
    for (const x of [100, 200, 300]) {
      state = execute(state, moveA(state, x), 'drag-1');
    }
    expect(state.past).toHaveLength(1);
    expect(xOfA(state.layout)).toBe(300);

    expect(undo(state).layout.vertices.a).toBe(initial.layout.vertices.a);
  });

  it('не склеивает правки с разными ключами или без ключа', () => {
    let state = createEditorState(createStudioLayout());
    state = execute(state, moveA(state, 100), 'drag-1');
    state = execute(state, moveA(state, 200), 'drag-2');
    state = execute(state, moveA(state, 300));
    state = execute(state, moveA(state, 400));
    expect(state.past).toHaveLength(4);
  });

  it('после отмены не приклеивает правку к шагу с тем же ключом', () => {
    let state = createEditorState(createStudioLayout());
    state = execute(state, moveA(state, 100), 'drag-1');
    state = execute(state, moveA(state, 200), 'drag-2');
    state = undo(state);
    state = execute(state, moveA(state, 300), 'drag-1');

    expect(state.past).toHaveLength(2);
    expect(xOfA(undo(state).layout)).toBe(100);
  });

  it(`хранит не больше ${String(HISTORY_LIMIT)} шагов`, () => {
    let state = createEditorState(createStudioLayout());
    for (let x = 1; x <= HISTORY_LIMIT + 5; x++) {
      state = execute(state, moveA(state, x));
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);

    while (state.past.length > 0) {
      state = undo(state);
    }
    expect(xOfA(state.layout)).toBe(5);
  });
});
