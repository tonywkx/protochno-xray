import {
  dot,
  subtract,
  wallFrame,
  getEntity,
  type Layout,
  type Opening,
  type OpeningDraft,
  type Point,
} from '@pps/model';

export type OpeningKind = Opening['kind'];

/** Размеры проёма по умолчанию, мм: дверь и проход в рост, окно с подоконником как в новостройках. */
const OPENING_SIZES: Readonly<Record<OpeningKind, { height: number; sill: number }>> = {
  door: { height: 2100, sill: 0 },
  window: { height: 1500, sill: 900 },
  passage: { height: 2100, sill: 0 },
};

/**
 * Проём по двум точкам у стены: их проекции на ось стены — края проёма.
 * У двери петли у первой точки, а полотно открывается на сторону стены, где лежит вторая.
 * Undefined, если проекции совпали.
 */
export function openingDraft(
  layout: Layout,
  wallId: string,
  kind: OpeningKind,
  first: Point,
  second: Point,
): OpeningDraft | undefined {
  const frame = wallFrame(layout, getEntity(layout.walls, wallId));
  // Конец проёма не выходит за стену и после округления.
  const along = (point: Point) =>
    Math.min(
      Math.max(Math.round(dot(subtract(point, frame.origin), frame.direction)), 0),
      Math.floor(frame.length),
    );
  const [a, b] = [along(first), along(second)];
  if (a === b) {
    return undefined;
  }
  const base = { wallId, offset: Math.min(a, b), width: Math.abs(b - a), ...OPENING_SIZES[kind] };
  if (kind !== 'door') {
    return { ...base, kind };
  }
  return {
    ...base,
    kind,
    hinge: a < b ? 'start' : 'end',
    swing: dot(subtract(second, frame.origin), frame.leftNormal) >= 0 ? 'left' : 'right',
  };
}
