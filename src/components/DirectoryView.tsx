import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Upload,
  Download,
  Search,
  Edit2,
  Trash2,
  Building2,
  MapPin,
  FileSearch,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Eye,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  X,
  ExternalLink,
  Gauge,
  Loader2,
} from 'lucide-react';
import { CustomerLocation } from '../types/attendance';
import { LocationDecisionReport, MapsGroundingPlace } from '../utils/decisionsAndMaps';
import {
  mapSpreadsheetRowsToCustomers,
  ParsedImportRow,
  parseSpreadsheetRowsWithValidation,
} from '../utils/locationMatcher';
import { matchCustomerLocation } from '../utils/locationMatcher';
import { formatAddressWithLocation } from '../utils/addressMapper';
import { parseGeminiError } from '../utils/geminiErrors';
import { buildDirectoryCsv, formatDirectoryCsvFilename } from '../utils/directoryCsv';

interface DirectoryViewProps {
  customers: CustomerLocation[];
  mode?: 'directory' | 'locations';
  onAddCustomer: (customer: CustomerLocation) => Promise<void> | void;
  onUpdateCustomer: (customer: CustomerLocation) => Promise<void> | void;
  onDeleteCustomer: (id: string) => Promise<void> | void;
  onBulkImportCustomers: (customers: Array<Omit<CustomerLocation, 'id'>>) => Promise<void> | void;
  onPrepareForLocation?: (locationId: string) => void;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', title: string, detail?: string) => void;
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

type SortField = 'customerName' | 'locationName' | 'city' | 'status';

const PAGE_SIZE = 8;

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  customers,
  mode = 'directory',
  onAddCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onBulkImportCustomers,
  onPrepareForLocation,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [cityFilter, setCityFilter] = useState<string>('All');
  const [sortField, setSortField] = useState<SortField>('customerName');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'customer' | 'location'>('location');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Omit<CustomerLocation, 'id'>>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [importMessage, setImportMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    rows: ParsedImportRow[];
  } | null>(null);
  const [discrepanciesReviewed, setDiscrepanciesReviewed] = useState(false);
  const [isSubmittingImport, setIsSubmittingImport] = useState(false);

  const [detailCustomer, setDetailCustomer] = useState<CustomerLocation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerLocation | null>(null);
  const [locationScoreLoading, setLocationScoreLoading] = useState(false);
  const [locationScoreReport, setLocationScoreReport] = useState<LocationDecisionReport | null>(null);
  const [locationScoreError, setLocationScoreError] = useState('');
  const [mapsLoading, setMapsLoading] = useState(false);
  const [mapsResult, setMapsResult] = useState<{
    summaryText: string;
    places: MapsGroundingPlace[];
  } | null>(null);
  const [mapsError, setMapsError] = useState('');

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
  const [selectedCustomerSummary, setSelectedCustomerSummary] = useState<string | null>(null);

  const excelInputRef = useRef<HTMLInputElement | null>(null);

