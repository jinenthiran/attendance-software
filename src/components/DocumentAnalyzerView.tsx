import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Copy,
  FileSearch,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Plus,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { CustomerLocation } from '../types/attendance';
import { parseGeminiError } from '../utils/geminiErrors';
import { DocumentAnalysisMode } from '../utils/documentMime';

interface ExtractedStructuredRecord {
  customerName?: string;
  locationName?: string;
  fullAddress?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  serviceDates?: string[];
}

interface DocumentAnalyzerViewProps {
  onImportExtractedLocations: (
    records: Array<Omit<CustomerLocation, 'id'>>
  ) => Promise<void> | void;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', title: string, detail?: string) => void;
}

const MODE_PRESETS: Array<{
  id: DocumentAnalysisMode;
  label: string;
  description: string;
  defaultPrompt: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'summarize',
    label: 'Summarize Key Points',
    description: 'Executive summary of scope, covered branches, dates, and obligations.',
    defaultPrompt:
      'Summarize the key points, covered customer sites, contract validity dates, and service schedule terms strictly from this document.',
    icon: FileText,
  },
  {
    id: 'extract',
    label: 'Extract Structured Data',
    description: 'Pull customer names, locations, addresses, PIN codes, and service dates.',
    defaultPrompt:
      'Extract all customer names, location names, registered site addresses, cities, states, PIN codes, and service dates found in this document.',
    icon: FileSpreadsheet,
  },
  {
    id: 'qa',
    label: 'Ask Question',
    description: 'Ask a specific compliance or operational question grounded in the file.',
    defaultPrompt:
      'What pest control service frequencies, branch addresses, and reporting requirements are specified in this document?',
    icon: HelpCircle,
  },
];

