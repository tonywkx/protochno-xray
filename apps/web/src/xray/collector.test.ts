import { getEntity, wallFace } from '@pps/model';
import { createPlumbedStudioLayout, createWallLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { collectorRect, placeCollector, rectCorners } from './collector';

/** Стена p–r вдоль оси X, разделённая узлом q; перегородка q–s — с правой стороны. */
function corridorFace() {
  const layout = createWallLayout(
    { p: [0, 0], q: [3000, 0], r: [6000, 0], s: [3000, -2000] },
    { first: ['p', 'q'], second: ['q', 'r'], partition: ['q', 's'] },
  );
  return wallFace(layout, 'first', 'left');
}

describe('collectorRect', () => {
  it('переводит отступ от начального узла в отступ от левого угла грани', () => {
    const layout = createPlumbedStudioLayout();
    // Лицом к восточной стене левый угол на севере: `u` убывает слева направо.
    const face = wallFace(layout, 'east', 'left');
    expect(collectorRect(face, getEntity(layout.collectors, 'manifold'))).toEqual({
      left: 2400,
      right: 2900,
      bottom: 300,
      top: 900,
    });
  });

  it('не находит коллектор чужой грани', () => {
    const layout = createPlumbedStudioLayout();
    const face = wallFace(layout, 'south', 'left');
    expect(collectorRect(face, getEntity(layout.collectors, 'manifold'))).toBeUndefined();
  });
});

describe('placeCollector', () => {
  it('обратен collectorRect', () => {
    const layout = createPlumbedStudioLayout();
    const face = wallFace(layout, 'east', 'left');
    const { wallId, side, offset, width, elevation, height } = getEntity(
      layout.collectors,
      'manifold',
    );
    expect(placeCollector(face, { x: 2900, y: 900 }, { x: 2400, y: 300 })).toEqual({
      wallId,
      side,
      offset,
      width,
      elevation,
      height,
    });
  });

  it('держит прямоугольник на стене первого угла и над чистым полом', () => {
    expect(placeCollector(corridorFace(), { x: 3500, y: -50 }, { x: 2500, y: 600 })).toEqual({
      wallId: 'first',
      side: 'left',
      offset: 2500,
      width: 500,
      elevation: 0,
      height: 600,
    });
  });

  it('оставляет стену, заданную явно, даже если угол на стыке', () => {
    expect(
      placeCollector(corridorFace(), { x: 3000, y: 0 }, { x: 3500, y: 400 }, undefined, {
        wallId: 'second',
        side: 'left',
      }),
    ).toBeUndefined();
  });

  it('не поднимает коллектор выше потолка', () => {
    expect(
      placeCollector(corridorFace(), { x: 3500, y: 2000 }, { x: 4000, y: 3100 }, 2700),
    ).toMatchObject({ elevation: 2000, height: 700 });
  });

  it('не ставит вырожденный прямоугольник', () => {
    expect(
      placeCollector(corridorFace(), { x: 3500, y: 100 }, { x: 3500, y: 600 }),
    ).toBeUndefined();
  });
});

describe('rectCorners', () => {
  it('обходит углы против часовой стрелки от левого нижнего', () => {
    expect(rectCorners({ left: 0, right: 2, bottom: 0, top: 1 })).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 0, y: 1 },
    ]);
  });
});
