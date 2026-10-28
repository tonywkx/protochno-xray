export type HistoryAction = 'undo' | 'redo';

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Отмена и повтор по ⌘/Ctrl+Z, ⌘/Ctrl+Shift+Z и Ctrl+Y. */
export function historyAction(press: KeyPress): HistoryAction | undefined {
  if (!(press.ctrlKey || press.metaKey) || press.altKey) {
    return undefined;
  }
  const letter = latinLetter(press);
  if (letter === 'z') {
    return press.shiftKey ? 'redo' : 'undo';
  }
  if (letter === 'y' && !press.shiftKey) {
    return 'redo';
  }
  return undefined;
}

/**
 * Буква по текущей раскладке, а в нелатинской — по физической клавише:
 * в русской раскладке на месте Z буква «я», но ⌘Z должен работать.
 */
function latinLetter({ key, code }: KeyPress): string {
  return /^[a-z]$/i.test(key) ? key.toLowerCase() : code.replace(/^Key/, '').toLowerCase();
}

/** Фокус в поле ввода: там клавиши правят текст, а не раскладку. */
export function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}
