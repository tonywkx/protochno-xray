// ZIP без сжатия (метод stored) для файла проекта (ADR 0004). Без ZIP64: до 4 ГБ и 65 535 записей.

export interface ZipEntry {
  name: string;
  data: Blob;
}

/** Архив битый или не того вида. Сообщение — для человека. */
export class ZipError extends Error {
  override name = 'ZipError';
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_SIZE = 22;
/** Версия 2.0 формата. */
const VERSION = 20;
/** Бит 11 флагов: имена в UTF-8. */
const UTF8_NAMES = 0x0800;
const MAX_UINT32 = 0xffffffff;
const MAX_ENTRIES = 0xffff;
const MAX_COMMENT = 0xffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return crc;
});

/** CRC-32 (IEEE), как в ZIP и PNG. */
export function crc32(bytes: Uint8Array): number {
  let crc = MAX_UINT32;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ MAX_UINT32) >>> 0;
}

/** Дата и время в формате MS-DOS, местное время. Раньше 1980 года формат не умеет. */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(date.getFullYear(), 1980);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** Собирает архив. Данные записей не копируются в память целиком, читаются по одной для CRC. */
export async function writeZip(entries: readonly ZipEntry[], modified = new Date()): Promise<Blob> {
  if (entries.length > MAX_ENTRIES) {
    throw new ZipError('В проекте больше 65 535 файлов');
  }
  const stamp = dosDateTime(modified);
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const { name, data } of entries) {
    // Копия: `encode` не обещает обычный ArrayBuffer, а Blob принимает только его.
    const nameBytes = new Uint8Array(encoder.encode(name));
    const crc = crc32(new Uint8Array(await data.arrayBuffer()));

    const local = new DataView(new ArrayBuffer(LOCAL_HEADER_SIZE));
    local.setUint32(0, LOCAL_HEADER, true);
    local.setUint16(4, VERSION, true);
    local.setUint16(6, UTF8_NAMES, true);
    // Метод 0 — без сжатия.
    local.setUint16(8, 0, true);
    local.setUint16(10, stamp.time, true);
    local.setUint16(12, stamp.date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.size, true);
    local.setUint32(22, data.size, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);

    const central = new DataView(new ArrayBuffer(CENTRAL_HEADER_SIZE + nameBytes.length));
    central.setUint32(0, CENTRAL_HEADER, true);
    central.setUint16(4, VERSION, true);
    central.setUint16(6, VERSION, true);
    central.setUint16(8, UTF8_NAMES, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, stamp.time, true);
    central.setUint16(14, stamp.date, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.size, true);
    central.setUint32(24, data.size, true);
    central.setUint16(28, nameBytes.length, true);
    // Поля 30–41: длины extra и комментария, диск, атрибуты — нули.
    central.setUint32(42, offset, true);
    const centralBytes = new Uint8Array(central.buffer);
    centralBytes.set(nameBytes, CENTRAL_HEADER_SIZE);
    directory.push(centralBytes);

    parts.push(local, nameBytes, data);
    offset += LOCAL_HEADER_SIZE + nameBytes.length + data.size;
  }

  const directorySize = directory.reduce((sum, bytes) => sum + bytes.length, 0);
  if (offset + directorySize > MAX_UINT32) {
    throw new ZipError('Проект больше 4 ГБ');
  }
  const end = new DataView(new ArrayBuffer(END_SIZE));
  end.setUint32(0, END_OF_DIRECTORY, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

async function view(blob: Blob, start: number, length: number): Promise<DataView> {
  if (start < 0 || start + length > blob.size) {
    throw new ZipError('Архив обрезан');
  }
  return new DataView(await blob.slice(start, start + length).arrayBuffer());
}

/** Ищет конец центрального каталога: он в последних 22 байтах плюс комментарий архива. */
async function findEnd(archive: Blob): Promise<DataView> {
  const tailStart = Math.max(0, archive.size - END_SIZE - MAX_COMMENT);
  const tail = await view(archive, tailStart, archive.size - tailStart);
  for (let position = tail.byteLength - END_SIZE; position >= 0; position--) {
    if (tail.getUint32(position, true) === END_OF_DIRECTORY) {
      return new DataView(tail.buffer, tail.byteOffset + position, END_SIZE);
    }
  }
  throw new ZipError('Это не архив проекта');
}

/**
 * Читает архив без сжатия и проверяет CRC каждой записи. Данные записей — срезы
 * исходного Blob: большой архив не загружается в память целиком.
 */
export async function readZip(archive: Blob): Promise<Map<string, Blob>> {
  const end = await findEnd(archive);
  const count = end.getUint16(10, true);
  const directorySize = end.getUint32(12, true);
  const directoryOffset = end.getUint32(16, true);
  const directory = await view(archive, directoryOffset, directorySize);
  const decoder = new TextDecoder();
  const entries = new Map<string, Blob>();

  let position = 0;
  for (let index = 0; index < count; index++) {
    if (
      position + CENTRAL_HEADER_SIZE > directory.byteLength ||
      directory.getUint32(position, true) !== CENTRAL_HEADER
    ) {
      throw new ZipError('Каталог архива повреждён');
    }
    const flags = directory.getUint16(position + 8, true);
    const method = directory.getUint16(position + 10, true);
    const crc = directory.getUint32(position + 16, true);
    const size = directory.getUint32(position + 20, true);
    const nameLength = directory.getUint16(position + 28, true);
    const extraLength = directory.getUint16(position + 30, true);
    const commentLength = directory.getUint16(position + 32, true);
    const offset = directory.getUint32(position + 42, true);
    const nameStart = directory.byteOffset + position + CENTRAL_HEADER_SIZE;
    if (position + CENTRAL_HEADER_SIZE + nameLength > directory.byteLength) {
      throw new ZipError('Каталог архива повреждён');
    }
    const name = decoder.decode(new Uint8Array(directory.buffer, nameStart, nameLength));
    position += CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLength;

    if (flags & 1) {
      throw new ZipError('Архив зашифрован');
    }
    if (method !== 0) {
      throw new ZipError('Архив сжат архиватором: откройте исходный файл проекта');
    }
    if (size === MAX_UINT32 || offset === MAX_UINT32) {
      throw new ZipError('Архив больше 4 ГБ');
    }

    const local = await view(archive, offset, LOCAL_HEADER_SIZE);
    if (local.getUint32(0, true) !== LOCAL_HEADER) {
      throw new ZipError('Архив повреждён');
    }
    const dataStart =
      offset + LOCAL_HEADER_SIZE + local.getUint16(26, true) + local.getUint16(28, true);
    if (dataStart + size > archive.size) {
      throw new ZipError('Архив обрезан');
    }
    const data = archive.slice(dataStart, dataStart + size);
    if (crc32(new Uint8Array(await data.arrayBuffer())) !== crc) {
      throw new ZipError(`Файл ${name} в архиве повреждён`);
    }
    entries.set(name, data);
  }

  return entries;
}
