import { describe, expect, it } from 'vitest';
import { faceToWall, wallFace, wallToFace } from './faces';
import { createStudioLayout, createWallLayout } from './test-fixtures';

/** Стена p–r вдоль оси X, разделённая узлом q. Перегородка q–s уходит вниз, на правую сторону. */
function createCorridor(second: [start: string, end: string, thickness?: number] = ['q', 'r']) {
  return createWallLayout(
    { p: [0, 0], q: [3000, 0], r: [6000, 0], s: [3000, -2000] },
    { first: ['p', 'q'], second, partition: ['q', 's'] },
  );
}

describe('wallFace', () => {
  it('на внутренней грани комнаты отсчитывает от угла, а не от узла', () => {
    // Внутри студии — левая сторона южной стены. Лицом к ней левый угол на востоке.
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(face).toEqual({
      parts: [{ wallId: 'south', side: 'left', start: 0, length: 5800, u: 5900, direction: -1 }],
      length: 5800,
    });
  });

  it('на внешней грани угол дальше узла, а левый угол — у начального узла', () => {
    const face = wallFace(createStudioLayout(), 'south', 'right');
    expect(face).toEqual({
      parts: [{ wallId: 'south', side: 'right', start: 0, length: 6200, u: -100, direction: 1 }],
      length: 6200,
    });
  });

  it('продолжается через узел, в который стена упирается с другой стороны', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    expect(face).toEqual({
      parts: [
        { wallId: 'second', side: 'left', start: 0, length: 3000, u: 3000, direction: -1 },
        { wallId: 'first', side: 'left', start: 3000, length: 3000, u: 3000, direction: -1 },
      ],
      length: 6000,
    });
  });

  it('кончается в углу, где стена упирается с той же стороны', () => {
    const face = wallFace(createCorridor(), 'first', 'right');
    expect(face).toEqual({
      parts: [{ wallId: 'first', side: 'right', start: 0, length: 2900, u: 0, direction: 1 }],
      length: 2900,
    });
  });

  it('переходит на другую сторону соседней стены, направленной навстречу', () => {
    const face = wallFace(createCorridor(['r', 'q']), 'first', 'left');
    expect(face.parts).toEqual([
      { wallId: 'second', side: 'right', start: 0, length: 3000, u: 0, direction: 1 },
      { wallId: 'first', side: 'left', start: 3000, length: 3000, u: 3000, direction: -1 },
    ]);
  });

  it('кончается на смене толщины: там выступ', () => {
    const face = wallFace(createCorridor(['q', 'r', 300]), 'first', 'left');
    expect(face.parts.map(({ wallId }) => wallId)).toEqual(['first']);
  });
});

describe('замеры по грани', () => {
  it('переводят расстояние от левого угла в u стены и обратно', () => {
    const face = wallFace(createCorridor(), 'first', 'left');
    expect(faceToWall(face, 1000)).toEqual({ wallId: 'second', side: 'left', u: 2000 });
    expect(faceToWall(face, 4000)).toEqual({ wallId: 'first', side: 'left', u: 2000 });
    expect(wallToFace(face, 'first', 'left', 2000)).toBe(4000);
    expect(wallToFace(face, 'second', 'left', 2000)).toBe(1000);
  });

  it('за краями грани продолжают крайний участок', () => {
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(faceToWall(face, -50)).toEqual({ wallId: 'south', side: 'left', u: 5950 });
    expect(faceToWall(face, 6000)).toEqual({ wallId: 'south', side: 'left', u: -100 });
  });

  it('не переводят точку стороны, которой нет в грани', () => {
    const face = wallFace(createStudioLayout(), 'south', 'left');
    expect(wallToFace(face, 'south', 'right', 1000)).toBeUndefined();
  });
});
