// Картинки открытого проекта по id: файл из хранилища и object URL для сцены (ADR 0004).

const images = new Map<string, { blob: Blob; url: string }>();

export function imageUrl(id: string): string | undefined {
  return images.get(id)?.url;
}

/** Размер картинки в пикселях. Битый файл — ошибка. */
export async function measureImage(file: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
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
