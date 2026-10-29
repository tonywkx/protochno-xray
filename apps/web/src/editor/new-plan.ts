import { applyPatch, placeUnderlay, type CommandContext, type Layout } from '@pps/model';

/** Картинка планировки: id файла и размер в пикселях. */
export interface PlanImage {
  id: string;
  width: number;
  height: number;
}

/** Ширина картинки на плане до калибровки, мм: так типичная квартира сразу похожа на себя. */
const UNCALIBRATED_WIDTH = 12_000;
/** Высота потолка нового этажа, мм: типичная для новостроек. */
const CEILING_HEIGHT = 2700;

/** Пустая раскладка с одним этажом: план собирают конструктором комнат. */
export function createEmptyLayout(context: CommandContext): Layout {
  const levelId = context.newId();
  return {
    levels: { [levelId]: { id: levelId, name: '1 этаж', elevation: 0, height: CEILING_HEIGHT } },
    vertices: {},
    walls: {},
    openings: {},
    rooms: {},
    items: {},
    underlays: {},
    routes: {},
    outlets: {},
    collectors: {},
    photos: {},
  };
}

/**
 * Пустая раскладка с одним этажом и картинкой под ним. Картинка лежит в первой
 * четверти плана: левый нижний угол — в начале координат.
 */
export function createPlanLayout(image: PlanImage, context: CommandContext): Layout {
  const empty = createEmptyLayout(context);
  const [level] = Object.values(empty.levels);
  if (!level) {
    throw new Error('В новой раскладке нет этажа');
  }
  const scale = UNCALIBRATED_WIDTH / image.width;
  const underlay = placeUnderlay({
    levelId: level.id,
    image: image.id,
    width: image.width,
    height: image.height,
    origin: { x: 0, y: Math.round(image.height * scale) },
    scale,
  });
  return applyPatch(empty, underlay(empty, context));
}
