import {
  validateLayout,
  type Command,
  type CommandContext,
  type Issue,
  type Layout,
} from '@pps/model';
import { createStore } from 'zustand/vanilla';
import { createEditorState, execute, redo, undo, type EditorState } from './history';

export interface EditorStore extends EditorState {
  /** Предупреждения валидации текущей раскладки. */
  issues: readonly Issue[];
  /** Открывает другую раскладку: история начинается заново. */
  load: (layout: Layout) => void;
  /** Выполняет команду. CommandError из команды пробрасывается, состояние не меняется. */
  execute: (command: Command, options?: { mergeKey?: string }) => void;
  undo: () => void;
  redo: () => void;
}

/**
 * 128 случайных бит в hex. Не crypto.randomUUID: его нет вне безопасного контекста,
 * например по http с телефона в локальной сети.
 */
function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const browserContext: CommandContext = { newId: randomId };

export function createEditorStore(layout: Layout, context = browserContext) {
  return createStore<EditorStore>()((set, get) => {
    // Функции истории возвращают то же состояние, если менять нечего.
    const transition = (step: (state: EditorState) => EditorState) => {
      const state = get();
      const next = step(state);
      if (next !== state) {
        set({ ...next, issues: validateLayout(next.layout) });
      }
    };

    return {
      ...createEditorState(layout),
      issues: validateLayout(layout),
      load: (next) => {
        set({ ...createEditorState(next), issues: validateLayout(next) });
      },
      execute: (command, options) => {
        transition((state) => execute(state, command(state.layout, context), options?.mergeKey));
      },
      undo: () => {
        transition(undo);
      },
      redo: () => {
        transition(redo);
      },
    };
  });
}
