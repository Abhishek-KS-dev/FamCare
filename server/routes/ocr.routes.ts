/**
 * Package label OCR extraction route (`/ocr/extract`) converting uploaded images into editable nutrition/ingredient drafts.
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by `src/components/OcrScannerSection.tsx`.
 * Delegates through the unified Food Intelligence Agent (`runOcrLabelExtractionAgent` -> `scan_label_image` tool).
 */
import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { runOcrLabelExtractionAgent } from '../services/foodIntelligenceAgent.ts';

export const ocrRouter = Router();

/**
 * POST /api/ocr/extract — Protected route (`requireAuth`).
 */
ocrRouter.post('/ocr/extract', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await runOcrLabelExtractionAgent({
      imageBase64: req.body?.imageBase64,
      mimeType: req.body?.mimeType,
      userId: req.user!.userId,
    });

    if (result.ok === false) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    res.json({ extraction: result.extraction, executionLogs: result.executionLogs });
  } catch (err) {
    console.error('OCR extract error:', err);
    const msg = err instanceof Error ? err.message : 'Failed to extract label via Gemini Vision.';
    res.status(500).json({ error: msg });
  }
});
