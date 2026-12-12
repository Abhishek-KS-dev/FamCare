/**
 * Central Express API router index mounted under `/api`.
 * Imported by `server/routes/api.ts` (and in turn `server.ts` and `api/index.ts`).
 * Depends on Express `Router` and the 8 domain route modules in `server/routes/`.
 */
import { Router } from 'express';
import { agentRouter } from './agent.routes.ts';
import { authRouter } from './auth.routes.ts';
import { budgetsRouter } from './budgets.routes.ts';
import { conditionsRouter } from './conditions.routes.ts';
import { familiesRouter } from './families.routes.ts';
import { familyMembersRouter } from './familyMembers.routes.ts';
import { ocrRouter } from './ocr.routes.ts';
import { productsRouter } from './products.routes.ts';
import { purchasesRouter } from './purchases.routes.ts';
import { voiceRouter } from './voice.routes.ts';

export const apiRouter = Router();

apiRouter.use(authRouter);
apiRouter.use(familiesRouter);
apiRouter.use(familyMembersRouter);
apiRouter.use(productsRouter);
apiRouter.use(ocrRouter);
apiRouter.use(agentRouter);
apiRouter.use(purchasesRouter);
apiRouter.use(budgetsRouter);
apiRouter.use(conditionsRouter);
apiRouter.use(voiceRouter);
