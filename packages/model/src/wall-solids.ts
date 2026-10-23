import { add, clipPolygonToHalfPlane, polygonArea, scale } from './geometry';
import { wallHeight } from './layout';
import type { Layout, Point, Wall } from './schema';
import { wallFrame, type WallFootprint } from './walls';

// Стена с проёмами — набор вертикальных призм, без булевых операций над сетками.
// Ось стены режется по краям проёмов на интервалы по `u`. На каждом интервале из
// контура стены вырезается полоса, а по высоте остаётся всё, что не занято проёмами:
// простенок, подоконная часть, перемычка. Крайние интервалы не ограничены, поэтому
// торцы и углы стыков из контура переходят в призмы без изменений.

/** Призма стены: контур на плане, мм, и высоты низа и верха над полом этажа, мм. */
export interface WallSolid {
  polygon: Point[];
  bottom: number;
  top: number;
}

/**
 * Площадь контура, мм², ниже которой призму не строим: отсечение по краю проёма,
 * совпавшему с торцом стены, даёт не ровно ноль, а шум float.
 */
const MIN_SOLID_AREA = 1;

interface HeightRange {
  bottom: number;
  top: number;
}

/**
 * Призмы стены по её контуру из `wallFootprints`. `topLimit` опускает верх,
 * например у срезанной стены. Пустые призмы пропускаются.
 */
export function wallSolids(
  layout: Layout,
  wall: Wall,
  footprint: WallFootprint,
  topLimit = Infinity,
): WallSolid[] {
  const frame = wallFrame(layout, wall);
  const top = Math.min(wallHeight(layout, wall), topLimit);
  const openings = Object.values(layout.openings).filter(({ wallId }) => wallId === wall.id);
  const cuts = new Set(openings.flatMap(({ offset, width }) => [offset, offset + width]));
  const solids: WallSolid[] = [];

  let from = -Infinity;
  for (const to of [...[...cuts].toSorted((a, b) => a - b), Infinity]) {
    // Края проёмов — среди разрезов, поэтому проём либо закрывает интервал целиком, либо не касается его.
    const gaps = openings
      .filter(({ offset, width }) => offset <= from && offset + width >= to)
      .map(({ sill, height }) => ({ bottom: sill, top: sill + height }));
    const polygon = clipToInterval(footprint.polygon, frame.origin, frame.direction, from, to);

    if (polygonArea(polygon) >= MIN_SOLID_AREA) {
      for (const range of solidRanges(gaps, top)) {
        solids.push({ polygon, ...range });
      }
    }
    from = to;
  }
  return solids;
}

/** Часть контура, где координата вдоль оси стены `u` лежит в `[from, to]`. */
function clipToInterval(
  polygon: readonly Point[],
  origin: Point,
  direction: Point,
  from: number,
  to: number,
): Point[] {
  let clipped = [...polygon];
  if (Number.isFinite(from)) {
    clipped = clipPolygonToHalfPlane(clipped, add(origin, scale(direction, from)), direction);
  }
  if (Number.isFinite(to)) {
    clipped = clipPolygonToHalfPlane(
      clipped,
      add(origin, scale(direction, to)),
      scale(direction, -1),
    );
  }
  return clipped;
}

/** Высоты от пола до `top`, не занятые проёмами. */
function solidRanges(gaps: readonly HeightRange[], top: number): HeightRange[] {
  const ranges: HeightRange[] = [];
  let bottom = 0;
  for (const gap of gaps.toSorted((a, b) => a.bottom - b.bottom)) {
    const rangeTop = Math.min(gap.bottom, top);
    if (rangeTop > bottom) {
      ranges.push({ bottom, top: rangeTop });
    }
    bottom = Math.max(bottom, gap.top);
  }
  if (top > bottom) {
    ranges.push({ bottom, top });
  }
  return ranges;
}
