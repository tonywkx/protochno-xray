import { getEntity } from '@pps/model';
import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { floorColor, highlightColor } from './materials';

describe('floorColor', () => {
  const studio = getEntity(createStudioLayout().rooms, 'studio');

  it('берёт отделку пола', () => {
    expect(floorColor(studio)).toBe('#c99a64');
  });

  it('без отделки или с неизвестной отделкой красит пол по типу', () => {
    const bare = { ...studio, floorMaterial: undefined };
    expect(floorColor({ ...bare, kind: 'bathroom' })).not.toBe(floorColor(bare));
    expect(floorColor({ ...studio, floorMaterial: 'missing' })).toBe(floorColor(bare));
  });
});

describe('highlightColor', () => {
  it('смешивает цвет с подсветкой, не заменяя его', () => {
    const plain = highlightColor('#c6dbdd');
    expect(plain).toMatch(/^#[0-9a-f]{6}$/);
    expect(plain).not.toBe('#c6dbdd');
    expect(plain).not.toBe(highlightColor('#bcb6ad'));
  });
});
