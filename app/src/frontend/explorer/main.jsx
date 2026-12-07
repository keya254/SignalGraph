import React from 'react';
import { createRoot } from 'react-dom/client';
import 'reactflow/dist/style.css';
import App from './App';

const rootEl = document.getElementById('root');

// Surface fatal errors on-screen instead of a blank panel (Custom UI has no server logs
// for the browser side, so this is our only diagnostic channel).
function showFatal(message) {
  rootEl.innerHTML = `<pre style="color:#AE2E24;white-space:pre-wrap;font:12px/1.4 monospace;padding:12px">SignalGraph explorer failed to load:\n${String(
    message
  )}</pre>`;
}
window.addEventListener('error', (e) => showFatal(e.message || e.error));
window.addEventListener('unhandledrejection', (e) => showFatal(e.reason));

try {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
} catch (e) {
  showFatal(e);
}
