import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { Survey, Photo } from '@pps/model';
import { systemLabel } from '../xray/systems';
import regularUrl from '../passport/fonts/PT_Sans-Web-Regular.ttf?url';
import boldUrl from '../passport/fonts/PT_Sans-Web-Bold.ttf?url';
import { formatDate, loadFont, passportFileName } from '../passport/resources';
import { contractorLine, type Contractor } from '../passport/contractor';
import { renderShot } from './marks';
import { details, inspect } from './survey';

export async function expressPdf(
  address: string,
  survey: Survey,
  photos: Photo[],
  files: ReadonlyMap<string, Blob>,
  contractor: Contractor,
  progress: (value: string) => void,
  logo?: Blob,
) {
  const { included, assigned, canExport } = inspect(survey, photos, files);
  if (!canExport) throw new Error('Для паспорта нужны доступные фотографии');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle('Паспорт объекта · ' + address);
  const normal = await doc.embedFont(await loadFont(regularUrl), { subset: true });
  const bold = await doc.embedFont(await loadFont(boldUrl), { subset: true });
  const ink = rgb(0.11, 0.18, 0.2),
    orange = rgb(0.73, 0.23, 0.08),
    muted = rgb(0.29, 0.35, 0.37);
  const brand = logo && (await doc.embedPng(await logo.arrayBuffer()));
  const sheet = () => doc.addPage([595, 842]);
  let page = sheet();
  function text(
    line: string,
    x: number,
    top: number,
    size = 14,
    font: PDFFont = normal,
    color = ink,
    width = 515,
  ) {
    const value = line.replace(/\p{Cc}/gu, ' ');
    const fit = Math.min(size, (size * width) / Math.max(1, font.widthOfTextAtSize(value, size)));
    page.drawText(value, { x, y: 842 - top, size: fit, font, color });
  }
  function lines(line: string, size: number, width: number) {
    const result: string[] = [];
    let part = '';
    for (const char of line.trim()) {
      if (char === '\n' || normal.widthOfTextAtSize(part + char, size) > width) {
        result.push(part);
        part = '';
      }
      if (char !== '\n') part += char;
    }
    if (part) result.push(part);
    return result;
  }
  function frame() {
    let left = 40;
    if (brand) {
      const { width, height } = brand.scaleToFit(92, 36);
      page.drawImage(brand, { x: left, y: 842 - 35 - height / 2, width, height });
      left += width + 12;
    }
    text(contractor.name || 'Паспорт объекта', left, 42, 18, bold, orange, 400 - left);
    text(formatDate(new Date()), 428, 42, 12, normal, muted, 126);
    for (const top of [59, 777])
      page.drawLine({
        start: { x: 40, y: 842 - top },
        end: { x: 555, y: 842 - top },
        color: rgb(0.8, 0.82, 0.8),
      });
    text(contractorLine(contractor) || address, 40, 805, 12, bold, ink, 440);
    text(String(doc.getPageCount()), 523, 805, 13, bold, muted, 31);
  }
  frame();
  text('Паспорт объекта', 40, 136, 42, bold);
  text(survey.type + ' · ' + address, 40, 178, 22, bold);
  text(survey.systems.map((s) => systemLabel(s)).join('  /  '), 40, 218, 16, normal, orange);
  text('Разделы', 40, 287, 22, bold);
  const links: { sheet: typeof page; top: number; offset: number }[] = [];
  let offset = 0;
  let y = 321;
  function row(value: string, strong = false) {
    if (y > 740) {
      page = sheet();
      frame();
      y = 96;
    }
    text(value, 40, y, strong ? 17 : 14, strong ? bold : normal, ink, strong ? 435 : 515);
    y += strong ? 28 : 21;
  }
  for (const { task, shots, issues } of included) {
    if (y > 686) {
      page = sheet();
      frame();
      y = 96;
    }
    if (shots.length) links.push({ sheet: page, top: y, offset });
    offset += shots.length;
    row(task.title + '    ·    Фото: ' + String(shots.length), true);
    if (details(task)) row(details(task));
    task.ports?.forEach((port, i) => {
      row(String(i + 1).padStart(2, '0') + '    ' + (port.trim() || 'Не указано'));
    });
    for (const line of lines(task.note ?? '', 14, 510)) row(line);
    if (issues.length) row('Не заполнено полностью. ' + issues.join('. '));
    y += 10;
  }
  row('Как читать паспорт', true);
  row('Размеры на снимках внесены мастером вручную. Фотографии не в масштабе.');
  row('Перед сверлением проверьте расположение коммуникаций детектором.');
  const firstSheet = doc.getPageCount() + 1;
  for (const entry of links) {
    entry.sheet.drawText('стр. ' + String(firstSheet + entry.offset), {
      x: 492,
      y: 842 - entry.top,
      size: 14,
      color: orange,
      font: bold,
    });
  }
  let count = 0;
  const canvas = document.createElement('canvas');
  for (const { task, shots } of included) {
    for (const photo of shots) {
      const file = files.get(photo.image);
      if (!file) throw new Error('Нет файла для раздела «' + task.title + '»');
      progress('Фото ' + String(++count) + ' из ' + String(assigned.length));
      try {
        await renderShot(canvas, file, photo.marks ?? []);
        const jpg = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) => {
              if (blob) resolve(blob);
              else reject(new Error('Ошибка JPEG'));
            },
            'image/jpeg',
            0.84,
          );
        });
        const image = await doc.embedJpg(await jpg.arrayBuffer());
        page = sheet();
        frame();
        text(task.title, 40, 104, 26, bold);
        text(
          [photo.capture?.subject, details(task)].filter(Boolean).join(' · '),
          40,
          131,
          15,
          normal,
          muted,
        );
        const { width, height } = image.scaleToFit(515, 550);
        page.drawImage(image, { x: (595 - width) / 2, y: 842 - 148 - height, width, height });
        const systems = Array.from(new Set(photo.marks?.map((m) => systemLabel(m.system))));
        text(systems.join('  /  '), 40, 728, 13, bold, orange);
        text('Размеры указаны по замерам · Снимок не в масштабе', 40, 752, 12, normal, muted);
      } catch {
        throw new Error('Не удалось обработать фото ' + String(count) + ' · ' + task.title);
      }
    }
  }
  progress('Собираем документ…');
  const data = await doc.save();
  return new File([data as Uint8Array<ArrayBuffer>], passportFileName(address), {
    type: 'application/pdf',
  });
}
