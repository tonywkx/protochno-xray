export interface Autosave {
  /** Отмечает правку: запись пройдёт через `delay` мс после последней правки. */
  schedule: () => void;
  /**
   * Сразу берёт снимок отложенного и ставит его в очередь записи; обещание — конец всех
   * записей. Снимок синхронный: после вызова состояние можно подменять.
   */
  flush: () => Promise<void>;
  /** Забывает отложенное: проект удалён, писать нечего. */
  cancel: () => void;
}

/**
 * Отложенная запись (ADR 0004): правки за время ожидания уходят одной записью, записи
 * идут по одной. Неудачная запись остаётся отложенной: её повторит следующая правка
 * или `flush`.
 */
export function createAutosave<T>(
  read: () => T,
  save: (value: T) => Promise<void>,
  delay: number,
  onError: (error: unknown) => void,
): Autosave {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let queue = Promise.resolve();

  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const write = () => {
    stopTimer();
    if (dirty) {
      dirty = false;
      const value = read();
      queue = queue.then(async () => {
        try {
          await save(value);
        } catch (error) {
          dirty = true;
          onError(error);
        }
      });
    }
    return queue;
  };

  return {
    schedule: () => {
      dirty = true;
      stopTimer();
      timer = setTimeout(() => {
        void write();
      }, delay);
    },
    flush: write,
    cancel: () => {
      stopTimer();
      dirty = false;
    },
  };
}
