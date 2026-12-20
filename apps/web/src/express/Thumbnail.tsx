import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import type { Photo } from '@pps/model';
import { workspace } from '../session';
import { renderShot } from './marks';

// Декодируем по одному кадру, даже при открытии галереи с десятками снимков.
let queue = Promise.resolve();
export function Thumbnail({ photo }: { photo: Photo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const file = useStore(workspace, (s) => s.files.get(photo.image));
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !file) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        queue = queue
          .then(async () => {
            if (active) await renderShot(canvas, file, photo.marks ?? [], 380);
          })
          .catch(() => {
            if (active) canvas.getContext('2d')?.fillText('Ошибка просмотра', 10, 40);
          });
      },
      { rootMargin: '150px' },
    );
    observer.observe(canvas);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [file, photo.marks]);
  return <canvas ref={ref} role="img" aria-label={photo.capture?.subject ?? 'Фото'} />;
}