export const DocumentAnalyzerView: React.FC<DocumentAnalyzerViewProps> = ({
  onImportExtractedLocations,
  onNotify,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mode, setMode] = useState<DocumentAnalysisMode>('extract');
  const [question, setQuestion] = useState(MODE_PRESETS[1].defaultPrompt);
  const [highThinking, setHighThinking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [analysisText, setAnalysisText] = useState('');
  const [structuredRecords, setStructuredRecords] = useState<ExtractedStructuredRecord[]>([]);
  const [keyFacts, setKeyFacts] = useState<string[]>([]);
  const [analyzedMeta, setAnalyzedMeta] = useState<{
    fileName: string;
    mimeType: string;
    usedFilesApi: boolean;
  } | null>(null);
  const [importedCount, setImportedCount] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleModeChange = (nextMode: DocumentAnalysisMode) => {
    setMode(nextMode);
    const preset = MODE_PRESETS.find((m) => m.id === nextMode);
    if (preset) {
      setQuestion(preset.defaultPrompt);
    }
  };

  const handleFilePicked = (file: File | null) => {
    setSelectedFile(file);
    setError('');
    setImportedCount(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select a PDF, DOCX, XLSX, PPTX, CSV, TXT, or image file first.');
      return;
    }

    setLoading(true);
    setError('');
    setAnalysisText('');
    setStructuredRecords([]);
    setKeyFacts([]);
    setAnalyzedMeta(null);
    setImportedCount(null);

    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mode', mode);
      fd.append('question', question.trim());
      fd.append('highThinking', String(highThinking));

      const resp = await fetch('/api/analyze-document', {
        method: 'POST',
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Document analysis failed.');
      }

      setAnalysisText(String(data.analysis ?? ''));
      setStructuredRecords(Array.isArray(data.structuredRecords) ? data.structuredRecords : []);
      setKeyFacts(Array.isArray(data.keyFacts) ? data.keyFacts : []);
      setAnalyzedMeta({
        fileName: String(data.fileName ?? selectedFile.name),
        mimeType: String(data.mimeType ?? ''),
        usedFilesApi: Boolean(data.usedFilesApi),
      });
      onNotify?.('success', 'Document Analyzed', selectedFile.name);
    } catch (err) {
      const parsed = parseGeminiError(err);
      setError(parsed.userMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyAnalysis = async () => {
    if (!analysisText) return;
    try {
      await navigator.clipboard.writeText(analysisText);
      onNotify?.('info', 'Copied to Clipboard', 'Analysis text copied.');
    } catch {
      onNotify?.('warning', 'Copy Unavailable', 'Select and copy the result text manually.');
    }
  };

  const handleImportRecords = async () => {
    const valid = structuredRecords.filter(
      (r) => r.customerName?.trim() && r.locationName?.trim() && r.fullAddress?.trim()
    );
    if (valid.length === 0) {
      onNotify?.(
        'warning',
        'No Complete Directory Records',
        'Extracted records require Customer Name, Location Name, and Full Address to import.'
      );
      return;
    }

    const mapped: Array<Omit<CustomerLocation, 'id'>> = valid.map((r) => ({
      customerName: String(r.customerName).trim(),
      locationName: String(r.locationName).trim(),
      fullAddress: String(r.fullAddress).trim(),
      city: String(r.city ?? '').trim(),
      state: String(r.state ?? '').trim(),
      pinCode: String(r.pinCode ?? '').trim(),
      status: 'Active',
    }));

    await onImportExtractedLocations(mapped);
    setImportedCount(mapped.length);
    onNotify?.(
      'success',
      'Imported to Directory',
      `Added ${mapped.length} customer location(s) from ${analyzedMeta?.fileName ?? 'document'}.`
    );
  };

  return (
    <div className="max-w-5xl space-y-6 animate-view-enter">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#00B887]">
            Document Intelligence · PDF · DOCX · XLSX · PPTX
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
            Document &amp; File Analyzer
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
            Upload contracts, rate cards, branch schedules, or spreadsheets to summarize clauses, extract structured directory rows, or ask grounded questions.
          </p>
        </div>
        <div className="shrink-0 w-11 h-11 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
          <FileSearch className="w-5 h-5" />
        </div>
      </div>

      {/* Upload & Analysis Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]"
      >
        {/* File Dropzone */}
        <div>
          <label htmlFor="workspace-doc-file" className="block text-xs font-bold text-[#071426] dark:text-[#DCE3EC] mb-2">
            1. Upload Document or Spreadsheet (up to 45 MB)
          </label>
          <input
            ref={fileInputRef}
            id="workspace-doc-file"
            type="file"
            accept=".pdf,.docx,.xlsx,.pptx,.csv,.txt,.png,.jpg,.jpeg,.webp"
            onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
            className="hidden"
          />

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = e.dataTransfer.files?.[0] ?? null;
              if (dropped) handleFilePicked(dropped);
            }}
            className="border-2 border-dashed border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-5 bg-[#F5F7FC] dark:bg-[#071426] flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[#3478F6]/60 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#071426] dark:text-white truncate">
                  {selectedFile ? selectedFile.name : 'Choose a file or drag and drop here'}
                </p>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                  {selectedFile
                    ? `${(selectedFile.size / 1024).toFixed(1)} KB · Ready for grounded Gemini analysis`
                    : 'Supports .pdf, .docx, .xlsx, .pptx, .csv, .txt, .png, .jpg'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedFile && (
                <button
                  type="button"
                  onClick={() => {
                    handleFilePicked(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Clear selected file"
                  className="p-2 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#EF4444] rounded-lg border border-[#DCE3EC] dark:border-[#1E3A63] bg-white dark:bg-[#0D1F38]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#0D1F38] border border-[#164B91]/30 dark:border-[#3478F6]/40 rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159] whitespace-nowrap"
              >
                {selectedFile ? 'Replace File' : 'Browse File'}
              </button>
            </div>
          </div>
        </div>

        {/* Analysis Mode Selector */}
        <div>
          <p className="text-xs font-bold text-[#071426] dark:text-[#DCE3EC] mb-2">
            2. Select Analysis Mode
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {MODE_PRESETS.map((preset) => {
              const Icon = preset.icon;
              const active = mode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleModeChange(preset.id)}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    active
                      ? 'border-[#164B91] dark:border-[#3478F6] bg-[#EBF1FA]/70 dark:bg-[#163159] shadow-xs'
                      : 'border-[#DCE3EC] dark:border-[#1E3A63] bg-white dark:bg-[#071426] hover:bg-[#F5F7FC] dark:hover:bg-[#102644]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#164B91] dark:text-[#3478F6]' : 'text-[#5A6B82] dark:text-[#94A7C2]'
                      }`}
                    />
                    <span className="text-xs font-bold text-[#071426] dark:text-white">
                      {preset.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] mt-1.5 leading-relaxed">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Prompt Input & Submit */}
        <div className="space-y-3">
          <label
            htmlFor="workspace-doc-question"
            className="block text-xs font-bold text-[#071426] dark:text-[#DCE3EC]"
          >
            3. Instructions or Question
          </label>
          <textarea
            id="workspace-doc-question"
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a specific question or specify fields to extract..."
            className="w-full px-3.5 py-2.5 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#071426] dark:text-[#DCE3EC] cursor-pointer">
              <input
                type="checkbox"
                checked={highThinking}
                onChange={(e) => setHighThinking(e.target.checked)}
                className="w-4 h-4 accent-[#164B91] rounded border-[#DCE3EC]"
              />
              <span>Deep Reasoning Mode (Best for dense multi-page service contracts)</span>
            </label>

            <button
              type="submit"
              disabled={loading || !selectedFile}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#00B887] hover:bg-[#009E74] text-[#071426] text-xs font-bold rounded-xl disabled:opacity-55 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              <span>{loading ? 'Analyzing Document...' : 'Analyze Document'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-sm text-red-900 dark:text-red-300 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Results Area */}
      {(analysisText || structuredRecords.length > 0) && (
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DCE3EC] dark:border-[#1E3A63]">
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Grounded Analysis Output
              </h3>
              {analyzedMeta && (
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 font-mono">
                  {analyzedMeta.fileName} · {analyzedMeta.mimeType}
                  {analyzedMeta.usedFilesApi ? ' · Gemini Files API' : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {analysisText && (
                <button
                  type="button"
                  onClick={handleCopyAnalysis}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
                >
                  <Copy className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
                  <span>Copy Output</span>
                </button>
              )}

              {structuredRecords.length > 0 && (
                <button
                  type="button"
                  onClick={handleImportRecords}
                  disabled={importedCount !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#164B91] rounded-lg hover:bg-[#0E356B] disabled:opacity-60"
                >
                  {importedCount !== null ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Imported {importedCount} Location(s)</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Import Locations to Directory</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {keyFacts.length > 0 && (
            <div className="bg-[#EBF1FA]/60 dark:bg-[#102644] border border-[#3478F6]/30 rounded-xl p-4">
              <p className="text-xs font-bold text-[#164B91] dark:text-[#60A5FA] uppercase tracking-wide mb-2">
                Key Highlights
              </p>
              <ul className="space-y-1 text-xs text-[#071426] dark:text-[#DCE3EC] list-disc list-inside">
                {keyFacts.map((fact, i) => (
                  <li key={i}>{fact}</li>
                ))}
              </ul>
            </div>
          )}

          {structuredRecords.length > 0 && (
            <div className="overflow-x-auto border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-[#5A6B82] dark:text-[#94A7C2] font-semibold border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Location</th>
                    <th className="py-2.5 px-3">Registered Address</th>
                    <th className="py-2.5 px-3">PIN</th>
                    <th className="py-2.5 px-3">Dates</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63]">
                  {structuredRecords.map((rec, idx) => (
                    <tr key={idx} className="hover:bg-[#F5F7FC]/60 dark:hover:bg-[#102644]">
                      <td className="py-2.5 px-3 font-semibold text-[#071426] dark:text-white">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA] shrink-0" />
                          <span>{rec.customerName || '—'}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#164B91] dark:text-[#60A5FA]">
                        {rec.locationName || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#071426]/90 dark:text-[#DCE3EC]">
                        {rec.fullAddress || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#5A6B82] dark:text-[#94A7C2]">
                        {rec.pinCode || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#00B887]">
                        {rec.serviceDates?.length ? rec.serviceDates.join(', ') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {analysisText && (
            <div className="bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-4 text-sm text-[#071426] dark:text-[#DCE3EC] whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
              {analysisText}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
