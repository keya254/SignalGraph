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

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error('[signalgraph-explorer]', error);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 16, fontFamily: 'system-ui', fontSize: 13, color: '#AE2E24' }}>
          <strong>SignalGraph hit an error rendering this incident.</strong>
          <pre style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{String(this.state.error && this.state.error.message || this.state.error)}</pre>
          <button
            style={{ marginTop: 8, padding: '6px 12px', borderRadius: 6, border: '1px solid #0C66E4', background: '#0C66E4', color: '#fff', cursor: 'pointer' }}
            onClick={() => window.location.reload()}
          >
            Reload panel
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

try {
  createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
} catch (e) {
  showFatal(e);
}
