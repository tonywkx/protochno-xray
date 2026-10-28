import { roomInnerPolygon, type Layout, type Point } from '@pps/model';
import { roomTitle } from '../editor/rooms';

// Узлы, к которым ставят опорные точки фото: пересечения вертикалей и горизонталей
// с известными координатами из чек-листа съёмки (docs/xray/capture-checklist.md).

/** Значения со скотча у левого угла стены, мм. Хранятся только в редакторе (ADR 0006). */
export interface Tape {
  /** Высота метровой линии над чистым полом. */
  line: number;
  /** От линии вверх до потолка. */
  ceiling?: number;
  /** От линии вниз до плиты пола. */
  slab?: number;
  /** Длина грани по линии от угла до угла: сверяется с моделью. */
  length?: number;
}

/** Узел на развёртке: на стене (s, v), на полу (x, y) плана, мм. */
export interface Target {
  at: Point;
  label: string;
}

/** Метровая линия по чек-листу — 1000 мм от чистого пола. */
export const DEFAULT_LINE = 1000;

/** Шаг вертикалей по лазеру от левого угла. */
const VERTICAL_STEP = 1000;

/** Вертикаль ближе этого к правому углу не рисуем: узлы слиплись бы. */
const MIN_NODE_GAP = 100;

/** Расхождение скотча с моделью, после которого стоит перепроверить, мм. */
export const TAPE_TOLERANCE = 30;

/** Узлы развёртки грани длиной `faceLength`: углы и вертикали через метр × линии со скотча. */
export function wallTargets(faceLength: number, tape: Tape): Target[] {
  const verticals = [{ s: 0, label: 'Левый угол' }];
  for (let s = VERTICAL_STEP; s <= faceLength - MIN_NODE_GAP; s += VERTICAL_STEP) {
    verticals.push({ s, label: `Вертикаль ${String(s)}` });
  }
  verticals.push({ s: faceLength, label: 'Правый угол' });

  return verticals.flatMap(({ s, label }) =>
    tapeLines(tape).map((line) => ({ at: { x: s, y: line.v }, label: `${label} · ${line.label}` })),
  );
}

/** Горизонтали со скотча: метровая линия, потолок и плита, если их высоты известны. */
export function tapeLines(tape: Tape): { v: number; label: string }[] {
  const lines = [{ v: tape.line, label: 'линия' }];
  if (tape.ceiling !== undefined) {
    lines.push({ v: tape.line + tape.ceiling, label: 'потолок' });
  }
  if (tape.slab !== undefined) {
    lines.push({ v: tape.line - tape.slab, label: 'плита' });
  }
  return lines;
}

/** Углы комнат этажа у пола — по внутренним контурам. */
export function floorTargets(layout: Layout, levelId: string): Target[] {
  return Object.values(layout.rooms).flatMap((room) => {
    const vertex = layout.vertices[room.boundary[0] ?? ''];
    if (vertex?.levelId !== levelId) {
      return [];
    }
    return roomInnerPolygon(layout, room).map((at, index) => ({
      at,
      label: `${roomTitle(room)} · угол ${String(index + 1)}`,
    }));
  });
}

/**
 * Скотч, при котором уже поставленные точки `(s, v)` стоят на узлах: при повторном открытии.
 * Выше линии — потолок, ниже — плита. Без точек выше линии потолок берётся из модели.
 */
export function guessTape(points: readonly Point[], wallHeight: number): Tape {
  const heights = points.map(({ y }) => y);
  const line = DEFAULT_LINE;
  const top = Math.max(...heights.filter((v) => v > line));
  const bottom = Math.min(...heights.filter((v) => v < line));
  return {
    line,
    ceiling: Number.isFinite(top) ? top - line : wallHeight - line,
    ...(Number.isFinite(bottom) && { slab: line - bottom }),
  };
}

/** Где скотч расходится с моделью больше допуска: длина грани и высота потолка. */
export function tapeWarnings(faceLength: number, wallHeight: number, tape: Tape): string[] {
  const warnings: string[] = [];
  if (tape.length !== undefined && Math.abs(tape.length - faceLength) > TAPE_TOLERANCE) {
    warnings.push(
      `Длина грани в модели ${String(Math.round(faceLength))} мм, на скотче ${String(tape.length)} мм: проверьте стены и их толщины.`,
    );
  }
  const ceiling = tape.ceiling === undefined ? undefined : tape.line + tape.ceiling;
  if (ceiling !== undefined && Math.abs(ceiling - wallHeight) > TAPE_TOLERANCE) {
    warnings.push(
      `Потолок по скотчу на ${String(ceiling)} мм, в модели ${String(wallHeight)} мм: проверьте высоту этажа.`,
    );
  }
  return warnings;
}
