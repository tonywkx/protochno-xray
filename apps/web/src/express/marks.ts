import type { PhotoMark } from '@pps/model';
import { systemColor } from '../xray/systems';

export async function renderShot(
  canvas: HTMLCanvasElement,
  file: Blob,
  marks: PhotoMark[],
  side = 1600,
) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = side / Math.max(bitmap.width, bitmap.height);
    const w = (canvas.width = Math.max(1, Math.round(bitmap.width * scale)));
    const h = (canvas.height = Math.max(1, Math.round(bitmap.height * scale)));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Недостаточно памяти для обработки снимка');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    const unit = side / 400;
    ctx.font = 'bold ' + String(14 * unit) + 'px system-ui';
    ctx.textBaseline = 'middle';
    ctx.lineCap = 'round';
    for (const { from, to, kind, label, system } of marks) {
      const x = from.x * w,
        y = from.y * h,
        u = to.x * w,
        v = to.y * h;
      const color = systemColor(system);
      if (kind !== 'text') {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(u, v);
        const angle = Math.atan2(v - y, u - x);
        const head = (a: number, b: number, r: number) => {
          for (const offset of [-0.5, 0.5]) {
            ctx.moveTo(a, b);
            ctx.lineTo(a - 10 * unit * Math.cos(r + offset), b - 10 * unit * Math.sin(r + offset));
          }
        };
        head(u, v, angle);
        if (kind === 'size') head(x, y, angle + Math.PI);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 5 * unit;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3 * unit;
        ctx.stroke();
      }
      if (label) {
        const width = Math.min(w, ctx.measureText(label).width + 14 * unit);
        const height = 22 * unit;
        const left = Math.max(0, Math.min(w - width, (x + u - width) / 2));
        const top = Math.max(0, Math.min(h - height, (y + v) / 2 - height / 2));
        ctx.fillStyle = '#192529';
        ctx.fillRect(left, top, width, height);
        ctx.fillStyle = color;
        ctx.fillRect(left, top, 3 * unit, height);
        ctx.fillStyle = 'white';
        ctx.fillText(label, left + 7 * unit, top + height / 2, Math.max(1, width - 14 * unit));
      }
    }
  } finally {
    bitmap.close();
  }
}
