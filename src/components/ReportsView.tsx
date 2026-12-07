import React, { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FolderArchive,
  CheckCircle2,
  AlertTriangle,
  Search,
  RefreshCw,
  History,
  X,
} from 'lucide-react';
import { GeneratedReportRecord } from '../types/attendance';
import {
  buildBillingReconciliationZip,
  formatReportNumber,
  resolveSelectedReports,
} from '../utils/billingReconciliationZip';
import { PdfPreviewModal } from './PdfPreviewModal';

interface ReportsViewProps {
  reports: GeneratedReportRecord[];
  onGetPdfBytes: (report: GeneratedReportRecord) => Promise<Uint8Array>;
  onRegenerateReport?: (report: GeneratedReportRecord) => void;
  onViewHistory?: (report: GeneratedReportRecord) => void;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', title: string, detail?: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  reports,
  onGetPdfBytes,
  onRegenerateReport,
  onViewHistory,
  onNotify,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState('All');
  const [locationFilter, setLocationFilter] = useState('All');
  const [monthFilter, setMonthFilter] = useState('All');
  const [yearFilter, setYearFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Passed' | 'Needs Review'>('All');

  const [zipLoading, setZipLoading] = useState(false);
  const [previewReport, setPreviewReport] = useState<GeneratedReportRecord | null>(null);

  const uniqueCustomers = useMemo(
    () => Array.from(new Set(reports.map((r) => r.customerName).filter(Boolean))).sort(),
    [reports]
  );

  const uniqueLocations = useMemo(
    () => Array.from(new Set(reports.map((r) => r.locationName).filter(Boolean))).sort(),
    [reports]
  );

  const uniqueMonths = useMemo(
    () => Array.from(new Set(reports.map((r) => r.month).filter(Boolean))),
    [reports]
  );

  const uniqueYears = useMemo(
    () => Array.from(new Set(reports.map((r) => r.year))).sort((a, b) => b - a),
    [reports]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((rep, idx) => {
      if (customerFilter !== 'All' && rep.customerName !== customerFilter) return false;
      if (locationFilter !== 'All' && rep.locationName !== locationFilter) return false;
      if (monthFilter !== 'All' && rep.month !== monthFilter) return false;
      if (yearFilter !== 'All' && String(rep.year) !== yearFilter) return false;
      if (statusFilter !== 'All' && rep.validationStatus !== statusFilter) return false;
      if (!q) return true;
      const reportNo = formatReportNumber(rep, idx, reports.length).toLowerCase();
      return (
        reportNo.includes(q) ||
        rep.customerName.toLowerCase().includes(q) ||
        rep.locationName.toLowerCase().includes(q) ||
        rep.employeeName.toLowerCase().includes(q) ||
        rep.filename.toLowerCase().includes(q)
      );
    });
  }, [reports, customerFilter, locationFilter, monthFilter, yearFilter, statusFilter, search]);

  const selectedTargets = useMemo(
    () => resolveSelectedReports(reports, filtered, selectedIds),
    [reports, filtered, selectedIds]
  );

