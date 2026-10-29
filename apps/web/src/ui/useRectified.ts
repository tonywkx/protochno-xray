import { multiplyHomographies, type Homography, type Photo } from '@pps/model';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { encodeRaster, openPhoto, type OpenedPhoto } from '../editor/images';
import { rasterSize, rectifyTransform, type SurfaceFrame } from '../photos/frame';
import { rectify } from '../photos/rectify';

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
    const size = rasterSize(frame.bounds, RECTIFIED_SIDE);
    // Пиксели для выпрямления уменьшены относительно фото.
    const scale = opened.raster.width / photo.width;
    const transform = multiplyHomographies(
      [scale, 0, 0, 0, scale, 0, 0, 0, 1],
      rectifyTransform(frame, toPhoto, size.millimetersPerPixel),
    );
    return encodeRaster(rectify(opened.raster, transform, size.width, size.height));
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
