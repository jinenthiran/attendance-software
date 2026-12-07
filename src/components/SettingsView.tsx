import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Save,
  CheckCircle2,
  Building2,
  Cpu,
  FileText,
  Database,
  ShieldCheck,
  Upload,
  Download,
  LogIn,
  LogOut,
  Trash2,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import {
  AppSettings,
  AttendanceTemplateRecord,
  CustomerLocation,
  GeneratedReportRecord,
  ProcessingHistoryItem,
} from '../types/attendance';
import { ThemePreference } from '../utils/theme';
import { SharpLogo } from './SharpLogo';

interface SettingsViewProps {
  settings: AppSettings;
  templates: AttendanceTemplateRecord[];
  customers: CustomerLocation[];
  reports: GeneratedReportRecord[];
  history: ProcessingHistoryItem[];
  onSaveSettings: (next: AppSettings) => Promise<void> | void;
  themePreference?: ThemePreference;
  onChangeTheme?: (pref: ThemePreference) => void;
  userEmail?: string | null;
  onSignIn?: () => Promise<void> | void;
  onSignOut?: () => Promise<void> | void;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', title: string, detail?: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  templates,
  customers,
  reports,
  history,
  onSaveSettings,
  themePreference = 'light',
  onChangeTheme,
  userEmail,
  onSignIn,
  onSignOut,
  onNotify,
}) => {
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [companyLogoDataUrl, setCompanyLogoDataUrl] = useState(settings.companyLogoDataUrl ?? '');
  const [defaultTechnician, setDefaultTechnician] = useState(settings.defaultTechnician);
  const [fuzzyMatchThreshold, setFuzzyMatchThreshold] = useState(settings.fuzzyMatchThreshold);
  const [processingConcurrency, setProcessingConcurrency] = useState(
    settings.processingConcurrency ?? 2
  );
  const [retryAttempts, setRetryAttempts] = useState(settings.retryAttempts ?? 1);
  const [autoVerifyHighConfidence, setAutoVerifyHighConfidence] = useState(
    settings.autoVerifyHighConfidence ?? true
  );
  const [defaultTemplateId, setDefaultTemplateId] = useState(
    settings.defaultTemplateId ?? templates[0]?.id ?? ''
  );
  const [filenameFormat, setFilenameFormat] = useState(
    settings.filenameFormat ?? 'SHARP_ATTENDANCE_{CUSTOMER}_{LOCATION}_{MONTH}_{YEAR}.pdf'
  );
  const [savedToast, setSavedToast] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCompanyLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      companyName: companyName.trim() || 'SHARP PEST CONTROL SERVICES',
      defaultTechnician: defaultTechnician.trim(),
      fuzzyMatchThreshold,
      companyLogoDataUrl: companyLogoDataUrl || undefined,
      defaultTemplateId: defaultTemplateId || undefined,
      filenameFormat:
        filenameFormat.trim() || 'SHARP_ATTENDANCE_{CUSTOMER}_{LOCATION}_{MONTH}_{YEAR}.pdf',
      processingConcurrency,
      retryAttempts,
      autoVerifyHighConfidence,
    });
    setSavedToast(true);
    onNotify?.('success', 'Settings Saved', 'Application preferences updated cleanly.');
    setTimeout(() => setSavedToast(false), 3000);
  };

  const downloadJson = (data: unknown, fileName: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('success', 'Backup Downloaded', fileName);
  };

  const handleExportDirectoryXlsx = () => {
    const rows = customers.map((c) => ({
      'Customer Name': c.customerName,
      'Location Name': c.locationName,
      'Full Address': c.fullAddress,
      City: c.city,
      State: c.state,
      'PIN Code': c.pinCode,
      Status: c.status,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Directory Backup');
    XLSX.writeFile(wb, `SHARP_DIRECTORY_BACKUP_${new Date().toISOString().slice(0, 10)}.xlsx`);
    onNotify?.('success', 'Directory Backup Exported');
  };

  return (
    <div className="max-w-5xl space-y-6 animate-view-enter">
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#00B887]">
          Enterprise Configuration · SHARP PEST CONTROL SERVICES
        </p>
        <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
          Software Settings
        </h2>
        <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
          Configure appearance, company identity, AI extraction processing, report defaults, and backups.
        </p>
      </div>

      {/* Appearance / Theme Mode */}
      {onChangeTheme && (
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Interface Appearance
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                Choose Light Mode, Midnight Dark Mode, or follow your operating system preference
              </p>
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63]">
              {(
                [
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'system', label: 'System', icon: Monitor },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = themePreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeTheme(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                      active
                        ? 'bg-[#164B91] text-white shadow-xs'
                        : 'text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* 1. GENERAL SETTINGS */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-5 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
          <div className="flex items-center gap-2.5 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                General Settings
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Company branding, logo, and default operator preferences
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="company-name" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Company Name
              </label>
              <input
                id="company-name"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
              />
            </div>

            <div>
              <label htmlFor="default-tech" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Default PCO / Employee Name (fallback)
              </label>
              <input
                id="default-tech"
                type="text"
                value={defaultTechnician}
                onChange={(e) => setDefaultTechnician(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63]">
              <div className="flex items-center gap-3">
                <SharpLogo size="lg" customLogoUrl={companyLogoDataUrl || undefined} />
                <div>
                  <p className="text-xs font-bold text-[#071426] dark:text-white">Company Logo</p>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                    Shown in sidebar header (master PDF templates preserve their own embedded logo)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Logo</span>
                </button>
                {companyLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setCompanyLogoDataUrl('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#EF4444] bg-white dark:bg-[#0D1F38] border border-red-200 dark:border-red-900/60 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. PROCESSING SETTINGS */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-5 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
          <div className="flex items-center gap-2.5 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Processing Settings
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Gemini model routing, batch concurrency, retry behavior, and location matching
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63]">
              <p className="text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2]">
                Gemini Model Configuration
              </p>
              <p className="text-xs font-mono font-bold text-[#071426] dark:text-white mt-1">
                gemini-4-hydrogen
              </p>
              <p className="text-[11px] text-[#5A6B82] dark:text-[#7F97B8] mt-0.5">
                Auto-fallback: gemini-3.1-flash-lite · Embeddings: gemini-embedding-2
              </p>
            </div>

            <div>
              <label htmlFor="processing-concurrency" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Job Card Batch Size (Concurrency)
              </label>
              <select
                id="processing-concurrency"
                value={processingConcurrency}
                onChange={(e) => setProcessingConcurrency(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono"
              >
                <option value={1}>1 document per batch (Safe)</option>
                <option value={2}>2 documents per batch (Balanced)</option>
                <option value={4}>4 documents per batch (Fast)</option>
              </select>
            </div>

            <div>
              <label htmlFor="retry-attempts" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Automatic Retry Attempts
              </label>
              <select
                id="retry-attempts"
                value={retryAttempts}
                onChange={(e) => setRetryAttempts(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono"
              >
                <option value={0}>0 retries (Immediate fallback)</option>
                <option value={1}>1 retry with backoff (Recommended)</option>
                <option value={2}>2 retries on rate limits</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center pt-1">
            <div>
              <label htmlFor="match-threshold" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Location Fuzzy Matching Threshold ({Math.round(fuzzyMatchThreshold * 100)}%)
              </label>
              <input
                id="match-threshold"
                type="range"
                min="0.4"
                max="0.9"
                step="0.05"
                value={fuzzyMatchThreshold}
                onChange={(e) => setFuzzyMatchThreshold(Number(e.target.value))}
                className="w-full accent-[#164B91]"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] cursor-pointer">
              <input
                type="checkbox"
                checked={autoVerifyHighConfidence}
                onChange={(e) => setAutoVerifyHighConfidence(e.target.checked)}
                className="w-4 h-4 accent-[#00B887]"
              />
              <span>Auto-confirm clearly legible dates (confidence ≥ 80%) during review</span>
            </label>
          </div>
        </section>

        {/* 3. REPORT SETTINGS */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-5 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
          <div className="flex items-center gap-2.5 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Report Settings
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Default attendance template and output PDF naming format
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="default-template-select" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Default Attendance Template
              </label>
              <select
                id="default-template-select"
                value={defaultTemplateId}
                onChange={(e) => setDefaultTemplateId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filename-format" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Default PDF Filename Pattern
              </label>
              <input
                id="filename-format"
                type="text"
                value={filenameFormat}
                onChange={(e) => setFilenameFormat(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
              />
              <p className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] mt-1">
                Placeholders: {'{CUSTOMER}'}, {'{LOCATION}'}, {'{MONTH}'}, {'{YEAR}'}
              </p>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-4">
            {savedToast ? (
              <div className="flex items-center gap-2 text-xs text-[#00B887] font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>All preferences saved.</span>
              </div>
            ) : (
              <span className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Save changes to apply updated defaults immediately.
              </span>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00B887] hover:bg-[#009E74] text-[#071426] text-xs font-bold rounded-xl transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Save Settings</span>
            </button>
          </div>
        </section>
      </form>

      {/* 4. DATA MANAGEMENT & 5. SECURITY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
          <div className="flex items-center gap-2.5 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Data Management
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Export directory backups, generated report logs, and audit history
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleExportDirectoryXlsx}
              className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
            >
              <span>Customer Directory Backup ({customers.length} locations · XLSX)</span>
              <Download className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA]" />
            </button>
            <button
              type="button"
              onClick={() =>
                downloadJson(
                  reports,
                  `SHARP_GENERATED_REPORTS_${new Date().toISOString().slice(0, 10)}.json`
                )
              }
              className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
            >
              <span>Export Generated Report Records ({reports.length} records · JSON)</span>
              <Download className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA]" />
            </button>
            <button
              type="button"
              onClick={() =>
                downloadJson(
                  history,
                  `SHARP_PROCESSING_HISTORY_${new Date().toISOString().slice(0, 10)}.json`
                )
              }
              className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
            >
              <span>Export Processing Audit History ({history.length} events · JSON)</span>
              <Download className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA]" />
            </button>
          </div>
        </section>

        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
          <div className="flex items-center gap-2.5 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#00B887]/12 text-[#00B887] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Security &amp; Session
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Backend API key isolation and cloud workspace access permissions
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63]">
              <p className="font-bold text-[#071426] dark:text-white">
                Server-Side API Key Configuration
              </p>
              <p className="text-[#5A6B82] dark:text-[#94A7C2] mt-1 leading-relaxed">
                Gemini AI credentials remain isolated in backend server environment secrets and are never exposed to client browsers.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-[#071426] dark:text-white">Cloud Workspace Session</p>
                <p className="text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 truncate">
                  {userEmail
                    ? `Signed in as ${userEmail} · Firestore owner rules enforced`
                    : 'Local session active · Sign in to sync records across devices'}
                </p>
              </div>
              {userEmail && onSignOut ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159] shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : onSignIn ? (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#164B91] rounded-lg hover:bg-[#0E356B] shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </button>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
