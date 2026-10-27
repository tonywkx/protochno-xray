import { describe, expect, it } from 'vitest';
import { crc32, readZip, writeZip, ZipError } from './zip';

const encoder = new TextEncoder();

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Архив из двух записей: текст с русским именем и двоичные данные. */
async function sample(): Promise<Uint8Array<ArrayBuffer>> {
  const binary = Uint8Array.from({ length: 1000 }, (_, index) => (index * 7) % 256);
  const archive = await writeZip(
    [
      { name: 'проект.json', data: new Blob(['{"name":"Студия"}']) },
      { name: 'files/plan', data: new Blob([binary], { type: 'image/png' }) },
    ],
    new Date(2026, 9, 27, 14, 32, 10),
  );
  return bytesOf(archive);
}

function findSignature(bytes: Uint8Array, signature: number): number {
  const view = new DataView(bytes.buffer);
  for (let position = 0; position + 4 <= bytes.length; position++) {
    if (view.getUint32(position, true) === signature) {
      return position;
    }
  }
  throw new Error('Сигнатура не найдена');
}

describe('crc32', () => {
  it('совпадает с эталонным значением CRC-32/IEEE', () => {
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('writeZip и readZip', () => {
  it('возвращают те же записи с теми же байтами', async () => {
    const entries = await readZip(new Blob([await sample()]));

    expect([...entries.keys()]).toEqual(['проект.json', 'files/plan']);
    expect(await entries.get('проект.json')?.text()).toBe('{"name":"Студия"}');
    const plan = await bytesOf(entries.get('files/plan') ?? new Blob());
    expect(plan).toHaveLength(1000);
    expect(plan[999]).toBe((999 * 7) % 256);
  });

  it('пишут заголовки по спецификации: без сжатия, имена в UTF-8, дата в формате DOS', async () => {
    const bytes = await sample();
    const view = new DataView(bytes.buffer);

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true)).toBe(0x0800);
    expect(view.getUint16(8, true)).toBe(0);
    expect(view.getUint16(10, true)).toBe((14 << 11) | (32 << 5) | 5);
    expect(view.getUint16(12, true)).toBe((46 << 9) | (10 << 5) | 27);
    expect(view.getUint32(14, true)).toBe(crc32(encoder.encode('{"name":"Студия"}')));
  });

  it('читают пустой архив', async () => {
    expect((await readZip(await writeZip([]))).size).toBe(0);
  });

  it('не принимают файл, который не архив', async () => {
    await expect(readZip(new Blob(['просто текст']))).rejects.toThrow(ZipError);
    await expect(readZip(new Blob())).rejects.toThrow('Это не архив проекта');
  });

  it('замечают испорченные данные записи', async () => {
    const bytes = await sample();
    const data = findSignature(bytes, 0x04034b50) + 30 + encoder.encode('проект.json').length;
    bytes[data + 1] = (bytes[data + 1] ?? 0) ^ 0xff;

    await expect(readZip(new Blob([bytes]))).rejects.toThrow('Файл проект.json в архиве повреждён');
  });

  it('замечают обрезанный архив', async () => {
    const bytes = await sample();
    const end = findSignature(bytes, 0x06054b50);
    // Без середины архива каталог указывает за его конец.
    const truncated = new Blob([bytes.slice(0, 100), bytes.slice(end)]);

    await expect(readZip(truncated)).rejects.toThrow(ZipError);
  });

  it('отказываются читать сжатые записи', async () => {
    const bytes = await sample();
    const central = findSignature(bytes, 0x02014b50);
    new DataView(bytes.buffer).setUint16(central + 10, 8, true);

    await expect(readZip(new Blob([bytes]))).rejects.toThrow('Архив сжат архиватором');
  });
});
