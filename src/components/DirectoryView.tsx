import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Upload,
  Download,
  Search,
  Edit2,
  Trash2,
  Building2,
  FileSearch,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { CustomerLocation } from '../types/attendance';
import { mapSpreadsheetRowsToCustomers, matchCustomerLocation } from '../utils/locationMatcher';
import { parseGeminiError } from '../utils/geminiErrors';

interface DirectoryViewProps {
  customers: CustomerLocation[];
  onAddCustomer: (customer: CustomerLocation) => Promise<void> | void;
  onUpdateCustomer: (customer: CustomerLocation) => Promise<void> | void;
  onDeleteCustomer: (id: string) => Promise<void> | void;
  onBulkImportCustomers: (customers: Array<Omit<CustomerLocation, 'id'>>) => Promise<void> | void;
}

const EMPTY_FORM: Omit<CustomerLocation, 'id'> = {
  customerName: '',
  locationName: '',
  fullAddress: '',
  city: '',
  state: '',
  pinCode: '',
  customerCode: '',
  status: 'Active',
};

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  customers,
  onAddCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onBulkImportCustomers,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Omit<CustomerLocation, 'id'>>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [importMessage, setImportMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Document Analyzer state (PDF, DOCX, XLSX, PPTX)
  const [analyzerOpen, setAnalyzerOpen] = useState(false);
  const [analyzerFile, setAnalyzerFile] = useState<File | null>(null);
  const [analyzerQuestion, setAnalyzerQuestion] = useState(
    'Extract all customer names, branch locations, registered addresses, and service dates found in this file.'
  );
  const [analyzerHighThinking, setAnalyzerHighThinking] = useState(false);
  const [analyzerLoading, setAnalyzerLoading] = useState(false);
  const [analyzerOutput, setAnalyzerOutput] = useState('');
  const [analyzerError, setAnalyzerError] = useState('');

  // Smart semantic test
  const [semanticResult, setSemanticResult] = useState<string | null>(null);
  const [semanticLoading, setSemanticLoading] = useState(false);

  const excelInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = customers.filter((c) => {
    if (statusFilter !== 'All' && c.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.customerName.toLowerCase().includes(q) ||
      c.locationName.toLowerCase().includes(q) ||
      c.fullAddress.toLowerCase().includes(q) ||
      c.city.toLowerCase().includes(q) ||
      (c.customerCode || '').toLowerCase().includes(q)
    );
  });

  const openAddModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (c: CustomerLocation) => {
    setEditingId(c.id);
    setForm({
      customerName: c.customerName,
      locationName: c.locationName,
      fullAddress: c.fullAddress,
      city: c.city,
      state: c.state,
      pinCode: c.pinCode,
      customerCode: c.customerCode ?? '',
      status: c.status,
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.customerName.trim() || !form.locationName.trim() || !form.fullAddress.trim()) {
      setFormError('Customer Name, Location Name, and Full Address are required.');
      return;
    }
    const payload: CustomerLocation = {
      id: editingId ?? `cust_${Date.now()}`,
      customerName: form.customerName.trim(),
      locationName: form.locationName.trim(),
      fullAddress: form.fullAddress.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      pinCode: form.pinCode.trim(),
      ...(form.customerCode?.trim() ? { customerCode: form.customerCode.trim() } : {}),
      status: form.status,
    };

    if (editingId) {
      await onUpdateCustomer(payload);
    } else {
      await onAddCustomer(payload);
    }
    setModalOpen(false);
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMessage(null);
    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);
      const mapped = mapSpreadsheetRowsToCustomers(rows);
      if (mapped.length === 0) {
        setImportMessage({
          type: 'error',
          text: 'No valid rows found. Ensure columns include Customer Name, Location Name, and Full Address.',
        });
      } else {
        await onBulkImportCustomers(mapped);
        setImportMessage({
          type: 'success',
          text: `Imported ${mapped.length} customer location(s) from ${file.name}.`,
        });
      }
    } catch (err) {
      setImportMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to read spreadsheet file.',
      });
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const handleExportExcel = () => {
    const rows = customers.map((c) => ({
      'Customer Name': c.customerName,
      'Location Name': c.locationName,
      'Full Address': c.fullAddress,
      City: c.city,
      State: c.state,
      'PIN Code': c.pinCode,
      'Customer Identification Number': c.customerCode ?? '',
      Status: c.status,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Customer Directory');
    XLSX.writeFile(wb, 'SHARP_CUSTOMER_DIRECTORY.xlsx');
  };

  const handleRunSemanticMatch = async () => {
    if (!search.trim()) return;
    setSemanticLoading(true);
    setSemanticResult(null);
    try {
      const resp = await fetch('/api/semantic-location-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queryText: search,
          locations: customers.map((c) => ({
            id: c.id,
            customerName: c.customerName,
            locationName: c.locationName,
            fullAddress: c.fullAddress,
          })),
        }),
      });
      const data = await resp.json();
      const matched = matchCustomerLocation(search, customers, {
        semanticScores: data.scores,
      });
      if (matched.bestMatch) {
        setSemanticResult(
          `Best Match: ${matched.bestMatch.customerName} — ${matched.bestMatch.locationName} (${matched.bestMatch.fullAddress})`
        );
      } else if (matched.candidates.length > 0) {
        setSemanticResult(
          `Top Candidate: ${matched.candidates[0].customer.customerName} — ${matched.candidates[0].customer.locationName} (${Math.round(matched.candidates[0].score * 100)}% match)`
        );
      } else {
        setSemanticResult(matched.message);
      }
    } catch {
      const localMatch = matchCustomerLocation(search, customers);
      setSemanticResult(localMatch.message);
    } finally {
      setSemanticLoading(false);
    }
  };

  const handleAnalyzeDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!analyzerFile) {
      setAnalyzerError('Select a PDF, DOCX, XLSX, PPTX, or image file first.');
      return;
    }
    setAnalyzerLoading(true);
    setAnalyzerError('');
    setAnalyzerOutput('');
    try {
      const fd = new FormData();
      fd.append('file', analyzerFile);
      fd.append('question', analyzerQuestion);
      fd.append('highThinking', String(analyzerHighThinking));
      const resp = await fetch('/api/analyze-document', {
        method: 'POST',
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Document analysis failed.');
      setAnalyzerOutput(data.analysis || 'No analysis returned.');
    } catch (err) {
      setAnalyzerError(parseGeminiError(err).userMessage);
    } finally {
      setAnalyzerLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172B4D]">Customer &amp; Location Directory</h2>
          <p className="text-sm text-slate-600 mt-1">
            Master database of registered customer names, branch locations, and official site addresses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleExcelUpload}
            className="hidden"
            id="excel-upload-input"
          />
          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#172B4D] bg-white border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA] whitespace-nowrap"
          >
            <Upload className="w-4 h-4 text-[#123B78]" />
            <span>Import Excel / CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#172B4D] bg-white border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA] whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#123B78]" />
            <span>Export XLSX</span>
          </button>

          <button
            type="button"
            onClick={() => setAnalyzerOpen(!analyzerOpen)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#123B78] bg-[#EBF1FA] border border-[#123B78]/20 rounded-lg hover:bg-[#dce7f7] whitespace-nowrap"
          >
            <FileSearch className="w-4 h-4" />
            <span>Analyze Document</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#123B78] rounded-lg hover:bg-[#0D2B59] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Location</span>
          </button>
        </div>
      </div>

      {importMessage && (
        <div
          className={`p-4 rounded-xl border flex items-center gap-2.5 text-sm ${
            importMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {importMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#059669]" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          )}
          <span>{importMessage.text}</span>
        </div>
      )}

      {analyzerOpen && (
        <div className="bg-white border border-[#C0C7D1] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#172B4D]">
                Document &amp; File Analyzer (PDF, DOCX, XLSX, PPTX)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload a client contract, branch list, or service schedule to extract structured details grounded in the file.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAnalyzerOpen(false)}
              aria-label="Close document analyzer"
              className="p-1.5 text-slate-500 hover:text-[#172B4D] rounded-lg hover:bg-[#F4F6FA]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAnalyzeDocument} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="doc-analyzer-file" className="block text-xs font-semibold text-slate-600 mb-1.5">
                Upload Document (.pdf, .docx, .xlsx, .pptx, image)
              </label>
              <input
                id="doc-analyzer-file"
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
                onChange={(e) => setAnalyzerFile(e.target.files?.[0] ?? null)}
                className="w-full text-sm text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#C0C7D1] file:text-xs file:font-semibold file:bg-[#F4F6FA] file:text-[#172B4D]"
              />
            </div>

            <div className="flex items-end justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-[#172B4D] cursor-pointer">
                <input
                  type="checkbox"
                  checked={analyzerHighThinking}
                  onChange={(e) => setAnalyzerHighThinking(e.target.checked)}
                  className="rounded border-[#C0C7D1] accent-[#123B78]"
                />
                <span>Deep Reasoning Mode (Complex multi-page contracts)</span>
              </label>

              <button
                type="submit"
                disabled={analyzerLoading}
                className="px-4 py-2 bg-[#123B78] text-white text-sm font-semibold rounded-lg hover:bg-[#0D2B59] disabled:opacity-60 whitespace-nowrap"
              >
                {analyzerLoading ? 'Analyzing...' : 'Analyze File'}
              </button>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="doc-analyzer-question" className="block text-xs font-semibold text-slate-600 mb-1.5">
                Extraction / Analysis Prompt
              </label>
              <input
                id="doc-analyzer-question"
                type="text"
                value={analyzerQuestion}
                onChange={(e) => setAnalyzerQuestion(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25"
              />
            </div>
          </form>

          {analyzerError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{analyzerError}</span>
            </div>
          )}
          {analyzerOutput && (
            <div className="bg-[#F4F6FA] border border-[#C0C7D1]/70 rounded-lg p-4 text-sm text-[#172B4D] whitespace-pre-wrap max-h-64 overflow-y-auto">
              {analyzerOutput}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSemanticResult(null);
              }}
              placeholder="Search customer, location name, address, or ID..."
              aria-label="Search customer directory"
              className="w-full pl-9 pr-3 py-2 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
            />
          </div>
          <button
            type="button"
            onClick={handleRunSemanticMatch}
            disabled={!search.trim() || semanticLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#123B78] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA] disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{semanticLoading ? 'Matching...' : 'Smart Match'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F4F6FA] rounded-lg self-start">
          {(['All', 'Active', 'Inactive'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                statusFilter === tab
                  ? 'bg-white text-[#172B4D] shadow-sm'
                  : 'text-slate-600 hover:text-[#172B4D]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {semanticResult && (
        <div className="bg-[#EBF1FA] border border-[#123B78]/20 rounded-xl px-4 py-3 text-sm text-[#123B78] font-medium">
          {semanticResult}
        </div>
      )}

      {/* Directory Table */}
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <Building2 className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-[#172B4D]">No matching locations found</p>
            <p className="text-xs text-slate-500 mt-1">
              Add a new location manually or import an Excel/CSV sheet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA] text-xs font-semibold text-slate-600 border-b border-[#C0C7D1]/60">
                  <th className="py-3 px-4">Customer Name</th>
                  <th className="py-3 px-4">Location Name</th>
                  <th className="py-3 px-4">Registered Full Address</th>
                  <th className="py-3 px-4">City / State</th>
                  <th className="py-3 px-4">PIN</th>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C0C7D1]/40 text-sm">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F4F6FA]/60">
                    <td className="py-3 px-4 font-semibold text-[#172B4D]">{c.customerName}</td>
                    <td className="py-3 px-4 font-medium text-[#123B78]">{c.locationName}</td>
                    <td className="py-3 px-4 text-slate-700 max-w-xs">{c.fullAddress}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {[c.city, c.state].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{c.pinCode || '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">{c.customerCode || '—'}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          c.status === 'Active' ? 'text-[#059669]' : 'text-slate-500'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        aria-label={`Edit ${c.locationName}`}
                        className="p-1.5 text-slate-600 hover:text-[#123B78] rounded-md hover:bg-[#F4F6FA] mr-1"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomer(c.id)}
                        aria-label={`Delete ${c.locationName}`}
                        className="p-1.5 text-slate-600 hover:text-red-600 rounded-md hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Location Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172B4D]/50">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-modal-title"
            className="bg-white border border-[#C0C7D1] rounded-xl max-w-xl w-full p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 id="location-modal-title" className="text-lg font-bold text-[#172B4D]">
                {editingId ? 'Edit Customer Location' : 'Add Customer Location'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-slate-500 hover:text-[#172B4D] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cust-name" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    Customer Name *
                  </label>
                  <input
                    id="cust-name"
                    type="text"
                    required
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    placeholder="e.g. ABC Industries"
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25"
                  />
                </div>
                <div>
                  <label htmlFor="loc-name" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    Location Name *
                  </label>
                  <input
                    id="loc-name"
                    type="text"
                    required
                    value={form.locationName}
                    onChange={(e) => setForm({ ...form, locationName: e.target.value })}
                    placeholder="e.g. Ambattur Factory"
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="full-addr" className="block text-xs font-semibold text-[#172B4D] mb-1">
                  Full Registered Address *
                </label>
                <textarea
                  id="full-addr"
                  rows={2}
                  required
                  value={form.fullAddress}
                  onChange={(e) => setForm({ ...form, fullAddress: e.target.value })}
                  placeholder="Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu"
                  className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cust-city" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    City
                  </label>
                  <input
                    id="cust-city"
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="cust-state" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    State
                  </label>
                  <input
                    id="cust-state"
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="cust-pin" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    PIN Code
                  </label>
                  <input
                    id="cust-pin"
                    type="text"
                    value={form.pinCode}
                    onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cust-code" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    Customer Identification Number (Optional)
                  </label>
                  <input
                    id="cust-code"
                    type="text"
                    value={form.customerCode}
                    onChange={(e) => setForm({ ...form, customerCode: e.target.value })}
                    placeholder="SHP-1001"
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="cust-status" className="block text-xs font-semibold text-[#172B4D] mb-1">
                    Status
                  </label>
                  <select
                    id="cust-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value === 'Inactive' ? 'Inactive' : 'Active' })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#C0C7D1] rounded-lg bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {formError && <p className="text-sm text-red-600">{formError}</p>}

              <div className="pt-3 border-t border-[#C0C7D1]/50 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#123B78] rounded-lg hover:bg-[#0D2B59]"
                >
                  {editingId ? 'Save Changes' : 'Save Location'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