  const uniqueCities = useMemo(() => {
    const cities = Array.from(
      new Set(customers.map((c) => c.city.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    return cities;
  }, [customers]);

  const uniqueCustomerNames = useMemo(() => {
    return Array.from(new Set(customers.map((c) => c.customerName.trim()).filter(Boolean))).sort(
      (a, b) => a.localeCompare(b)
    );
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (cityFilter !== 'All' && c.city.trim() !== cityFilter) return false;
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.locationName.toLowerCase().includes(q) ||
        c.fullAddress.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.pinCode.toLowerCase().includes(q) ||
        (c.customerCode || '').toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      const av = (a[sortField] || '').toLowerCase();
      const bv = (b[sortField] || '').toLowerCase();
      const cmp = av.localeCompare(bv);
      return sortAsc ? cmp : -cmp;
    });
  }, [customers, statusFilter, cityFilter, search, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
    setPage(1);
  };

  const openAddModal = (kind: 'customer' | 'location') => {
    setEditingId(null);
    setModalMode(kind);
    const defaultCustomerName =
      kind === 'location' && uniqueCustomerNames.length === 1 ? uniqueCustomerNames[0] : '';
    setForm({ ...EMPTY_FORM, customerName: defaultCustomerName });
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (c: CustomerLocation) => {
    setEditingId(c.id);
    setModalMode('location');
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
      onNotify?.('success', 'Customer Location Updated', `${payload.customerName} — ${payload.locationName}`);
    } else {
      await onAddCustomer(payload);
      onNotify?.('success', 'Customer Location Added', `${payload.customerName} — ${payload.locationName}`);
    }
    setModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await onDeleteCustomer(deleteTarget.id);
    onNotify?.('info', 'Location Removed', `${deleteTarget.customerName} — ${deleteTarget.locationName}`);
    if (detailCustomer?.id === deleteTarget.id) {
      setDetailCustomer(null);
    }
    setDeleteTarget(null);
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMessage(null);
    setPendingImport(null);
    setDiscrepanciesReviewed(false);
    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      const parsed = parseSpreadsheetRowsWithValidation(rows);
      if (parsed.length === 0) {
        const fallbackValid = mapSpreadsheetRowsToCustomers(rows);
        if (fallbackValid.length === 0) {
          setImportMessage({
            type: 'error',
            text: 'No data rows found in the uploaded file. Ensure columns include Customer Name, Location Name, and Full Address.',
          });
          return;
        }
      }
      setPendingImport({ fileName: file.name, rows: parsed });
      const missingCount = parsed.filter((r) => !r.isValid).length;
      onNotify?.(
        missingCount > 0 ? 'warning' : 'info',
        'Review Import Preview',
        missingCount > 0
          ? `${parsed.length} row(s) parsed — ${missingCount} row(s) missing mandatory fields.`
          : `${parsed.length} valid row(s) ready to confirm.`
      );
    } catch (err) {
      setImportMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to read spreadsheet file.',
      });
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport || isSubmittingImport) return;
    const validRows = pendingImport.rows.filter((r) => r.isValid).map((r) => r.data);
    const skippedCount = pendingImport.rows.length - validRows.length;
    if (skippedCount > 0 && !discrepanciesReviewed) return;
    if (validRows.length === 0) {
      setImportMessage({
        type: 'error',
        text: 'No valid rows available to import. Fix missing Customer Name, Location Name, or Full Address fields in your file and upload again.',
      });
      return;
    }

