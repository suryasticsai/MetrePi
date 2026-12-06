import { createRoot } from 'react-dom/client';
import { App } from './App';
import './app.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root not found');

// NOTE: no React.StrictMode — PeerJS peer lifecycle + realtime listeners
// are managed manually; double-invoking effects in dev would thrash the socket.
createRoot(container).render(<App />);

// Register the light service worker for installability + app-shell caching.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch(() => {
      /* SW optional */
    });
  });
}
