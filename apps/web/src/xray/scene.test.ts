import { createPlumbedStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { xrayScene, type Vec3 } from './scene';
import { systemColor } from './systems';

/** Точки сцены с допуском на дробные метры. */
function expectNear(actual: readonly Vec3[] | undefined, expected: readonly Vec3[]) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((point, index) => {
    point.forEach((value, axis) => {
      expect(actual?.[index]?.[axis]).toBeCloseTo(value, 6);
    });
  });
}

describe('xrayScene', () => {
  const scene = xrayScene(createPlumbedStudioLayout());

  it('кладёт стенную трассу на плоскость стороны на высоте от чистого пола', () => {
    const riser = scene.pipes.find(({ id }) => id === 'riser');
    expect(riser?.color).toBe(systemColor('cold-water'));
    expect(riser?.radius).toBeCloseTo(0.01, 6);
    // Левая сторона южной стены — в комнате, в 100 мм от оси.
    expectNear(riser?.points, [
      [4.5, -0.06, -0.1],
      [4.5, 0.6, -0.1],
    ]);
  });

  it('кладёт напольную трассу на пол, а не в стяжку', () => {
    expectNear(scene.pipes.find(({ id }) => id === 'screed')?.points, [
      [5.9, 0.01, -1.3],
      [4.5, 0.01, -1.3],
      [4.5, 0.01, -0.1],
    ]);
  });

  it('рисует вывод крупнее трубы без диаметра', () => {
    const [washer] = scene.outlets;
    expect(scene.outlets).toHaveLength(1);
    expect(washer?.id).toBe('washer');
    expect(washer?.radius).toBeCloseTo(0.02, 6);
    expectNear(washer && [washer.at], [[4.5, 0.6, -0.1]]);
  });

  it('пропускает трассы и коллекторы стены нулевой длины', () => {
    const layout = createPlumbedStudioLayout();
    // Узел c на месте b: восточная стена схлопнулась.
    const collapsed = xrayScene({
      ...layout,
      vertices: { ...layout.vertices, c: { id: 'c', levelId: 'first', x: 6000, y: 0 } },
    });
    expect(collapsed.collectors).toEqual([]);
    expect(collapsed.pipes.map(({ id }) => id)).toEqual(['riser', 'screed']);
  });

  it('ставит короб коллектора на сторону стены вдоль её оси', () => {
    const [manifold] = scene.collectors;
    expect(manifold?.id).toBe('manifold');
    // Задняя грань короба — на плоскости стороны, короб выступает в комнату на запад.
    expectNear(manifold && [manifold.center, manifold.size], [
      [5.86, 0.6, -1.25],
      [0.5, 0.6, 0.08],
    ]);
    // Восточная стена идёт на север: в сцене это −Z, поворот X на четверть оборота.
    expect(manifold?.rotation).toBeCloseTo(Math.PI / 2, 6);
  });
});