    setIsSubmittingImport(true);
    try {
      await onBulkImportCustomers(validRows);
      const msg =
        skippedCount > 0
          ? `Imported ${validRows.length} valid customer location(s) from ${pendingImport.fileName} (${skippedCount} incomplete row(s) skipped).`
          : `Imported ${validRows.length} customer location(s) from ${pendingImport.fileName}.`;
      setImportMessage({ type: 'success', text: msg });
      onNotify?.('success', 'Directory Import Complete', msg);
      setPendingImport(null);
      setDiscrepanciesReviewed(false);
    } finally {
      setIsSubmittingImport(false);
    }
  };

  const handleCancelImport = () => {
    setPendingImport(null);
    setDiscrepanciesReviewed(false);
    onNotify?.('info', 'Import Cancelled', 'No changes were applied to the directory.');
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
    onNotify?.('success', 'Export Complete', 'Downloaded SHARP_CUSTOMER_DIRECTORY.xlsx');
  };

  const handleExportCsv = () => {
    const csvContent = buildDirectoryCsv(customers);
    const filename = formatDirectoryCsvFilename();
    const blob = new Blob([`\uFEFF${csvContent}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify?.(
      'success',
      'CSV Export Complete',
      `Exported ${customers.length} directory record(s) to ${filename}`
    );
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

  const openDetailModal = (c: CustomerLocation) => {
    setDetailCustomer(c);
    setLocationScoreReport(null);
    setLocationScoreError('');
    setMapsResult(null);
    setMapsError('');
  };

  const handleScoreLocation = async (c: CustomerLocation) => {
    setLocationScoreLoading(true);
    setLocationScoreError('');
    try {
      const resp = await fetch('/api/score-location-record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: c.customerName,
          locationName: c.locationName,
          fullAddress: c.fullAddress,
          city: c.city,
          state: c.state,
          pinCode: c.pinCode,
          customerCode: c.customerCode,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Site readiness scoring failed.');
      setLocationScoreReport(data.report);
    } catch (err) {
      setLocationScoreError(parseGeminiError(err).userMessage);
    } finally {
      setLocationScoreLoading(false);
    }
  };

  const handleVerifyOnMaps = async (c: CustomerLocation) => {
    setMapsLoading(true);
    setMapsError('');
    try {
      let latLng: { latitude: number; longitude: number } | null = null;
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        latLng = await new Promise<{ latitude: number; longitude: number } | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), 1200);
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              clearTimeout(timer);
              resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
            },
            () => {
              clearTimeout(timer);
              resolve(null);
            },
            { timeout: 1000, maximumAge: 60000 }
          );
        });
      }

      const resp = await fetch('/api/maps-verify-location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: c.customerName,
          locationName: c.locationName,
          fullAddress: c.fullAddress,
          city: c.city,
          state: c.state,
          pinCode: c.pinCode,
          latLng,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Google Maps verification failed.');
      setMapsResult({
        summaryText: data.summaryText || '',
        places: Array.isArray(data.places) ? data.places : [],
      });
    } catch (err) {
      setMapsError(parseGeminiError(err).userMessage);
    } finally {
      setMapsLoading(false);
    }
  };

  const isLocationsMode = mode === 'locations';

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header & Action Bar */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#00B887]">
            {isLocationsMode ? 'Site & Branch Registry' : 'Master Database'} · {uniqueCustomerNames.length} Customers · {customers.length} Locations
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
            {isLocationsMode ? 'Location Management' : 'Customer & Location Directory'}
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
            {isLocationsMode
              ? 'Verify registered branch addresses appended automatically to generated attendance reports.'
              : 'Single source of truth for customer names, branch locations, and registered site addresses.'}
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
            onClick={() => openAddModal('customer')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/20 dark:border-[#3478F6]/30 rounded-xl hover:bg-[#dce7f7] dark:hover:bg-[#1E3F73] whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Customer</span>
          </button>

          <button
            type="button"
            onClick={() => openAddModal('location')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#071426] bg-[#00B887] rounded-xl hover:bg-[#009E74] whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Location</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-white dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] whitespace-nowrap transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
            <span>Import CSV / Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-white dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
            <span>Export Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={customers.length === 0}
            aria-label="Export entire customer directory as CSV"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-transparent border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] hover:border-[#3478F6]/50 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150"
          >
            <Download className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setAnalyzerOpen(!analyzerOpen)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#071426] border border-[#164B91]/30 dark:border-[#3478F6]/40 rounded-xl hover:bg-[#EBF1FA] dark:hover:bg-[#163159] whitespace-nowrap transition-colors"
          >
            <FileSearch className="w-3.5 h-3.5" />
            <span>Analyze Contract</span>
          </button>
        </div>
      </div>

      {importMessage && (
        <div
          className={`p-4 rounded-xl border flex items-center gap-2.5 text-sm ${
            importMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
          }`}
        >
          {importMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#00B887]" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-[#EF4444]" />
          )}
          <span>{importMessage.text}</span>
        </div>
      )}

      {analyzerOpen && (
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#071426] dark:text-white">
                Document &amp; File Analyzer (PDF, DOCX, XLSX, PPTX)
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                Upload a client contract, branch list, or service schedule to extract structured details grounded in the file.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAnalyzerOpen(false)}
              aria-label="Close document analyzer"
              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAnalyzeDocument} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="doc-analyzer-file"
                className="block text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] mb-1.5"
              >
                Upload Document (.pdf, .docx, .xlsx, .pptx, image)
              </label>
              <input
                id="doc-analyzer-file"
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
                onChange={(e) => setAnalyzerFile(e.target.files?.[0] ?? null)}
                className="w-full text-sm text-[#071426] dark:text-[#DCE3EC] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#DCE3EC] dark:file:border-[#1E3A63] file:text-xs file:font-semibold file:bg-[#F5F7FC] dark:file:bg-[#071426] file:text-[#071426] dark:file:text-white"
              />
            </div>

            <div className="flex items-end justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-[#071426] dark:text-[#DCE3EC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={analyzerHighThinking}
                  onChange={(e) => setAnalyzerHighThinking(e.target.checked)}
                  className="rounded border-[#DCE3EC] dark:border-[#1E3A63] accent-[#164B91]"
                />
                <span>Deep Reasoning Mode (Complex multi-page contracts)</span>
              </label>

              <button
                type="submit"
                disabled={analyzerLoading}
                className="px-4 py-2 bg-[#164B91] text-white text-sm font-semibold rounded-lg hover:bg-[#0E356B] disabled:opacity-60 whitespace-nowrap"
              >
                {analyzerLoading ? 'Analyzing...' : 'Analyze File'}
              </button>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="doc-analyzer-question"
                className="block text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] mb-1.5"
              >
                Extraction / Analysis Prompt
              </label>
              <input
                id="doc-analyzer-question"
                type="text"
                value={analyzerQuestion}
                onChange={(e) => setAnalyzerQuestion(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
              />
            </div>
          </form>

          {analyzerError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <span>{analyzerError}</span>
            </div>
          )}
          {analyzerOutput && (
            <div className="bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-4 text-sm text-[#071426] dark:text-[#DCE3EC] whitespace-pre-wrap max-h-64 overflow-y-auto">
              {analyzerOutput}
            </div>
          )}
        </div>
      )}

      {/* Search, City Filter & Status Filter Bar */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
        <div className="flex-1 flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#5A6B82] dark:text-[#94A7C2] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSemanticResult(null);
                setPage(1);
              }}
              placeholder="Search customer, location name, address, PIN, or ID..."
              aria-label="Search customer directory"
              className="w-full pl-9 pr-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white placeholder:text-[#5A6B82] dark:placeholder:text-[#7F97B8] focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
            />
          </div>
          <button
            type="button"
            onClick={handleRunSemanticMatch}
            disabled={!search.trim() || semanticLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159] disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{semanticLoading ? 'Matching...' : 'Smart Match'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by city"
            value={cityFilter}
            onChange={(e) => {
              setCityFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Cities</option>
            {uniqueCities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[#F5F7FC] dark:bg-[#071426] rounded-lg border border-[#DCE3EC] dark:border-[#1E3A63]">
            {(['All', 'Active', 'Inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setStatusFilter(tab);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-[#164B91] text-[#071426] dark:text-white shadow-xs'
                    : 'text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {semanticResult && (
        <div className="bg-[#EBF1FA] dark:bg-[#102644] border border-[#3478F6]/30 rounded-xl px-4 py-3 text-sm text-[#164B91] dark:text-[#93C5FD] font-medium">
          {semanticResult}
        </div>
      )}

      {/* Customer Branches Drawer Summary */}
      {selectedCustomerSummary && (
        <div className="bg-white dark:bg-[#0D1F38] border border-[#3478F6]/45 rounded-2xl p-5 shadow-md space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#071426] dark:text-white">
                  {selectedCustomerSummary} — Registered Locations
                </h3>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                  {
                    customers.filter(
                      (item) =>
                        item.customerName.toLowerCase() ===
                        selectedCustomerSummary.toLowerCase()
                    ).length
                  }{' '}
                  branch site(s) registered under this customer entity
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCustomerSummary(null)}
              aria-label="Close customer locations summary"
              className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {customers
              .filter(
                (item) =>
                  item.customerName.toLowerCase() === selectedCustomerSummary.toLowerCase()
              )
              .map((branch) => (
                <div
                  key={branch.id}
                  className="p-3.5 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#164B91] dark:text-[#60A5FA]">
                      {branch.locationName}
                    </p>
                    <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1 line-clamp-2">
                      {branch.fullAddress}
                    </p>
                  </div>
                  {onPrepareForLocation && (
                    <button
                      type="button"
                      onClick={() => onPrepareForLocation(branch.id)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#00B887] text-[#071426] rounded-lg hover:bg-[#009E74] shrink-0"
                    >
                      Prepare
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Directory Table */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
        {paginatedRows.length === 0 ? (
          <div className="p-10 text-center">
            <Building2 className="w-8 h-8 text-[#5A6B82] dark:text-[#94A7C2] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#071426] dark:text-white">
              No matching locations found
            </p>
            <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1 mb-4">
              Adjust your search filters, add a location manually, or import an Excel/CSV sheet.
            </p>
            <button
              type="button"
              onClick={() => openAddModal('location')}
              className="px-4 py-2 text-xs font-bold text-[#071426] bg-[#00B887] rounded-xl hover:bg-[#009E74]"
            >
              + Add Location
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('customerName')}
                        className="inline-flex items-center gap-1 hover:text-[#071426] dark:hover:text-white"
                      >
                        <span>Customer Name</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('locationName')}
                        className="inline-flex items-center gap-1 hover:text-[#071426] dark:hover:text-white"
                      >
                        <span>Location Name</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4">Full Address</th>
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('city')}
                        className="inline-flex items-center gap-1 hover:text-[#071426] dark:hover:text-white"
                      >
                        <span>City</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4">PIN Code</th>
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="inline-flex items-center gap-1 hover:text-[#071426] dark:hover:text-white"
                      >
                        <span>Status</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] text-sm">
                  {paginatedRows.map((c) => (
                    <tr
                      key={c.id}
                      className="hover:bg-[#F5F7FC]/80 dark:hover:bg-[#102644] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setSelectedCustomerSummary(c.customerName)}
                          title="View all locations for this customer"
                          className="font-semibold text-[#071426] dark:text-white hover:text-[#164B91] dark:hover:text-[#60A5FA] text-left"
                        >
                          {c.customerName}
                        </button>
                        {c.customerCode && (
                          <div className="text-[11px] font-mono text-[#5A6B82] dark:text-[#94A7C2]">
                            {c.customerCode}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#164B91] dark:text-[#60A5FA]">
                        {c.locationName}
                      </td>
                      <td className="py-3 px-4 text-[#071426]/90 dark:text-[#DCE3EC] max-w-xs">
                        {c.fullAddress}
                      </td>
                      <td className="py-3 px-4 text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap">
                        {[c.city, c.state].filter(Boolean).join(', ') || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#5A6B82] dark:text-[#94A7C2]">
                        {c.pinCode || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            c.status === 'Active'
                              ? 'text-[#00B887]'
                              : 'text-[#5A6B82] dark:text-[#94A7C2]'
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openDetailModal(c)}
                            aria-label={`View details for ${c.locationName}`}
                            title="View Details, Site Score & Maps Verification"
                            className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-[#60A5FA] rounded-md hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            aria-label={`Edit ${c.locationName}`}
                            title="Edit Location"
                            className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-[#60A5FA] rounded-md hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            aria-label={`Delete ${c.locationName}`}
                            title="Delete Location"
                            className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#EF4444] rounded-md hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 bg-[#F5F7FC] dark:bg-[#071426] border-t border-[#DCE3EC] dark:border-[#1E3A63] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#5A6B82] dark:text-[#94A7C2]">
              <span className="font-mono tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of{' '}
                {filtered.length} location(s)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  aria-label="Previous page"
                  className="p-1.5 rounded border border-[#DCE3EC] dark:border-[#1E3A63] bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-white hover:bg-[#EBF1FA] dark:hover:bg-[#163159] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono tabular-nums text-[#071426] dark:text-white font-semibold">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  aria-label="Next page"
                  className="p-1.5 rounded border border-[#DCE3EC] dark:border-[#1E3A63] bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-white hover:bg-[#EBF1FA] dark:hover:bg-[#163159] disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Location Details Modal */}
      {detailCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/65 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-modal-title"
            className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="detail-modal-title" className="text-base font-bold text-[#071426] dark:text-white">
                    {detailCustomer.locationName}
                  </h3>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                    {detailCustomer.customerName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailCustomer(null)}
                aria-label="Close location details"
                className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Location ID</p>
                  <p className="font-mono text-xs font-semibold text-[#071426] dark:text-white mt-0.5">
                    {detailCustomer.id}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Customer Code</p>
                  <p className="font-mono text-xs font-semibold text-[#071426] dark:text-white mt-0.5">
                    {detailCustomer.customerCode || '—'}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Saved Registered Address</p>
                <p className="text-sm font-medium text-[#071426] dark:text-white mt-0.5">
                  {detailCustomer.fullAddress}
                </p>
              </div>

              <div className="bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-3">
                <p className="text-xs font-semibold text-[#164B91] dark:text-[#60A5FA]">
                  PDF Output Preview (Address + Location)
                </p>
                <p className="text-xs text-[#071426] dark:text-[#DCE3EC] mt-1">
                  {formatAddressWithLocation(detailCustomer.fullAddress, detailCustomer.locationName)}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">City</p>
                  <p className="font-medium text-[#071426] dark:text-white mt-0.5">{detailCustomer.city || '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">State</p>
                  <p className="font-medium text-[#071426] dark:text-white mt-0.5">{detailCustomer.state || '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">PIN Code</p>
                  <p className="font-mono tabular-nums font-medium text-[#071426] dark:text-white mt-0.5">
                    {detailCustomer.pinCode || '—'}
                  </p>
                </div>
              </div>

              {/* Site Readiness Score (Decisions API) & Google Maps Verification */}
              <div className="pt-2 border-t border-[#DCE3EC] dark:border-[#1E3A63] space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleScoreLocation(detailCustomer)}
                    disabled={locationScoreLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/25 dark:border-[#3478F6]/40 rounded-lg hover:bg-[#dce7f7] dark:hover:bg-[#1b3c6e] disabled:opacity-50"
                  >
                    {locationScoreLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Gauge className="w-3.5 h-3.5" />
                    )}
                    <span>{locationScoreLoading ? 'Scoring...' : 'Score Site Readiness'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleVerifyOnMaps(detailCustomer)}
                    disabled={mapsLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#00B887] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/60 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-50"
                  >
                    {mapsLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5" />
                    )}
                    <span>{mapsLoading ? 'Verifying on Maps...' : 'Verify on Google Maps'}</span>
                  </button>
                </div>

                {locationScoreError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-200 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                    <span>{locationScoreError}</span>
                  </div>
                )}

                {locationScoreReport && (
                  <div className="rounded-xl border border-[#164B91]/25 dark:border-[#3478F6]/30 bg-[#F5F7FC] dark:bg-[#071426] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#164B91] dark:text-[#60A5FA]">
                        Calibrated Site Dispatch Score
                      </span>
                      <span className="text-xs font-mono font-bold text-[#00B887]">
                        {locationScoreReport.addressQualityScore.normalizedPercent}% ·{' '}
                        {Math.round(locationScoreReport.addressQualityScore.confidence * 100)}% conf
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md p-2">
                        <p className="text-[#5A6B82] dark:text-[#94A7C2]">Address Complete</p>
                        <p className="font-mono font-bold text-[#071426] dark:text-white mt-0.5">
                          {Math.round(locationScoreReport.addressComplete.probability * 100)}%
                        </p>
                      </div>
                      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md p-2">
                        <p className="text-[#5A6B82] dark:text-[#94A7C2]">Facility Type</p>
                        <p className="font-semibold text-[#164B91] dark:text-[#60A5FA] mt-0.5 capitalize">
                          {locationScoreReport.facilityCategory.choice.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md p-2">
                        <p className="text-[#5A6B82] dark:text-[#94A7C2]">Rubric Tier</p>
                        <p className="font-semibold text-[#071426] dark:text-white mt-0.5">
                          {locationScoreReport.addressQualityScore.topLevelLabel.split(':')[0] || 'Rated'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {mapsError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-200 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                    <span>{mapsError}</span>
                  </div>
                )}

                {mapsResult && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#00B887]">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Google Maps Grounded Verification</span>
                    </div>
                    {mapsResult.summaryText && (
                      <p className="text-xs text-[#071426] dark:text-[#DCE3EC] whitespace-pre-wrap leading-relaxed">
                        {mapsResult.summaryText}
                      </p>
                    )}
                    {mapsResult.places.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/50">
                        <p className="text-[11px] font-semibold text-[#5A6B82] dark:text-[#94A7C2] uppercase tracking-wide">
                          Verified Google Maps Links
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {mapsResult.places.map((place) => (
                            <a
                              key={place.uri}
                              href={place.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md hover:bg-[#EBF1FA] dark:hover:bg-[#163159] transition-colors"
                            >
                              <span>{place.title}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                        {mapsResult.places.some((p) => p.reviewSnippets.length > 0) && (
                          <ul className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] list-disc pl-4 space-y-0.5">
                            {mapsResult.places.flatMap((p) =>
                              p.reviewSnippets.map((snip, idx) => (
                                <li key={`${p.uri}_${idx}`}>{snip}</li>
                              ))
                            )}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#DCE3EC] dark:border-[#1E3A63] flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = detailCustomer;
                  setDetailCustomer(null);
                  openEditModal(target);
                }}
                className="px-4 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
              >
                Edit Record
              </button>
              {onPrepareForLocation && (
                <button
                  type="button"
                  onClick={() => {
                    const id = detailCustomer.id;
                    setDetailCustomer(null);
                    onPrepareForLocation(id);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00B887] rounded-lg hover:bg-[#009970]"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>Prepare Attendance</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/65 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-confirm-title"
            className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-50 dark:bg-red-950/40 text-[#EF4444] flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="delete-confirm-title" className="text-base font-bold text-[#071426] dark:text-white">
                  Delete Customer Location?
                </h3>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1 leading-relaxed">
                  Are you sure you want to remove{' '}
                  <strong className="text-[#071426] dark:text-white">
                    {deleteTarget.customerName} — {deleteTarget.locationName}
                  </strong>{' '}
                  from the master directory? Previously generated reports will not be affected.
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#EF4444] rounded-xl hover:bg-red-700"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer or Location Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/65 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-modal-title"
            className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-xl w-full p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 id="location-modal-title" className="text-lg font-bold text-[#071426] dark:text-white">
                {editingId
                  ? 'Edit Customer Location'
                  : modalMode === 'customer'
                    ? 'Add New Customer & Primary Location'
                    : 'Add Branch / Site Location'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cust-name" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    Customer Name *
                  </label>
                  <input
                    id="cust-name"
                    type="text"
                    required
                    list="existing-customers-list"
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    placeholder="e.g. ABC Industries"
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
                  />
                  <datalist id="existing-customers-list">
                    {uniqueCustomerNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="loc-name" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    Location Name *
                  </label>
                  <input
                    id="loc-name"
                    type="text"
                    required
                    value={form.locationName}
                    onChange={(e) => setForm({ ...form, locationName: e.target.value })}
                    placeholder="e.g. Ambattur Factory"
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="full-addr" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                  Full Registered Address *
                </label>
                <textarea
                  id="full-addr"
                  rows={2}
                  required
                  value={form.fullAddress}
                  onChange={(e) => setForm({ ...form, fullAddress: e.target.value })}
                  placeholder="Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058"
                  className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cust-city" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    City
                  </label>
                  <input
                    id="cust-city"
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="cust-state" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    State
                  </label>
                  <input
                    id="cust-state"
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="cust-pin" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    PIN Code
                  </label>
                  <input
                    id="cust-pin"
                    type="text"
                    value={form.pinCode}
                    onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cust-code" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    Customer Identification Number (Optional)
                  </label>
                  <input
                    id="cust-code"
                    type="text"
                    value={form.customerCode}
                    onChange={(e) => setForm({ ...form, customerCode: e.target.value })}
                    placeholder="SHP-1001"
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="cust-status" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1">
                    Status
                  </label>
                  <select
                    id="cust-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value === 'Inactive' ? 'Inactive' : 'Active' })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {formError && <p className="text-sm text-[#EF4444]">{formError}</p>}

              <div className="pt-3 border-t border-[#DCE3EC] dark:border-[#1E3A63] flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#164B91] rounded-xl hover:bg-[#0E356B]"
                >
                  {editingId ? 'Save Changes' : 'Save Location'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* CSV / Excel Import Validation Modal */}
      {pendingImport && (() => {
        const validCount = pendingImport.rows.filter((r) => r.isValid).length;
        const missingCount = pendingImport.rows.length - validCount;
        const requiresReviewAck = missingCount > 0;
        const canConfirmUpload =
          validCount > 0 && (!requiresReviewAck || discrepanciesReviewed) && !isSubmittingImport;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/65 backdrop-blur-[2px]">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="csv-import-modal-title"
              className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-6xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] flex items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id="csv-import-modal-title" className="text-base font-bold text-[#071426] dark:text-white">
                      Import Validation Preview — {pendingImport.fileName}
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-[#00B887] border border-emerald-200 dark:border-emerald-800/60">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{validCount} Ready</span>
                    </span>
                    {missingCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border border-orange-300 dark:border-orange-700/70">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{missingCount} With Discrepancies</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1">
                    Review all parsed rows below before finalizing upload. Empty or missing mandatory fields are highlighted in orange.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCancelImport}
                  aria-label="Close import validation modal"
                  className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg hover:bg-white dark:hover:bg-[#163159] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F5F7FC] dark:bg-[#071426] border-b border-[#DCE3EC] dark:border-[#1E3A63] text-[#5A6B82] dark:text-[#94A7C2] font-semibold z-10">
                    <tr>
                      <th className="py-2.5 px-3">Row</th>
                      <th className="py-2.5 px-3">Validation</th>
                      <th className="py-2.5 px-3">Customer Name *</th>
                      <th className="py-2.5 px-3">Location Name *</th>
                      <th className="py-2.5 px-3">Full Address *</th>
                      <th className="py-2.5 px-3">City / PIN</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63]">
                    {pendingImport.rows.map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.isValid
                            ? 'hover:bg-[#F5F7FC]/60 dark:hover:bg-[#102644]'
                            : 'bg-orange-50/75 dark:bg-orange-950/25'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono text-[#5A6B82] dark:text-[#94A7C2]">#{row.rowNumber}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {row.isValid ? (
                            <span className="inline-flex items-center gap-1 text-[#00B887] font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Valid</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-950/70 border border-orange-300 dark:border-orange-700/70 text-orange-800 dark:text-orange-300 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Missing: {row.missingFields.join(', ')}</span>
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-3 ${
                            !row.data.customerName ? 'bg-orange-100/75 dark:bg-orange-950/50' : ''
                          }`}
                        >
                          {row.data.customerName ? (
                            <span className="font-semibold text-[#071426] dark:text-white">{row.data.customerName}</span>
                          ) : (
                            <span className="inline-block whitespace-nowrap px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-950/70 border border-orange-300 dark:border-orange-700/70 text-orange-800 dark:text-orange-300 font-semibold">
                              Missing Customer Name
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-3 ${
                            !row.data.locationName ? 'bg-orange-100/75 dark:bg-orange-950/50' : ''
                          }`}
                        >
                          {row.data.locationName ? (
                            <span className="font-semibold text-[#164B91] dark:text-[#60A5FA]">{row.data.locationName}</span>
                          ) : (
                            <span className="inline-block whitespace-nowrap px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-950/70 border border-orange-300 dark:border-orange-700/70 text-orange-800 dark:text-orange-300 font-semibold">
                              Missing Location Name
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-3 max-w-xs ${
                            !row.data.fullAddress ? 'bg-orange-100/75 dark:bg-orange-950/50' : ''
                          }`}
                        >
                          {row.data.fullAddress ? (
                            <span className="text-[#071426]/90 dark:text-[#DCE3EC]">{row.data.fullAddress}</span>
                          ) : (
                            <span className="inline-block whitespace-nowrap px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-950/70 border border-orange-300 dark:border-orange-700/70 text-orange-800 dark:text-orange-300 font-semibold">
                              Missing Full Address
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap">
                          {[row.data.city, row.data.pinCode].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[#071426] dark:text-[#DCE3EC] whitespace-nowrap">{row.data.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-6 py-4 border-t border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] flex flex-col md:flex-row md:items-center justify-between gap-4">
                {requiresReviewAck ? (
                  <label className="flex items-start gap-2.5 text-xs text-orange-900 dark:text-orange-200 bg-orange-50 dark:bg-orange-950/40 border border-orange-300 dark:border-orange-700/70 rounded-xl px-3.5 py-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={discrepanciesReviewed}
                      onChange={(e) => setDiscrepanciesReviewed(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-orange-400 text-orange-600 focus:ring-orange-500"
                    />
                    <span>
                      I have reviewed the <strong>{missingCount}</strong> row(s) with missing fields highlighted in orange and confirm skipping incomplete rows to upload <strong>{validCount}</strong> valid record(s).
                    </span>
                  </label>
                ) : (
                  <p className="text-xs text-[#00B887] font-medium flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>All {validCount} row(s) passed mandatory field validation and are ready to upload.</span>
                  </p>
                )}

                <div className="flex items-center justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCancelImport}
                    className="px-4 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={!canConfirmUpload}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#00B887] rounded-xl hover:bg-[#009970] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isSubmittingImport ? 'Uploading...' : 'Confirm Upload'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
