import { useEffect, lazy, Suspense, useState, useSyncExternalStore } from 'react';
import { updatePhoto, type CaptureTask } from '@pps/model';
import { useStore } from 'zustand';
import { editor, workspace } from '../session';
import { browserContext } from '../editor/store';
import { baseLayout } from '../editor/project';
import { imageUrl } from '../editor/images';
import { projectFileName } from '../storage/project-file';
import { Icon, PipeDrawing } from './Icon';
import { Create } from './Create';
import { Capture, AddTask } from './Capture';
import { Review } from './Review';
import { Annotate } from './Annotate';
import { details, inspect } from './survey';
import './express.css';

const Editor = lazy(async () => ({ default: (await import('../App')).App }));
function subscribe(change: () => void) {
  function navigate() {
    window.scrollTo(0, 0);
    change();
  }
  window.addEventListener('hashchange', navigate);
  return () => {
    window.removeEventListener('hashchange', navigate);
  };
}
function navigate(path: string) {
  location.hash = path;
}
const home = () => {
  navigate('objects');
};
const openEditor = () => {
  navigate('editor');
};

export function Express() {
  const path = useSyncExternalStore(subscribe, () => location.hash.slice(1));
  const { project, files, status, saved } = useStore(workspace);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  function run(message: string, action: (progress: (text: string) => void) => Promise<void>) {
    setError('');
    setBusy(message);
    void action(setBusy)
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'Не удалось выполнить действие');
      })
      .finally(() => {
        setBusy('');
      });
  }
  const survey = project.survey;
  const route = 'survey/' + encodeURIComponent(project.id);
  const toList = () => {
    navigate(route);
  };
  const toTask = (id: string) => {
    navigate(route + '/task/' + encodeURIComponent(id));
  };
  const enter = () => {
    if (workspace.getState().project.survey)
      navigate('survey/' + encodeURIComponent(workspace.getState().project.id));
    else openEditor();
  };
  function switchable() {
    return (
      status.kind !== 'error' ||
      confirm('В браузере есть несохранённые изменения. Продолжить без резервной копии?')
    );
  }
  function backup() {
    run('Создаём копию…', async () => {
      const blob = await workspace.getState().exportFile();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = projectFileName(project.name);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 60000);
    });
  }
  if (path === 'editor')
    return (
      <Suspense fallback={<p>Загружаем 3D…</p>}>
        <Editor onExit={home} />
      </Suspense>
    );
  const active = survey && (path === route || path.startsWith(route + '/'));
  const task = active
    ? survey.tasks.find((t) => path.split('/')[3] === encodeURIComponent(t.id))
    : undefined;
  const photo = task
    ? Object.values(baseLayout(project).photos).find(
        (p) => p.capture?.taskId === task.id && path.split('/')[4] === encodeURIComponent(p.id),
      )
    : undefined;
  const back =
    photo && task
      ? () => {
          toTask(task.id);
        }
      : active && path !== route
        ? toList
        : home;
  const first = !active && path !== 'new';
  function screen() {
    if (path === 'new')
      return (
        <Create
          onStart={(address, s) => {
            run('Открываем объект…', async () => {
              await workspace.getState().newSurvey(address, s);
              enter();
            });
          }}
        />
      );
    if (!survey || !active) {
      const groups = [
        ['В работе', saved.filter((s) => !s.issuedAt)],
        ['Паспорт собран', saved.filter((s) => s.issuedAt)],
      ] as const;
      return (
        <>
          <div className="line">
            <h1>Мои объекты</h1>
            {saved.length > 0 && (
              <button
                className="primary"
                onClick={() => {
                  if (switchable()) navigate('new');
                }}
              >
                <Icon name="plus" />
                Создать
              </button>
            )}
          </div>
          {!saved.length && (
            <section className="intro">
              <PipeDrawing />
              <div>
                <h2>Экспресс-паспорт</h2>
                <p>
                  Соберите фотографии монтажа, размеры и схему коллектора в один PDF для владельца.
                </p>
                <button
                  className="primary"
                  onClick={() => {
                    if (switchable()) navigate('new');
                  }}
                >
                  <Icon name="plus" />
                  Создать паспорт
                </button>
              </div>
            </section>
          )}
          {groups.map(
            ([label, projects]) =>
              projects.length > 0 && (
                <section key={label}>
                  <h2>{label}</h2>
                  {projects.map((entry) => (
                    <button
                      key={entry.id}
                      className="row"
                      onClick={() => {
                        if (project.id === entry.id) {
                          enter();
                          return;
                        }
                        if (switchable())
                          run('Открываем…', async () => {
                            await workspace.getState().open(entry.id);
                            if (workspace.getState().project.id !== entry.id)
                              throw new Error('Не удалось открыть объект');
                            enter();
                          });
                      }}
                    >
                      <Icon name={entry.express ? 'file' : 'box'} />
                      <span>
                        {entry.name}
                        <small>
                          {entry.express ? 'Экспресс-паспорт' : '3D-редактор'} ·{' '}
                          {new Date(entry.updatedAt).toLocaleDateString('ru-RU')}
                        </small>
                      </span>
                      <Icon name="right" />
                    </button>
                  ))}
                </section>
              ),
          )}
          <section className="tools">
            <label className="row action">
              <Icon name="upload" />
              <span>Открыть файл .xray</span>
              <input
                type="file"
                accept=".xray"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file && switchable())
                    run('Читаем файл…', async () => {
                      const opened = await workspace
                        .getState()
                        .importFile(file, (name) =>
                          confirm('Заменить проект «' + name + '» версией из файла?'),
                        );
                      if (opened) enter();
                    });
                }}
              />
              <Icon name="right" />
            </label>
            <button className="row" onClick={openEditor}>
              <Icon name="box" />
              <span>
                3D-редактор<small>{project.name}</small>
              </span>
              <Icon name="right" />
            </button>
          </section>
          <OfflineStatus />
          <p className="hint">
            Объекты хранятся в этом браузере. Для переноса на другое устройство сохраните копию
            .xray.
          </p>
        </>
      );
    }
    const photos = Object.values(baseLayout(project).photos);
    const info = inspect(survey, photos, files);
    const { tasks } = survey;
    function editTask(current: CaptureTask, change: Partial<CaptureTask>) {
      const latest = workspace.getState().project;
      if (latest.id !== project.id || !latest.survey) return;
      workspace.getState().updateSurvey({
        ...latest.survey,
        issuedAt: undefined,
        tasks: latest.survey.tasks.map((t) => (t.id === current.id ? { ...t, ...change } : t)),
      });
    }
    if (path === route + '/review') return <Review survey={survey} openTask={toTask} run={run} />;
    if (task) {
      const blob = photo && files.get(photo.image);
      if (photo && blob)
        return (
          <Annotate
            key={photo.id}
            photo={photo}
            file={blob}
            done={() => {
              toTask(task.id);
            }}
          />
        );
      return (
        <Capture
          key={task.id}
          task={task}
          tasks={tasks}
          shots={photos.filter((p) => p.capture?.taskId === task.id)}
          rooms={tasks.filter((t) => t.kind === 'room').map((t) => t.title)}
          edit={(change) => {
            editTask(task, change);
          }}
          annotate={(id) => {
            navigate(path + '/' + encodeURIComponent(id));
          }}
          next={info.pending.find((section) => section.task.id !== task.id)?.task}
          jump={toTask}
          done={toList}
          run={run}
        />
      );
    }
    const completed = info.included.length - info.pending.length;
    return (
      <>
        <h1>{project.site.address ?? project.name}</h1>
        <div className="line">
          <strong>
            Готово {completed} из {info.included.length}
          </strong>
          <span>Фото: {info.assigned.length}</span>
        </div>
        <progress max={info.included.length || 1} value={completed} />
        <h2>Чек-лист съёмки</h2>
        {info.sections.map(({ task: t, shots, omitted, issues }) => (
          <button
            className="row"
            key={t.id}
            onClick={() => {
              toTask(t.id);
            }}
          >
            <Icon name={t.kind} />
            <span>
              {t.title}
              <small>
                {omitted
                  ? 'Не предусмотрено'
                  : [details(t), shots.length ? 'Фото: ' + String(shots.length) : '', ...issues]
                      .filter(Boolean)
                      .join(' · ')}
              </small>
            </span>
            {!issues.length && !omitted && (
              <span className="ok">
                <Icon name="check" />
              </span>
            )}
            <Icon name="right" />
          </button>
        ))}
        <AddTask
          add={(kind, title) => {
            const id = browserContext.newId();
            const previous = tasks.findLast((t) => t.kind === kind);
            const next: CaptureTask = { id, kind, title };
            if (previous && (kind === 'radiator' || kind === 'circuit')) {
              next.diameter = previous.diameter;
              next.material = previous.material;
              next.connection = previous.connection;
              next.pitch = previous.pitch;
            }
            workspace
              .getState()
              .updateSurvey({ ...survey, issuedAt: undefined, tasks: [...tasks, next] });
            toTask(id);
          }}
        />
        {info.unassigned.length > 0 && (
          <section>
            <h2>Без раздела</h2>
            {info.unassigned.map((p) => (
              <div key={p.id} className="line">
                <img src={imageUrl(p.image)} alt={p.name} width="74" />
                <select
                  aria-label="Назначить раздел"
                  value=""
                  onChange={(e) => {
                    editor.getState().execute(
                      updatePhoto(p.id, {
                        capture: {
                          taskId: e.target.value,
                          subject: p.name?.slice(0, 80) ?? 'Фото',
                        },
                      }),
                    );
                  }}
                >
                  <option value="" disabled>
                    Назначить раздел
                  </option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </section>
        )}
        <details>
          <summary>Изменить адрес</summary>
          <form
            className="line"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get('address');
              if (typeof value === 'string' && value.trim()) {
                workspace.getState().rename(value.trim());
                event.currentTarget.closest('details')?.removeAttribute('open');
              }
            }}
          >
            <input
              key={project.name}
              aria-label="Адрес"
              name="address"
              required
              maxLength={120}
              defaultValue={project.site.address ?? project.name}
            />
            <button>Сохранить</button>
          </form>
        </details>
        <div className="line">
          <button onClick={backup}>
            <Icon name="download" />
            Копия .xray
          </button>
          <button onClick={openEditor}>
            <Icon name="box" />
            3D-редактор
          </button>
        </div>
        <div className="dock">
          <button
            className="primary"
            onClick={() => {
              navigate(route + '/review');
            }}
          >
            <Icon name="file" />
            Проверка и PDF
          </button>
        </div>
      </>
    );
  }
  return (
    <div className="express">
      <header>
        <div>
          {first ? (
            <strong>
              <Icon name="manifold" />
              ПроТочно
            </strong>
          ) : (
            <button className="quiet" onClick={back}>
              <Icon name="back" />
              {photo ? 'К фото' : active && path !== route ? 'Чек-лист' : 'Объекты'}
            </button>
          )}
          {active ? (
            <small role="status">
              {status.kind === 'saved'
                ? '✓ Сохранено'
                : status.kind === 'saving'
                  ? 'Сохраняем…'
                  : 'Не сохранено'}
            </small>
          ) : (
            <small>Экспресс-паспорт</small>
          )}
        </div>
      </header>
      <main>
        {status.kind === 'error' && (
          <div role="alert">
            Не сохранено. {status.message}
            <button onClick={backup}>Скачать копию</button>
            {project.survey && first && <button onClick={enter}>Вернуться</button>}
          </div>
        )}
        {error && (
          <div role="alert">
            {error}
            <button
              onClick={() => {
                setError('');
              }}
            >
              Закрыть
            </button>
          </div>
        )}
        <div inert={!!busy}>{screen()}</div>
      </main>
      {busy && (
        <div className="working" role="status">
          <strong>{busy}</strong>
        </div>
      )}
    </div>
  );
}

function OfflineStatus() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    function check() {
      setReady(navigator.serviceWorker.controller?.scriptURL === location.origin + '/sw.js');
    }
    check();
    navigator.serviceWorker.addEventListener('controllerchange', check);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', check);
    };
  }, []);
  return (
    <p role="status">
      {ready
        ? '✓ Можно работать без интернета'
        : 'Офлайн-режим пока недоступен. Не закрывайте страницу без сети.'}
    </p>
  );
}
