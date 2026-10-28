import { describe, expect, it } from 'vitest';
import { panViewBox, viewBoxAround, zoomViewBox } from './view-box';

const view = { x: 0, y: 0, width: 400, height: 300 };
const limits = { min: 50, max: 800 };

describe('zoomViewBox', () => {
  it('увеличивает вокруг точки: она остаётся на месте', () => {
    expect(zoomViewBox(view, { x: 100, y: 150 }, 2, limits)).toEqual({
      x: 50,
      y: 75,
      width: 200,
      height: 150,
    });
  });

  it('не выходит за пределы масштаба', () => {
    expect(zoomViewBox(view, { x: 0, y: 0 }, 100, limits).width).toBe(50);
    expect(zoomViewBox(view, { x: 0, y: 0 }, 0.01, limits).width).toBe(800);
  });
});

describe('panViewBox и viewBoxAround', () => {
  it('сдвигает область навстречу содержимому и добавляет поля', () => {
    expect(panViewBox(view, { x: 10, y: -20 })).toEqual({ ...view, x: -10, y: 20 });
    expect(viewBoxAround(view, 0.25)).toEqual({ x: -100, y: -75, width: 600, height: 450 });
  });
});
