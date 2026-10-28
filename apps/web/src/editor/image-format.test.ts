import { describe, expect, it } from 'vitest';
import { isHeif } from './image-format';

/** Начало файла ISO BMFF: размер блока, `ftyp` и основной бренд. */
function header(brand: string): Uint8Array {
  return new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`)]);
}

describe('isHeif', () => {
  it.each(['heic', 'heix', 'mif1', 'hevc'])('узнаёт HEIF с брендом %s', (brand) => {
    expect(isHeif(header(brand))).toBe(true);
  });

  it('не путает с AVIF, JPEG и коротким файлом', () => {
    expect(isHeif(header('avif'))).toBe(false);
    expect(
      isHeif(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])),
    ).toBe(false);
    expect(isHeif(header('heic').subarray(0, 8))).toBe(false);
  });
});
