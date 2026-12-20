import { loadImage, showImages } from './editor/images';
import { baseLayout, createDemoProject } from './editor/project';
import { browserContext, createEditorStore } from './editor/store';
import { openDatabase } from './storage/db';
import { createWorkspace } from './storage/workspace';
let persistenceRequested = false;

/** Просит браузер не стирать базу при нехватке места. Firefox спрашивает человека, поэтому один раз. */
function requestPersistence() {
  // Вне безопасного контекста, например по http с телефона в локальной сети, StorageManager нет.
  if (!persistenceRequested && 'storage' in navigator) {
    persistenceRequested = true;
    navigator.storage.persist().catch(() => undefined);
  }
}

const demo = createDemoProject(browserContext);
export const editor = createEditorStore(baseLayout(demo));
export const database = openDatabase();
export const workspace = createWorkspace({
  project: demo,
  editor,
  database,
  images: { load: loadImage, show: showImages },
  context: browserContext,
  persist: requestPersistence,
});
export const startup = workspace.getState().start();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void workspace.getState().flush();
});
