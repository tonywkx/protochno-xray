// Форматы картинок и фото. HEIC — формат фото iPhone по умолчанию — открывает только Safari.

/** Бренды контейнера HEIF в заголовке `ftyp`: фото, серии и HEVC-варианты. AVIF сюда не входит. */
const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'heim',
  'heis',
  'hevc',
  'hevx',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

/** Сколько первых байт файла нужно `isHeif`. */
export const HEIF_HEADER_BYTES = 12;

/** HEIC или HEIF по первым байтам файла: блок `ftyp` в начале и бренд HEIF. */
export function isHeif(header: Uint8Array): boolean {
  if (header.length < HEIF_HEADER_BYTES) {
    return false;
  }
  const text = (from: number, to: number) => String.fromCharCode(...header.subarray(from, to));
  return text(4, 8) === 'ftyp' && HEIF_BRANDS.has(text(8, 12));
}

/** Картинку не открыть; сообщение — для человека. */
export class ImageFormatError extends Error {
  override name = 'ImageFormatError';
}

export const HEIF_UNSUPPORTED =
  'Фото в формате HEIC, этот браузер его не открывает. Добавьте его в Safari — там оно само ' +
  'сохранится в JPEG — или пришлите JPEG. Чтобы iPhone снимал в JPEG: Настройки → Камера → ' +
  'Форматы → «Наиболее совместимые».';
