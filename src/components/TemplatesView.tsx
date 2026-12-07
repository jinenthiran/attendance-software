import React, { useRef, useState } from 'react';
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Edit2,
  Trash2,
  Star,
  Check,
  X,
  Maximize2,
} from 'lucide-react';
import { AttendanceTemplateRecord } from '../types/attendance';
import { createSampleAttendancePdf, wrapImageAsOriginalPdf } from '../utils/pdfTemplateEngine';
import { inspectPdfWithPdfJs, renderPdfFirstPagePreview } from '../utils/pdfInspector';
import { PdfPreviewModal } from './PdfPreviewModal';

interface TemplatesViewProps {
  templates: AttendanceTemplateRecord[];
  defaultTemplateId?: string;
  onSaveTemplate: (
    record: AttendanceTemplateRecord,
    rawPdfBytes?: Uint8Array
  ) => Promise<void> | void;
  onRenameTemplate?: (id: string, newName: string) => Promise<void> | void;
  onDeleteTemplate?: (id: string) => Promise<void> | void;
  onSetDefaultTemplate?: (id: string) => Promise<void> | void;
  onGetTemplateBytes?: (tpl: AttendanceTemplateRecord) => Promise<Uint8Array>;
  onUseInPrepare: (
    bytes: Uint8Array,
    fileName: string,
    templateId?: string,
    savedLayout?: AttendanceTemplateRecord['savedLayout']
  ) => Promise<void> | void;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', title: string, detail?: string) => void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  templates,
  defaultTemplateId,
  onSaveTemplate,
  onRenameTemplate,
  onDeleteTemplate,
  onSetDefaultTemplate,
  onGetTemplateBytes,
  onUseInPrepare,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>('');
  const [previewTemplate, setPreviewTemplate] = useState<AttendanceTemplateRecord | null>(null);
  const [fullModalOpen, setFullModalOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [previewPages, setPreviewPages] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState('');

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmTpl, setDeleteConfirmTpl] = useState<AttendanceTemplateRecord | null>(null);

