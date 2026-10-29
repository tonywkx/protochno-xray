import type { Homography, Photo } from '@pps/model';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { encodeRaster, openPhoto, type OpenedPhoto } from '../editor/images';
import { rectifyPhoto, type SurfaceFrame } from '../photos/frame';

// Фото на развёртке (ADR 0006): открыть файл фото и выпрямить его под точки привязки.

/** Длинная сторона выпрямленной развёртки, пиксели. */
const RECTIFIED_SIDE = 1200;

/** Фото, открытое для редактора, или ошибка открытия. */
export function useOpenedPhoto(file: Blob | undefined): { photo?: OpenedPhoto; error?: string } {
  const [state, setState] = useState<{ photo?: OpenedPhoto; error?: string }>({});
  useEffect(() => {
    if (!file) {
      return undefined;
    }
    let active = true;
    openPhoto(file).then(
      (photo) => {
        if (active) {
          setState({ photo });
        }
      },
      () => {
        if (active) {
          setState({ error: 'Не получилось открыть фото' });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [file]);
  return file ? state : { error: 'Файла фото нет в проекте' };
}

/** Выпрямленное фото на развёртке: object URL картинки, пока точек хватает. */
export function useRectified(
  opened: OpenedPhoto | undefined,
  photo: Photo,
  frame: Pick<SurfaceFrame, 'bounds' | 'toAnchor'> | undefined,
  toPhoto: Homography | undefined,
): string | undefined {
  const [url, setUrl] = useState<string>();
  const current = useRef<string>(undefined);
  // Развёртка и гомография — новые объекты на каждый рендер: пересчитываем по содержимому.
  const key =
    opened && frame && toPhoto
      ? JSON.stringify([toPhoto, frame.bounds, frame.toAnchor])
      : undefined;

  const replace = (next: string | undefined) => {
    if (current.current) {
      URL.revokeObjectURL(current.current);
    }
    current.current = next;
    setUrl(next);
  };

  /** Выпрямленная картинка для текущих точек; undefined — точек не хватает. */
  const draw = useEffectEvent((): Promise<Blob> | undefined => {
    if (!opened || !frame || !toPhoto) {
      return undefined;
    }
    return encodeRaster(rectifyPhoto(opened.raster, photo, frame, toPhoto, RECTIFIED_SIDE));
  });

  useEffect(() => {
    const drawing = draw();
    if (!drawing) {
      return undefined;
    }
    let active = true;
    void drawing.then((blob) => {
      if (active) {
        replace(URL.createObjectURL(blob));
      }
    });
    return () => {
      active = false;
    };
  }, [key]);

  useEffect(
    () => () => {
      if (current.current) {
        URL.revokeObjectURL(current.current);
      }
    },
    [],
  );
  // Точек не хватает: прежнюю картинку не показываем, освободится со следующей.
  return key === undefined ? undefined : url;
}
