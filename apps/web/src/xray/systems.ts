import type { EngineeringSystem } from '@pps/model';

// Системы инженерного слоя для человека (ADR 0005): подпись, цвет трассы, типичные диаметры.

export const SYSTEMS: readonly { system: EngineeringSystem; label: string; color: string }[] = [
  { system: 'cold-water', label: 'ХВС', color: '#2f7fd8' },
  { system: 'hot-water', label: 'ГВС', color: '#e0443a' },
  { system: 'sewer', label: 'Канализация', color: '#7a6552' },
  { system: 'heating', label: 'Отопление', color: '#f08a24' },
  { system: 'floor-heating', label: 'Тёплый пол', color: '#b04fc0' },
];

/** Наружные диаметры труб, которые чаще всего встречаются в квартире, мм. */
export const DIAMETERS: readonly number[] = [16, 20, 25, 32, 40, 50, 110];

export function systemColor(system: EngineeringSystem): string {
  return SYSTEMS.find((entry) => entry.system === system)?.color ?? '#000';
}

/** «ХВС ⌀20», без диаметра — «ХВС». */
export function systemLabel(system: EngineeringSystem, diameter?: number): string {
  const label = SYSTEMS.find((entry) => entry.system === system)?.label ?? system;
  return diameter === undefined ? label : `${label} ⌀${String(diameter)}`;
}
