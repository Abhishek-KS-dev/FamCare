/**
 * Browser entry point for the NutriGuard React application. Mounts the root `App`
 * component into `#root` and loads global Tailwind v4 / theme styles from `index.css`.
 */
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

// Find the root DOM node and render the top-level React component tree inside an ErrorBoundary.
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary scope="app">
    <App />
  </ErrorBoundary>
);
