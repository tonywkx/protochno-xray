import { describe, expect, it } from 'vitest';
import { formatDate, passportFileName } from './build';

describe('build', () => {
  it('дата выдачи словами, без «г.»', () => {
    expect(formatDate(new Date(2026, 9, 29))).toBe('29 октября 2026');
  });

  it('имя файла паспорта без запрещённых символов', () => {
    expect(passportFileName('Кв. 12/3')).toBe('Паспорт разводки — Кв. 12_3.pdf');
    expect(passportFileName('  ')).toBe('Паспорт разводки.pdf');
  });
});
