import type { PlanImage } from './new-plan';

// Картинки проекта по id. До хранилища (шаг 11) файл живёт в памяти вкладки как object URL (ADR 0003).

const urls = new Map<string, string>();

export function imageUrl(id: string): string | undefined {
  return urls.get(id);
}

/** Регистрирует файл картинки под `id` и узнаёт её размер. Битый файл — ошибка. */
export async function addImage(file: Blob, id: string): Promise<PlanImage> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    urls.set(id, url);
    return { id, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/** Освобождает память всех картинок, кроме `keepId`: прошлый план больше не нужен. */
export function releaseImagesExcept(keepId: string): void {
  for (const [id, url] of urls) {
    if (id !== keepId) {
      URL.revokeObjectURL(url);
      urls.delete(id);
    }
  }
}
