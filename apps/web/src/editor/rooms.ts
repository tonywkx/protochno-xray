import { roomNetArea, toSquareMeters, type Layout, type Room, type RoomKind } from '@pps/model';

/** Названия типов комнат, как на планировках застройщиков. */
export const ROOM_KIND_LABELS: Readonly<Record<RoomKind, string>> = {
  living: 'Гостиная',
  bedroom: 'Спальня',
  kitchen: 'Кухня',
  'kitchen-living': 'Кухня-гостиная',
  bathroom: 'Ванная',
  toilet: 'Туалет',
  hallway: 'Прихожая',
  wardrobe: 'Гардеробная',
  storage: 'Кладовая',
  balcony: 'Балкон',
  loggia: 'Лоджия',
  other: 'Другое',
};

/** Летние помещения в площадь квартиры не входят. */
const SUMMER_KINDS: ReadonlySet<RoomKind> = new Set(['balcony', 'loggia']);

const areaFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export interface RoomRow {
  id: string;
  title: string;
  /** Чистая площадь, м², до десятой, как в техпаспорте. */
  area: number;
}

export interface RoomList {
  rows: RoomRow[];
  /** Сумма площадей строк без балконов и лоджий, м²: итог сходится с тем, что видно в списке. */
  total: number;
}

/** Подпись комнаты, а без неё — название типа. */
export function roomTitle(room: Room): string {
  return room.name ?? ROOM_KIND_LABELS[room.kind];
}

/** Комнаты в порядке создания с чистыми площадями. */
export function roomList(layout: Layout): RoomList {
  let totalTenths = 0;
  const rows = Object.values(layout.rooms).map((room) => {
    const area = toSquareMeters(roomNetArea(layout, room));
    // Вырожденный контур, о котором сообщает валидация, даёт NaN.
    const tenths = Number.isFinite(area) ? Math.round(area * 10) : 0;
    if (!SUMMER_KINDS.has(room.kind)) {
      totalTenths += tenths;
    }
    return { id: room.id, title: roomTitle(room), area: tenths / 10 };
  });
  return { rows, total: totalTenths / 10 };
}

/** Площадь для людей: «22,0 м²». */
export function formatArea(area: number): string {
  return `${areaFormat.format(area)} м²`;
}
