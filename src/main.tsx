/**
 * Browser entry point for the NutriGuard React application. Mounts the root `App`
 * component into `#root` and loads global Tailwind v4 / theme styles from `index.css`.
 */
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Find the root DOM node and render the top-level React component tree.
createRoot(document.getElementById('root')!).render(<App />);
