/**
 * Local Node/Express development and production server entry point.
 * Started via `npm run dev` or `npm start`; serves `/api` routes and Vite/static client assets.
 * Depends on Express, `server/db/store.ts`, `server/routes/api.ts`, and env security checks.
 */
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { getJwtSecret } from './server/middleware/auth.ts';
import { resolveAppUrl } from './server/services/email.ts';
import { initializeDatabase } from './server/db/store.ts';
import { apiRouter } from './server/routes/api.ts';
import { securityHeaders } from './server/middleware/security.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  // Validate JWT_SECRET and production APP_URL upfront before opening the HTTP port.
  getJwtSecret();
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
    resolveAppUrl();
  }

  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use('/api/voice/transcribe', express.json({ limit: '8mb' }));
  app.use((req, res, next) => {
    if (req.path === '/api/voice/transcribe') return next();
    return express.json({ limit: '2mb' })(req, res, next);
  });

  const dbStatus = await initializeDatabase();
  console.log(`[FamCare] Storage initialized: ${dbStatus.mode} — ${dbStatus.notice}`);

  app.use('/api', apiRouter);

  // Return JSON 404 for unknown API paths
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[FamCare] Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[FamCare] Fatal startup error:', err);
  process.exit(1);
});
