import { describe, expect, it } from 'vitest';
import { contractorLine, EMPTY_CONTRACTOR, parseContractor } from './contractor';

describe('contractor', () => {
  it('собирает строку контактов без пустых полей', () => {
    expect(contractorLine({ name: ' ПроТочно ', phone: '', site: 'protochno.ru' })).toBe(
      'ПроТочно · protochno.ru',
    );
    expect(contractorLine(EMPTY_CONTRACTOR)).toBe('');
  });

  it('испорченную запись читает как пустые контакты', () => {
    expect(parseContractor({ name: 'ПроТочно' })).toEqual(EMPTY_CONTRACTOR);
    expect(parseContractor(undefined)).toEqual(EMPTY_CONTRACTOR);
    const saved = { name: 'ПроТочно', phone: '+7', site: '' };
    expect(parseContractor(saved)).toEqual(saved);
  });
});
