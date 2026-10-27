import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosave } from './autosave';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createAutosave', () => {
  it('пишет один раз через паузу после последней правки', async () => {
    const save = vi.fn(() => Promise.resolve());
    const autosave = createAutosave(() => 'state', save, 500, vi.fn());

    autosave.schedule();
    await vi.advanceTimersByTimeAsync(400);
    autosave.schedule();
    await vi.advanceTimersByTimeAsync(400);
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flush пишет сразу, а без правок не пишет', async () => {
    const save = vi.fn(() => Promise.resolve());
    const autosave = createAutosave(() => 'state', save, 500, vi.fn());

    await autosave.flush();
    expect(save).not.toHaveBeenCalled();

    autosave.schedule();
    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('не начинает запись, пока не закончилась прежняя', async () => {
    const finishes: (() => void)[] = [];
    let running = 0;
    let overlapped = false;
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          running++;
          overlapped ||= running > 1;
          finishes.push(() => {
            running--;
            resolve();
          });
        }),
    );
    const autosave = createAutosave(() => 'state', save, 500, vi.fn());

    autosave.schedule();
    const first = autosave.flush();
    await vi.advanceTimersByTimeAsync(0);
    autosave.schedule();
    const second = autosave.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);

    finishes.shift()?.();
    await first;
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    finishes.shift()?.();
    await second;
    expect(overlapped).toBe(false);
  });

  it('берёт снимок в момент flush, а не когда дошла очередь', async () => {
    let state = 'first';
    const save = vi.fn<(value: string) => Promise<void>>(() => Promise.resolve());
    const autosave = createAutosave(() => state, save, 500, vi.fn());

    autosave.schedule();
    const done = autosave.flush();
    // Проект подменили, пока запись ждала очереди.
    state = 'second';
    await done;

    expect(save.mock.calls).toEqual([['first']]);
  });

  it('сообщает об ошибке и повторяет запись при следующем flush', async () => {
    const error = new Error('нет места');
    const save = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
    const onError = vi.fn();
    const autosave = createAutosave(() => 'state', save, 500, onError);

    autosave.schedule();
    await autosave.flush();
    expect(onError).toHaveBeenCalledWith(error);

    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('cancel забывает отложенную запись', async () => {
    const save = vi.fn(() => Promise.resolve());
    const autosave = createAutosave(() => 'state', save, 500, vi.fn());

    autosave.schedule();
    autosave.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    await autosave.flush();
    expect(save).not.toHaveBeenCalled();
  });
});
