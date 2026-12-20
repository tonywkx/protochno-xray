/** «29 октября 2026». */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
    .format(date)
    .replace(/\s*г\.$/, '');
}

/** Имя файла паспорта без символов, запрещённых в именах файлов Windows и macOS. */
export function passportFileName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|]/g, '_').trim();
  return safe ? `Паспорт разводки — ${safe}.pdf` : 'Паспорт разводки.pdf';
}

export async function loadFont(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Не загрузился шрифт паспорта');
  }
  return bytesOf(await response.blob());
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
