import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Express } from './express/Express';
import { startup } from './session';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Нет элемента #root');
}

await startup;
createRoot(container).render(
  <StrictMode>
    <Express />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {
    console.warn('Офлайн-режим недоступен');
  });
}
