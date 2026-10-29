import { contractorLine, type Contractor } from '../passport/contractor';

interface PassportPanelProps {
  contractor: Contractor;
  onContractorChange: (contractor: Contractor) => void;
  /** Что сейчас делает сборка; undefined — паспорт не собирается. */
  progress: string | undefined;
  onBuild: () => void;
  /** Собранный паспорт, пока план не менялся. */
  ready: File | undefined;
  /** Только там, где браузер умеет делиться файлами: телефоны. */
  onShare: (() => void) | undefined;
  onDownload: () => void;
}

const FIELDS: readonly { key: keyof Contractor; label: string; inputMode?: 'tel' | 'url' }[] = [
  { key: 'name', label: 'Название' },
  { key: 'phone', label: 'Телефон', inputMode: 'tel' },
  { key: 'site', label: 'Сайт или мессенджер', inputMode: 'url' },
];

/** Паспорт разводки в PDF из рентгена и контакты подрядчика для него. */
export function PassportPanel(props: PassportPanelProps) {
  const { contractor, progress, ready } = props;
  const contacts = contractorLine(contractor);

  return (
    <>
      <div className="toolbar-row">
        <button type="button" disabled={progress !== undefined} onClick={props.onBuild}>
          Паспорт PDF
        </button>
        {progress}
        {!progress && ready && (
          <>
            {props.onShare && (
              <button type="button" onClick={props.onShare}>
                Отправить…
              </button>
            )}
            <button type="button" onClick={props.onDownload}>
              Скачать
            </button>
          </>
        )}
      </div>
      <p className="toolbar-hint">
        Обложка — 3D-рентген в том виде, как он сейчас на экране. Дальше — план пола и листы стен с
        трассами, фото и размерами.
      </p>
      <details className="project-panel">
        <summary>Подрядчик{contacts ? ` · ${contacts}` : ''}</summary>
        <div className="toolbar-row">
          {FIELDS.map(({ key, label, inputMode }) => (
            <input
              key={key}
              type="text"
              inputMode={inputMode}
              aria-label={label}
              placeholder={label}
              value={contractor[key]}
              onChange={(event) => {
                props.onContractorChange({ ...contractor, [key]: event.target.value });
              }}
            />
          ))}
        </div>
        <p className="toolbar-hint">
          Контакты попадут на обложку и на каждый лист паспорта. Хранятся в этом браузере для всех
          объектов.
        </p>
      </details>
    </>
  );
}
