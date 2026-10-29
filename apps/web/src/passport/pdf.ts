import fontkit from '@pdf-lib/fontkit';
import type { Point } from '@pps/model';
import {
  clip,
  closePath,
  endPath,
  LineCapStyle,
  lineTo,
  moveTo,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type Color,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { systemColor } from '../xray/systems';
import { contractorLine, type Contractor } from './contractor';
import { fitDrawing, fitImage, PAGE, type Area, type Fit } from './page';
import type { Drawing, LegendEntry, Passport, Sheet } from './sheets';

// Паспорт разводки в PDF (ADR 0007): обложка и листы из `passportSheets`. Шрифт встраивается
// подмножеством, фото — JPEG, уже выпрямленные в рамку листа.

export interface PassportCover {
  /** Название объекта. */
  title: string;
  address?: string;
  /** Дата выдачи для людей: «29 октября 2026». */
  date: string;
  contractor: Contractor;
}

export interface PassportAssets {
  regular: Uint8Array;
  bold: Uint8Array;
  /** Кадр 3D-рентгена, JPEG. */
  cover?: Uint8Array;
  /** Выпрямленные фото листов, JPEG по id фото. */
  photos: ReadonlyMap<string, Uint8Array>;
}

export const DISCLAIMER =
  'Паспорт — ориентир, а не гарантия: трубы размечены по фото с точностью до сантиметров. ' +
  'Перед сверлением проверьте место детектором.';

const MARGIN = 28;
const HEADER = 34;
const FOOTER = 58;
const INK = rgb(0.13, 0.15, 0.18);
const MUTED = rgb(0.42, 0.45, 0.5);
const WHITE = rgb(1, 1, 1);
const WALL = rgb(0.32, 0.34, 0.38);
const WALL_LIGHT = rgb(0.78, 0.8, 0.83);
/** Фото под чертежом бледнее: трубы и размеры поверх читаются лучше. */
const PHOTO_OPACITY = 0.8;
/** Диаметр трассы на листе, если мастер его не указал, мм. */
const DEFAULT_DIAMETER = 20;

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

/** PDF паспорта. */
export async function renderPassport(
  passport: Passport,
  cover: PassportCover,
  assets: PassportAssets,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Паспорт разводки · ${cover.title}`);
  doc.setCreator(contractorLine(cover.contractor) || 'Паспорт разводки');
  const fonts = {
    regular: await doc.embedFont(assets.regular, { subset: true }),
    bold: await doc.embedFont(assets.bold, { subset: true }),
  };
  const total = passport.sheets.length + 1;

  const first = doc.addPage([PAGE.width, PAGE.height]);
  await drawCover(doc, first, passport, cover, assets.cover, fonts);
  drawFooter(first, passport.legend, cover.contractor, fonts);

  for (const [index, sheet] of passport.sheets.entries()) {
    const page = doc.addPage([PAGE.width, PAGE.height]);
    const area: Area = {
      x: MARGIN,
      y: MARGIN + FOOTER,
      width: PAGE.width - 2 * MARGIN,
      height: PAGE.height - 2 * MARGIN - HEADER - FOOTER,
    };
    const fit = fitDrawing(sheet.drawing.bounds, area);
    await drawSheet(doc, page, sheet.drawing, fit, assets.photos, fonts);
    drawHeader(page, sheet, fit, `Лист ${String(index + 2)} из ${String(total)}`, fonts);
    drawFooter(page, passport.legend, cover.contractor, fonts);
  }
  return doc.save();
}

async function drawCover(
  doc: PDFDocument,
  page: PDFPage,
  passport: Passport,
  cover: PassportCover,
  image: Uint8Array | undefined,
  fonts: Fonts,
) {
  const top = PAGE.height - MARGIN;
  page.drawText('Паспорт разводки', {
    x: MARGIN,
    y: top - 24,
    size: 24,
    font: fonts.bold,
    color: INK,
  });
  const subtitle = [cover.title, cover.address].filter(Boolean).join(' · ');
  page.drawText(fitText(subtitle, fonts.regular, 13, PAGE.width - 2 * MARGIN), {
    x: MARGIN,
    y: top - 44,
    size: 13,
    font: fonts.regular,
    color: INK,
  });
  page.drawText(`Выдан ${cover.date}`, {
    x: MARGIN,
    y: top - 62,
    size: 10,
    font: fonts.regular,
    color: MUTED,
  });

  const side = 230;
  const body: Area = {
    x: MARGIN,
    y: MARGIN + FOOTER,
    width: PAGE.width - 2 * MARGIN - side - 16,
    height: top - 76 - MARGIN - FOOTER,
  };
  if (image) {
    const jpeg = await doc.embedJpg(image);
    page.drawImage(jpeg, fitImage(jpeg.width, jpeg.height, body));
  }

  // Справа — подрядчик и содержание.
  const x = PAGE.width - MARGIN - side;
  let y = body.y + body.height - 12;
  const line = (text: string, font: PDFFont, size: number, color: Color = INK) => {
    page.drawText(fitText(text, font, size, side), { x, y, size, font, color });
    y -= size + 5;
  };
  const { name, phone, site } = cover.contractor;
  if (contractorLine(cover.contractor)) {
    line('Разводку выполнил', fonts.regular, 9, MUTED);
    [name, phone, site]
      .filter((part) => part.trim())
      .forEach((part, index) => {
        line(part.trim(), index === 0 ? fonts.bold : fonts.regular, index === 0 ? 13 : 11);
      });
    y -= 10;
  }
  line('Содержание', fonts.regular, 9, MUTED);
  // Граней бывает много: строки, которые не влезли до подвала, сворачиваются в одну.
  const fits = Math.floor((y - body.y) / 15);
  const shown = passport.sheets.length > fits ? fits - 1 : passport.sheets.length;
  passport.sheets.slice(0, Math.max(shown, 0)).forEach((sheet, index) => {
    line(`${String(index + 2)}. ${sheet.title}`, fonts.regular, 10);
  });
  if (shown < passport.sheets.length) {
    line(`… и ещё листов: ${String(passport.sheets.length - shown)}`, fonts.regular, 10, MUTED);
  }
}

function drawHeader(page: PDFPage, sheet: Sheet, fit: Fit, number: string, fonts: Fonts) {
  const y = PAGE.height - MARGIN - 16;
  const right = `М 1:${String(fit.denominator)} · ${number}`;
  const rightWidth = fonts.regular.widthOfTextAtSize(right, 10);
  page.drawText(right, {
    x: PAGE.width - MARGIN - rightWidth,
    y,
    size: 10,
    font: fonts.regular,
    color: MUTED,
  });
  page.drawText(fitText(sheet.title, fonts.bold, 15, PAGE.width - 2 * MARGIN - rightWidth - 20), {
    x: MARGIN,
    y,
    size: 15,
    font: fonts.bold,
    color: INK,
  });
}

/** Легенда систем, дисклеймер и контакты подрядчика: лист понятен, даже если его переслали один. */
function drawFooter(
  page: PDFPage,
  legend: readonly LegendEntry[],
  contractor: Contractor,
  fonts: Fonts,
) {
  const width = PAGE.width - 2 * MARGIN;
  let x = MARGIN;
  let y = MARGIN + 30;
  for (const { label, color, diameters } of legend) {
    // В PT Sans нет знака ⌀, на чертежах привычен и Ø.
    const text = diameters.length > 0 ? `${label} Ø${diameters.join(', ')}` : label;
    // Все пять систем с диаметрами в строку не влезают: переносим выше.
    if (x > MARGIN && x + 21 + fonts.regular.widthOfTextAtSize(text, 9) > MARGIN + width) {
      x = MARGIN;
      y += 12;
    }
    page.drawLine({
      start: { x, y: y + 3 },
      end: { x: x + 16, y: y + 3 },
      thickness: 3,
      color: hex(color),
      lineCap: LineCapStyle.Round,
    });
    page.drawText(text, { x: x + 21, y, size: 9, font: fonts.regular, color: INK });
    x += 21 + fonts.regular.widthOfTextAtSize(text, 9) + 14;
  }
  page.drawText(fitText(DISCLAIMER, fonts.regular, 8, width), {
    x: MARGIN,
    y: MARGIN + 14,
    size: 8,
    font: fonts.regular,
    color: MUTED,
  });
  const contacts = contractorLine(contractor);
  if (contacts) {
    page.drawText(fitText(contacts, fonts.bold, 8, width), {
      x: MARGIN,
      y: MARGIN,
      size: 8,
      font: fonts.bold,
      color: INK,
    });
  }
}

async function drawSheet(
  doc: PDFDocument,
  page: PDFPage,
  drawing: Drawing,
  fit: Fit,
  photos: ReadonlyMap<string, Uint8Array>,
  fonts: Fonts,
) {
  const at = fit.toPage;
  const points = (list: readonly Point[]) => list.map(at);

  for (const { photo, bounds, clip: outline } of drawing.photos) {
    const bytes = photos.get(photo.id);
    if (!bytes) {
      continue;
    }
    const image = await doc.embedJpg(bytes);
    const corner = at({ x: bounds.minX, y: bounds.minY });
    const box = {
      ...corner,
      width: (bounds.maxX - bounds.minX) * fit.scale,
      height: (bounds.maxY - bounds.minY) * fit.scale,
      opacity: PHOTO_OPACITY,
    };
    if (outline) {
      const [start, ...rest] = points(outline);
      page.pushOperators(
        pushGraphicsState(),
        moveTo(start?.x ?? 0, start?.y ?? 0),
        ...rest.map(({ x, y }) => lineTo(x, y)),
        closePath(),
        clip(),
        endPath(),
      );
      page.drawImage(image, box);
      page.pushOperators(popGraphicsState());
    } else {
      page.drawImage(image, box);
    }
  }

  for (const { polygon, solid } of drawing.walls) {
    path(page, points(polygon), { fill: solid ? WALL : WALL_LIGHT, closed: true });
  }
  for (const outline of drawing.outlines) {
    path(page, points(outline), { stroke: INK, width: 1, closed: true });
  }

  for (const { corners, systems, name } of drawing.collectors) {
    const box = points(corners);
    path(page, box, { fill: WHITE, stroke: INK, width: 1.2, closed: true, opacity: 0.85 });
    const xs = box.map(({ x }) => x);
    const top = Math.max(...box.map(({ y }) => y));
    // Полоски систем под верхом, как в редакторе трасс.
    // У маленького шкафа полоски теснее, чтобы не вылезти за его низ.
    const bottom = Math.min(...box.map(({ y }) => y));
    const step = Math.min(5, (top - bottom) / (systems.length + 1));
    systems.forEach((system, index) => {
      page.drawRectangle({
        x: Math.min(...xs),
        y: top - (index + 1) * step,
        width: Math.max(...xs) - Math.min(...xs),
        height: step * 0.6,
        color: hex(systemColor(system)),
      });
    });
    if (name) {
      label(page, name, { x: Math.min(...xs), y: top + 4 }, fonts.bold, 8);
    }
  }

  // Размерные линии под трубами: размер часто идёт вдоль самой трубы и перекрывал бы её цвет.
  for (const { from, to } of drawing.dimensions) {
    dimensionLine(page, at(from), at(to));
  }

  for (const { points: route, system, diameter } of drawing.routes) {
    const width = Math.max(1.6, (diameter ?? DEFAULT_DIAMETER) * fit.scale);
    // Белая подложка: труба видна и на тёмном фото.
    path(page, points(route), { stroke: WHITE, width: width + 2 });
    path(page, points(route), { stroke: hex(systemColor(system)), width });
  }

  for (const { at: position, system, name } of drawing.outlets) {
    const center = at(position);
    page.drawCircle({
      ...center,
      size: 4.5,
      color: hex(systemColor(system)),
      borderColor: WHITE,
      borderWidth: 1.2,
    });
    if (name) {
      label(page, name, { x: center.x + 7, y: center.y + 5 }, fonts.regular, 8);
    }
  }

  for (const { from, to, value } of drawing.dimensions) {
    dimensionValue(page, at(from), at(to), value, fonts.regular);
  }

  for (const { at: position, lines, mark } of drawing.labels) {
    const center = at(position);
    if (mark) {
      const text = lines.join(' ');
      page.drawCircle({ ...center, size: 10, color: INK, borderColor: WHITE, borderWidth: 1 });
      const width = fonts.bold.widthOfTextAtSize(text, 8);
      page.drawText(text, {
        x: center.x - width / 2,
        y: center.y - 3,
        size: 8,
        font: fonts.bold,
        color: WHITE,
      });
      continue;
    }
    lines.forEach((text, index) => {
      const font = index === 0 ? fonts.bold : fonts.regular;
      const width = font.widthOfTextAtSize(text, 9);
      const y = center.y + ((lines.length - 1) / 2 - index) * 11 - 3;
      label(page, text, { x: center.x - width / 2, y }, font, 9);
    });
  }
}

/** Размерная линия с засечками. */
function dimensionLine(page: PDFPage, from: Point, to: Point) {
  const [dx, dy] = isHorizontal(from, to) ? [0, 3] : [3, 0];
  const line = (a: Point, b: Point) => {
    page.drawLine({ start: a, end: b, thickness: 0.6, color: INK });
  };
  line(from, to);
  line({ x: from.x - dx, y: from.y - dy }, { x: from.x + dx, y: from.y + dy });
  line({ x: to.x - dx, y: to.y - dy }, { x: to.x + dx, y: to.y + dy });
}

/** Число размера посередине линии на белой плашке. */
function dimensionValue(page: PDFPage, from: Point, to: Point, value: number, font: PDFFont) {
  const text = String(value);
  const width = font.widthOfTextAtSize(text, 7);
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const origin = isHorizontal(from, to)
    ? { x: middle.x - width / 2, y: middle.y + 3 }
    : { x: middle.x + 4, y: middle.y - 2.5 };
  label(page, text, origin, font, 7);
}

function isHorizontal(from: Point, to: Point): boolean {
  return Math.abs(from.y - to.y) < Math.abs(from.x - to.x);
}

/** Подпись на белой плашке: читается поверх фото. */
function label(page: PDFPage, text: string, origin: Point, font: PDFFont, size: number) {
  const width = font.widthOfTextAtSize(text, size);
  page.drawRectangle({
    x: origin.x - 1.5,
    y: origin.y - size * 0.25,
    width: width + 3,
    height: size * 1.15,
    color: WHITE,
    opacity: 0.85,
  });
  page.drawText(text, { ...origin, size, font, color: INK });
}

/** Ломаная или многоугольник в точках листа. */
function path(
  page: PDFPage,
  points: readonly Point[],
  options: { fill?: Color; stroke?: Color; width?: number; closed?: boolean; opacity?: number },
) {
  if (points.length < 2) {
    return;
  }
  // drawSvgPath переворачивает ось Y, как в SVG: отдаём ему точки листа с обратным знаком.
  const d =
    points
      .map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${String(x)} ${String(-y)}`)
      .join(' ') + (options.closed ? ' Z' : '');
  page.drawSvgPath(d, {
    x: 0,
    y: 0,
    color: options.fill,
    borderColor: options.stroke,
    borderWidth: options.stroke ? (options.width ?? 1) : 0,
    borderLineCap: LineCapStyle.Round,
    opacity: options.opacity,
    borderOpacity: options.opacity,
  });
}

/** Текст, укороченный многоточием до ширины `width`. */
function fitText(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) {
    return text;
  }
  let end = text.length;
  while (end > 0 && font.widthOfTextAtSize(`${text.slice(0, end)}…`, size) > width) {
    end -= 1;
  }
  return `${text.slice(0, end).trimEnd()}…`;
}

function hex(color: string): Color {
  const value = Number.parseInt(color.slice(1), 16);
  return rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}
