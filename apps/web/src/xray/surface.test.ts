import { createPlumbedStudioLayout, createWallLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { markupOfPhoto, markupView, pickMarkup, toWallPoint } from './surface';
import { systemLabel } from './systems';

describe('pickMarkup', () => {
  it('у стены выбирает её грань, внутри комнаты — её пол', () => {
    const layout = createPlumbedStudioLayout();
    expect(pickMarkup(layout, 'first', { x: 3000, y: 250 })).toEqual({
      surface: 'wall',
      wallId: 'south',
      side: 'left',
    });
    expect(pickMarkup(layout, 'first', { x: 3000, y: 2000 })).toEqual({
      surface: 'floor',
      levelId: 'first',
      roomId: 'studio',
    });
  });
});

describe('markupOfPhoto', () => {
  it('ведёт фото стены на её грань, фото пола — в комнату под точками', () => {
    const layout = createPlumbedStudioLayout();
    expect(
      markupOfPhoto(layout, { surface: 'wall', wallId: 'east', side: 'left', points: [] }),
    ).toEqual({ surface: 'wall', wallId: 'east', side: 'left' });
    const at = { x: 3000, y: 2000 };
    expect(
      markupOfPhoto(layout, {
        surface: 'floor',
        levelId: 'first',
        points: [{ pixel: { x: 0, y: 0 }, at }],
      }),
    ).toEqual({ surface: 'floor', levelId: 'first', roomId: 'studio' });
    expect(
      markupOfPhoto(layout, { surface: 'floor', levelId: 'first', points: [] }),
    ).toBeUndefined();
  });
});

describe('markupView', () => {
  it('на грани показывает трассы и выводы в замерах от левого угла', () => {
    const layout = createPlumbedStudioLayout();
    const view = markupView(layout, { surface: 'wall', wallId: 'south', side: 'left' });
    expect(view?.outline[2]).toEqual({ x: 5800, y: 2700 });
    expect(view?.routes.map(({ route, points }) => [route.id, points])).toEqual([
      [
        'riser',
        [
          { x: 1400, y: -60 },
          { x: 1400, y: 600 },
        ],
      ],
    ]);
    expect(view?.outlets.map(({ outlet, at }) => [outlet.id, at])).toEqual([
      ['washer', { x: 1400, y: 600 }],
    ]);
  });

  it('на полу показывает трассы этажа и контур комнаты', () => {
    const view = markupView(createPlumbedStudioLayout(), {
      surface: 'floor',
      levelId: 'first',
      roomId: 'studio',
    });
    expect(view?.routes.map(({ route }) => route.id)).toEqual(['screed']);
    expect(view?.outlets).toEqual([]);
    expect(view?.wall).toBeUndefined();
  });

  it('без стены или комнаты развёртки нет', () => {
    const layout = createPlumbedStudioLayout();
    expect(markupView(layout, { surface: 'wall', wallId: 'gone', side: 'left' })).toBeUndefined();
    expect(
      markupView(layout, { surface: 'floor', levelId: 'first', roomId: 'gone' }),
    ).toBeUndefined();
  });
});

describe('toWallPoint', () => {
  it('переводит точку развёртки в u своей стены, в целых мм', () => {
    const view = markupView(createPlumbedStudioLayout(), {
      surface: 'wall',
      wallId: 'south',
      side: 'left',
    });
    const face = view?.wall?.face;
    expect(face && toWallPoint(face, 'south', 'left', { x: 1400.4, y: 300.6 })).toEqual({
      u: 4500,
      v: 301,
    });
  });
});

describe('toWallPoint на грани из двух стен', () => {
  it('не уводит точку за край своей стены', () => {
    const layout = createWallLayout(
      { p: [0, 0], q: [3000, 0], r: [6000, 0], s: [3000, -2000] },
      { first: ['p', 'q'], second: ['q', 'r'], partition: ['q', 's'] },
    );
    const face = markupView(layout, { surface: 'wall', wallId: 'first', side: 'left' })?.wall?.face;
    // Слева на грани — стена second до 3000 мм, дальше first.
    expect(face && toWallPoint(face, 'second', 'left', { x: 4000, y: 500 })).toEqual({
      u: 0,
      v: 500,
    });
    expect(face && toWallPoint(face, 'first', 'left', { x: 4000, y: 500 })).toEqual({
      u: 2000,
      v: 500,
    });
  });
});

describe('systemLabel', () => {
  it('подписывает систему и диаметр', () => {
    expect(systemLabel('cold-water', 20)).toBe('ХВС ⌀20');
    expect(systemLabel('sewer')).toBe('Канализация');
  });
});
