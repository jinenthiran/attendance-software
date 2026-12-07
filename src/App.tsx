import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import {
  Bell,
  ChevronDown,
  HelpCircle,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings as SettingsIcon,
  Sun,
  UserCircle2,
} from 'lucide-react';
import { auth, ensureAuthPersistence, googleAuthProvider } from './lib/firebase';
import {
  type AuthWindowLike,
  completePendingGoogleSignIn,
  signInWithGoogleAdaptive,
  signOutGoogleAdaptive,
} from './utils/mobileAuth';
import {
  deleteUserCustomer,
  deleteUserTemplate,
  ensureUserProfile,
  fetchUserCustomers,
  fetchUserHistory,
  fetchUserReports,
  fetchUserSettings,
  fetchUserTemplates,
  saveUserCustomer,
  saveUserHistory,
  saveUserReport,
  saveUserSettings,
  saveUserTemplate,
  updateUserTemplateLayout,
  updateUserTemplateName,
} from './lib/firestoreStore';
import {
  AppSettings,
  AttendanceTemplateRecord,
  CustomerLocation,
  GeneratedReportRecord,
  NavSection,
  PdfTemplateLayout,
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
import {
  deleteMasterTemplateBytes,
  loadMasterTemplateBytes,
  loadTemplatesMeta,
  saveMasterTemplateBytes,
  saveTemplatesMeta,
} from './utils/templateStorage';
import { MONTHS } from './utils/dateVerifier';
import {
  applyThemeToDocument,
  loadThemePreference,
  ResolvedTheme,
  resolveTheme,
  saveThemePreference,
  ThemePreference,
} from './utils/theme';
import { GlobalSearchItem } from './utils/globalSearch';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { ToastMessage, ToastViewport } from './components/Toast';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { HelpModal } from './components/HelpModal';
import { PdfPreviewModal } from './components/PdfPreviewModal';

const PrepareAttendanceView = lazy(() =>
  import('./components/PrepareAttendanceView').then((m) => ({ default: m.PrepareAttendanceView }))
);
const DirectoryView = lazy(() =>
  import('./components/DirectoryView').then((m) => ({ default: m.DirectoryView }))
);
const TemplatesView = lazy(() =>
  import('./components/TemplatesView').then((m) => ({ default: m.TemplatesView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const DocumentAnalyzerView = lazy(() =>
  import('./components/DocumentAnalyzerView').then((m) => ({ default: m.DocumentAnalyzerView }))
);
const Site3DSceneView = lazy(() =>
  import('./components/Site3DSceneView').then((m) => ({ default: m.Site3DSceneView }))
);

const SETTINGS_STORAGE_KEY = 'sharp_attendance_ui_settings_v1';
const NOTIF_READ_COUNT_KEY = 'sharp_notif_read_count_v1';

function loadStoredSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadReadNotifCount(): number {
  try {
    const raw = localStorage.getItem(NOTIF_READ_COUNT_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const WorkspaceSkeleton = () => (
  <div className="space-y-5 animate-pulse" aria-label="Loading workspace section">
    <div className="h-24 rounded-2xl bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63]" />
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((k) => (
        <div
          key={k}
          className="h-28 rounded-2xl bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63]"
        />
      ))}
    </div>
    <div className="h-72 rounded-2xl bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63]" />
  </div>
);

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Theme state
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => loadThemePreference());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(loadThemePreference())
  );

  // Header UI states
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [readNotifCount, setReadNotifCount] = useState<number>(() => loadReadNotifCount());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authSigningIn, setAuthSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const seededUidRef = useRef<string | null>(null);
  const authInFlightRef = useRef(false);
  const redirectCheckedRef = useRef(false);

  // Application data state
  const [customers, setCustomers] = useState<CustomerLocation[]>(SEED_CUSTOMERS);
  const [templates, setTemplates] = useState<AttendanceTemplateRecord[]>(() =>
    loadTemplatesMeta(SEED_TEMPLATES)
  );
  const [reports, setReports] = useState<GeneratedReportRecord[]>(SEED_REPORTS);
  const [history, setHistory] = useState<ProcessingHistoryItem[]>(SEED_HISTORY);
  const [settings, setSettings] = useState<AppSettings>(() => loadStoredSettings());

  // Cross-view workflow state
  const pdfCacheRef = useRef<Map<string, Uint8Array>>(new Map());
  const templateBytesRef = useRef<Map<string, Uint8Array>>(new Map());
  const [preloadedTemplate, setPreloadedTemplate] = useState<{
    bytes: Uint8Array;
    fileName: string;
    templateId?: string;
    savedLayout?: PdfTemplateLayout;
  } | null>(null);
  const [preselectedLocationId, setPreselectedLocationId] = useState<string | null>(null);
  const [preselectedPeriod, setPreselectedPeriod] = useState<{ month: number; year: number } | null>(
    null
  );
  const [historyInitialSearch, setHistoryInitialSearch] = useState<string>('');

  // Dashboard report preview modal state
  const [dashPreviewReport, setDashPreviewReport] = useState<GeneratedReportRecord | null>(null);

  useEffect(() => {
    const nextResolved = resolveTheme(themePreference);
    setResolvedTheme(nextResolved);
    applyThemeToDocument(nextResolved);

    if (themePreference !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const updated = resolveTheme('system');
      setResolvedTheme(updated);
      applyThemeToDocument(updated);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themePreference]);

  const handleChangeTheme = useCallback((next: ThemePreference) => {
    saveThemePreference(next);
    setThemePreference(next);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setNotificationsOpen(false);
        setProfileMenuOpen(false);
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeSection]);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, detail?: string) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Complete any pending redirect/Median callback sign-in and sync Firebase Auth state
  useEffect(() => {
    let active = true;

    if (!redirectCheckedRef.current) {
      redirectCheckedRef.current = true;
      void ensureAuthPersistence()
        .then(() =>
          completePendingGoogleSignIn(
            {
              getRedirectResult: () => getRedirectResult(auth),
              createGoogleCredential: (idToken, accessToken) =>
                GoogleAuthProvider.credential(idToken, accessToken),
              signInWithCredential: (cred) => signInWithCredential(auth, cred),
              hasAuthenticatedUser: () => Boolean(auth.currentUser),
            },
            typeof window !== 'undefined' ? (window as unknown as AuthWindowLike) : undefined,
            typeof navigator !== 'undefined' ? navigator : undefined
          )
        )
        .then((outcome) => {
          if (active && outcome?.status === 'signed_in') {
            setAuthError('');
            notify('success', 'Signed In', 'Workspace synced with Google account.');
          }
        })
        .catch((err) => {
          if (!active || auth.currentUser) return;
          const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
          setAuthError(msg);
          notify('error', 'Google Sign-In Failed', msg);
        });
    }

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        return;
      }

      setAuthError('');

      try {
        await ensureUserProfile(
          nextUser.uid,
          nextUser.email || '',
          nextUser.displayName || 'Sharp Operator'
        );

        const [cloudCust, cloudTpl, cloudRep, cloudHist, cloudSettings] = await Promise.all([
          fetchUserCustomers(nextUser.uid),
          fetchUserTemplates(nextUser.uid),
          fetchUserReports(nextUser.uid),
          fetchUserHistory(nextUser.uid),
          fetchUserSettings(nextUser.uid),
        ]);

        if (cloudSettings) {
          setSettings((prev) => ({ ...prev, ...cloudSettings }));
        }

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
          saveTemplatesMeta(SEED_TEMPLATES);
        } else {
          if (cloudCust.length > 0) setCustomers(cloudCust);
          if (cloudTpl.length > 0) {
            const localMetaMap = new Map(
              loadTemplatesMeta([]).map((localTpl) => [localTpl.id, localTpl])
            );
            const merged = cloudTpl.map((t) => {
              const localMatch = localMetaMap.get(t.id);
              return {
                ...t,
                ...(localMatch?.savedLayout ? { savedLayout: localMatch.savedLayout } : {}),
                isDefault: t.id === settings.defaultTemplateId,
              };
            });
            setTemplates(merged);
            saveTemplatesMeta(merged);
          }
        }

        if (cloudRep.length > 0) setReports(cloudRep);
        if (cloudHist.length > 0) setHistory(cloudHist);
      } catch (err) {
        console.error('Failed to sync cloud workspace:', err);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const handleGoogleSignIn = async () => {
    if (authInFlightRef.current || authSigningIn) return;
    authInFlightRef.current = true;
    setAuthError('');
    setProfileMenuOpen(false);
    setAuthSigningIn(true);
    try {
      await ensureAuthPersistence();
      const outcome = await signInWithGoogleAdaptive(
        {
          signInWithPopup: () => signInWithPopup(auth, googleAuthProvider),
          signInWithRedirect: () => signInWithRedirect(auth, googleAuthProvider),
          createGoogleCredential: (idToken, accessToken) =>
            GoogleAuthProvider.credential(idToken, accessToken),
          signInWithCredential: (cred) => signInWithCredential(auth, cred),
          hasAuthenticatedUser: () => Boolean(auth.currentUser),
        },
        typeof window !== 'undefined' ? (window as unknown as AuthWindowLike) : undefined,
        typeof navigator !== 'undefined' ? navigator : undefined
      );
      if (outcome.status === 'signed_in') {
        setAuthError('');
        notify('success', 'Signed In', 'Workspace synced with Google account.');
      }
    } catch (err) {
      if (auth.currentUser) {
        setAuthError('');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      setAuthError(msg);
      notify('error', 'Google Sign-In Failed', msg);
    } finally {
      authInFlightRef.current = false;
      setAuthSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setProfileMenuOpen(false);
    await signOutGoogleAdaptive(
      () => signOut(auth),
      typeof window !== 'undefined' ? (window as unknown as AuthWindowLike) : undefined
    );
    notify('info', 'Signed Out', 'Switched to local workspace session.');
  };

  const runCloudSync = useCallback(
    async (operation: () => Promise<void>, label: string) => {
      try {
        await operation();
      } catch (err) {
        console.error(`Cloud sync error (${label}):`, err);
        notify(
          'warning',
          'Saved Locally (Cloud Sync Pending)',
          `Unable to sync ${label} to cloud right now.`
        );
      }
    },
    [notify]
  );

  const handleAddCustomer = async (customer: CustomerLocation) => {
    setCustomers((prev) => [...prev, customer]);
    if (authReady && user) {
      await runCloudSync(() => saveUserCustomer(user.uid, customer, true), 'customer record');
    }
  };

  const handleUpdateCustomer = async (customer: CustomerLocation) => {
    setCustomers((prev) => prev.map((c) => (c.id === customer.id ? customer : c)));
    if (authReady && user) {
      await runCloudSync(() => saveUserCustomer(user.uid, customer, false), 'customer update');
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    setCustomers((prev) => prev.filter((c) => c.id !== id));
    if (authReady && user) {
      await runCloudSync(() => deleteUserCustomer(user.uid, id), 'customer removal');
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
      await runCloudSync(async () => {
        for (const rec of newRecords) {
          await saveUserCustomer(user.uid, rec, true);
        }
      }, 'bulk customer import');
    }
  };

  const handleSaveTemplate = async (
    record: AttendanceTemplateRecord,
    rawPdfBytes?: Uint8Array
  ) => {
    if (rawPdfBytes) {
      const copy = new Uint8Array(rawPdfBytes);
      templateBytesRef.current.set(record.id, copy);
      await saveMasterTemplateBytes(record.id, copy);
    }
    setTemplates((prev) => {
      const filtered = prev.filter((t) => t.id !== record.id && t.fileName !== record.fileName);
      const next = [record, ...filtered].map((t) =>
        record.isDefault ? { ...t, isDefault: t.id === record.id } : t
      );
      saveTemplatesMeta(next);
      return next;
    });
    if (authReady && user) {
      await runCloudSync(() => saveUserTemplate(user.uid, record), 'template');
    }
  };

  const handleUpdateTemplateLayout = useCallback(
    async (templateId: string, layout: PdfTemplateLayout) => {
      const detectedMonthLabel = layout.monthField?.originalText || undefined;
      const detectedAddressSnippet = layout.addressField?.originalText || undefined;
      const detectedDayColumnsCount = layout.dayCells.length;

      setTemplates((prev) => {
        const next = prev.map((t) => {
          if (t.id !== templateId) return t;
          return {
            ...t,
            savedLayout: layout,
            detectedMonthLabel: detectedMonthLabel || t.detectedMonthLabel,
            detectedAddressSnippet: detectedAddressSnippet || t.detectedAddressSnippet,
            detectedDayColumnsCount: detectedDayColumnsCount || t.detectedDayColumnsCount,
            updatedAt: new Date().toISOString(),
          };
        });
        saveTemplatesMeta(next);
        return next;
      });
      if (authReady && user) {
        await runCloudSync(
          () =>
            updateUserTemplateLayout(user.uid, templateId, {
              detectedMonthLabel,
              detectedAddressSnippet,
              detectedDayColumnsCount,
            }),
          'template layout'
        );
      }
    },
    [authReady, user, runCloudSync]
  );

  const handleRenameTemplate = async (id: string, newName: string) => {
    setTemplates((prev) => {
      const next = prev.map((t) =>
        t.id === id ? { ...t, name: newName, updatedAt: new Date().toISOString() } : t
      );
      saveTemplatesMeta(next);
      return next;
    });
    if (authReady && user) {
      await runCloudSync(() => updateUserTemplateName(user.uid, id, newName), 'template rename');
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    templateBytesRef.current.delete(id);
    await deleteMasterTemplateBytes(id);
    setTemplates((prev) => {
      const next = prev.filter((t) => t.id !== id);
      saveTemplatesMeta(next);
      return next;
    });
    if (authReady && user) {
      await runCloudSync(() => deleteUserTemplate(user.uid, id), 'template deletion');
    }
  };

  const handleSetDefaultTemplate = async (id: string) => {
    setTemplates((prev) => {
      const next = prev.map((t) => ({ ...t, isDefault: t.id === id }));
      saveTemplatesMeta(next);
      return next;
    });
    const nextSettings = { ...settings, defaultTemplateId: id };
    setSettings(nextSettings);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
    } catch {
      // Ignore storage quota errors
    }
    if (authReady && user) {
      await runCloudSync(() => saveUserSettings(user.uid, nextSettings), 'default template');
    }
    notify('success', 'Primary Master Template Updated');
  };

  const getTemplateBytes = useCallback(async (tpl: AttendanceTemplateRecord) => {
    const cached = templateBytesRef.current.get(tpl.id);
    if (cached) return cached;
    const stored = await loadMasterTemplateBytes(tpl.id);
    if (stored) {
      templateBytesRef.current.set(tpl.id, stored);
      return stored;
    }
    const generated = await createSampleAttendancePdf();
    templateBytesRef.current.set(tpl.id, generated);
    return generated;
  }, []);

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
      await runCloudSync(() => saveUserReport(user.uid, cleanMeta), 'report');
    }
  };

  const handleAddHistory = async (item: ProcessingHistoryItem) => {
    setHistory((prev) => [item, ...prev]);
    if (authReady && user) {
      await runCloudSync(() => saveUserHistory(user.uid, item), 'processing log');
    }
  };

  const handleSaveSettings = async (next: AppSettings) => {
    setSettings(next);
    if (next.defaultTemplateId) {
      setTemplates((prev) =>
        prev.map((t) => ({ ...t, isDefault: t.id === next.defaultTemplateId }))
      );
    }
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    if (authReady && user) {
      await runCloudSync(() => saveUserSettings(user.uid, next), 'settings');
    }
  };

  const getReportPdfBytes = useCallback(
    async (report: GeneratedReportRecord): Promise<Uint8Array> => {
      const cached = pdfCacheRef.current.get(report.id);
      if (cached) return cached;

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
        {
          str: 'MONTHLY ATTENDANCE REPORT FOR THE MONTH OF NOVEMBER 2026',
          x: 96,
          y: 517,
          width: 407,
          height: 11.5,
          fontName: 'Helvetica-Bold',
        },
        { str: 'Location:', x: 54, y: 468, width: 43, height: 9.5, fontName: 'Helvetica-Bold' },
        { str: report.locationName || 'Madipakkam', x: 155, y: 468, width: 57, height: 9.5, fontName: 'Helvetica-Bold' },
        { str: 'Employee Name:', x: 460, y: 468, width: 76.5, height: 9.5, fontName: 'Helvetica-Bold' },
        { str: report.employeeName, x: 560, y: 468, width: 111, height: 9.5 },
        { str: 'Site Address:', x: 54, y: 443, width: 58, height: 9.5, fontName: 'Helvetica-Bold' },
        { str: 'Registered Customer Address', x: 155, y: 443, width: 170, height: 9.5 },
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
    notify('success', 'PDF Downloaded', report.filename);
  };

  const handleOpenDashboardPreview = (report: GeneratedReportRecord) => {
    setDashPreviewReport(report);
  };

  const handlePrepareForLocation = (locationId: string) => {
    setPreselectedLocationId(locationId);
    setPreselectedPeriod(null);
    setActiveSection('prepare');
  };

  const handleRegenerateReport = (report: GeneratedReportRecord) => {
    const matchedLoc = customers.find(
      (c) =>
        c.customerName.toLowerCase() === report.customerName.toLowerCase() &&
        c.locationName.toLowerCase() === report.locationName.toLowerCase()
    );
    const monthIndex = MONTHS.findIndex(
      (m) => m.toLowerCase() === report.month.toLowerCase()
    );
    if (matchedLoc) {
      setPreselectedLocationId(matchedLoc.id);
    }
    if (monthIndex !== -1) {
      setPreselectedPeriod({ month: monthIndex + 1, year: report.year });
    }
    setActiveSection('prepare');
    notify('info', 'Loaded Report Details', `${report.customerName} — ${report.locationName}`);
  };

  const handleViewReportHistory = (report: GeneratedReportRecord) => {
    setHistoryInitialSearch(report.locationName || report.customerName);
    setActiveSection('history');
  };

  const handleMarkNotificationsRead = () => {
    setReadNotifCount(history.length);
    try {
      localStorage.setItem(NOTIF_READ_COUNT_KEY, String(history.length));
    } catch {
      // Ignore storage errors
    }
  };

  const handleSelectSearchResult = (item: GlobalSearchItem) => {
    if (item.category === 'history' && item.searchHint) {
      setHistoryInitialSearch(item.searchHint);
    }
    if (item.category === 'report' && item.reportId) {
      const target = reports.find((r) => r.id === item.reportId);
      setActiveSection('reports');
      if (target) setDashPreviewReport(target);
      return;
    }
    setActiveSection(item.targetSection);
  };

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const unreadNotifCount = Math.max(0, history.length - readNotifCount);

  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-[#F5F7FC] dark:bg-[#071426] text-[#071426] dark:text-[#F1F5FB] flex transition-colors duration-200">
          <Sidebar
            activeSection={activeSection}
            onNavigate={setActiveSection}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            mobileOpen={mobileNavOpen}
            onCloseMobile={() => setMobileNavOpen(false)}
            companyLogoUrl={settings.companyLogoDataUrl}
          />

          <div className="flex-1 flex flex-col min-w-0">
            {/* Enterprise Header */}
            <header className="bg-white/95 dark:bg-[#0D1F38]/95 backdrop-blur-sm border-b border-[#DCE3EC] dark:border-[#1E3A63] px-3 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Open navigation menu"
                  className="lg:hidden p-2 rounded-lg text-[#071426] dark:text-[#DCE3EC] hover:bg-[#F5F7FC] dark:hover:bg-[#163159] shrink-0"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h1 className="text-[13px] sm:text-lg font-bold text-[#071426] dark:text-white tracking-tight truncate">
                    Welcome to SHARP.
                  </h1>
                  <p className="hidden md:block text-xs text-[#5A6B82] dark:text-[#94A7C2] truncate">
                    Your intelligent attendance operations command centre · {settings.companyName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                {/* Global Search Trigger */}
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    setProfileMenuOpen(false);
                    setSearchOpen(true);
                  }}
                  aria-label="Search workspace (Ctrl+K)"
                  title="Search workspace (Ctrl+K)"
                  className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] text-xs text-[#5A6B82] dark:text-[#94A7C2] hover:border-[#3478F6] hover:text-[#071426] dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5 text-[#164B91] dark:text-[#3478F6]" />
                  <span className="hidden md:inline">Search workspace...</span>
                  <kbd className="hidden lg:inline px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded">
                    ⌘K
                  </kbd>
                </button>

                {/* Date Stamp */}
                <span className="hidden xl:inline text-xs font-medium text-[#5A6B82] dark:text-[#94A7C2] font-mono tabular-nums whitespace-nowrap px-1.5">
                  {todayFormatted}
                </span>

                {/* Light/Dark Mode Switch */}
                <button
                  type="button"
                  onClick={() =>
                    handleChangeTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
                  }
                  aria-label={
                    resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'
                  }
                  title={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="p-1.5 sm:p-2 rounded-xl text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-white hover:bg-[#F5F7FC] dark:hover:bg-[#163159] transition-colors"
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun className="w-4 h-4 text-[#F59E0B]" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>

                {/* Help Guide Button */}
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    setProfileMenuOpen(false);
                    setHelpOpen(true);
                  }}
                  aria-label="Open operations help guide"
                  title="Operations Guide & Shortcuts"
                  className="p-1.5 sm:p-2 rounded-xl text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-white hover:bg-[#F5F7FC] dark:hover:bg-[#163159] transition-colors"
                >
                  <HelpCircle className="w-4 h-4" />
                </button>

                {/* Notifications Popover */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationsOpen((v) => !v);
                      setProfileMenuOpen(false);
                    }}
                    aria-label="Workspace notifications"
                    aria-expanded={notificationsOpen}
                    className="relative p-1.5 sm:p-2 rounded-xl text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-white hover:bg-[#F5F7FC] dark:hover:bg-[#163159] transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadNotifCount > 0 && (
                      <span
                        aria-label={`${unreadNotifCount} unread notifications`}
                        className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#00B887] ring-2 ring-white dark:ring-[#0D1F38]"
                      />
                    )}
                  </button>

                  {notificationsOpen && (
                    <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl shadow-2xl z-40 overflow-hidden">
                      <div className="px-4 py-3 border-b border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between gap-2 bg-[#F5F7FC] dark:bg-[#071426]">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#071426] dark:text-white">
                            Notification Centre
                          </span>
                          {unreadNotifCount > 0 && (
                            <span className="text-[11px] font-mono font-semibold text-[#00B887]">
                              · {unreadNotifCount} new
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          {unreadNotifCount > 0 && (
                            <button
                              type="button"
                              onClick={handleMarkNotificationsRead}
                              className="text-[11px] font-semibold text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white"
                            >
                              Mark all read
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              setActiveSection('history');
                            }}
                            className="text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] hover:underline"
                          >
                            View History
                          </button>
                        </div>
                      </div>
                      <div className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] max-h-72 overflow-y-auto">
                        {history.slice(0, 6).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              setHistoryInitialSearch(item.locationName || item.customerName);
                              setActiveSection('history');
                            }}
                            className="w-full text-left px-4 py-2.5 text-xs hover:bg-[#F5F7FC] dark:hover:bg-[#102644] transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#071426] dark:text-white truncate">
                                {item.action}
                              </span>
                              <span
                                className={`font-semibold shrink-0 ${
                                  item.status === 'Completed'
                                    ? 'text-[#00B887]'
                                    : item.status === 'Warning'
                                      ? 'text-[#F59E0B]'
                                      : 'text-[#EF4444]'
                                }`}
                              >
                                {item.status}
                              </span>
                            </div>
                            <p className="text-[#5A6B82] dark:text-[#94A7C2] truncate mt-0.5">
                              {item.customerName} · {item.locationName}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Settings Shortcut */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('settings');
                    setNotificationsOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  aria-label="Open software settings"
                  title="Settings"
                  className={`hidden sm:inline-flex p-2 rounded-xl transition-colors ${
                    activeSection === 'settings'
                      ? 'bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#60A5FA]'
                      : 'text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-white hover:bg-[#F5F7FC] dark:hover:bg-[#163159]'
                  }`}
                >
                  <SettingsIcon className="w-4 h-4" />
                </button>

                {/* Profile Menu / Google Sign-In */}
                <div className="relative">
                  {user ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen((v) => !v);
                          setNotificationsOpen(false);
                        }}
                        aria-expanded={profileMenuOpen}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#071426] dark:text-white border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
                      >
                        <UserCircle2 className="w-4 h-4 text-[#164B91] dark:text-[#3478F6]" />
                        <span className="hidden sm:inline max-w-32 truncate">{user.email}</span>
                        <ChevronDown className="w-3.5 h-3.5 text-[#5A6B82] dark:text-[#94A7C2]" />
                      </button>

                      {profileMenuOpen && (
                        <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl shadow-2xl z-40 py-1.5 text-xs">
                          <div className="px-3.5 py-2 border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                            <p className="font-bold text-[#071426] dark:text-white truncate">
                              {user.displayName || 'Sharp Operator'}
                            </p>
                            <p className="text-[#5A6B82] dark:text-[#94A7C2] truncate">{user.email}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              setActiveSection('settings');
                            }}
                            className="w-full text-left px-3.5 py-2 hover:bg-[#F5F7FC] dark:hover:bg-[#102644] text-[#071426] dark:text-[#DCE3EC] font-medium"
                          >
                            Workspace Settings
                          </button>
                          <button
                            type="button"
                            onClick={handleSignOut}
                            className="w-full text-left px-3.5 py-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-[#EF4444] font-semibold flex items-center gap-1.5"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={authSigningIn}
                      aria-busy={authSigningIn}
                      className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] border border-[#164B91]/30 dark:border-[#3478F6]/40 bg-[#EBF1FA] dark:bg-[#163159] rounded-xl hover:bg-[#dce7f7] dark:hover:bg-[#1b3c6e] whitespace-nowrap transition-colors disabled:opacity-70"
                    >
                      <LogIn className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">Sign in</span>
                      <span className="hidden sm:inline">Sign in with Google</span>
                    </button>
                  )}
                </div>
              </div>
            </header>

            {authError && (
              <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 px-4 py-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl text-xs text-red-700 dark:text-red-200">
                {authError}
              </div>
            )}

            {/* Main Workspace */}
            <main
              className={
                activeSection === 'site3d'
                  ? 'flex-1 w-full p-0'
                  : 'flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto'
              }
            >
              {activeSection === 'dashboard' && (
                <DashboardView
                  customers={customers}
                  reports={reports}
                  history={history}
                  templatesCount={templates.length}
                  selectedMonthName="December"
                  selectedYear={2026}
                  resolvedTheme={resolvedTheme}
                  onNavigate={setActiveSection}
                  onDownloadReport={handleDownloadArchivedReport}
                  onPreviewReport={handleOpenDashboardPreview}
                />
              )}

              {activeSection !== 'dashboard' && (
                <Suspense fallback={<WorkspaceSkeleton />}>
                  {activeSection === 'prepare' && (
                    <PrepareAttendanceView
                      customers={customers}
                      settings={settings}
                      templates={templates}
                      defaultTemplateId={settings.defaultTemplateId}
                      preloadedTemplate={preloadedTemplate}
                      preselectedLocationId={preselectedLocationId}
                      preselectedPeriod={preselectedPeriod}
                      onGetTemplateBytes={getTemplateBytes}
                      onUpdateTemplateLayout={handleUpdateTemplateLayout}
                      onNavigate={setActiveSection}
                      onClearPreloadedTemplate={() => setPreloadedTemplate(null)}
                      onClearPreselection={() => {
                        setPreselectedLocationId(null);
                        setPreselectedPeriod(null);
                      }}
                      onAddCustomer={handleAddCustomer}
                      onSaveTemplate={handleSaveTemplate}
                      onSaveReport={handleSaveReport}
                      onAddHistory={handleAddHistory}
                      onNotify={notify}
                    />
                  )}

                  {activeSection === 'analyzer' && (
                    <DocumentAnalyzerView
                      onImportExtractedLocations={handleBulkImportCustomers}
                      onNotify={notify}
                    />
                  )}

                  {(activeSection === 'directory' || activeSection === 'locations') && (
                    <DirectoryView
                      customers={customers}
                      mode={activeSection === 'locations' ? 'locations' : 'directory'}
                      onAddCustomer={handleAddCustomer}
                      onUpdateCustomer={handleUpdateCustomer}
                      onDeleteCustomer={handleDeleteCustomer}
                      onBulkImportCustomers={handleBulkImportCustomers}
                      onPrepareForLocation={handlePrepareForLocation}
                      onNotify={notify}
                    />
                  )}

                  {activeSection === 'site3d' && <Site3DSceneView customers={customers} />}

                  {activeSection === 'templates' && (
                    <TemplatesView
                      templates={templates}
                      defaultTemplateId={settings.defaultTemplateId}
                      onSaveTemplate={handleSaveTemplate}
                      onRenameTemplate={handleRenameTemplate}
                      onDeleteTemplate={handleDeleteTemplate}
                      onSetDefaultTemplate={handleSetDefaultTemplate}
                      onGetTemplateBytes={getTemplateBytes}
                      onUseInPrepare={async (bytes, fileName, templateId, savedLayout) => {
                        setPreloadedTemplate({ bytes, fileName, templateId, savedLayout });
                        setActiveSection('prepare');
                      }}
                      onNotify={notify}
                    />
                  )}

                  {activeSection === 'reports' && (
                    <ReportsView
                      reports={reports}
                      onGetPdfBytes={getReportPdfBytes}
                      onRegenerateReport={handleRegenerateReport}
                      onViewHistory={handleViewReportHistory}
                      onNotify={notify}
                    />
                  )}

                  {activeSection === 'history' && (
                    <HistoryView
                      history={history}
                      initialSearch={historyInitialSearch}
                      onClearInitialSearch={() => setHistoryInitialSearch('')}
                    />
                  )}

                  {activeSection === 'settings' && (
                    <SettingsView
                      settings={settings}
                      templates={templates}
                      customers={customers}
                      reports={reports}
                      history={history}
                      onSaveSettings={handleSaveSettings}
                      themePreference={themePreference}
                      onChangeTheme={handleChangeTheme}
                      userEmail={user?.email}
                      onSignIn={handleGoogleSignIn}
                      onSignOut={handleSignOut}
                      onNotify={notify}
                    />
                  )}
                </Suspense>
              )}
            </main>
          </div>

          <PdfPreviewModal
            open={Boolean(dashPreviewReport)}
            onClose={() => setDashPreviewReport(null)}
            title={dashPreviewReport?.filename || 'Attendance Report Preview'}
            subtitle={
              dashPreviewReport
                ? `${dashPreviewReport.customerName} · ${dashPreviewReport.locationName} · ${dashPreviewReport.presentDatesCount} present days`
                : undefined
            }
            fileName={dashPreviewReport?.filename || 'attendance-report.pdf'}
            loadPdfBytes={
              dashPreviewReport ? () => getReportPdfBytes(dashPreviewReport) : undefined
            }
            onDownload={
              dashPreviewReport
                ? () => void handleDownloadArchivedReport(dashPreviewReport)
                : undefined
            }
          />

          <GlobalSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            customers={customers}
            reports={reports}
            templates={templates}
            history={history}
            defaultTechnician={settings.defaultTechnician}
            onSelectResult={handleSelectSearchResult}
          />

          <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

          <ToastViewport toasts={toasts} onDismiss={dismissToast} />
        </div>
      </MotionConfig>
    </ErrorBoundary>
  );
}
