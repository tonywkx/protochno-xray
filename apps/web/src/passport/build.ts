import { loadFont, formatDate, passportFileName } from './resources';
export { formatDate, passportFileName } from './resources';
import { fitPhoto, type Layout } from '@pps/model';
import { decodeRaster, encodeRaster } from '../editor/images';
import { rectifyPhoto, surfaceFrame } from '../photos/frame';
import type { Contractor } from './contractor';
import boldUrl from './fonts/PT_Sans-Web-Bold.ttf?url';
import regularUrl from './fonts/PT_Sans-Web-Regular.ttf?url';
import { renderPassport } from './pdf';
import { passportSheets } from './sheets';

// Сборка паспорта в браузере (ADR 0007): выпрямить фото листов в JPEG, подгрузить шрифты
// и отдать файл PDF. Модуль грузится по кнопке, чтобы pdf-lib не попал в основной бандл.

/** Длинная сторона выпрямленного фото на листе: около 150 dpi на A4. */
const PHOTO_SIDE = 1600;

export interface PassportInput {
  layout: Layout;
  /** Название объекта. */
  title: string;
  address?: string;
  files: ReadonlyMap<string, Blob>;
  /** Кадр 3D-рентгена для обложки, JPEG. */
  cover?: Blob;
  contractor: Contractor;
  now: Date;
  onProgress?: (text: string) => void;
}

export async function buildPassport(input: PassportInput): Promise<File> {
  const { layout, files, onProgress } = input;
  const passport = passportSheets(layout);
  const drawn = passport.sheets.flatMap(({ drawing }) => drawing.photos);
  const photos = new Map<string, Uint8Array>();
  for (const [index, { photo, bounds }] of drawn.entries()) {
    onProgress?.(`Выпрямляем фото ${String(index + 1)} из ${String(drawn.length)}…`);
    const file = files.get(photo.image);
    const frame = photo.anchor && surfaceFrame(layout, photo.anchor);
    const fit = photo.anchor && fitPhoto(photo.anchor);
    if (!file || !frame || fit?.kind !== 'fitted') {
      continue;
    }
    // Фото выпрямляется в рамку листа, а не в свою: у соседних стен грани рамка общая.
    const raster = rectifyPhoto(
      await decodeRaster(file),
      photo,
      { toAnchor: frame.toAnchor, bounds },
      fit.toPhoto,
      PHOTO_SIDE,
    );
    photos.set(photo.id, await bytesOf(await encodeRaster(raster, 'image/jpeg')));
  }

  onProgress?.('Собираем PDF…');
  const [regular, bold] = await Promise.all([loadFont(regularUrl), loadFont(boldUrl)]);
  const pdf = await renderPassport(
    passport,
    {
      title: input.title,
      address: input.address,
      date: formatDate(input.now),
      contractor: input.contractor,
    },
    {
      regular,
      bold,
      cover: input.cover && (await bytesOf(input.cover)),
      photos,
    },
  );
  return new File([pdf as Uint8Array<ArrayBuffer>], passportFileName(input.title), {
    type: 'application/pdf',
  });
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
