import { z } from 'zod';

// Формат описан в docs/adr/0001-layout-model.md.
// Все длины и координаты — целые миллиметры, углы — градусы.

const Millimeters = z.int();
const PositiveMillimeters = z.int().positive();
const NonNegativeMillimeters = z.int().nonnegative();
const Degrees = z.number();
const Id = z.string().min(1);

export const PointSchema = z.strictObject({
  x: Millimeters,
  y: Millimeters,
});

export const LevelSchema = z.strictObject({
  id: Id,
  name: z.string(),
  /** Отметка чистого пола относительно нуля проекта. */
  elevation: Millimeters,
  /** От пола до потолка. Стены без своей высоты поднимаются до потолка. */
  height: PositiveMillimeters,
});

/** Узел графа стен: угол, примыкание или конец стены. */
export const VertexSchema = PointSchema.extend({
  id: Id,
  levelId: Id,
});

/** Сторона стены относительно направления от `start` к `end`. */
export const WallSideSchema = z.enum(['left', 'right']);

export const WallSchema = z.strictObject({
  id: Id,
  start: Id,
  end: Id,
  thickness: PositiveMillimeters,
  /** Не задана — стена до потолка этажа. */
  height: PositiveMillimeters.optional(),
  loadBearing: z.boolean(),
  /** Id материалов отделки из каталога. */
  finishes: z.partialRecord(WallSideSchema, Id),
});

const openingFields = {
  id: Id,
  wallId: Id,
  /** От начального узла стены до ближнего края проёма. */
  offset: NonNegativeMillimeters,
  width: PositiveMillimeters,
  height: PositiveMillimeters,
  /** Низ проёма над полом этажа. */
  sill: NonNegativeMillimeters,
};

export const DoorSchema = z.strictObject({
  ...openingFields,
  kind: z.literal('door'),
  /** У какого конца проёма петли — ближнего к `start` или к `end` стены. */
  hinge: z.enum(['start', 'end']),
  /** На какую сторону стены открывается полотно. */
  swing: WallSideSchema,
});

const WindowSchema = z.strictObject({
  ...openingFields,
  kind: z.literal('window'),
});

/** Проём без заполнения: арка, проход между кухней и гостиной. */
const PassageSchema = z.strictObject({
  ...openingFields,
  kind: z.literal('passage'),
});

export const OpeningSchema = z.discriminatedUnion('kind', [
  DoorSchema,
  WindowSchema,
  PassageSchema,
]);

export const RoomKindSchema = z.enum([
  'living',
  'bedroom',
  'kitchen',
  'kitchen-living',
  'bathroom',
  'toilet',
  'hallway',
  'wardrobe',
  'storage',
  'balcony',
  'loggia',
  'other',
]);

export const RoomSchema = z.strictObject({
  id: Id,
  kind: RoomKindSchema,
  /** Подпись пользователя, например «Детская». */
  name: z.string().optional(),
  /** Узлы контура по порядку обхода. Ребро между соседними узлами может быть без стены. */
  boundary: z.array(Id).min(3),
  floorMaterial: Id.optional(),
});

export const ItemSchema = z.strictObject({
  id: Id,
  levelId: Id,
  catalogId: Id,
  /** Центр габарита на плане. */
  position: PointSchema,
  /** Низ предмета над полом: 0 — стоит на полу. */
  elevation: NonNegativeMillimeters,
  /** Поворот вокруг вертикали против часовой стрелки. 0 — ширина вдоль оси X. */
  rotation: Degrees,
  size: z.strictObject({
    width: PositiveMillimeters,
    depth: PositiveMillimeters,
    height: PositiveMillimeters,
  }),
});

/**
 * Картинка планировки под этажом для обводки (ADR 0003). Пиксель `(px, py)` картинки
 * лежит в точке плана `(origin.x + px · scale, origin.y − py · scale)`: ось Y картинки смотрит вниз.
 */
export const UnderlaySchema = z.strictObject({
  id: Id,
  levelId: Id,
  /** Id файла картинки в хранилище проекта. */
  image: Id,
  /** Ширина картинки, пиксели. */
  width: z.int().positive(),
  /** Высота картинки, пиксели. */
  height: z.int().positive(),
  /** Точка плана под верхним левым углом картинки. */
  origin: PointSchema,
  /** Миллиметров плана в пикселе картинки. */
  scale: z.number().positive(),
});