  const selectedPresentDays = useMemo(
    () => selectedTargets.reduce((sum, rep) => sum + rep.presentDatesCount, 0),
    [selectedTargets]
  );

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
    onNotify?.('success', 'Report Downloaded', report.filename);
  };

  const handleDownloadAllReports = async () => {
    if (selectedTargets.length === 0) return;

    setZipLoading(true);
    try {
      const result = await buildBillingReconciliationZip({
        targets: selectedTargets,
        allReports: reports,
        getPdfBytes: onGetPdfBytes,
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.zipFilename;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.(
        'success',
        'Billing Reconciliation ZIP Ready',
        `${result.reportCount} report(s) · ${result.totalPresentDays} present day(s) packaged in ${result.zipFilename}`
      );
    } catch (err) {
      onNotify?.(
        'error',
        'ZIP Export Failed',
        err instanceof Error ? err.message : 'Unable to bundle selected reports.'
      );
    } finally {
      setZipLoading(false);
    }
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#00B887]">
            Validated PDF Archive · {reports.filter((r) => r.validationStatus === 'Passed').length} Completed
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
            Generated Reports
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
            Preview with interactive zoom, download, regenerate, inspect audit logs, or bundle into a ZIP for monthly billing reconciliation.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadAllReports}
          disabled={selectedTargets.length === 0 || zipLoading}
          aria-label={
            selectedIds.length > 0
              ? `Download All Reports (${selectedIds.length} selected)`
              : 'Download All Reports'
          }
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#164B91] hover:bg-[#0E356B] text-white text-xs font-semibold rounded-xl disabled:opacity-50 whitespace-nowrap self-start sm:self-center transition-colors shadow-sm"
        >
          <FolderArchive className="w-4 h-4 shrink-0" />
          <span>{zipLoading ? 'Bundling ZIP...' : 'Download All Reports'}</span>
          {!zipLoading && selectedTargets.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-white/15 font-mono tabular-nums text-[11px]">
              {selectedIds.length > 0 ? `${selectedIds.length} selected` : selectedTargets.length}
            </span>
          )}
        </button>
      </div>

      {/* Search & Filters */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-4 space-y-3 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-[#5A6B82] dark:text-[#94A7C2] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search report no, customer, location, employee..."
              aria-label="Search generated reports"
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white placeholder:text-[#5A6B82] dark:placeholder:text-[#7F97B8] focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
            />
          </div>

          <select
            aria-label="Filter reports by customer"
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Customers</option>
            {uniqueCustomers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter reports by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Locations</option>
            {uniqueLocations.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter reports by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-2.5 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
            >
              <option value="All">Month</option>
              {uniqueMonths.map((m) => (
                <option key={m} value={m}>
                  {m.slice(0, 3)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter reports by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-2.5 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono"
            >
              <option value="All">Year</option>
              {uniqueYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <select
            aria-label="Filter reports by validation status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'All' | 'Passed' | 'Needs Review')
            }
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Statuses</option>
            <option value="Passed">Completed (Passed)</option>
            <option value="Needs Review">Needs Review</option>
          </select>
        </div>
      </div>

      {/* Billing Reconciliation Selection Bar */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Billing reconciliation selection summary"
          className="bg-[#EBF1FA] dark:bg-[#102644] border border-[#3478F6]/35 dark:border-[#3478F6]/45 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 text-[#071426] dark:text-[#F1F5FB]">
            <span className="font-semibold">
              {selectedIds.length} report(s) selected for billing reconciliation
            </span>
            <span className="text-[#5A6B82] dark:text-[#94A7C2] font-mono tabular-nums">
              · {selectedPresentDays} total present day(s) · Includes reconciliation CSV
            </span>
          </div>
          <div className="flex items-center gap-2">
            {filtered.length > selectedIds.length && (
              <button
                type="button"
                onClick={() => setSelectedIds(filtered.map((r) => r.id))}
                className="font-semibold text-[#164B91] dark:text-[#60A5FA] hover:underline"
              >
                Select all {filtered.length} filtered
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white font-medium"
            >
              <X className="w-3 h-3" />
              <span>Clear selection</span>
            </button>
          </div>
        </div>
      )}

      {/* Reports Table */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5A6B82] dark:text-[#94A7C2]">
            No generated attendance reports match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all reports"
                      checked={selectedIds.length === filtered.length && filtered.length > 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? filtered.map((r) => r.id) : [])
                      }
                      className="accent-[#164B91]"
                    />
                  </th>
                  <th className="py-3 px-4">Report No.</th>
                  <th className="py-3 px-4">Customer Name</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Month</th>
                  <th className="py-3 px-4">Year</th>
                  <th className="py-3 px-4 text-right">Present Days</th>
                  <th className="py-3 px-4">Generation Date</th>
                  <th className="py-3 px-4">Validation Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] text-sm">
                {filtered.map((rep) => {
                  const originalIdx = reports.findIndex((r) => r.id === rep.id);
                  const reportNo = formatReportNumber(rep, originalIdx, reports.length);
                  const isPassed = rep.validationStatus === 'Passed';
                  return (
                    <tr
                      key={rep.id}
                      className="hover:bg-[#F5F7FC]/80 dark:hover:bg-[#102644] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          aria-label={`Select ${rep.filename}`}
                          checked={selectedIds.includes(rep.id)}
                          onChange={() => toggleSelect(rep.id)}
                          className="accent-[#164B91]"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] whitespace-nowrap">
                        {reportNo}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#071426] dark:text-white">
                        {rep.customerName}
                      </td>
                      <td className="py-3 px-4 text-[#071426]/90 dark:text-[#DCE3EC]">
                        {rep.locationName}
                      </td>
                      <td className="py-3 px-4 text-[#071426] dark:text-[#DCE3EC] whitespace-nowrap">
                        {rep.month}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#071426] dark:text-[#DCE3EC]">
                        {rep.year}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#071426] dark:text-white">
                        {rep.presentDatesCount}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap">
                        {new Date(rep.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            isPassed ? 'text-[#00B887]' : 'text-[#F59E0B]'
                          }`}
                        >
                          {isPassed ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          <span>{isPassed ? 'Completed' : 'Needs Review'}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewReport(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSingle(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#164B91] rounded-lg hover:bg-[#0E356B]"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                          {onRegenerateReport && (
                            <button
                              type="button"
                              onClick={() => onRegenerateReport(rep)}
                              aria-label={`Regenerate ${rep.filename}`}
                              title="Regenerate in Prepare Attendance"
                              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#00B887] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#00B887]/10"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onViewHistory && (
                            <button
                              type="button"
                              onClick={() => onViewHistory(rep)}
                              aria-label={`View history for ${rep.customerName}`}
                              title="View Processing History"
                              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-[#60A5FA] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                            >
                              <History className="w-3.5 h-3.5" />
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
        )}
      </div>

      <PdfPreviewModal
        open={Boolean(previewReport)}
        onClose={() => setPreviewReport(null)}
        title={previewReport?.filename ?? ''}
        subtitle={
          previewReport
            ? `${previewReport.customerName} · ${previewReport.locationName} · ${previewReport.presentDatesCount} present days`
            : undefined
        }
        fileName={previewReport?.filename ?? 'report.pdf'}
        loadPdfBytes={previewReport ? () => onGetPdfBytes(previewReport) : undefined}
        onDownload={previewReport ? () => handleDownloadSingle(previewReport) : undefined}
      />
    </div>
  );
};
