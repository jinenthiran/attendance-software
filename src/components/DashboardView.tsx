import React from 'react';
import {
  Plus,
  FileText,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Building2,
  FileSpreadsheet,
} from 'lucide-react';
import {
  CustomerLocation,
  GeneratedReportRecord,
  NavSection,
  ProcessingHistoryItem,
} from '../types/attendance';

interface DashboardViewProps {
  customers: CustomerLocation[];
  reports: GeneratedReportRecord[];
  history: ProcessingHistoryItem[];
  templatesCount: number;
  selectedMonthName: string;
  selectedYear: number;
  onNavigate: (section: NavSection) => void;
  onDownloadReport: (report: GeneratedReportRecord) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  customers,
  reports,
  history,
  templatesCount,
  selectedMonthName,
  selectedYear,
  onNavigate,
  onDownloadReport,
}) => {
  const uniqueCustomerNames = new Set(customers.map((c) => c.customerName.trim().toLowerCase()));
  const reportsThisMonth = reports.filter(
    (r) => r.month.toLowerCase() === selectedMonthName.toLowerCase() && r.year === selectedYear
  ).length;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#059669] uppercase">
            Sharp Pest Control Services
          </p>
          <h2 className="text-2xl font-bold text-[#172B4D] mt-1">
            Monthly Attendance Operations
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Smart Attendance. Accurate Records. Professional Reports. Preserve original PDF formats with verified job card dates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('prepare')}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#123B78] text-white text-sm font-semibold rounded-lg hover:bg-[#0D2B59] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>PREPARE NEW ATTENDANCE</span>
        </button>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Total Attendance Reports
          </p>
          <p className="text-3xl font-bold text-[#172B4D] mt-2 tabular-nums font-mono">
            {reports.length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Original-format PDFs archived
          </p>
        </div>

        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Total Customers
          </p>
          <p className="text-3xl font-bold text-[#172B4D] mt-2 tabular-nums font-mono">
            {uniqueCustomerNames.size}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Active enterprise client accounts
          </p>
        </div>

        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Total Locations
          </p>
          <p className="text-3xl font-bold text-[#172B4D] mt-2 tabular-nums font-mono">
            {customers.length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Registered branch &amp; factory addresses
          </p>
        </div>

        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Reports Generated This Month
          </p>
          <p className="text-3xl font-bold text-[#059669] mt-2 tabular-nums font-mono">
            {reportsThisMonth}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {selectedMonthName} {selectedYear}
          </p>
        </div>
      </div>

      {/* Quick Actions & Recent Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-[#C0C7D1]/80 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#C0C7D1]/60 flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#172B4D]">Recent Attendance Reports</h3>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-[#123B78] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>View all reports</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {reports.length === 0 ? (
            <div className="p-8 text-center">
              <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-[#172B4D]">No attendance reports generated yet</p>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Upload an original attendance PDF and handwritten job cards to generate your first report.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('prepare')}
                className="px-4 py-2 bg-[#123B78] text-white text-xs font-semibold rounded-lg hover:bg-[#0D2B59]"
              >
                Prepare Attendance Report
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F6FA] text-xs font-semibold text-slate-600 border-b border-[#C0C7D1]/60">
                    <th className="py-3 px-4">Customer &amp; Location</th>
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4 text-right">Present Days</th>
                    <th className="py-3 px-4">Validation</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C0C7D1]/40 text-sm">
                  {reports.slice(0, 5).map((report) => (
                    <tr key={report.id} className="hover:bg-[#F4F6FA]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#172B4D]">{report.customerName}</div>
                        <div className="text-xs text-slate-500">{report.locationName}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {report.month} {report.year}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#172B4D]">
                        {report.presentDatesCount}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            report.validationStatus === 'Passed'
                              ? 'text-[#059669]'
                              : 'text-amber-700'
                          }`}
                        >
                          {report.validationStatus === 'Passed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          <span>{report.validationStatus}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onDownloadReport(report)}
                          aria-label={`Download ${report.filename}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#123B78] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA]"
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

        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-base font-semibold text-[#172B4D]">Workspace Modules</h3>
            <p className="text-xs text-slate-500 mt-1">
              Quick shortcuts to master directory, templates, and audit logs.
            </p>

            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                onClick={() => onNavigate('directory')}
                className="w-full flex items-center justify-between p-3 rounded-lg border border-[#C0C7D1]/70 hover:bg-[#F4F6FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <Building2 className="w-4 h-4 text-[#123B78]" />
                  <div>
                    <p className="text-sm font-medium text-[#172B4D]">Customer Directory</p>
                    <p className="text-xs text-slate-500">{customers.length} registered locations</p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('templates')}
                className="w-full flex items-center justify-between p-3 rounded-lg border border-[#C0C7D1]/70 hover:bg-[#F4F6FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="w-4 h-4 text-[#123B78]" />
                  <div>
                    <p className="text-sm font-medium text-[#172B4D]">Attendance Templates</p>
                    <p className="text-xs text-slate-500">{templatesCount} format profiles</p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#C0C7D1]/50">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Latest Processing Activity
              </h4>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-[#123B78] hover:underline"
              >
                History
              </button>
            </div>
            {history.slice(0, 2).map((h) => (
              <div key={h.id} className="py-2 text-xs text-slate-600 border-b last:border-b-0 border-[#C0C7D1]/40">
                <p className="font-medium text-[#172B4D]">{h.customerName} · {h.locationName}</p>
                <p className="text-slate-500 mt-0.5">
                  {h.monthLabel} · {h.datesExtracted} dates verified
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
