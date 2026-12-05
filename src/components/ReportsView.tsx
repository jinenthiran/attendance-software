import React, { useState } from 'react';
import JSZip from 'jszip';
import {
  Download,
  Eye,
  FolderArchive,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { GeneratedReportRecord } from '../types/attendance';
import { renderPdfFirstPagePreview } from '../utils/pdfInspector';

interface ReportsViewProps {
  reports: GeneratedReportRecord[];
  onGetPdfBytes: (report: GeneratedReportRecord) => Promise<Uint8Array>;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ reports, onGetPdfBytes }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zipLoading, setZipLoading] = useState(false);
  const [previewReport, setPreviewReport] = useState<GeneratedReportRecord | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDownloadSingle = async (report: GeneratedReportRecord) => {
    const bytes = await onGetPdfBytes(report);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    const targets =
      selectedIds.length > 0
        ? reports.filter((r) => selectedIds.includes(r.id))
        : reports;
    if (targets.length === 0) return;

    setZipLoading(true);
    try {
      const zip = new JSZip();
      for (const report of targets) {
        const bytes = await onGetPdfBytes(report);
        zip.file(report.filename, bytes);
      }
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SHARP_ATTENDANCE_REPORTS_BUNDLE_${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setZipLoading(false);
    }
  };

  const handleOpenPreview = async (report: GeneratedReportRecord) => {
    setPreviewReport(report);
    setPreviewImg(null);
    setPreviewLoading(true);
    try {
      const bytes = await onGetPdfBytes(report);
      const img = await renderPdfFirstPagePreview(bytes, 0);
      setPreviewImg(img);
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172B4D]">Generated Reports</h2>
          <p className="text-sm text-slate-600 mt-1">
            Preview individual attendance reports or export multiple reports as a ZIP archive.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={reports.length === 0 || zipLoading}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#123B78] text-white text-sm font-semibold rounded-lg hover:bg-[#0D2B59] disabled:opacity-50 whitespace-nowrap"
        >
          <FolderArchive className="w-4 h-4" />
          <span>
            {zipLoading
              ? 'Bundling ZIP...'
              : selectedIds.length > 0
                ? `Download ZIP (${selectedIds.length})`
                : 'Download All as ZIP'}
          </span>
        </button>
      </div>

      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl overflow-hidden">
        {reports.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No generated attendance reports yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA] text-xs font-semibold text-slate-600 border-b border-[#C0C7D1]/60">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all reports"
                      checked={selectedIds.length === reports.length && reports.length > 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? reports.map((r) => r.id) : [])
                      }
                      className="accent-[#123B78]"
                    />
                  </th>
                  <th className="py-3 px-4">Customer &amp; Location</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4 text-right">Present</th>
                  <th className="py-3 px-4">Validation</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C0C7D1]/40 text-sm">
                {reports.map((rep) => (
                  <tr key={rep.id} className="hover:bg-[#F4F6FA]/60">
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        aria-label={`Select ${rep.filename}`}
                        checked={selectedIds.includes(rep.id)}
                        onChange={() => toggleSelect(rep.id)}
                        className="accent-[#123B78]"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#172B4D]">{rep.customerName}</div>
                      <div className="text-xs text-slate-500">{rep.locationName}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{rep.employeeName}</td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                      {rep.month} {rep.year}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#172B4D]">
                      {rep.presentDatesCount}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          rep.validationStatus === 'Passed' ? 'text-[#059669]' : 'text-amber-700'
                        }`}
                      >
                        {rep.validationStatus === 'Passed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        )}
                        <span>{rep.validationStatus}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(rep)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#172B4D] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(rep)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#123B78] rounded-lg hover:bg-[#0D2B59]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172B4D]/60">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-preview-title"
            className="bg-white border border-[#C0C7D1] rounded-xl max-w-4xl w-full p-6 shadow-xl max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#C0C7D1]/50">
              <div>
                <h3 id="report-preview-title" className="text-base font-bold text-[#172B4D]">
                  {previewReport.filename}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {previewReport.customerName} · {previewReport.locationName} · {previewReport.presentDatesCount} present days
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadSingle(previewReport)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#123B78] text-white text-xs font-semibold rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewReport(null)}
                  aria-label="Close report preview"
                  className="p-1.5 text-slate-500 hover:text-[#172B4D] rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 flex-1 overflow-auto bg-[#F4F6FA] rounded-lg p-4 flex items-center justify-center">
              {previewLoading ? (
                <p className="text-sm text-slate-600">Rendering PDF preview...</p>
              ) : previewImg ? (
                <img
                  src={previewImg}
                  alt={previewReport.filename}
                  referrerPolicy="no-referrer"
                  className="max-w-full rounded border border-[#C0C7D1] shadow-sm bg-white"
                />
              ) : (
                <p className="text-sm text-slate-500">Preview unavailable.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
