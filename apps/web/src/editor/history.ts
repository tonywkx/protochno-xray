import { applyPatch, composePatches, invertPatch, type Layout, type Patch } from '@pps/model';

// История правок (ADR 0002): два стека патчей. Чистые функции, стор только вызывает их.

/** Сколько шагов можно отменить. Старые шаги выпадают. */
export const HISTORY_LIMIT = 200;

interface Step {
  patch: Patch;
  /** Правки с одним ключом подряд — один шаг: например, все переносы за одно перетаскивание. */
  mergeKey: string | undefined;
}

export interface EditorState {
  layout: Layout;
  /** Шаги для отмены, последний — самый свежий. */
  past: readonly Step[];
  /** Отменённые шаги для повтора, последний — отменён последним. */
  future: readonly Step[];
}

export function createEditorState(layout: Layout): EditorState {
  return { layout, past: [], future: [] };
}

/** Применяет патч правки и записывает его в историю. Пустой патч историю не трогает. */
export function execute(state: EditorState, patch: Patch, mergeKey?: string): EditorState {
  if (patch.length === 0) {
    return state;
  }
  const layout = applyPatch(state.layout, patch);
  const last = state.past.at(-1);

  // После отмены будущее не пусто: новая правка — новый шаг, даже с тем же ключом.
  if (mergeKey !== undefined && last?.mergeKey === mergeKey && state.future.length === 0) {
    const merged = { patch: composePatches(last.patch, patch), mergeKey };
    return { layout, past: [...state.past.slice(0, -1), merged], future: [] };
  }
  return { layout, past: [...state.past, { patch, mergeKey }].slice(-HISTORY_LIMIT), future: [] };
}

export function undo(state: EditorState): EditorState {
  const step = state.past.at(-1);
  if (!step) {
    return state;
  }
  return {
    layout: applyPatch(state.layout, invertPatch(step.patch)),
    past: state.past.slice(0, -1),
    future: [...state.future, step],
  };
}

export function redo(state: EditorState): EditorState {
  const step = state.future.at(-1);
  if (!step) {
    return state;
  }
  return {
    layout: applyPatch(state.layout, step.patch),
    past: [...state.past, step],
    future: state.future.slice(0, -1),
  };
}
