/**
 * Product lookup routes (`/products/barcode/:barcode`, `/products/search`, `/products/ifct-search`).
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by Manual Entry and Product Comparison.
 * Depends on `requireAuth`, `server/services/openFoodFacts.ts`, and `server/services/ifct.ts`.
 */
import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { searchIFCT } from '../services/ifct.ts';
import { fetchProductByBarcode, searchOpenFoodFactsProducts } from '../services/openFoodFacts.ts';
import { runQuickParsePipeline } from '../services/quickParseGemini.ts';
import { MAX_QUICK_PARSE_CHARS } from '../utils/quickParseSplitter.ts';
import { checkRouteRateLimit } from '../utils/rateLimit.ts';
import { sanitizeString } from '../utils/sanitize.ts';
import type { QuickParseResponse } from '../types.ts';

export const productsRouter = Router();

/**
 * GET /api/products/barcode/:barcode — Protected route (`requireAuth`).
 */
productsRouter.get('/products/barcode/:barcode', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const barcode = sanitizeString(req.params.barcode, 24);
    const result = await fetchProductByBarcode(barcode);
    res.json(result);
  } catch (err) {
    console.error('[FamCare] /products/barcode/:barcode failed:', err);
    res.status(500).json({ found: false, product: null, error: 'Failed to query Open Food Facts.' });
  }
});

/**
 * GET /api/products/search — Protected route (`requireAuth`).
 */
productsRouter.get('/products/search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = sanitizeString(req.query.q, 80);
    if (!q || q.length < 2) {
      res.status(400).json({ error: 'Please provide at least 2 characters to search Open Food Facts.' });
      return;
    }
    const result = await searchOpenFoodFactsProducts(q, { pageSize: 12 });
    res.json(result);
  } catch (err) {
    console.error('[FamCare] /products/search failed:', err);
    res.status(500).json({ products: [], queryUsed: '', error: 'Failed to search Open Food Facts.' });
  }
});

/**
 * GET /api/products/ifct-search — Protected route (`requireAuth`).
 */
productsRouter.get('/products/ifct-search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = sanitizeString(req.query.q, 80);
    if (!q || q.length < 2) {
      res.status(400).json({ error: 'Please provide at least 2 characters to search IFCT.' });
      return;
    }
    const results = searchIFCT(q, 5);
    res.json({ results, queryUsed: q });
  } catch (err) {
    console.error('IFCT search error:', err);
    res.status(500).json({ results: [], queryUsed: '', error: 'Failed to search IFCT 2017 database.' });
  }
});

/**
 * POST /api/products/quick-parse — Protected route (`requireAuth`, rate-limited).
 * Splits a multi-item grocery string (typed or spoken) into structured grocery items
 * with normalized quantities, units, categories, and packaged-food likelihood hints.
 */
productsRouter.post('/products/quick-parse', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!checkRouteRateLimit('quick-parse', req, res, req.user?.userId, 30, 60 * 1000)) {
    return;
  }

  try {
    const rawBodyText = typeof req.body?.text === 'string' ? req.body.text : '';
    if (rawBodyText.trim().length > MAX_QUICK_PARSE_CHARS * 5) {
      res.status(400).json({ error: 'Grocery list text is too long. Please shorten it and try again.' });
      return;
    }

    const sanitizedText = sanitizeString(rawBodyText, MAX_QUICK_PARSE_CHARS);
    if (!sanitizedText) {
      res.status(400).json({ error: 'Please enter or speak at least one grocery item.' });
      return;
    }

    const response = await runQuickParsePipeline(sanitizedText, {
      rawLengthTruncated: rawBodyText.trim().length > MAX_QUICK_PARSE_CHARS,
    });

    res.json(response);
  } catch (err) {
    console.error('Quick-parse error:', err);
    res.status(500).json({ error: 'Failed to parse grocery list items.' });
  }
});
