import React, { useRef, useState } from 'react';
import { Upload, Download, FileSpreadsheet, CheckCircle2, AlertTriangle, Eye } from 'lucide-react';
import { AttendanceTemplateRecord } from '../types/attendance';
import { createSampleAttendancePdf, wrapImageAsOriginalPdf } from '../utils/pdfTemplateEngine';
import { inspectPdfWithPdfJs } from '../utils/pdfInspector';

interface TemplatesViewProps {
  templates: AttendanceTemplateRecord[];
  onSaveTemplate: (
    record: AttendanceTemplateRecord,
    rawPdfBytes?: Uint8Array
  ) => Promise<void> | void;
  onUseInPrepare: (bytes: Uint8Array, fileName: string) => Promise<void> | void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  templates,
  onSaveTemplate,
  onUseInPrepare,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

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
      if (inspected.pagePreviews[0]) {
        setPreviewImg(inspected.pagePreviews[0]);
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
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await onSaveTemplate(record, pdfBytes);
      setStatusMessage(
        `Inspected "${file.name}": ${record.pageWidth}×${record.pageHeight} pt (${record.orientation}), ${record.detectedDayColumnsCount} day columns detected.`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to inspect template.');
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

  const handleUseSampleTemplate = async () => {
    const bytes = await createSampleAttendancePdf();
    await onUseInPrepare(bytes, 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172B4D]">Attendance Templates</h2>
          <p className="text-sm text-slate-600 mt-1">
            Inspect and manage original company attendance PDF formats. Page geometry, logos, tables, and signatures are preserved verbatim.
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
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#172B4D] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA] whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#123B78]" />
            <span>Download Sample Master PDF</span>
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={inspecting}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#123B78] rounded-lg hover:bg-[#0D2B59] disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>{inspecting ? 'Inspecting...' : 'Upload & Inspect Template'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="bg-[#EBF1FA] border border-[#123B78]/20 rounded-xl px-4 py-3 text-sm text-[#123B78] font-medium">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-[#C0C7D1]/80 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#C0C7D1]/60 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#172B4D]">Saved Template Profiles</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {templates.length} template(s)
            </span>
          </div>

          <div className="divide-y divide-[#C0C7D1]/40">
            {templates.map((tpl) => (
              <div key={tpl.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-[#123B78]" />
                    <span className="font-semibold text-[#172B4D] text-sm">{tpl.name}</span>
                  </div>
                  <p className="text-xs text-slate-500 font-mono">
                    {tpl.fileName} · {tpl.pageWidth}×{tpl.pageHeight} pt ({tpl.orientation}) · {tpl.pageCount} page(s)
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                    <span className="inline-flex items-center gap-1 text-[#059669] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{tpl.detectedDayColumnsCount} day columns mapped</span>
                    </span>
                    {tpl.detectedMonthLabel ? (
                      <span className="text-slate-600">Month field: {tpl.detectedMonthLabel}</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Image/Scanned layout</span>
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleUseSampleTemplate}
                  className="px-3.5 py-2 text-xs font-semibold text-[#123B78] border border-[#123B78]/30 rounded-lg hover:bg-[#EBF1FA] whitespace-nowrap self-start sm:self-center"
                >
                  Use in Prepare Attendance
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5 flex flex-col">
          <div className="flex items-center gap-2 mb-3">
            <Eye className="w-4 h-4 text-[#123B78]" />
            <h3 className="text-sm font-semibold text-[#172B4D]">Template Layout Preview</h3>
          </div>
          {previewImg ? (
            <img
              src={previewImg}
              alt="Inspected original attendance template preview"
              referrerPolicy="no-referrer"
              className="w-full rounded-lg border border-[#C0C7D1]/70 object-contain bg-[#F4F6FA]"
            />
          ) : (
            <div className="flex-1 min-h-56 rounded-lg border border-dashed border-[#C0C7D1] bg-[#F4F6FA] flex items-center justify-center p-6 text-center text-xs text-slate-500">
              Upload any original PDF or image format to inspect its coordinates and preview page 1 here.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
