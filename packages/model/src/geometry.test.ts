import { describe, expect, it } from 'vitest';
import {
  cyclicPairs,
  distance,
  intersectLines,
  isSelfIntersecting,
  polygonArea,
  segmentsIntersect,
  signedArea,
  toSquareMeters,
} from './geometry';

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

describe('cyclicPairs', () => {
  it('замыкает последний элемент на первый', () => {
    expect(cyclicPairs([1, 2, 3])).toEqual([
      [3, 1],
      [1, 2],
      [2, 3],
    ]);
    expect(cyclicPairs([])).toEqual([]);
  });
});

describe('intersectLines', () => {
  it('находит точку пересечения', () => {
    const horizontal = { point: { x: 0, y: 100 }, direction: { x: 1, y: 0 } };
    const vertical = { point: { x: 300, y: 0 }, direction: { x: 0, y: 1 } };
    expect(intersectLines(horizontal, vertical)).toEqual({ x: 300, y: 100 });
  });

  it('у параллельных прямых пересечения нет', () => {
    const a = { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } };
    const b = { point: { x: 0, y: 100 }, direction: { x: -1, y: 0 } };
    expect(intersectLines(a, b)).toBeUndefined();
  });
});

describe('segmentsIntersect', () => {
  const p = (x: number, y: number) => ({ x, y });

  it('находит пересечение крест-накрест', () => {
    expect(segmentsIntersect(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(true);
  });

  it('считает касание концом пересечением', () => {
    expect(segmentsIntersect(p(0, 0), p(10, 0), p(5, 0), p(5, 10))).toBe(true);
  });

  it('находит наложение отрезков на одной прямой', () => {
    expect(segmentsIntersect(p(0, 0), p(10, 0), p(5, 0), p(20, 0))).toBe(true);
  });

  it('не путает разнесённые отрезки одной прямой с пересечением', () => {
    expect(segmentsIntersect(p(0, 0), p(10, 0), p(11, 0), p(20, 0))).toBe(false);
  });

  it('не находит пересечения у далёких отрезков', () => {
    expect(segmentsIntersect(p(0, 0), p(10, 0), p(0, 5), p(10, 5))).toBe(false);
  });
});

describe('isSelfIntersecting', () => {
  it('простые контуры, в том числе невыпуклые, себя не пересекают', () => {
    expect(isSelfIntersecting(square)).toBe(false);
    expect(
      isSelfIntersecting([
        { x: 0, y: 0 },
        { x: 4000, y: 0 },
        { x: 4000, y: 2000 },
        { x: 2000, y: 2000 },
        { x: 2000, y: 4000 },
        { x: 0, y: 4000 },
      ]),
    ).toBe(false);
  });

  it('находит «бабочку»', () => {
    const bowtie = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 0, y: 1000 },
      { x: 1000, y: 1000 },
    ];
    expect(isSelfIntersecting(bowtie)).toBe(true);
  });

  it('находит контур, вернувшийся по своему ребру', () => {
    expect(
      isSelfIntersecting([
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 1000 },
        { x: 0, y: 1000 },
        { x: 0, y: 2000 },
      ]),
    ).toBe(true);
  });
});
