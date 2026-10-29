import { addRectRoom, applyPatch, type Layout } from '@pps/model';
import { describe, expect, it } from 'vitest';
import { createEmptyLayout } from './new-plan';
import { placeRect } from './rect-place';

/** Комната 3 × 4 м в начале координат со стенами 200 мм. */
function withRoom(): Layout {
  let counter = 0;
  const context = { newId: () => `n${String(++counter)}` };
  const layout = createEmptyLayout(context);
  const command = addRectRoom({
    levelId: 'n1',
    inner: { x: 0, y: 0, width: 3000, depth: 4000 },
    thickness: 200,
    kind: 'bedroom',
  });
  return applyPatch(layout, command(layout, context));
}

const size = { width: 2000, depth: 2000 };

describe('placeRect', () => {
  it('без стен рядом ставит прямоугольник центром под курсор', () => {
    expect(placeRect(withRoom(), 'n1', { x: 10_000, y: 10_000 }, size, 150, 'room')).toEqual({
      x: 9000,
      y: 9000,
      ...size,
    });
  });

  it('прилипает к внешней грани стены и выравнивается по низу соседа', () => {
    // Левый край у 3150 — в 50 мм от внешней грани 3200; низ у −40 — в 40 мм от чистого пола 0.
    const placed = placeRect(withRoom(), 'n1', { x: 4150, y: 960 }, size, 150, 'room');
    expect(placed).toEqual({ x: 3200, y: 0, ...size });
  });

  it('пристройка прилипает к внутренней грани, а не к ближней внешней', () => {
    // Левый край у 3150: до внешней грани 3200 ближе, чем до внутренней 3000.
    const placed = placeRect(withRoom(), 'n1', { x: 4150, y: 2000 }, size, 200, 'extend');
    expect(placed.x).toBe(3000);
  });

  it('не прилипает дальше радиуса', () => {
    const placed = placeRect(withRoom(), 'n1', { x: 4500, y: 2000 }, size, 150, 'room');
    expect(placed.x).toBe(3500);
  });
});
