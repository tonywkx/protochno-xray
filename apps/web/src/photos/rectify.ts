import type { Homography } from '@pps/model';

// Выпрямление фото (ADR 0006): каждый пиксель развёртки берётся из своей точки фото.
// Считаем на процессоре, а не CSS-перспективой: в кадре фото пола бывает линия горизонта,
// за которой точки уходят позади камеры, и CSS рисует их вывернутыми.

/** Картинка RGBA по строкам сверху вниз, как ImageData. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * Развёртка `width × height`: пиксель (i, j) — точка `toSource(i + ½, j + ½)` исходника,
 * билинейно. Пиксель (k, l) исходника занимает квадрат [k, k + 1] × [l, l + 1].
 * За краем исходника и позади камеры (`w ≤ 0`) — прозрачно.
 */
export function rectify(
  source: Raster,
  toSource: Homography,
  width: number,
  height: number,
): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = toSource;
  const lastX = source.width - 1;
  const lastY = source.height - 1;
  const pixels = source.data;

  for (let j = 0; j < height; j++) {
    const y = j + 0.5;
    for (let i = 0; i < width; i++) {
      const x = i + 0.5;
      const w = h6 * x + h7 * y + h8;
      if (w <= 0) {
        continue;
      }
      // От центров пикселей исходника: центр (k, l) — в точке (k + ½, l + ½).
      const sx = (h0 * x + h1 * y + h2) / w - 0.5;
      const sy = (h3 * x + h4 * y + h5) / w - 0.5;
      if (!(sx >= -0.5 && sy >= -0.5 && sx <= lastX + 0.5 && sy <= lastY + 0.5)) {
        continue;
      }
      // У самого края соседа нет: берём краевой пиксель.
      const cx = Math.min(Math.max(sx, 0), lastX);
      const cy = Math.min(Math.max(sy, 0), lastY);
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(x0 + 1, lastX);
      const y1 = Math.min(y0 + 1, lastY);
      const fx = cx - x0;
      const fy = cy - y0;
      const a = (y0 * source.width + x0) * 4;
      const b = (y0 * source.width + x1) * 4;
      const c = (y1 * source.width + x0) * 4;
      const d = (y1 * source.width + x1) * 4;
      const out = (j * width + i) * 4;
      for (let channel = 0; channel < 4; channel++) {
        const top =
          (pixels[a + channel] as number) * (1 - fx) + (pixels[b + channel] as number) * fx;
        const bottom =
          (pixels[c + channel] as number) * (1 - fx) + (pixels[d + channel] as number) * fx;
        data[out + channel] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { width, height, data };
}
