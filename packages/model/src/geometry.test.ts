import { describe, expect, it } from 'vitest';
import { distance, polygonArea, signedArea, toSquareMeters } from './geometry';

const square = [
  { x: 0, y: 0 },
  { x: 1000, y: 0 },
  { x: 1000, y: 1000 },
  { x: 0, y: 1000 },
];

describe('distance', () => {
  it('считает евклидово расстояние', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3000, y: 4000 })).toBe(5000);
  });
});

describe('signedArea', () => {
  it('положительна при обходе против часовой стрелки', () => {
    expect(signedArea(square)).toBe(1_000_000);
  });

  it('отрицательна при обходе по часовой стрелке', () => {
    expect(signedArea(square.toReversed())).toBe(-1_000_000);
  });

  it('равна нулю у вырожденных контуров', () => {
    expect(signedArea([])).toBe(0);
    expect(
      signedArea([
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 2000, y: 0 },
      ]),
    ).toBe(0);
  });
});

describe('polygonArea', () => {
  it('считает площадь невыпуклого Г-образного контура', () => {
    const lShape = [
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 2000 },
      { x: 2000, y: 2000 },
      { x: 2000, y: 4000 },
      { x: 0, y: 4000 },
    ];
    expect(polygonArea(lShape)).toBe(12_000_000);
    expect(polygonArea(lShape.toReversed())).toBe(12_000_000);
  });
});

describe('toSquareMeters', () => {
  it('переводит мм² в м²', () => {
    expect(toSquareMeters(24_000_000)).toBe(24);
  });
});
