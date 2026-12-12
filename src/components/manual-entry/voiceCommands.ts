/**
 * Simple rule-based voice command parser and item matcher for Quick Text grocery dictation.
 * Supports English commands across all languages (`"remove <item>"`, `"change <item> to <qty> <unit>"`,
 * `"clear all"`, `"done"`) plus simple Malayalam equivalents (`"തീർന്നു"`, `"എല്ലാം കളയൂ"`, `"<item> കളയൂ"`).
 */
import type { QuickParseItem } from '../../services/api.ts';
import { parseSingleGrocerySegment } from '../../../server/utils/quickParseSplitter.ts';

export type VoiceCommand =
  | { type: 'done'; raw: string }
  | { type: 'clear_all'; raw: string }
  | { type: 'remove'; target: string; raw: string }
  | { type: 'change'; target: string; quantityValue: string; unit?: string; raw: string };

/**
 * Parses a finalized spoken phrase into a structured voice command if it matches one of
 * the supported English or Malayalam command patterns; otherwise returns `null`.
 *
 * @param transcript - Finalized speech recognition phrase.
 * @returns Parsed `VoiceCommand` or `null` when the phrase is a regular food item.
 */
export function parseVoiceCommand(transcript: string): VoiceCommand | null {
  const cleaned = transcript
    .trim()
    .replace(/[.!?,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  // 1. "done" / "തീർന്നു" / "മതി"
  if (
    /^(?:done|stop listening|finish|finished|that'?s all|തീർന്നു|തീർന്നുപോയി|മതി)$/i.test(
      cleaned
    )
  ) {
    return { type: 'done', raw: cleaned };
  }

  // 2. "clear all" / "എല്ലാം കളയൂ" / "എല്ലാം മാറ്റൂ"
  if (
    /^(?:clear all|clear list|clear everything|reset list|reset all|എല്ലാം കളയൂ|എല്ലാം മാറ്റൂ)$/i.test(
      cleaned
    )
  ) {
    return { type: 'clear_all', raw: cleaned };
  }

  // 3. "remove <item>" / "<item> കളയൂ" / "<item> മാറ്റൂ"
  const removeEn = cleaned.match(/^(?:remove|delete|drop)\s+(.+)$/i);
  if (removeEn && removeEn[1].trim()) {
    return { type: 'remove', target: removeEn[1].trim(), raw: cleaned };
  }

  const removeMlSuffix = cleaned.match(/^(.+?)\s+(?:കളയൂ|കളയുക|മാറ്റൂ|ഒഴിവാക്കൂ)$/i);
  if (removeMlSuffix && removeMlSuffix[1].trim()) {
    return { type: 'remove', target: removeMlSuffix[1].trim(), raw: cleaned };
  }

  // 4. "change <item> to <qty> <unit>"
  const changeEn = cleaned.match(/^(?:change|update|set|make)\s+(.+?)\s+(?:to|as)\s+(.+)$/i);
  if (changeEn) {
    const target = changeEn[1].trim();
    const rhs = changeEn[2].trim();
    if (target && rhs) {
      if (/^\d+(?:\.\d+)?$/.test(rhs)) {
        return {
          type: 'change',
          target,
          quantityValue: rhs,
          raw: cleaned,
        };
      }
      const parsedRhs = parseSingleGrocerySegment(`${rhs} item`);
      return {
        type: 'change',
        target,
        quantityValue: parsedRhs.quantityValue,
        unit: parsedRhs.unit,
        raw: cleaned,
      };
    }
  }

  return null;
}

/**
 * Finds the best matching item index in `items` for a spoken `<item>` target string
 * (checking original `parsed.name`, translated `englishName`, `rawText`, and matched dataset name).
 *
 * @param items - Current review table rows.
 * @param target - Item phrase spoken in a `remove` or `change` voice command.
 * @returns Matching index or `-1` if no item matched.
 */
export function findMatchingReviewItemIndex(items: QuickParseItem[], target: string): number {
  const t = target.trim().toLowerCase();
  if (!t) return -1;

  // Exact match on parsed name or englishName
  const exactIdx = items.findIndex(
    (item) =>
      item.parsed.name.trim().toLowerCase() === t ||
      item.parsed.englishName.trim().toLowerCase() === t
  );
  if (exactIdx !== -1) return exactIdx;

  // Substring match against parsed name, englishName, or matched dataset name
  const subIdx = items.findIndex((item) => {
    const pName = item.parsed.name.trim().toLowerCase();
    const eName = item.parsed.englishName.trim().toLowerCase();
    const mName = item.match.product?.name.trim().toLowerCase() || '';
    return (
      pName.includes(t) ||
      t.includes(pName) ||
      eName.includes(t) ||
      t.includes(eName) ||
      (mName && (mName.includes(t) || t.includes(mName)))
    );
  });
  if (subIdx !== -1) return subIdx;

  // Token overlap fallback
  const tokens = t.split(/\s+/).filter((w) => w.length >= 2);
  if (tokens.length === 0) return -1;
  return items.findIndex((item) => {
    const corpus = `${item.parsed.name} ${item.parsed.englishName} ${item.rawText}`.toLowerCase();
    return tokens.some((tok) => corpus.includes(tok));
  });
}
