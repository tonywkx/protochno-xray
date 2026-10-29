import type { Layout } from '@pps/model';
import { createPlumbedStudioLayout, createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { passportSheets, type Sheet } from './sheets';

/** Лист паспорта сантехнической студии по номеру. */
function sheetAt(index: number): Sheet {
  const sheet = passportSheets(createPlumbedStudioLayout()).sheets[index];
  if (!sheet) {
    throw new Error(`Нет листа ${String(index)}`);
  }
  return sheet;
}

describe('passportSheets', () => {
  it('план этажа, затем грани с трассами, выводами и коллекторами', () => {
    const { sheets } = passportSheets(createPlumbedStudioLayout());
    expect(sheets.map(({ kind, title }) => [kind, title])).toEqual([
      ['plan', 'План пола · 1 этаж'],
      ['wall', 'С1 · Стена 5800 мм · Кухня-гостиная'],
      ['wall', 'С2 · Стена 3800 мм · Кухня-гостиная'],
    ]);
  });

  it('пустые грани не попадают в паспорт', () => {
    const { sheets, legend } = passportSheets(createStudioLayout());
    expect(sheets.map(({ kind }) => kind)).toEqual(['plan']);
    expect(legend).toEqual([]);
  });

  it('на плане — стены, комнаты с площадью, метки граней и размеры трасс до стен', () => {
    const { drawing } = sheetAt(0);
    expect(drawing.walls.some(({ solid }) => solid)).toBe(true);
    expect(drawing.walls.some(({ solid }) => !solid)).toBe(true);
    expect(drawing.routes).toHaveLength(1);
    expect(drawing.labels.filter(({ mark }) => mark).map(({ lines }) => lines)).toEqual([
      ['С1'],
      ['С2'],
    ]);
    expect(drawing.labels.find(({ mark }) => !mark)?.lines[0]).toBe('Кухня-гостиная');
    // Точка трассы в стяжке у восточной стены: до неё 6000 − 100 − 5900 = 0, размер не нужен,
    // а до южной — 1300 − 100.
    expect(drawing.dimensions.map(({ value }) => value)).toContain(1200);
    // Метка южной грани — в комнате, над стеной.
    const south = drawing.labels.find(({ lines }) => lines[0] === 'С1');
    expect(south?.at.y).toBeGreaterThan(100);
  });

  it('на грани — трассы, вывод и размеры от угла и пола', () => {
    const { drawing } = sheetAt(1);
    expect(drawing.outlines).toHaveLength(1);
    expect(drawing.routes[0]?.points).toEqual([
      { x: 1400, y: -60 },
      { x: 1400, y: 600 },
    ]);
    expect(drawing.outlets).toEqual([
      { at: { x: 1400, y: 600 }, system: 'cold-water', name: 'Стиральная машина' },
    ]);
    // Лицом к южной стене левый угол — у восточной: s = 5900 − 4500. Размеры от него и от пола.
    expect(drawing.dimensions.map(({ value }) => value).toSorted((a, b) => a - b)).toEqual([
      -60, 600, 1400,
    ]);
    // Труба в стяжке ниже пола тоже в рамке листа.
    expect(drawing.bounds.minY).toBeLessThan(-60);
  });

  it('коллектор — прямоугольником с системами', () => {
    const wall = sheetAt(2);
    expect(wall.drawing.collectors).toEqual([
      {
        corners: expect.any(Array) as unknown,
        systems: ['cold-water', 'hot-water'],
        name: undefined,
      },
    ]);
    expect(wall.drawing.dimensions.length).toBeGreaterThan(0);
  });

  it('легенда — системы объекта с диаметрами', () => {
    const layout: Layout = createPlumbedStudioLayout();
    const { legend } = passportSheets(layout);
    expect(legend.map(({ label, diameters }) => [label, diameters])).toEqual([
      ['ХВС', [20]],
      ['ГВС', []],
    ]);
  });
});
