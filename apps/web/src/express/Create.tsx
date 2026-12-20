import { useState } from 'react';
import type { EngineeringSystem, Survey } from '@pps/model';
import { browserContext } from '../editor/store';
import { SYSTEMS } from '../xray/systems';
import { initialTasks, roomNames } from './survey';
import { Icon } from './Icon';

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}
export function Create({ onStart }: { onStart: (address: string, survey: Survey) => void }) {
  const [address, setAddress] = useState('');
  const [type, setType] = useState<Survey['type']>('Квартира');
  const [systems, setSystems] = useState<EngineeringSystem[]>(['cold-water', 'hot-water', 'sewer']);
  const [rooms, setRooms] = useState<string[]>([]);
  const [custom, setCustom] = useState('');
  const names = Array.from(new Set([...rooms, custom.trim()].filter(Boolean)));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (address.trim() && names.length && systems.length)
          onStart(address.trim(), {
            type,
            systems,
            tasks: initialTasks(names, systems, browserContext.newId),
          });
      }}
    >
      <h1>Новый объект</h1>
      <label>
        Адрес или название
        <input
          required
          value={address}
          maxLength={120}
          placeholder="Улица, дом, квартира"
          onChange={(e) => {
            setAddress(e.target.value);
          }}
        />
      </label>
      <div className="choices">
        {(['Квартира', 'Дом'] as const).map((t) => (
          <button
            type="button"
            key={t}
            aria-pressed={type === t}
            onClick={() => {
              setType(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <h2>Что смонтировали?</h2>
      <div className="choices">
        {SYSTEMS.map(({ system, label, color }) => (
          <button
            type="button"
            key={system}
            aria-pressed={systems.includes(system)}
            onClick={() => {
              setSystems(toggle(systems, system));
            }}
          >
            <i style={{ background: color }} />
            {label}
            {systems.includes(system) && <Icon name="check" />}
          </button>
        ))}
      </div>
      <h2>Где работали?</h2>
      <div className="choices">
        {Array.from(new Set([...roomNames, ...rooms])).map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={rooms.includes(name)}
            onClick={() => {
              setRooms(toggle(rooms, name));
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="line">
        <input
          aria-label="Другое помещение"
          maxLength={60}
          placeholder="Другое помещение"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
          }}
        />
        <button
          type="button"
          disabled={!custom.trim()}
          aria-label="Добавить помещение"
          onClick={() => {
            setRooms(names);
            setCustom('');
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="dock">
        <button className="primary" disabled={!address.trim() || !names.length || !systems.length}>
          Создать чек-лист <Icon name="right" />
        </button>
      </div>
    </form>
  );
}
