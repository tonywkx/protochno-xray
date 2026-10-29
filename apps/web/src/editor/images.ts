// Картинки открытого проекта по id: файл из хранилища и object URL для сцены (ADR 0004).

import type { Raster } from '../photos/rectify';
import type { LoadedImage } from '../storage/workspace';
import { HEIF_HEADER_BYTES, HEIF_UNSUPPORTED, ImageFormatError, isHeif } from './image-format';

const images = new Map<string, { blob: Blob; url: string }>();

/** Качество JPEG при переводе из HEIC: на глаз без потерь, трубы и подписи читаются. */
const JPEG_QUALITY = 0.92;

export function imageUrl(id: string): string | undefined {
  return images.get(id)?.url;
}

/**
 * Открывает картинку и меряет её в пикселях с учётом поворота из EXIF. HEIC, который браузер
 * читает (Safari), переводит в JPEG: иначе проект не откроется в других браузерах (ADR 0006).
 */
export async function loadImage(file: Blob): Promise<LoadedImage> {
  const heif = isHeif(new Uint8Array(await file.slice(0, HEIF_HEADER_BYTES).arrayBuffer()));
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageFormatError(heif ? HEIF_UNSUPPORTED : 'Не получилось открыть картинку');
  }
  try {
    const { width, height } = bitmap;
    if (!heif) {
      return { blob: file, width, height };
    }
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}

/** Фото в редакторе: картинка для показа и пиксели для выпрямления. */
export interface OpenedPhoto {
  url: string;
  raster: Raster;
}

/** Длинная сторона фото на экране: 12 Мп iPhone — 4032, пиксель в пиксель. */
const PREVIEW_SIDE = 4096;
/** Длинная сторона пикселей для выпрямления: хватает развёртке, память телефона цела. */
const RASTER_SIDE = 2048;

/** Последнее открытое фото: декодировать его заново на каждую правку долго. */
let opened: { file: Blob; photo: Promise<OpenedPhoto> } | undefined;

/**
 * Открывает фото в редакторе. Показ и выпрямление берут пиксели из одного декодирования,
 * поэтому поворот из EXIF у них один и совпадает с размером из `loadImage`.
 */
export function openPhoto(file: Blob): Promise<OpenedPhoto> {
  if (opened?.file !== file) {
    void opened?.photo.then(
      ({ url }) => {
        URL.revokeObjectURL(url);
      },
      () => undefined,
    );
    const photo = decodePhoto(file);
    opened = { file, photo };
    // Неудачу не запоминаем: на телефоне декодирование может не пройти от нехватки памяти.
    photo.catch(() => {
      if (opened?.photo === photo) {
        opened = undefined;
      }
    });
  }
  return opened.photo;
}

async function decodePhoto(file: Blob): Promise<OpenedPhoto> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const preview = drawScaled(bitmap, PREVIEW_SIDE);
    const blob = await preview.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    return { url: URL.createObjectURL(blob), raster: rasterOf(bitmap) };
  } finally {
    bitmap.close();
  }
}

/** Картинка, уменьшенная до длинной стороны `side`; меньшая — как есть. */
function drawScaled(bitmap: ImageBitmap, side: number): OffscreenCanvas {
  const factor = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * factor)),
    Math.max(1, Math.round(bitmap.height * factor)),
  );
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Картинка из пикселей: PNG для показа, JPEG для паспорта, где важен размер файла. */
export async function encodeRaster(
  { width, height, data }: Raster,
  type: 'image/png' | 'image/jpeg' = 'image/png',
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  context?.putImageData(new ImageData(data, width, height), 0, 0);
  if (context && type === 'image/jpeg') {
    // В JPEG нет прозрачности: пустое вокруг выпрямленного фото было бы чёрным, делаем белым.
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
  }
  return canvas.convertToBlob({ type, quality: JPEG_QUALITY });
}

/** Пиксели фото для выпрямления, без картинки для показа: паспорт выпрямляет фото по очереди. */
export async function decodeRaster(file: Blob): Promise<Raster> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return rasterOf(bitmap);
  } finally {
    bitmap.close();
  }
}

/** Пиксели для выпрямления: редактор и паспорт берут их одинаково, иначе разойдётся масштаб. */
function rasterOf(bitmap: ImageBitmap): Raster {
  const raster = drawScaled(bitmap, RASTER_SIDE);
  const context = raster.getContext('2d');
  if (!context) {
    throw new Error('Нет 2D-контекста');
  }
  return context.getImageData(0, 0, raster.width, raster.height);
}

/** JPEG с длинной стороной не больше `side`: кадр сцены для обложки паспорта. */
export async function shrinkImage(file: Blob, side: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    return await drawScaled(bitmap, side).convertToBlob({
      type: 'image/jpeg',
      quality: JPEG_QUALITY,
    });
  } finally {
    bitmap.close();
  }
}

/** Делает доступными картинки открытого проекта. Память прежних освобождается. */
export function showImages(files: ReadonlyMap<string, Blob>): void {
  for (const [id, { blob, url }] of images) {
    if (files.get(id) !== blob) {
      URL.revokeObjectURL(url);
      images.delete(id);
    }
  }
  for (const [id, blob] of files) {
    if (!images.has(id)) {
      images.set(id, { blob, url: URL.createObjectURL(blob) });
    }
  }
}
