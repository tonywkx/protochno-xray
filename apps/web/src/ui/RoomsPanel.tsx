import { RoomKindSchema, type Layout, type Room, type RoomChanges } from '@pps/model';
import { useState } from 'react';
import { formatArea, ROOM_KIND_LABELS, roomList } from '../editor/rooms';

interface RoomsPanelProps {
  layout: Layout;
  selected: Room | undefined;
  onSelect: (roomId: string) => void;
  onChange: (roomId: string, changes: RoomChanges) => void;
  onRemove: (roomId: string) => void;
}

/** Свойства выбранной комнаты и список комнат с чистой площадью. */
export function RoomsPanel({ layout, selected, onSelect, onChange, onRemove }: RoomsPanelProps) {
  const { rows, total } = roomList(layout);

  return (
    <>
      {selected && (
        <RoomForm
          key={selected.id}
          room={selected}
          onChange={(changes) => {
            onChange(selected.id, changes);
          }}
          onRemove={() => {
            onRemove(selected.id);
          }}
        />
      )}
      {rows.length > 0 && (
        <div className="rooms">
          <ul className="room-list">
            {rows.map(({ id, title, area }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={id === selected?.id}
                  onClick={() => {
                    onSelect(id);
                  }}
                >
                  <span>{title}</span>
                  <span>{formatArea(area)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="room-total">
            <span>Без балконов и лоджий</span>
            <span>{formatArea(total)}</span>
          </p>
        </div>
      )}
    </>
  );
}

interface RoomFormProps {
  room: Room;
  onChange: (changes: RoomChanges) => void;
  onRemove: () => void;
}

/** Тип и подпись комнаты. Подпись уходит в раскладку по Enter или уходу из поля: одна правка на слово. */
function RoomForm({ room, onChange, onRemove }: RoomFormProps) {
  /** Набранная подпись до сохранения. Без неё поле показывает раскладку: правку, отмену, повтор. */
  const [draft, setDraft] = useState<string>();
  const commitName = () => {
    if (draft !== undefined) {
      onChange({ name: draft });
      setDraft(undefined);
    }
  };

  return (
    <div className="toolbar-row">
      <select
        aria-label="Тип комнаты"
        value={room.kind}
        onChange={(event) => {
          onChange({ kind: RoomKindSchema.parse(event.target.value) });
        }}
      >
        {RoomKindSchema.options.map((kind) => (
          <option key={kind} value={kind}>
            {ROOM_KIND_LABELS[kind]}
          </option>
        ))}
      </select>
      <input
        type="text"
        aria-label="Подпись"
        placeholder="Подпись, например «Детская»"
        value={draft ?? room.name ?? ''}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commitName}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commitName();
          }
        }}
      />
      <button type="button" onClick={onRemove}>
        Удалить
      </button>
    </div>
  );
}
