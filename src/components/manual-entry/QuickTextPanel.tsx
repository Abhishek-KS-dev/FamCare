/**
 * Quick Text natural-language food entry panel, Web Speech API dictation controls,
 * voice-command undo toast, and multi-item Review Table displayed when `"Quick text"`
 * is selected in Manual Food Entry. Rendered by `ManualEntrySection.tsx`.
 */
import {
  AlertCircle,
  Info,
  Loader2,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { AgentAnalysisReport, QuickParseItem } from '../../services/api.ts';
import type { BulkAnalyzeSummary } from './bulkAnalyzeHelpers.ts';
import { QuickTextReviewTable } from './QuickTextReviewTable.tsx';
import {
  SPEECH_LANGUAGES,
  type SpeechLanguageCode,
  type VoiceInputMode,
} from './useSpeechRecognition.ts';

export interface VoiceToastState {
  id: number;
  message: string;
  canUndo: boolean;
}

interface QuickTextPanelProps {
  quickText: string;
  displayQuickText: string;
  analyzing: boolean;
  parsing: boolean;
  error: string | null;
  infoNotice: string | null;
  reviewItems: QuickParseItem[];
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
  truncated: boolean;
  parseStatusMessage: string;
  speechSupported: boolean;
  voiceMode?: VoiceInputMode;
  isListening: boolean;
  isTranscribing?: boolean;
  permissionDenied: boolean;
  speechError: string | null;
  languageFallbackHint: string | null;
  speechLanguage: SpeechLanguageCode;
  voiceToast: VoiceToastState | null;
  onChangeQuickText: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  onChangeSpeechLanguage: (lang: SpeechLanguageCode) => void;
  onStartListening: () => void;
  onStopListening: () => void;
  onClearAll: () => void;
  onUndoVoiceCommand: () => void;
  onDismissVoiceToast: () => void;
  onUpdateItem: (
    id: string,
    patch: Partial<{ name: string; quantityValue: string; unit: string; category: string }>
  ) => void;
  onSelectCandidate: (id: string, choiceValue: string) => void;
  onRemoveItem: (id: string) => void;
  onAddItem: (name: string, quantityValue: string, unit: string) => void;
  onEditInGuided: (item: QuickParseItem) => void;
  onAnalyzeAll: (logPurchases: boolean) => void;
  pricesById?: Record<string, string>;
  onChangeItemPrice?: (id: string, price: string) => void;
  bulkProgress?: { current: number; total: number; name: string } | null;
  bulkSummary?: BulkAnalyzeSummary | null;
  bulkActionError?: string | null;
  noMemberSelected?: boolean;
  hasFamily?: boolean;
  onOpenReport?: (report: AgentAnalysisReport) => void;
}

/**
 * Renders the Quick Text multi-item textarea, voice dictation controls (language selector,
 * Listening indicator, Stop button, graceful fallback hint, and undoable command toast),
 * and the interactive review table.
 *
 * @param props - Controlled text/voice/review state and action handlers from `ManualEntrySection`.
 * @returns Quick text entry card JSX element.
 */
export function QuickTextPanel({
  quickText,
  displayQuickText,
  analyzing,
  parsing,
  error,
  infoNotice,
  reviewItems,
  orchestrationMode,
  truncated,
  parseStatusMessage,
  speechSupported,
  voiceMode = 'native_speech',
  isListening,
  isTranscribing = false,
  permissionDenied,
  speechError,
  languageFallbackHint,
  speechLanguage,
  voiceToast,
  onChangeQuickText,
  onSubmit,
  onChangeSpeechLanguage,
  onStartListening,
  onStopListening,
  onClearAll,
  onUndoVoiceCommand,
  onDismissVoiceToast,
  onUpdateItem,
  onSelectCandidate,
  onRemoveItem,
  onAddItem,
  onEditInGuided,
  onAnalyzeAll,
  pricesById = {},
  onChangeItemPrice,
  bulkProgress = null,
  bulkSummary = null,
  bulkActionError = null,
  noMemberSelected = false,
  hasFamily = true,
  onOpenReport,
}: QuickTextPanelProps) {
  const [showMicHelp, setShowMicHelp] = useState(false);
  return (
    <div className="card p-6 space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <label
            htmlFor="quick-entry-textarea"
            className="block text-xs font-semibold text-[var(--color-surface-800)]"
          >
            Natural Language &amp; Voice Grocery List
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-primary-50)] text-[var(--color-primary-800)] border border-[var(--color-primary-200)]"
              aria-live="polite"
            >
              {reviewItems.length} item{reviewItems.length === 1 ? '' : 's'} recognized
            </span>

            {speechSupported && (
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="quick-speech-language"
                  className="text-[11px] font-medium text-[var(--color-surface-600)]"
                >
                  Voice:
                </label>
                <select
                  id="quick-speech-language"
                  value={speechLanguage}
                  disabled={analyzing}
                  onChange={(e) => onChangeSpeechLanguage(e.target.value as SpeechLanguageCode)}
                  aria-label="Speech recognition language"
                  className="input py-1 px-2 text-xs"
                >
                  {SPEECH_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.nativeLabel !== lang.label ? `${lang.label} (${lang.nativeLabel})` : lang.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <p className="text-xs text-[var(--color-surface-500)] mb-3">
          Speak or type your whole grocery list in English or Malayalam (e.g. &ldquo;2 kg basmati rice, half a litre milk&rdquo; or &ldquo;2 കിലോ അരി പിന്നെ അര ലിറ്റർ പാൽ&rdquo;).
        </p>

        <form onSubmit={onSubmit} className="space-y-3.5">
          <div className="relative">
            <textarea
              id="quick-entry-textarea"
              rows={3}
              value={displayQuickText}
              disabled={analyzing}
              onChange={(e) => onChangeQuickText(e.target.value)}
              placeholder='e.g. "2 kg basmati rice, half a litre milk, a dozen eggs, one packet Maggi and 250g paneer"'
              className="input pr-4"
            />
          </div>

          {/* Voice status / fallback hints */}
          {isListening && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-xs text-[var(--color-primary-900)]"
            >
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--color-primary-500)] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--color-primary-600)]" />
                </span>
                <span className="font-semibold">
                  {voiceMode === 'server_transcribe'
                    ? 'Recording... tap to stop'
                    : 'Listening...'}
                </span>
                <span className="text-[var(--color-primary-700)] hidden sm:inline">
                  {voiceMode === 'server_transcribe'
                    ? 'Speak your grocery list, then tap Stop to transcribe and append.'
                    : 'Pause naturally between items; commands like "remove milk", "change rice to 2 kg", "clear all", "done" work live.'}
                </span>
              </div>
              <button
                type="button"
                onClick={onStopListening}
                aria-label="Stop voice dictation"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[var(--color-danger-200)] text-[var(--color-danger-700)] hover:bg-[var(--color-danger-50)] font-semibold cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          )}

          {isTranscribing && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-xs text-[var(--color-primary-900)]"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-primary-700)]" />
              <span className="font-semibold">Transcribing...</span>
              <span className="text-[var(--color-primary-700)]">
                Appending spoken items to your grocery list.
              </span>
            </div>
          )}

          {!speechSupported && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[var(--color-surface-100)] border border-[var(--color-surface-200)] text-xs text-[var(--color-surface-600)] flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-surface-500)]" />
              <span>
                Voice dictation is not supported in this browser. You can still type your full grocery list above.
              </span>
            </div>
          )}

          {(speechError || permissionDenied) && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] text-xs text-[var(--color-warning-900)] space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-warning-700)]" />
                  <span>
                    {speechError ||
                      "Allow the microphone from the lock icon in the address bar, or in Brave's site settings, then reload."}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMicHelp((prev) => !prev)}
                  aria-expanded={showMicHelp}
                  className="text-[11px] font-semibold text-[var(--color-primary-800)] underline whitespace-nowrap cursor-pointer"
                >
                  {showMicHelp ? 'Hide microphone help' : 'Microphone help'}
                </button>
              </div>

              {showMicHelp && (
                <ul className="pl-6 list-disc text-[11px] text-[var(--color-surface-700)] space-y-1 pt-1 border-t border-[var(--color-warning-200)]">
                  <li>
                    <span className="font-semibold">Address bar:</span> Click the lock icon &rarr; Site settings &rarr; Microphone &rarr; Allow, then reload.
                  </li>
                  <li>
                    <span className="font-semibold">Brave Shields / privacy:</span> Open <code className="font-mono">brave://settings/content/microphone</code> and allow <code className="font-mono">http://localhost:3000</code>.
                  </li>
                  <li>
                    <span className="font-semibold">OS privacy:</span> Check Windows Settings &rarr; Privacy &amp; security &rarr; Microphone and allow your browser to access the mic.
                  </li>
                </ul>
              )}
            </div>
          )}

          {languageFallbackHint && (
            <div role="status" className="p-3 rounded-xl bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] text-xs text-[var(--color-warning-800)] flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{languageFallbackHint}</span>
            </div>
          )}

          {voiceToast && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--color-surface-900)] text-white text-xs shadow-sm"
            >
              <span>{voiceToast.message}</span>
              <div className="flex items-center gap-2">
                {voiceToast.canUndo && (
                  <button
                    type="button"
                    onClick={onUndoVoiceCommand}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Undo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDismissVoiceToast}
                  aria-label="Dismiss notification"
                  className="p-0.5 text-white/75 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoNotice && (
            <div role="status" className="p-3.5 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-xs text-[var(--color-primary-800)] flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {speechSupported && !isListening && (
              <button
                type="button"
                onClick={onStartListening}
                disabled={analyzing || isTranscribing}
                aria-label="Start voice dictation"
                className="btn-secondary"
              >
                {isTranscribing ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--color-primary-700)]" />
                ) : (
                  <Mic className="w-4 h-4 text-[var(--color-primary-700)]" />
                )}
                <span>
                  {isTranscribing
                    ? 'Transcribing...'
                    : quickText.trim()
                      ? 'Append by voice'
                      : 'Speak list'}
                </span>
              </button>
            )}

            <button
              type="submit"
              disabled={parsing || analyzing || !quickText.trim()}
              className="btn-primary"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Parsing &amp; Matching...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{reviewItems.length > 0 ? 'Re-parse List' : 'Parse & Match Items'}</span>
                </>
              )}
            </button>

            {(quickText.trim().length > 0 || reviewItems.length > 0) && (
              <button
                type="button"
                onClick={onClearAll}
                disabled={analyzing}
                aria-label="Clear grocery text and review list"
                className="btn-ghost text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </form>

        {reviewItems.length > 0 && (
          <QuickTextReviewTable
            items={reviewItems}
            orchestrationMode={orchestrationMode}
            truncated={truncated}
            analyzing={analyzing}
            statusMessage={parseStatusMessage}
            onUpdateItem={onUpdateItem}
            onSelectCandidate={onSelectCandidate}
            onRemoveItem={onRemoveItem}
            onAddItem={onAddItem}
            onEditInGuided={onEditInGuided}
            onAnalyzeAll={onAnalyzeAll}
            onClearAll={onClearAll}
            pricesById={pricesById}
            onChangeItemPrice={onChangeItemPrice}
            bulkProgress={bulkProgress}
            bulkSummary={bulkSummary}
            bulkActionError={bulkActionError}
            noMemberSelected={noMemberSelected}
            hasFamily={hasFamily}
            onOpenReport={onOpenReport}
          />
        )}
      </div>
    </div>
  );
}
