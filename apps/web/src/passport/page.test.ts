import { describe, expect, it } from 'vitest';
import { fitDrawing, fitImage, PT_PER_MM } from './page';

const area = { x: 10, y: 20, width: 500, height: 300 };

describe('fitDrawing', () => {
  it('берёт самый крупный круглый масштаб, в который влезает чертёж', () => {
    // 6 × 3 м: в 1:25 это 240 × 120 мм бумаги, а поле — около 176 × 106 мм.
    const fit = fitDrawing({ minX: 0, minY: 0, maxX: 6000, maxY: 3000 }, area);
    expect(fit.denominator).toBe(50);
    expect(fit.scale).toBeCloseTo(PT_PER_MM / 50);
  });

  it('ставит чертёж по центру поля', () => {
    const fit = fitDrawing({ minX: -1000, minY: 500, maxX: 1000, maxY: 1500 }, area);
    const center = fit.toPage({ x: 0, y: 1000 });
    expect(center.x).toBeCloseTo(area.x + area.width / 2);
    expect(center.y).toBeCloseTo(area.y + area.height / 2);
  });

  it('за пределами 1:200 подбирает масштаб по полю', () => {
    const fit = fitDrawing({ minX: 0, minY: 0, maxX: 60_000, maxY: 1000 }, area);
    expect(fit.denominator).toBeGreaterThan(200);
    const right = fit.toPage({ x: 60_000, y: 0 });
    expect(right.x).toBeLessThanOrEqual(area.x + area.width);
  });
});

describe('fitImage', () => {
  it('вписывает картинку с сохранением пропорций по центру', () => {
    expect(fitImage(1000, 1000, area)).toEqual({ x: 110, y: 20, width: 300, height: 300 });
  });
});
