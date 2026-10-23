import { DataTexture, MeshToonNodeMaterial, NearestFilter, RGBAFormat } from 'three/webgpu';

// Общий toon-материал: освещённость квантуется по ступеням карты тонов, поэтому
// стены, полы и любая будущая мебель выглядят в одном рисованном стиле.

/** Яркость ступеней освещённости, 0–255: тень, полутень, свет. */
const TONE_STEPS = [110, 190, 255];

/** Цвета отделки по id каталога, пока каталога нет. */
const FINISH_COLORS: Readonly<Record<string, string>> = {
  'paint-white': '#f4efe6',
  'oak-laminate': '#c99a64',
};

export const WALL_COLOR = '#ebe2d3';
/** Верх стены темнее граней, как у срезанных стен в играх-симуляторах: видно толщину. */
export const WALL_TOP_COLOR = '#4d413a';
export const FLOOR_COLOR = '#d8c3a5';

const gradientMap = createGradientMap();
const materialsByColor = new Map<string, MeshToonNodeMaterial>();

/** Toon-материал цвета `color`; материалы одного цвета общие. */
export function toonMaterial(color: string): MeshToonNodeMaterial {
  let material = materialsByColor.get(color);
  if (!material) {
    material = new MeshToonNodeMaterial({ color, gradientMap });
    materialsByColor.set(color, material);
  }
  return material;
}

export function finishColor(finishId: string | undefined, fallback: string): string {
  return (finishId === undefined ? undefined : FINISH_COLORS[finishId]) ?? fallback;
}

function createGradientMap(): DataTexture {
  const pixels = new Uint8Array(TONE_STEPS.flatMap((tone) => [tone, tone, tone, 255]));
  const texture = new DataTexture(pixels, TONE_STEPS.length, 1, RGBAFormat);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