// Инженерный слой (ADR 0005): трассы, выводы и коллекторы на стороне стены или на полу.

/** ХВС, ГВС, канализация, отопление, тёплый пол. */
export const EngineeringSystemSchema = z.enum([
  'cold-water',
  'hot-water',
  'sewer',
  'heating',
  'floor-heating',
]);

/** Точка на стороне стены: `u` вдоль оси от начального узла, `v` вверх от чистого пола, ниже нуля — в стяжке. */
export const UVPointSchema = z.strictObject({
  u: Millimeters,
  v: Millimeters,
});

const engineeringFields = {
  id: Id,
  system: EngineeringSystemSchema,
  /** Наружный диаметр трубы. Не задан — неизвестен. */
  diameter: PositiveMillimeters.optional(),
};

const wallSurface = {
  surface: z.literal('wall'),
  wallId: Id,
  side: WallSideSchema,
};

/** Пол этажа, точки — в координатах плана. */
const floorSurface = {
  surface: z.literal('floor'),
  levelId: Id,
};

/** Трасса — ломаная на одной поверхности. Переход со стены на пол — две трассы. */
export const RouteSchema = z.discriminatedUnion('surface', [
  z.strictObject({ ...engineeringFields, ...wallSurface, points: z.array(UVPointSchema).min(2) }),
  z.strictObject({ ...engineeringFields, ...floorSurface, points: z.array(PointSchema).min(2) }),
]);

/** Вывод — место, где труба выходит из стены или пола к прибору. */
export const OutletSchema = z.discriminatedUnion('surface', [
  z.strictObject({
    ...engineeringFields,
    ...wallSurface,
    position: UVPointSchema,
    /** Подпись, например «Стиральная машина». */
    name: z.string().optional(),
  }),
  z.strictObject({
    ...engineeringFields,
    ...floorSurface,
    position: PointSchema,
    name: z.string().optional(),
  }),
]);

/** Коллектор или его шкаф — прямоугольник на стороне стены. */
export const CollectorSchema = z.strictObject({
  id: Id,
  ...wallSurface,
  /** Системы, которые расходятся от коллектора. */
  systems: z.array(EngineeringSystemSchema).min(1),
  /** От начального узла стены до ближнего края по оси, как `u`. */
  offset: Millimeters,
  width: PositiveMillimeters,
  /** Низ над чистым полом. */
  elevation: NonNegativeMillimeters,
  height: PositiveMillimeters,
  name: z.string().optional(),
});

// Фото стен и пола (ADR 0006): привязка к поверхности опорными точками для выпрямления.

/** Точка на фото, пиксели: от верхнего левого угла, ось Y вниз. Дробная — ставится с увеличением. */
export const PixelSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
});

/**
 * Привязка фото к стороне стены или полу этажа. Опорная точка — пиксель фото и то же место
 * на поверхности. С четырёх точек, никакие три из которых не на одной прямой, фото выпрямляется.
 */
export const PhotoAnchorSchema = z.discriminatedUnion('surface', [
  z.strictObject({
    ...wallSurface,
    /** `u` может выйти за края стены: грань продолжается соседней стеной на той же прямой. */
    points: z.array(z.strictObject({ pixel: PixelSchema, at: UVPointSchema })),
  }),
  z.strictObject({
    ...floorSurface,
    points: z.array(z.strictObject({ pixel: PixelSchema, at: PointSchema })),
  }),
]);

// Точки в долях кадра после поворота EXIF. Значение размера вводится по замеру.
const Fraction = z.number().min(0).max(1);
const MarkPoint = z.strictObject({ x: Fraction, y: Fraction });
const MarkSchema = z.strictObject({
  kind: z.enum(['size', 'arrow', 'text']),
  from: MarkPoint,
  to: MarkPoint,
  label: z.string().max(48),
  system: EngineeringSystemSchema,
});

export const CaptureTaskSchema = z.strictObject({
  id: Id,
  kind: z.enum(['room', 'manifold', 'radiator', 'circuit']),
  title: z.string().trim().min(1).max(80),
  skipped: z.boolean().optional(),
  ports: z.array(z.string().max(64)).optional(),
  room: z.string().max(80).optional(),
  connection: z.string().max(40).optional(),
  material: z.string().max(40).optional(),
  diameter: PositiveMillimeters.optional(),
  pitch: PositiveMillimeters.optional(),
  length: PositiveMillimeters.optional(),
  port: z.string().max(32).optional(),
  note: z.string().max(500).optional(),
});

