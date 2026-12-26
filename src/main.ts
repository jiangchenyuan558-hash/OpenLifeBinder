import './styles/main.css';
import { startApp } from './app';

void startApp();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline cache registration failure should not block core app usage
    });
  });
}
