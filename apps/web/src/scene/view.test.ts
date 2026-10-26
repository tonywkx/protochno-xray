import { createStudioLayout, createWallLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { fitZoom, layoutBounds, planViewDirection } from './view';

describe('layoutBounds', () => {
  it('берёт центр и радиус по узлам, верх — по самому высокому этажу', () => {
    const layout = createStudioLayout();
    layout.levels.second = { id: 'second', name: '2 этаж', elevation: 3000, height: 2500 };
    expect(layoutBounds(layout)).toEqual({
      center: { x: 3000, y: 2000 },
      radius: Math.hypot(6000, 4000) / 2,
      top: 5500,
    });
  });

  it('учитывает подложку: картинка шире стен', () => {
    const layout = createStudioLayout();
    layout.underlays.plan = {
      id: 'plan',
      levelId: 'first',
      image: 'image',
      width: 1000,
      height: 500,
      origin: { x: -2000, y: 4000 },
      scale: 10,
    };
    expect(layoutBounds(layout)).toMatchObject({
      center: { x: 3000, y: 1500 },
      radius: Math.hypot(10_000, 5000) / 2,
    });
  });

  it('у раскладки без узлов нулевой радиус', () => {
    expect(layoutBounds(createWallLayout({}, {}))).toEqual({
      center: { x: 0, y: 0 },
      radius: 0,
      top: 2700,
    });
  });
});

describe('fitZoom', () => {
  it('вписывает диаметр в меньшую сторону окна с полями', () => {
    expect(fitZoom({ width: 1200, height: 800 }, 4)).toBeCloseTo((800 * 0.85) / 8);
  });
});

describe('planViewDirection', () => {
  it('переводит взгляд камеры с юго-востока сцены в северо-западный на плане', () => {
    // Камера над точкой (+x, +z) смотрит в начало координат; +z сцены — юг плана.
    const direction = planViewDirection({ x: -1, z: -1 });
    expect(direction.x).toBeCloseTo(-Math.SQRT1_2);
    expect(direction.y).toBeCloseTo(Math.SQRT1_2);
  });
});
