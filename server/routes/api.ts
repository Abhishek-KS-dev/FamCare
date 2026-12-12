/**
 * Compatibility entry point re-exporting `apiRouter` from `server/routes/index.ts`
 * so `server.ts` and `api/index.ts` keep importing `server/routes/api.ts` unchanged.
 */
export { apiRouter } from './index.ts';
