import { describe, expect, it } from 'vitest';
import { snapTrace, type TraceSnapOptions } from './snap';

const options: TraceSnapOptions = {
  nodes: [{ x: 1400, y: 600 }],
  lines: { x: [0, 3000], y: [0] },
  radius: 50,
};

describe('snapTrace', () => {
  it('встаёт в ближний узел целиком', () => {
    expect(snapTrace({ x: 1430, y: 620 }, options)).toEqual({ x: 1400, y: 600 });
  });

  it('выпрямляет отрезок по горизонтали и вертикали от предыдущей точки', () => {
    const from = { x: 1000, y: 300 };
    expect(snapTrace({ x: 2003, y: 380 }, { ...options, from })).toEqual({ x: 2000, y: 300 });
    expect(snapTrace({ x: 1080, y: 1504 }, { ...options, from })).toEqual({ x: 1000, y: 1500 });
  });

  it('тянется к краям и полу, а свободную координату округляет до сантиметра', () => {
    expect(snapTrace({ x: 2974, y: 36 }, options)).toEqual({ x: 3000, y: 0 });
    expect(snapTrace({ x: 2004, y: -64 }, options)).toEqual({ x: 2000, y: -60 });
  });

  it('наклонный отрезок не выпрямляет', () => {
    const from = { x: 1000, y: 300 };
    expect(snapTrace({ x: 2000, y: 800 }, { ...options, from })).toEqual({ x: 2000, y: 800 });
  });
});