export const SurveySchema = z.strictObject({
  type: z.enum(['Квартира', 'Дом']),
  systems: z.array(EngineeringSystemSchema).min(1),
  tasks: z
    .array(CaptureTaskSchema)
    .min(1)
    .refine((tasks) => new Set(tasks.map((task) => task.id)).size === tasks.length),
  issuedAt: z.int().nonnegative().optional(),
});
export type Survey = z.infer<typeof SurveySchema>;
export type CaptureTask = z.infer<typeof CaptureTaskSchema>;
export type PhotoMark = z.infer<typeof MarkSchema>;

export const PhotoSchema = z.strictObject({
  id: Id,
  /** Id файла фото в хранилище проекта. */
  image: Id,
  /** Ширина фото, пиксели. */
  width: z.int().positive(),
  /** Высота фото, пиксели. */
  height: z.int().positive(),
  /** Имя исходного файла, например «IMG_1234.jpg». */
  name: z.string().optional(),
  /** Не задана — фото ещё не привязали. */
  anchor: PhotoAnchorSchema.optional(),
  capture: z.strictObject({ taskId: Id, subject: z.string().max(80) }).optional(),
  marks: z.array(MarkSchema).optional(),
});

export const LayoutSchema = z.strictObject({
  levels: z.record(Id, LevelSchema),
  vertices: z.record(Id, VertexSchema),
  walls: z.record(Id, WallSchema),
  openings: z.record(Id, OpeningSchema),
  rooms: z.record(Id, RoomSchema),
  items: z.record(Id, ItemSchema),
  underlays: z.record(Id, UnderlaySchema),
  routes: z.record(Id, RouteSchema),
  outlets: z.record(Id, OutletSchema),
  collectors: z.record(Id, CollectorSchema),
  photos: z.record(Id, PhotoSchema),
});

export const VariantSchema = z.strictObject({
  id: Id,
  name: z.string(),
  layout: LayoutSchema,
});

export const SiteSchema = z.strictObject({
  address: z.string().optional(),
  /** Жилой комплекс. */
  complex: z.string().optional(),
  geo: z
    .object({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .optional(),
  /** Азимут направления «вверх» на плане, по часовой от севера. */
  planNorth: Degrees,
});

/** Версия формата, которую пишет и читает приложение. Старые приводит к ней `migrateProject`. */
export const SCHEMA_VERSION = 4;

export const ProjectSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: Id,
  name: z.string(),
  site: SiteSchema,
  survey: SurveySchema.optional(),
  baseVariantId: Id,
  variants: z.record(Id, VariantSchema),
});

export type Point = z.infer<typeof PointSchema>;
export type Level = z.infer<typeof LevelSchema>;
export type Vertex = z.infer<typeof VertexSchema>;
export type WallSide = z.infer<typeof WallSideSchema>;
export type Wall = z.infer<typeof WallSchema>;
export type Door = z.infer<typeof DoorSchema>;
export type Opening = z.infer<typeof OpeningSchema>;
export type RoomKind = z.infer<typeof RoomKindSchema>;
export type Room = z.infer<typeof RoomSchema>;
export type Item = z.infer<typeof ItemSchema>;
export type Underlay = z.infer<typeof UnderlaySchema>;
export type EngineeringSystem = z.infer<typeof EngineeringSystemSchema>;
export type UVPoint = z.infer<typeof UVPointSchema>;
export type Route = z.infer<typeof RouteSchema>;
export type Outlet = z.infer<typeof OutletSchema>;
export type Collector = z.infer<typeof CollectorSchema>;
export type Pixel = z.infer<typeof PixelSchema>;
export type PhotoAnchor = z.infer<typeof PhotoAnchorSchema>;
export type Photo = z.infer<typeof PhotoSchema>;
export type Layout = z.infer<typeof LayoutSchema>;
export type Variant = z.infer<typeof VariantSchema>;
export type Site = z.infer<typeof SiteSchema>;
export type Project = z.infer<typeof ProjectSchema>;
