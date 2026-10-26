import { describe, expect, it } from 'vitest';
import { historyAction } from './hotkeys';

const plain = {
  key: 'z',
  code: 'KeyZ',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
};

describe('historyAction', () => {
  it.each([
    ['⌘Z', { ...plain, metaKey: true }, 'undo'],
    ['Ctrl+Z', { ...plain, ctrlKey: true }, 'undo'],
    ['⌘⇧Z', { ...plain, key: 'Z', metaKey: true, shiftKey: true }, 'redo'],
    ['Ctrl+Y', { ...plain, key: 'y', code: 'KeyY', ctrlKey: true }, 'redo'],
    ['⌘Z в русской раскладке', { ...plain, key: 'я', metaKey: true }, 'undo'],
    // AZERTY: буква Z на месте физической W.
    ['Ctrl+Z на AZERTY', { ...plain, code: 'KeyW', ctrlKey: true }, 'undo'],
  ])('%s', (_, press, action) => {
    expect(historyAction(press)).toBe(action);
  });

  it.each([
    ['Z без модификатора', plain],
    ['Ctrl+Alt+Z', { ...plain, ctrlKey: true, altKey: true }],
    ['Ctrl+Shift+Y', { ...plain, key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: true }],
    ['Ctrl+X', { ...plain, key: 'x', code: 'KeyX', ctrlKey: true }],
  ])('пропускает %s', (_, press) => {
    expect(historyAction(press)).toBeUndefined();
  });
});
