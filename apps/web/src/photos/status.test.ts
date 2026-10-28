import type { PhotoFit } from '@pps/model';
import { describe, expect, it } from 'vitest';
import { fitBadge, fitMessage } from './status';

const fitted = (residuals: number[]): PhotoFit => ({
  kind: 'fitted',
  toSurface: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  toPhoto: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  residuals,
});

describe('fitBadge', () => {
  it('коротко описывает каждое состояние', () => {
    expect(fitBadge(undefined)).toBe('не привязано');
    expect(fitBadge({ kind: 'incomplete', missing: 1 })).toBe('точек 3 из 4');
    expect(fitBadge({ kind: 'degenerate' })).toBe('не выпрямить');
    expect(fitBadge({ kind: 'mirrored' })).toBe('точки перепутаны');
    expect(fitBadge(fitted([0, 0, 0, 0]))).toBe('выпрямлено');
    expect(fitBadge(fitted([3, 12.4, 5, 1, 2]))).toBe('выпрямлено, ±12 мм');
  });
});

describe('fitMessage', () => {
  it('просит недостающие точки', () => {
    expect(fitMessage({ kind: 'incomplete', missing: 1 })).toMatch(/^Нужно ещё 1 точка/);
    expect(fitMessage({ kind: 'incomplete', missing: 3 })).toMatch(/^Нужно ещё 3 точки/);
  });

  it('по четырём точкам точность не видна, с пятой — невязка и худшая точка', () => {
    expect(fitMessage(fitted([0, 0, 0, 0]))).toMatch(/добавьте ещё узлы/);
    expect(fitMessage(fitted([3, 12, 5, 1, 2]))).toBe('Выпрямлено по 5 точкам, невязка до 12 мм.');
    expect(fitMessage(fitted([3, 12, 45, 1, 2]))).toMatch(/невязка до 45 мм\. Проверьте точку 3/);
  });
});
