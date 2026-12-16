import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((error) => {
      console.error('ServeFlow service worker registration failed:', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <PWAInstallPrompt />
  </>
);
