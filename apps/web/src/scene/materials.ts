import type { Room, RoomKind } from '@pps/model';
import { Color, DataTexture, MeshToonNodeMaterial, NearestFilter, RGBAFormat } from 'three/webgpu';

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
const FLOOR_COLOR = '#d8c3a5';

/** Пол по типу комнаты, пока отделка не выбрана: дерево в комнатах, плитка в мокрых зонах, бетон снаружи. */
const FLOOR_COLORS: Readonly<Record<RoomKind, string>> = {
  living: '#d2a877',
  bedroom: '#d9b78c',
  kitchen: '#e4d9c6',
  'kitchen-living': '#d2a877',
  bathroom: '#c6dbdd',
  toilet: '#c6dbdd',
  hallway: '#cdb99f',
  wardrobe: '#d9b78c',
  storage: '#c9bcab',
  balcony: '#bcb6ad',
  loggia: '#bcb6ad',
  other: FLOOR_COLOR,
};

/** Тёплый тон выбранного: подмешивается к цвету, а не заменяет его, чтобы тип был виден. */
const HIGHLIGHT_COLOR = new Color('#f2b84b');
const HIGHLIGHT_SHARE = 0.5;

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

/** Стены рентгена: полупрозрачные и не пишут глубину, поэтому не закрывают трубы за собой. */
export const XRAY_WALL_MATERIAL = new MeshToonNodeMaterial({
  color: WALL_COLOR,
  gradientMap,
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
});

export function finishColor(finishId: string | undefined, fallback: string): string {
  return (finishId === undefined ? undefined : FINISH_COLORS[finishId]) ?? fallback;
}

/** Цвет пола комнаты: отделка, а без неё — цвет по типу. */
export function floorColor(room: Room): string {
  return finishColor(room.floorMaterial, FLOOR_COLORS[room.kind]);
}

export function highlightColor(color: string): string {
  return `#${new Color(color).lerp(HIGHLIGHT_COLOR, HIGHLIGHT_SHARE).getHexString()}`;
}

function createGradientMap(): DataTexture {
  const pixels = new Uint8Array(TONE_STEPS.flatMap((tone) => [tone, tone, tone, 255]));
  const texture = new DataTexture(pixels, TONE_STEPS.length, 1, RGBAFormat);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
