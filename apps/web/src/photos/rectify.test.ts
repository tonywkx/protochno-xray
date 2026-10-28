import type { Homography } from '@pps/model';
import { describe, expect, it } from 'vitest';
import { rectify, type Raster } from './rectify';

/** Серая картинка в одну строку: яркость пикселей по порядку, непрозрачная. */
function row(values: readonly number[]): Raster {
  return {
    width: values.length,
    height: 1,
    data: new Uint8ClampedArray(values.flatMap((value) => [value, value, value, 255])),
  };
}

/** Яркость и прозрачность пикселей результата. */
function pixels({ data }: Raster): [number, number][] {
  const result: [number, number][] = [];
  for (let index = 0; index < data.length; index += 4) {
    result.push([data[index] as number, data[index + 3] as number]);
  }
  return result;
}

const IDENTITY: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1];

describe('rectify', () => {
  it('тождественная гомография копирует картинку', () => {
    const source = row([10, 20, 30]);
    expect(rectify(source, IDENTITY, 3, 1).data).toEqual(source.data);
  });

  it('сдвиг: за краем исходника прозрачно', () => {
    const shifted = rectify(row([10, 20, 30]), [1, 0, 1, 0, 1, 0, 0, 0, 1], 3, 1);
    expect(pixels(shifted)).toEqual([
      [20, 255],
      [30, 255],
      [0, 0],
    ]);
  });

  it('увеличение вдвое интерполирует между пикселями, у края берёт краевой', () => {
    const doubled = rectify(row([0, 200]), [0.5, 0, 0, 0, 0.5, 0, 0, 0, 1], 4, 1);
    expect(pixels(doubled)).toEqual([
      [0, 255],
      [50, 255],
      [150, 255],
      [200, 255],
    ]);
  });

  it('точки позади камеры прозрачны', () => {
    expect(pixels(rectify(row([10, 20]), [1, 0, 0, 0, 1, 0, 0, 0, -1], 2, 1))).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('перспектива: однородные координаты делятся на w', () => {
    // w = 2 во всей строке — как уменьшение вдвое.
    const halved = rectify(row([0, 100, 200, 250]), [2, 0, 0, 0, 2, 0, 0, 0, 1], 2, 1);
    const perspective = rectify(row([0, 100, 200, 250]), [4, 0, 0, 0, 4, 0, 0, 0, 2], 2, 1);
    expect(perspective.data).toEqual(halved.data);
  });
});
