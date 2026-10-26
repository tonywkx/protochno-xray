import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { openingDraft } from './opening-draft';

// Южная стена студии идёт от a (0, 0) к b (6000, 0), левая сторона — внутрь, на север.
describe('openingDraft', () => {
  it('ставит края проёма в проекции точек на ось стены', () => {
    expect(
      openingDraft(
        createStudioLayout(),
        'south',
        'window',
        { x: 3500, y: 80 },
        { x: 4700, y: -60 },
      ),
    ).toEqual({
      wallId: 'south',
      kind: 'window',
      offset: 3500,
      width: 1200,
      height: 1500,
      sill: 900,
    });
  });

  it('у двери петли у первой точки, полотно — на сторону второй', () => {
    const layout = createStudioLayout();
    expect(
      openingDraft(layout, 'south', 'door', { x: 1000, y: 0 }, { x: 1900, y: 300 }),
    ).toMatchObject({ offset: 1000, width: 900, hinge: 'start', swing: 'left' });
    expect(
      openingDraft(layout, 'south', 'door', { x: 1900, y: 0 }, { x: 1000, y: -300 }),
    ).toMatchObject({ offset: 1000, width: 900, hinge: 'end', swing: 'right' });
  });

  it('не выпускает проём за концы стены', () => {
    expect(
      openingDraft(createStudioLayout(), 'south', 'passage', { x: -500, y: 0 }, { x: 800, y: 0 }),
    ).toMatchObject({ offset: 0, width: 800 });
  });

  it('не ставит проём нулевой ширины', () => {
    expect(
      openingDraft(createStudioLayout(), 'south', 'door', { x: 1000, y: 0 }, { x: 1000, y: 500 }),
    ).toBeUndefined();
  });
});
