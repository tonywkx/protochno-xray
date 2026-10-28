import { createStudioLayout } from '@pps/model/fixtures';
import { describe, expect, it } from 'vitest';
import { floorTargets, guessTape, tapeWarnings, wallTargets } from './targets';

describe('wallTargets', () => {
  it('пересекает углы и вертикали через метр с линией, потолком и плитой', () => {
    const targets = wallTargets(3240, { line: 1000, ceiling: 1720, slab: 1080 });
    expect(new Set(targets.map(({ at }) => at.x))).toEqual(new Set([0, 1000, 2000, 3000, 3240]));
    expect(new Set(targets.map(({ at }) => at.y))).toEqual(new Set([1000, 2720, -80]));
    expect(targets).toHaveLength(15);
    expect(targets[0]).toEqual({ at: { x: 0, y: 1000 }, label: 'Левый угол · линия' });
    expect(targets.at(-1)).toEqual({ at: { x: 3240, y: -80 }, label: 'Правый угол · плита' });
  });

  it('без вертикали вплотную к правому углу и без незаданных линий', () => {
    const targets = wallTargets(3050, { line: 1100 });
    expect(targets.map(({ at }) => at)).toEqual([
      { x: 0, y: 1100 },
      { x: 1000, y: 1100 },
      { x: 2000, y: 1100 },
      { x: 3050, y: 1100 },
    ]);
  });
});

describe('floorTargets', () => {
  it('отдаёт углы комнат этажа по внутреннему контуру', () => {
    const targets = floorTargets(createStudioLayout(), 'first');
    expect(targets.map(({ at }) => at)).toEqual([
      { x: 100, y: 3900 },
      { x: 100, y: 100 },
      { x: 5900, y: 100 },
      { x: 5900, y: 3900 },
    ]);
    expect(targets[0]?.label).toBe('Кухня-гостиная · угол 1');
    expect(floorTargets(createStudioLayout(), 'attic')).toEqual([]);
  });
});

describe('guessTape', () => {
  it('восстанавливает скотч по точкам над линией и под ней', () => {
    const points = [
      { x: 0, y: 2720 },
      { x: 0, y: 1000 },
      { x: 3240, y: -80 },
    ];
    expect(guessTape(points, 2700)).toEqual({ line: 1000, ceiling: 1720, slab: 1080 });
  });

  it('без точек берёт потолок из модели, плиту не знает', () => {
    expect(guessTape([], 2700)).toEqual({ line: 1000, ceiling: 1700 });
  });
});

describe('tapeWarnings', () => {
  it('молчит в пределах допуска и предупреждает о расхождении длины и потолка', () => {
    expect(tapeWarnings(3240, 2700, { line: 1000, ceiling: 1720, length: 3215 })).toEqual([]);
    expect(tapeWarnings(3240, 2700, { line: 1000, ceiling: 1650, length: 3200 })).toEqual([
      'Длина грани в модели 3240 мм, на скотче 3200 мм: проверьте стены и их толщины.',
      'Потолок по скотчу на 2650 мм, в модели 2700 мм: проверьте высоту этажа.',
    ]);
  });
});
