import { z } from 'zod';

// Контакты подрядчика на обложке и внизу каждого листа паспорта (ADR 0007). Бригада вводит их
// один раз: они хранятся в браузере устройства, а не в проекте.

export const ContractorSchema = z.object({
  name: z.string(),
  phone: z.string(),
  site: z.string(),
});

export type Contractor = z.infer<typeof ContractorSchema>;

export const EMPTY_CONTRACTOR: Contractor = { name: '', phone: '', site: '' };

/** Сохранённые контакты; испорченная запись — пустые. */
export function parseContractor(value: unknown): Contractor {
  const parsed = ContractorSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_CONTRACTOR;
}

/** «ПроТочно · +7 900 000-00-00 · protochno.ru» без пустых полей. */
export function contractorLine(contractor: Contractor): string {
  return [contractor.name, contractor.phone, contractor.site]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' · ');
}
