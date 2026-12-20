import type { CaptureTask } from '@pps/model';

export function Equipment({
  task,
  rooms,
  edit,
}: {
  task: CaptureTask;
  rooms: string[];
  edit: (change: Partial<CaptureTask>) => void;
}) {
  if (task.kind === 'room') return null;
  if (task.kind === 'manifold') {
    const ports = task.ports ?? [];
    return (
      <section>
        <div className="line">
          <h2>Выходы коллектора</h2>
          <button
            onClick={() => {
              edit({ ports: [...ports, ''] });
            }}
          >
            + Выход
          </button>
        </div>
        {!ports.length && <p>Добавьте выходы в порядке слева направо.</p>}
        <datalist id="consumers">
          {Array.from(
            new Set([
              ...rooms,
              'Раковина',
              'Ванна',
              'Душ',
              'Унитаз',
              'Стиральная машина',
              'Посудомоечная машина',
              'Резерв',
            ]),
          ).map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        {ports.map((name, i) => (
          <div className="line" key={i}>
            <strong>{i + 1}</strong>
            <input
              aria-label={'Выход ' + String(i + 1)}
              list="consumers"
              maxLength={64}
              placeholder="Потребитель"
              value={name}
              onChange={(e) => {
                edit({ ports: ports.with(i, e.target.value) });
              }}
            />
            {i === ports.length - 1 && (
              <button
                aria-label="Убрать последний выход"
                onClick={() => {
                  if (!name || confirm('Удалить последний выход?'))
                    edit({ ports: ports.slice(0, -1) });
                }}
              >
                −
              </button>
            )}
          </div>
        ))}
      </section>
    );
  }
  return (
    <section>
      <h2>{task.kind === 'radiator' ? 'Радиатор' : 'Тёплый пол'}</h2>
      <div className="fields">
        <label>
          Помещение
          <select
            value={task.room ?? ''}
            onChange={(e) => {
              edit({ room: e.target.value });
            }}
          >
            <option value="">Выберите</option>
            {rooms.map((room) => (
              <option key={room}>{room}</option>
            ))}
          </select>
        </label>
        <label>
          Выход коллектора
          <input
            maxLength={32}
            placeholder="№"
            value={task.port ?? ''}
            onChange={(e) => {
              edit({ port: e.target.value });
            }}
          />
        </label>
        <label>
          Диаметр, мм
          <input
            type="number"
            inputMode="numeric"
            min="1"
            value={task.diameter ?? ''}
            onChange={(e) => {
              edit({ diameter: positive(e.target.valueAsNumber) });
            }}
          />
        </label>
        {task.kind === 'radiator' ? (
          <>
            <label>
              Материал трубы
              <input
                maxLength={40}
                placeholder="Например, PEX"
                value={task.material ?? ''}
                onChange={(e) => {
                  edit({ material: e.target.value });
                }}
              />
            </label>
            <label>
              Подключение
              <select
                value={task.connection ?? ''}
                onChange={(e) => {
                  edit({ connection: e.target.value });
                }}
              >
                <option value="">Не указано</option>
                <option>Нижнее</option>
                <option>Боковое</option>
                <option>Диагональное</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <label>
              Шаг, мм
              <input
                type="number"
                inputMode="numeric"
                min="1"
                value={task.pitch ?? ''}
                onChange={(e) => {
                  edit({ pitch: positive(e.target.valueAsNumber) });
                }}
              />
            </label>
            <label>
              Длина, м
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0.001"
                value={task.length ? task.length / 1000 : ''}
                onChange={(e) => {
                  edit({ length: positive(Math.round(e.target.valueAsNumber * 1000)) });
                }}
              />
            </label>
          </>
        )}
      </div>
    </section>
  );
}
function positive(value: number) {
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
