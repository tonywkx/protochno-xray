import { describe, expect, it } from 'vitest';
import { underlayRect } from './underlay';

describe('underlayRect', () => {
  it('откладывает картинку вправо и вниз от верхнего левого угла', () => {
    const rect = underlayRect({
      id: 'plan',
      levelId: 'first',
      image: 'image',
      width: 1200,
      height: 800,
      origin: { x: -1000, y: 4000 },
      scale: 2.5,
    });
    expect(rect).toEqual({ min: { x: -1000, y: 2000 }, max: { x: 2000, y: 4000 } });
  });
});
