import { describe, expect, it } from 'vitest';
import { floorDimensions, wallDimensions } from './dimensions';

describe('wallDimensions', () => {
  it('меряет от ближнего угла и от чистого пола, одну высоту — один раз', () => {
    const dimensions = wallDimensions(
      [
        { x: 1400, y: -60 },
        { x: 1400, y: 600 },
        { x: 4000, y: 600 },
      ],
      5800,
    );
    expect(dimensions).toEqual([
      { from: { x: 0, y: -60 }, to: { x: 1400, y: -60 }, value: 1400 },
      { from: { x: 1400, y: 0 }, to: { x: 1400, y: -60 }, value: -60 },
      { from: { x: 1400, y: 0 }, to: { x: 1400, y: 600 }, value: 600 },
      { from: { x: 5800, y: 600 }, to: { x: 4000, y: 600 }, value: 1800 },
    ]);
  });

  it('точка на полу у угла размеров не даёт', () => {
    expect(wallDimensions([{ x: 0, y: 0 }], 3000)).toEqual([]);
  });
});

describe('floorDimensions', () => {
  // Г-образная комната: выступ справа сверху срезан.
  const outline = [
    { x: 0, y: 0 },
    { x: 4000, y: 0 },
    { x: 4000, y: 2000 },
    { x: 2500, y: 2000 },
    { x: 2500, y: 3000 },
    { x: 0, y: 3000 },
  ];

  it('меряет до ближайших стен по горизонтали и вертикали', () => {
    expect(floorDimensions([{ x: 3000, y: 1500 }], outline)).toEqual([
      { from: { x: 4000, y: 1500 }, to: { x: 3000, y: 1500 }, value: 1000 },
      { from: { x: 3000, y: 2000 }, to: { x: 3000, y: 1500 }, value: 500 },
    ]);
  });

  it('точка на стене по этой оси размера не даёт', () => {
    expect(floorDimensions([{ x: 0, y: 1500 }], outline)).toEqual([
      { from: { x: 0, y: 0 }, to: { x: 0, y: 1500 }, value: 1500 },
    ]);
  });

  it('у точек на одной прямой до одной стены размер один', () => {
    const dimensions = floorDimensions(
      [
        { x: 500, y: 300 },
        { x: 1500, y: 300 },
      ],
      outline,
    );
    expect(dimensions.map(({ value }) => value)).toEqual([500, 300, 1500]);
  });
});