  const handleUploadTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setInspecting(true);
    setStatusMessage('');
    try {
      const rawBuf = new Uint8Array(await file.arrayBuffer());
      const pdfBytes =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
          ? rawBuf
          : await wrapImageAsOriginalPdf(rawBuf, file.type || 'image/jpeg');

      const inspected = await inspectPdfWithPdfJs(pdfBytes);
      setPreviewPages(inspected.pagePreviews);
      setSelectedPageIdx(inspected.layout.targetPageIndex);
      if (inspected.pagePreviews[inspected.layout.targetPageIndex]) {
        setPreviewImg(inspected.pagePreviews[inspected.layout.targetPageIndex]);
        setPreviewTitle(file.name);
      }

      const record: AttendanceTemplateRecord = {
        id: `tpl_${Date.now()}`,
        name: file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
        fileType: file.type || 'application/pdf',
        pageWidth: Math.round(inspected.layout.pageWidth),
        pageHeight: Math.round(inspected.layout.pageHeight),
        pageCount: inspected.layout.pageCount,
        orientation: inspected.layout.orientation,
        detectedMonthLabel: inspected.layout.monthField?.originalText || undefined,
        detectedAddressSnippet: inspected.layout.addressField?.originalText || undefined,
        detectedDayColumnsCount: inspected.layout.dayCells.length,
        savedLayout: inspected.layout,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await onSaveTemplate(record, pdfBytes);
      setPreviewTemplate(record);
      const summary = `Inspected "${file.name}": ${record.pageWidth}×${record.pageHeight} pt (${record.orientation}), ${record.pageCount} page(s), ${record.detectedDayColumnsCount} day columns detected.`;
      setStatusMessage(summary);
      onNotify?.('success', 'Master Template Saved', summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to inspect template.';
      setStatusMessage(msg);
      onNotify?.('error', 'Template Inspection Error', msg);
    } finally {
      setInspecting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDownloadSample = async () => {
    const bytes = await createSampleAttendancePdf();
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePreviewTemplate = async (tpl: AttendanceTemplateRecord) => {
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewTitle(tpl.name);
    setPreviewTemplate(tpl);
    try {
      const bytes = onGetTemplateBytes
        ? await onGetTemplateBytes(tpl)
        : await createSampleAttendancePdf();
      const firstImg = await renderPdfFirstPagePreview(bytes, 0);
      if (!firstImg) {
        throw new Error('Template PDF preview could not be rendered.');
      }
      setPreviewPages([firstImg]);
      setSelectedPageIdx(0);
      setPreviewImg(firstImg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not render template preview.';
      setPreviewImg(null);
      setPreviewError(msg);
      onNotify?.('error', 'Preview Unavailable', msg);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleUseTemplate = async (tpl: AttendanceTemplateRecord) => {
    const bytes = onGetTemplateBytes
      ? await onGetTemplateBytes(tpl)
      : await createSampleAttendancePdf();
    await onUseInPrepare(bytes, tpl.fileName, tpl.id, tpl.savedLayout);
  };

  const handleCommitRename = async (id: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    await onRenameTemplate?.(id, trimmed);
    setRenamingId(null);
    onNotify?.('success', 'Template Renamed', trimmed);
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmTpl) return;
    await onDeleteTemplate?.(deleteConfirmTpl.id);
    onNotify?.('info', 'Template Removed', deleteConfirmTpl.name);
    setDeleteConfirmTpl(null);
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#00B887]">
            Master PDF Preservation · Read-Only Original Templates
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
            Attendance Templates
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
            Upload, inspect, rename, preview, and designate your permanent Primary Attendance Format.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            onChange={handleUploadTemplate}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleDownloadSample}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA]" />
            <span>Download Sample Master PDF</span>
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={inspecting}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#164B91] rounded-xl hover:bg-[#0E356B] disabled:opacity-60 whitespace-nowrap transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>{inspecting ? 'Inspecting...' : 'Upload Original Template'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="bg-[#EBF1FA] dark:bg-[#102644] border border-[#3478F6]/30 rounded-xl px-4 py-3 text-sm text-[#164B91] dark:text-[#93C5FD] font-medium">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Saved Templates Cards + Table */}
        <div className="xl:col-span-2 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="px-6 py-4 border-b border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between">
            <h3 className="text-base font-bold text-[#071426] dark:text-white">
              Saved Master Templates
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#5A6B82] dark:text-[#94A7C2]">
              {templates.length} template(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                  <th className="py-3 px-4">Template Name</th>
                  <th className="py-3 px-4">Upload Date</th>
                  <th className="py-3 px-4 text-right">Pages</th>
                  <th className="py-3 px-4">Dimensions</th>
                  <th className="py-3 px-4">Analysis Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] text-sm">
                {templates.map((tpl) => {
                  const isDefault = tpl.isDefault || tpl.id === defaultTemplateId;
                  const isEditing = renamingId === tpl.id;
                  return (
                    <tr
                      key={tpl.id}
                      className="hover:bg-[#F5F7FC]/80 dark:hover:bg-[#102644] transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              aria-label="Rename template"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              className="px-2.5 py-1 text-xs border border-[#3478F6] rounded bg-white dark:bg-[#071426] text-[#071426] dark:text-white w-48"
                            />
                            <button
                              type="button"
                              onClick={() => handleCommitRename(tpl.id)}
                              aria-label="Save template name"
                              className="p-1 text-[#00B887] hover:bg-[#00B887]/10 rounded"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              aria-label="Cancel rename"
                              className="p-1 text-[#5A6B82] dark:text-[#94A7C2] hover:bg-[#F5F7FC] dark:hover:bg-[#163159] rounded"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center gap-2">
                              <FileSpreadsheet className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA] shrink-0" />
                              <span className="font-semibold text-[#071426] dark:text-white">
                                {tpl.name}
                              </span>
                              {isDefault && (
                                <span className="text-[11px] font-bold text-[#00B887]">
                                  · Primary
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-mono text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 truncate max-w-xs">
                              {tpl.fileName}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap">
                        {new Date(tpl.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#071426] dark:text-[#DCE3EC]">
                        {tpl.pageCount}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap font-mono tabular-nums">
                        {tpl.orientation === 'landscape' ? 'Landscape' : 'Portrait'} ·{' '}
                        {tpl.pageWidth}×{tpl.pageHeight}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {tpl.detectedDayColumnsCount > 0 ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00B887]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{tpl.detectedDayColumnsCount} cols mapped</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Needs Mapping</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePreviewTemplate(tpl)}
                            aria-label={`Preview ${tpl.name}`}
                            title="View PDF Preview"
                            className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-[#60A5FA] rounded hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {onRenameTemplate && (
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(tpl.id);
                                setRenameValue(tpl.name);
                              }}
                              aria-label={`Rename ${tpl.name}`}
                              title="Rename Template"
                              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-[#60A5FA] rounded hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {onSetDefaultTemplate && !isDefault && (
                            <button
                              type="button"
                              onClick={() => onSetDefaultTemplate(tpl.id)}
                              aria-label={`Set ${tpl.name} as default`}
                              title="Set as Primary Template"
                              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#F59E0B] rounded hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <Star className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleUseTemplate(tpl)}
                            className="ml-1 px-2.5 py-1 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] border border-[#164B91]/35 dark:border-[#3478F6]/40 rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                          >
                            Use
                          </button>
                          {onDeleteTemplate && templates.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmTpl(tpl)}
                              aria-label={`Delete ${tpl.name}`}
                              title="Delete Template"
                              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#EF4444] rounded hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Layout Preview Panel */}
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 flex flex-col shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA] shrink-0" />
              <h3 className="text-sm font-bold text-[#071426] dark:text-white truncate">
                {previewTitle ? `Preview: ${previewTitle}` : 'Template Layout Preview'}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              {previewPages.length > 1 && (
                <select
                  aria-label="Select template preview page"
                  value={selectedPageIdx}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setSelectedPageIdx(idx);
                    setPreviewImg(previewPages[idx] ?? null);
                  }}
                  className="px-2 py-1 text-xs border border-[#DCE3EC] dark:border-[#1E3A63] rounded bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
                >
                  {previewPages.map((_, idx) => (
                    <option key={idx} value={idx}>
                      Page {idx + 1}
                    </option>
                  ))}
                </select>
              )}
              {previewTemplate && (
                <button
                  type="button"
                  onClick={() => setFullModalOpen(true)}
                  aria-label="Open zoomable full PDF viewer"
                  title="Expand & Zoom Preview"
                  className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-[#60A5FA] rounded border border-[#DCE3EC] dark:border-[#1E3A63]"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          {previewLoading ? (
            <div className="flex-1 min-h-60 rounded-xl border border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] flex items-center justify-center text-xs text-[#5A6B82] dark:text-[#94A7C2]">
              Rendering template preview...
            </div>
          ) : previewError ? (
            <div className="flex-1 min-h-60 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex items-center justify-center p-6 text-center text-xs text-[#EF4444]">
              {previewError}
            </div>
          ) : previewImg ? (
            <img
              src={previewImg}
              alt="Inspected original attendance template preview"
              referrerPolicy="no-referrer"
              className="w-full rounded-xl border border-[#DCE3EC] dark:border-[#1E3A63] object-contain bg-white"
            />
          ) : (
            <div className="flex-1 min-h-60 rounded-xl border border-dashed border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] flex items-center justify-center p-6 text-center text-xs text-[#5A6B82] dark:text-[#94A7C2]">
              Click the eye icon on any saved template or upload an original PDF to preview page layout and detected fields.
            </div>
          )}
        </div>
      </div>

      {/* Delete Template Confirmation Modal */}
      {deleteConfirmTpl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/65 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-tpl-title"
            className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <h3 id="delete-tpl-title" className="text-base font-bold text-[#071426] dark:text-white">
              Delete Saved Template?
            </h3>
            <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] leading-relaxed">
              Remove template <strong className="text-[#071426] dark:text-white">{deleteConfirmTpl.name}</strong> from your template library?
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteConfirmTpl(null)}
                className="px-4 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#EF4444] rounded-xl hover:bg-red-700"
              >
                Delete Template
              </button>
            </div>
          </div>
        </div>
      )}

      <PdfPreviewModal
        open={fullModalOpen && Boolean(previewTemplate)}
        onClose={() => setFullModalOpen(false)}
        title={previewTemplate?.name ?? 'Template Preview'}
        subtitle={
          previewTemplate
            ? `${previewTemplate.fileName} · ${previewTemplate.pageWidth}×${previewTemplate.pageHeight} pt · ${previewTemplate.detectedDayColumnsCount} date columns`
            : undefined
        }
        fileName={previewTemplate?.fileName ?? 'template.pdf'}
        loadPdfBytes={
          previewTemplate
            ? () =>
                onGetTemplateBytes
                  ? onGetTemplateBytes(previewTemplate)
                  : createSampleAttendancePdf()
            : undefined
        }
      />
    </div>
  );
};
