import { readFileSync } from 'node:fs';
import { createPlumbedStudioLayout } from '@pps/model/fixtures';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { renderPassport } from './pdf';
import { passportSheets } from './sheets';

const font = (name: string) =>
  new Uint8Array(readFileSync(new URL(`fonts/${name}`, import.meta.url)));

describe('renderPassport', () => {
  it('собирает обложку и по странице на лист', async () => {
    const passport = passportSheets(createPlumbedStudioLayout());
    const bytes = await renderPassport(
      passport,
      {
        title: 'Студия',
        address: 'Ижевск, ул. Пушкинская, 1',
        date: '29 октября 2026',
        contractor: { name: 'ПроТочно', phone: '+7 900 000-00-00', site: '' },
      },
      {
        regular: font('PT_Sans-Web-Regular.ttf'),
        bold: font('PT_Sans-Web-Bold.ttf'),
        photos: new Map(),
      },
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(passport.sheets.length + 1);
    expect(doc.getTitle()).toBe('Паспорт разводки · Студия');
    // Шрифты встроены подмножеством: файл без фото лёгкий.
    expect(bytes.length).toBeLessThan(200_000);
  });
});
