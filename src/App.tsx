import { useCallback, useEffect, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { LogIn, LogOut, Menu } from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  deleteUserCustomer,
  ensureUserProfile,
  fetchUserCustomers,
  fetchUserHistory,
  fetchUserReports,
  fetchUserTemplates,
  saveUserCustomer,
  saveUserHistory,
  saveUserReport,
  saveUserSettings,
  saveUserTemplate,
} from './lib/firestoreStore';
import {
  AppSettings,
  AttendanceTemplateRecord,
  CustomerLocation,
  GeneratedReportRecord,
  NavSection,
  ProcessingHistoryItem,
} from './types/attendance';
import {
  DEFAULT_SETTINGS,
  SEED_CUSTOMERS,
  SEED_HISTORY,
  SEED_REPORTS,
  SEED_TEMPLATES,
} from './utils/seedData';
import {
  analyzePageSpans,
  createSampleAttendancePdf,
  modifyOriginalAttendancePdf,
} from './utils/pdfTemplateEngine';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { PrepareAttendanceView } from './components/PrepareAttendanceView';
import { DirectoryView } from './components/DirectoryView';
import { TemplatesView } from './components/TemplatesView';
import { ReportsView } from './components/ReportsView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const seededUidRef = useRef<string | null>(null);

  // Application data state (pre-populated with deterministic Sharp Pest Control records)
  const [customers, setCustomers] = useState<CustomerLocation[]>(SEED_CUSTOMERS);
  const [templates, setTemplates] = useState<AttendanceTemplateRecord[]>(SEED_TEMPLATES);
  const [reports, setReports] = useState<GeneratedReportRecord[]>(SEED_REPORTS);
  const [history, setHistory] = useState<ProcessingHistoryItem[]>(SEED_HISTORY);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  // In-memory cache of generated PDF bytes keyed by report.id
  const pdfCacheRef = useRef<Map<string, Uint8Array>>(new Map());
  const [preloadedTemplate, setPreloadedTemplate] = useState<{
    bytes: Uint8Array;
    fileName: string;
  } | null>(null);

  // Sync Firebase Auth & load Firestore data when signed in
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        return;
      }

      try {
        await ensureUserProfile(
          nextUser.uid,
          nextUser.email || '',
          nextUser.displayName || 'Sharp Operator'
        );

        const [cloudCust, cloudTpl, cloudRep, cloudHist] = await Promise.all([
          fetchUserCustomers(nextUser.uid),
          fetchUserTemplates(nextUser.uid),
          fetchUserReports(nextUser.uid),
          fetchUserHistory(nextUser.uid),
        ]);

        // Seed starter records into Firestore once if account is empty
        if (cloudCust.length === 0 && seededUidRef.current !== nextUser.uid) {
          seededUidRef.current = nextUser.uid;
          for (const c of SEED_CUSTOMERS) {
            await saveUserCustomer(nextUser.uid, c, true);
          }
          for (const t of SEED_TEMPLATES) {
            await saveUserTemplate(nextUser.uid, t);
          }
          setCustomers(SEED_CUSTOMERS);
          setTemplates(SEED_TEMPLATES);
        } else {
          if (cloudCust.length > 0) setCustomers(cloudCust);
          if (cloudTpl.length > 0) setTemplates(cloudTpl);
        }

        if (cloudRep.length > 0) setReports(cloudRep);
        if (cloudHist.length > 0) setHistory(cloudHist);
      } catch (err) {
        console.error('Failed to sync cloud workspace:', err);
      }
    });

    return () => unsub();
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleAddCustomer = async (customer: CustomerLocation) => {
    setCustomers((prev) => [...prev, customer]);
    if (authReady && user) {
      await saveUserCustomer(user.uid, customer, true);
    }
  };

  const handleUpdateCustomer = async (customer: CustomerLocation) => {
    setCustomers((prev) => prev.map((c) => (c.id === customer.id ? customer : c)));
    if (authReady && user) {
      await saveUserCustomer(user.uid, customer, false);
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    setCustomers((prev) => prev.filter((c) => c.id !== id));
    if (authReady && user) {
      await deleteUserCustomer(user.uid, id);
    }
  };

  const handleBulkImportCustomers = async (
    imported: Array<Omit<CustomerLocation, 'id'>>
  ) => {
    const newRecords: CustomerLocation[] = imported.map((item, idx) => ({
      ...item,
      id: `cust_imp_${Date.now()}_${idx}`,
    }));
    setCustomers((prev) => [...newRecords, ...prev]);
    if (authReady && user) {
      for (const rec of newRecords) {
        await saveUserCustomer(user.uid, rec, true);
      }
    }
  };

  const handleSaveTemplate = async (record: AttendanceTemplateRecord) => {
    setTemplates((prev) => [record, ...prev.filter((t) => t.fileName !== record.fileName)]);
    if (authReady && user) {
      await saveUserTemplate(user.uid, record);
    }
  };

  const handleSaveReport = async (report: GeneratedReportRecord) => {
    if (report.pdfBytesBase64) {
      pdfCacheRef.current.set(report.id, base64ToUint8Array(report.pdfBytesBase64));
    }
    const cleanMeta: GeneratedReportRecord = {
      ...report,
      pdfBytesBase64: undefined,
    };
    setReports((prev) => [cleanMeta, ...prev]);
    if (authReady && user) {
      await saveUserReport(user.uid, cleanMeta);
    }
  };

  const handleAddHistory = async (item: ProcessingHistoryItem) => {
    setHistory((prev) => [item, ...prev]);
    if (authReady && user) {
      await saveUserHistory(user.uid, item);
    }
  };

  const handleSaveSettings = async (next: AppSettings) => {
    setSettings(next);
    if (authReady && user) {
      await saveUserSettings(user.uid, next);
    }
  };

  const getReportPdfBytes = useCallback(
    async (report: GeneratedReportRecord): Promise<Uint8Array> => {
      const cached = pdfCacheRef.current.get(report.id);
      if (cached) return cached;

      // Reconstruct from standard Sharp original format PDF for archived seed/cloud records
      const baseBytes = await createSampleAttendancePdf({
        monthYear: 'NOVEMBER 2026',
        customerName: report.customerName,
        locationName: report.locationName,
        address: 'Registered Customer Address',
        employeeName: report.employeeName,
      });

      const tableX = 42;
      const labelColW = 108;
      const dayColW = (758 - labelColW) / 31;
      const spans = [
        { str: 'NOVEMBER 2026', x: 585, y: 521, width: 110, height: 13, fontName: 'Helvetica-Bold' },
        { str: 'Site Address:', x: 54, y: 445, width: 70, height: 9.5, fontName: 'Helvetica-Bold' },
        { str: 'Registered Customer Address', x: 155, y: 445, width: 170, height: 9.5 },
        { str: 'Employee Name:', x: 54, y: 418, width: 80, height: 9.5, fontName: 'Helvetica-Bold' },
        { str: report.employeeName, x: 155, y: 418, width: 120, height: 9.5 },
        { str: 'Attendance', x: 52, y: 336, width: 60, height: 9 },
        ...Array.from({ length: 31 }, (_, i) => {
          const d = i + 1;
          const colX = tableX + labelColW + (d - 1) * dayColW;
          return {
            str: String(d).padStart(2, '0'),
            x: colX + 5,
            y: 366,
            width: 10,
            height: 8.5,
            fontName: 'Helvetica-Bold',
          };
        }),
      ];

      const analyzed = analyzePageSpans(spans, 0, 842, 595);
      const dayNumbers = report.presentDays
        .map((iso) => Number(iso.split('-')[2]))
        .filter((n) => n >= 1 && n <= 31);

      const modified = await modifyOriginalAttendancePdf({
        originalPdfBytes: baseBytes,
        layout: {
          ...analyzed,
          pageCount: 1,
          targetPageIndex: 0,
          isScannedOrImage: false,
        },
        monthYearText: `${report.month.toUpperCase()} ${report.year}`,
        fullAddress: report.fullAddress,
        customerName: report.customerName,
        locationName: report.locationName,
        employeeName: report.employeeName,
        presentDays: dayNumbers,
      });

      pdfCacheRef.current.set(report.id, modified.pdfBytes);
      return modified.pdfBytes;
    },
    []
  );

  const handleDownloadArchivedReport = async (report: GeneratedReportRecord) => {
    const bytes = await getReportPdfBytes(report);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F4F6FA] text-[#172B4D] flex">
        <Sidebar
          activeSection={activeSection}
          onNavigate={setActiveSection}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          {/* Corporate Header */}
          <header className="bg-white border-b border-[#C0C7D1]/70 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-lg text-[#172B4D] hover:bg-[#F4F6FA]"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-[#123B78] tracking-tight truncate">
                  SHARP ATTENDANCE SOFTWARE
                </h1>
                <p className="text-xs text-slate-500 truncate">
                  Intelligent Attendance Management System · SHARP PEST CONTROL SERVICES
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {user ? (
                <div className="flex items-center gap-2.5">
                  <span className="hidden sm:inline text-xs font-medium text-slate-600 truncate max-w-44">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#172B4D] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA] whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#123B78] border border-[#123B78]/30 bg-[#EBF1FA] rounded-lg hover:bg-[#dce7f7] whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>
          </header>

          {authError && (
            <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {authError}
            </div>
          )}

          {/* Main Workspace */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
            {activeSection === 'dashboard' && (
              <DashboardView
                customers={customers}
                reports={reports}
                history={history}
                templatesCount={templates.length}
                selectedMonthName="December"
                selectedYear={2026}
                onNavigate={setActiveSection}
                onDownloadReport={handleDownloadArchivedReport}
              />
            )}

            {activeSection === 'prepare' && (
              <PrepareAttendanceView
                customers={customers}
                settings={settings}
                preloadedTemplate={preloadedTemplate}
                onClearPreloadedTemplate={() => setPreloadedTemplate(null)}
                onAddCustomer={handleAddCustomer}
                onSaveTemplate={handleSaveTemplate}
                onSaveReport={handleSaveReport}
                onAddHistory={handleAddHistory}
              />
            )}

            {activeSection === 'directory' && (
              <DirectoryView
                customers={customers}
                onAddCustomer={handleAddCustomer}
                onUpdateCustomer={handleUpdateCustomer}
                onDeleteCustomer={handleDeleteCustomer}
                onBulkImportCustomers={handleBulkImportCustomers}
              />
            )}

            {activeSection === 'templates' && (
              <TemplatesView
                templates={templates}
                onSaveTemplate={handleSaveTemplate}
                onUseInPrepare={async (bytes, fileName) => {
                  setPreloadedTemplate({ bytes, fileName });
                  setActiveSection('prepare');
                }}
              />
            )}

            {activeSection === 'reports' && (
              <ReportsView reports={reports} onGetPdfBytes={getReportPdfBytes} />
            )}

            {activeSection === 'history' && <HistoryView history={history} />}

            {activeSection === 'settings' && (
              <SettingsView
                settings={settings}
                onSaveSettings={handleSaveSettings}
                userEmail={user?.email}
              />
            )}
          </main>
        </div>
      </div>
    </ErrorBoundary>
  );
}
