import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  FileText,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Search,
  Plus,
  Trash2,
  Eye,
  Download,
  RotateCcw,
  ArrowRight,
  Sparkles,
  FileCheck2,
  X,
  RefreshCw,
  Crosshair,
  Loader2,
  MapPin,
  Calendar,
  Building2,
  ShieldCheck,
  ExternalLink,
  Gauge,
} from 'lucide-react';
import {
  AppSettings,
  AttendanceTemplateRecord,
  CustomerLocation,
  ExtractedDateRecord,
  GeneratedReportRecord,
  JobCardDocumentInput,
  JobCardExtractionResponse,
  NavSection,
  PdfFieldBox,
  PdfQualityReport,
  PdfTemplateLayout,
  ProcessingHistoryItem,
} from '../types/attendance';
import { matchCustomerLocation, normalizeText } from '../utils/locationMatcher';
import {
  addressEndsWithLocation,
  buildValidatedAddressMapping,
  resolveCustomerByLocationId,
} from '../utils/addressMapper';
import {
  buildReportFilename,
  buildVerifiedDateRecords,
  formatDisplayDate,
  formatIsoDate,
  generateMonthlyCalendar,
  getUniqueConfirmedDays,
  getWeekdayName,
  isValidCalendarDate,
  MONTHS,
} from '../utils/dateVerifier';
import {
  createSampleAttendancePdf,
  modifyOriginalAttendancePdf,
} from '../utils/pdfTemplateEngine';
import {
  inspectPdfWithPdfJs,
  renderPdfFirstPagePreview,
  verifyModifiedPdfWithPdfJs,
} from '../utils/pdfInspector';
import { parseGeminiError } from '../utils/geminiErrors';
import { AttendanceDecisionReport, MapsGroundingPlace } from '../utils/decisionsAndMaps';
import { AddressFieldMapperModal, MappableFieldKey } from './AddressFieldMapperModal';
import { PdfPreviewModal } from './PdfPreviewModal';

interface PrepareAttendanceViewProps {
  customers: CustomerLocation[];
  settings: AppSettings;
  templates?: AttendanceTemplateRecord[];
  defaultTemplateId?: string;
  preloadedTemplate: {
    bytes: Uint8Array;
    fileName: string;
    templateId?: string;
    savedLayout?: PdfTemplateLayout;
  } | null;
  preselectedLocationId?: string | null;
  preselectedPeriod?: { month: number; year: number } | null;
  onGetTemplateBytes?: (tpl: AttendanceTemplateRecord) => Promise<Uint8Array>;
  onUpdateTemplateLayout?: (templateId: string, layout: PdfTemplateLayout) => Promise<void> | void;
  onNavigate?: (section: NavSection) => void;
  onClearPreloadedTemplate: () => void;
  onClearPreselection?: () => void;
  onAddCustomer: (customer: CustomerLocation) => Promise<void> | void;
  onSaveTemplate: (record: AttendanceTemplateRecord, rawPdfBytes?: Uint8Array) => Promise<void> | void;
  onSaveReport: (report: GeneratedReportRecord) => Promise<void> | void;
  onAddHistory: (item: ProcessingHistoryItem) => Promise<void> | void;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', title: string, detail?: string) => void;
}

type WorkflowStage = 'input' | 'verify' | 'complete';

type PipelineStepStatus = 'pending' | 'processing' | 'completed' | 'error';

interface PipelineStageItem {
  id: string;
  label: string;
  status: PipelineStepStatus;
  detail?: string;
}

const INITIAL_PIPELINE_STAGES: PipelineStageItem[] = [
  { id: 'reading', label: '1. Reading Job Cards', status: 'pending' },
  { id: 'extracting', label: '2. Extracting Present Dates', status: 'pending' },
  { id: 'matching', label: '3. Matching Customer Location', status: 'pending' },
  { id: 'address', label: '4. Retrieving Registered Address', status: 'pending' },
  { id: 'calendar', label: '5. Updating Attendance Calendar', status: 'pending' },
  { id: 'month_year', label: '6. Updating Month and Year', status: 'pending' },
  { id: 'validating', label: '7. Validating Original PDF', status: 'pending' },
];

async function computeQuickHash(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `${bytes.length}_${bytes[0] ?? 0}_${bytes[bytes.length - 1] ?? 0}`;
}

async function compressImageForExtraction(
  file: File
): Promise<{ base64Data: string; dataUrl: string; mimeType: string }> {
  if (!file.type.startsWith('image/')) {
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    const b64 = btoa(bin);
    const mime = file.type || 'application/pdf';
    return { base64Data: b64, dataUrl: `data:${mime};base64,${b64}`, mimeType: mime };
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        const base64Data = dataUrl.split(',')[1] ?? '';
        resolve({ base64Data, dataUrl, mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error(`Unable to read image ${file.name}`));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error(`Failed to load ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const PrepareAttendanceView: React.FC<PrepareAttendanceViewProps> = ({
  customers,
  settings,
  templates = [],
  defaultTemplateId,
  preloadedTemplate,
  preselectedLocationId,
  preselectedPeriod,
  onGetTemplateBytes,
  onUpdateTemplateLayout,
  onNavigate,
  onClearPreloadedTemplate,
  onClearPreselection,
  onAddCustomer,
  onSaveTemplate,
  onSaveReport,
  onAddHistory,
  onNotify,
}) => {
  const [stage, setStage] = useState<WorkflowStage>('input');

  // Section A: Reporting Period & Dynamic Calendar Calculation
  const [selectedMonth, setSelectedMonth] = useState<number>(12);
  const [selectedYear, setSelectedYear] = useState<number>(2026);

  const monthlyCalendar = useMemo(
    () => generateMonthlyCalendar(selectedMonth, selectedYear),
    [selectedMonth, selectedYear]
  );

  // Section B: Primary Original Attendance Template (auto-loaded from Template Management)
  const activePrimaryTemplate = useMemo(
    () =>
      templates.find((t) => t.id === defaultTemplateId || t.isDefault) ??
      templates[0] ??
      null,
    [templates, defaultTemplateId]
  );

  const [templateBytes, setTemplateBytes] = useState<Uint8Array | null>(null);
  const [templateFileName, setTemplateFileName] = useState<string>('');
  const [templateLayout, setTemplateLayout] = useState<PdfTemplateLayout | null>(null);
  const [templatePreviews, setTemplatePreviews] = useState<string[]>([]);
  const [templatePageTexts, setTemplatePageTexts] = useState<string[]>([]);
  const [manualPageSelected, setManualPageSelected] = useState(false);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const [templatePreviewModalOpen, setTemplatePreviewModalOpen] = useState(false);
  const [mapperModalOpen, setMapperModalOpen] = useState(false);
  const [mapperInitialTab, setMapperInitialTab] = useState<MappableFieldKey>('address');
  const loadedTemplateKeyRef = useRef<string>('');

  // Section C: Customer / Location Matching (Primary ID: selectedLocationId)
  const [locationQuery, setLocationQuery] = useState('');
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newLocName, setNewLocName] = useState('');
  const [newFullAddr, setNewFullAddr] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newPin, setNewPin] = useState('');

  // Section D: Handwritten Job Cards
  const [jobCards, setJobCards] = useState<JobCardDocumentInput[]>([]);
  const [jobCardDragOver, setJobCardDragOver] = useState(false);
  const [jobCardNotice, setJobCardNotice] = useState('');
  const jobCardInputRef = useRef<HTMLInputElement | null>(null);

  // Processing & Real-time Pipeline state
  const [processing, setProcessing] = useState(false);
  const [pipelineStages, setPipelineStages] = useState<PipelineStageItem[]>(INITIAL_PIPELINE_STAGES);
  const [completedDocNames, setCompletedDocNames] = useState<string[]>([]);
  const [totalDocsInRun, setTotalDocsInRun] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [extractionError, setExtractionError] = useState('');
  const [extractionIsQuota, setExtractionIsQuota] = useState(false);
  const [extractionIsDailyQuota, setExtractionIsDailyQuota] = useState(false);
  const [failedDocIds, setFailedDocIds] = useState<string[]>([]);

  // Stage 2: Verification state
  const [employeeName, setEmployeeName] = useState(settings.defaultTechnician);
  const [dateRecords, setDateRecords] = useState<ExtractedDateRecord[]>([]);
  const [newManualDate, setNewManualDate] = useState('');
  const [evidenceDoc, setEvidenceDoc] = useState<JobCardDocumentInput | null>(null);
  const [reconcileLoading, setReconcileLoading] = useState(false);
  const [reconcileNote, setReconcileNote] = useState('');
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [decisionReport, setDecisionReport] = useState<AttendanceDecisionReport | null>(null);
  const [decisionError, setDecisionError] = useState('');
  const [mapsVerifyLoading, setMapsVerifyLoading] = useState(false);
  const [mapsVerifyResult, setMapsVerifyResult] = useState<{
    summaryText: string;
    places: MapsGroundingPlace[];
  } | null>(null);
  const [mapsVerifyError, setMapsVerifyError] = useState('');
  const [addressConfirmed, setAddressConfirmed] = useState(false);
  const [pdfGenError, setPdfGenError] = useState('');

  // Stage 3: Final PDF & Quality Control state
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<GeneratedReportRecord | null>(null);
  const [generatedPdfBytes, setGeneratedPdfBytes] = useState<Uint8Array | null>(null);
  const [generatedPreviewImg, setGeneratedPreviewImg] = useState<string | null>(null);
  const [qualityReport, setQualityReport] = useState<PdfQualityReport | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [compareTab, setCompareTab] = useState<'generated' | 'original'>('generated');

  const updateStageStatus = (
    id: string,
    status: PipelineStepStatus,
    detail?: string
  ) => {
    setPipelineStages((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status, ...(detail !== undefined ? { detail } : {}) } : s))
    );
  };

  // Always resolve directly from the Customer & Location Directory by Location ID
  const selectedDirectoryCustomer = useMemo(
    () => resolveCustomerByLocationId(selectedLocationId, customers),
    [selectedLocationId, customers]
  );

  const locationMatch = useMemo(() => {
    if (selectedDirectoryCustomer && selectedDirectoryCustomer.locationName === locationQuery) {
      return {
        status: 'exact' as const,
        bestMatch: selectedDirectoryCustomer,
        candidates: [],
        message: `Matched exact location: ${selectedDirectoryCustomer.customerName} — ${selectedDirectoryCustomer.locationName}`,
      };
    }
    return matchCustomerLocation(locationQuery, customers, {
      threshold: settings.fuzzyMatchThreshold,
    });
  }, [locationQuery, customers, selectedDirectoryCustomer, settings.fuzzyMatchThreshold]);

  const effectiveCustomer: CustomerLocation | null =
    selectedDirectoryCustomer ?? locationMatch.bestMatch;

  const validatedMapping = useMemo(() => {
    if (!effectiveCustomer) return null;
    const res = buildValidatedAddressMapping(effectiveCustomer.id, customers);
    return res.valid ? res.mapping : null;
  }, [effectiveCustomer, customers]);

  const resetCalendarOnPeriodChange = (nextMonth: number, nextYear: number) => {
    setSelectedMonth(nextMonth);
    setSelectedYear(nextYear);
    setDateRecords([]);
    setNewManualDate('');
    setGeneratedReport(null);
    setGeneratedPdfBytes(null);
    setGeneratedPreviewImg(null);
    setQualityReport(null);
    setPdfGenError('');
    setDecisionReport(null);
    setDecisionError('');
    setReconcileNote('');
    setAddressConfirmed(false);
    setPipelineStages(INITIAL_PIPELINE_STAGES);
  };

  const inspectAndLoadTemplateBytes = async (
    pdfBytes: Uint8Array,
    fileName: string,
    forcedPageIndex?: number,
    options?: {
      skipSave?: boolean;
      existingTemplateId?: string;
      savedLayout?: PdfTemplateLayout;
      silent?: boolean;
    }
  ) => {
    setTemplateLoading(true);
    setTemplateError('');
    try {
      const inspected = await inspectPdfWithPdfJs(pdfBytes, {
        preferredCustomerName: effectiveCustomer?.customerName,
        preferredLocationName: effectiveCustomer?.locationName,
        forcedPageIndex,
      });

      let finalLayout = inspected.layout;

      // Preserve user-saved manual coordinates when reloading an existing primary template
      if (options?.savedLayout && typeof forcedPageIndex !== 'number') {
        finalLayout = {
          ...finalLayout,
          monthField: options.savedLayout.monthField ?? finalLayout.monthField,
          addressField: options.savedLayout.addressField ?? finalLayout.addressField,
          locationField: options.savedLayout.locationField ?? finalLayout.locationField,
          employeeField: options.savedLayout.employeeField ?? finalLayout.employeeField,
          customerNameField: options.savedLayout.customerNameField ?? finalLayout.customerNameField,
          dayCells:
            options.savedLayout.dayCells.length >= finalLayout.dayCells.length
              ? options.savedLayout.dayCells
              : finalLayout.dayCells,
          calendarTable: options.savedLayout.calendarTable ?? finalLayout.calendarTable,
        };
      }

      // If scanned image-only PDF or image upload, call Gemini multimodal coordinate detector
      if (finalLayout.isScannedOrImage && inspected.pagePreviews[finalLayout.targetPageIndex]) {
        try {
          const previewUrl = inspected.pagePreviews[finalLayout.targetPageIndex];
          const b64 = previewUrl.split(',')[1] ?? '';
          const resp = await fetch('/api/inspect-scanned-template', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: b64,
              mimeType: 'image/png',
              pageWidth: finalLayout.pageWidth,
              pageHeight: finalLayout.pageHeight,
            }),
          });
          if (resp.ok) {
            const { detected } = await resp.json();
            const pw = finalLayout.pageWidth;
            const ph = finalLayout.pageHeight;
            const toBox = (
              norm: { xNorm: number; yNorm: number; wNorm: number; hNorm: number; originalText?: string } | null
            ): PdfFieldBox | null => {
              if (!norm) return null;
              const x = (norm.xNorm / 1000) * pw;
              const w = Math.max(100, (norm.wNorm / 1000) * pw);
              const h = Math.max(14, (norm.hNorm / 1000) * ph);
              const boxBottomY = ph - ((norm.yNorm + norm.hNorm) / 1000) * ph;
              const boxTopY = boxBottomY + h;
              const fontSize = Math.max(8, Math.min(12, Math.round(h > 22 ? 10 : h * 0.72)));
              const baselineY = boxTopY - fontSize - 1;
              const maxLines = Math.max(1, Math.min(4, Math.floor((h + 2) / (fontSize + 2))));
              return {
                pageIndex: finalLayout.targetPageIndex,
                x,
                y: baselineY,
                width: w,
                height: fontSize + 2,
                fontSize,
                originalText: norm.originalText ?? '',
                maxWidth: w,
                maxLines,
                textAlign: 'left',
                maskBox: {
                  x: Math.max(0, x - 2),
                  y: Math.max(0, boxBottomY - 2),
                  width: w + 4,
                  height: h + 4,
                },
              };
            };
            finalLayout = {
              ...finalLayout,
              monthField: toBox(detected.monthField) ?? finalLayout.monthField,
              addressField: toBox(detected.addressField) ?? finalLayout.addressField,
              employeeField: toBox(detected.employeeField) ?? finalLayout.employeeField,
              dayCells: Array.isArray(detected.dayCells)
                ? detected.dayCells.map((dc: { day: number; xCenterNorm: number; yBottomNorm: number }) => ({
                    day: dc.day,
                    pageIndex: finalLayout.targetPageIndex,
                    x: (dc.xCenterNorm / 1000) * pw,
                    y: ph - (dc.yBottomNorm / 1000) * ph,
                    cellWidth: 18,
                    cellHeight: 18,
                    fontSize: 10,
                  }))
                : finalLayout.dayCells,
            };
          }
        } catch {
          // Non-fatal: manual mapper remains available
        }
      }

      setTemplateBytes(pdfBytes);
      setTemplateFileName(fileName);
      setTemplateLayout(finalLayout);
      setTemplatePreviews(inspected.pagePreviews);
      setTemplatePageTexts(inspected.pageTexts);
      if (typeof forcedPageIndex !== 'number') {
        setManualPageSelected(false);
      }
      setAddressConfirmed(false);
      setPdfGenError('');

      if (options?.skipSave) {
        if (options.existingTemplateId && !options.savedLayout) {
          await onUpdateTemplateLayout?.(options.existingTemplateId, finalLayout);
        }
      } else {
        await onSaveTemplate(
          {
            id: `tpl_${Date.now()}`,
            name: fileName.replace(/\.[^.]+$/, ''),
            fileName,
            fileType: 'application/pdf',
            pageWidth: Math.round(finalLayout.pageWidth),
            pageHeight: Math.round(finalLayout.pageHeight),
            pageCount: finalLayout.pageCount,
            orientation: finalLayout.orientation,
            detectedMonthLabel: finalLayout.monthField?.originalText,
            detectedAddressSnippet: finalLayout.addressField?.originalText,
            detectedDayColumnsCount: finalLayout.dayCells.length,
            savedLayout: finalLayout,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          pdfBytes
        );
      }
      if (!options?.silent) {
        onNotify?.('success', 'Attendance Template Loaded', `${fileName} inspected cleanly.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to inspect uploaded template.';
      setTemplateError(msg);
      onNotify?.('error', 'Template Inspection Error', msg);
    } finally {
      setTemplateLoading(false);
    }
  };

  useEffect(() => {
    if (preloadedTemplate) {
      loadedTemplateKeyRef.current = `preloaded:${preloadedTemplate.templateId ?? preloadedTemplate.fileName}`;
      void inspectAndLoadTemplateBytes(preloadedTemplate.bytes, preloadedTemplate.fileName, undefined, {
        skipSave: true,
        existingTemplateId: preloadedTemplate.templateId ?? activePrimaryTemplate?.id,
        savedLayout: preloadedTemplate.savedLayout,
      });
      onClearPreloadedTemplate();
    }
  }, [preloadedTemplate]);

  // Automatically load the saved Primary Master Template on first mount and whenever changed in Template Management
  useEffect(() => {
    if (preloadedTemplate) return;
    const key = activePrimaryTemplate
      ? `${activePrimaryTemplate.id}:${activePrimaryTemplate.fileName}`
      : 'default_sample';
    if (loadedTemplateKeyRef.current === key && templateBytes && templateLayout) {
      return;
    }
    loadedTemplateKeyRef.current = key;

    let cancelled = false;
    (async () => {
      try {
        const bytes =
          activePrimaryTemplate && onGetTemplateBytes
            ? await onGetTemplateBytes(activePrimaryTemplate)
            : await createSampleAttendancePdf();
        if (cancelled) return;
        await inspectAndLoadTemplateBytes(
          bytes,
          activePrimaryTemplate?.fileName ?? 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf',
          undefined,
          {
            skipSave: Boolean(activePrimaryTemplate),
            existingTemplateId: activePrimaryTemplate?.id,
            savedLayout: activePrimaryTemplate?.savedLayout,
            silent: true,
          }
        );
      } catch {
        // Error surfaced cleanly via templateError
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activePrimaryTemplate?.id, activePrimaryTemplate?.fileName]);

  useEffect(() => {
    if (preselectedLocationId) {
      const found = customers.find((c) => c.id === preselectedLocationId);
      if (found) {
        setSelectedLocationId(found.id);
        setLocationQuery(found.locationName);
        setShowDropdown(false);
      }
      if (preselectedPeriod) {
        resetCalendarOnPeriodChange(preselectedPeriod.month, preselectedPeriod.year);
      }
      setStage('input');
      onClearPreselection?.();
    }
  }, [preselectedLocationId, preselectedPeriod]);

  // Re-target multi-page PDF page index when customer/location selection changes
  useEffect(() => {
    if (
      !templateBytes ||
      !templateLayout ||
      templateLayout.pageCount <= 1 ||
      manualPageSelected ||
      !effectiveCustomer ||
      templatePageTexts.length <= 1
    ) {
      return;
    }
    const custNorm = normalizeText(effectiveCustomer.customerName);
    const locNorm = normalizeText(effectiveCustomer.locationName);
    let bestIdx = -1;
    let bestScore = 0;
    templatePageTexts.forEach((txt, idx) => {
      const norm = normalizeText(txt);
      let s = 0;
      if (locNorm && norm.includes(locNorm)) s += 2;
      if (custNorm && norm.includes(custNorm)) s += 1;
      if (s > bestScore) {
        bestScore = s;
        bestIdx = idx;
      }
    });
    if (bestIdx !== -1 && bestIdx !== templateLayout.targetPageIndex) {
      void inspectAndLoadTemplateBytes(templateBytes, templateFileName, bestIdx);
    }
  }, [effectiveCustomer?.id]);

  const handleLoadSampleTemplate = async () => {
    const bytes = await createSampleAttendancePdf();
    await inspectAndLoadTemplateBytes(bytes, 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf');
  };

  const processJobCardFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setJobCardNotice('');

    const added: JobCardDocumentInput[] = [];
    const skippedDuplicates: string[] = [];
    const failedFiles: string[] = [];

    for (const file of files) {
      try {
        const rawBuf = new Uint8Array(await file.arrayBuffer());
        const hash = await computeQuickHash(rawBuf);
        const isDuplicateFile =
          jobCards.some((j) => j.hash === hash) || added.some((j) => j.hash === hash);
        if (isDuplicateFile) {
          skippedDuplicates.push(file.name);
          continue;
        }

        const compressed = await compressImageForExtraction(file);
        added.push({
          id: `jc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          fileName: file.name,
          mimeType: compressed.mimeType,
          sizeBytes: file.size,
          hash,
          dataUrl: compressed.dataUrl,
          base64Data: compressed.base64Data,
        });
      } catch {
        failedFiles.push(file.name);
      }
    }

    if (added.length > 0) {
      setJobCards((prev) => [...prev, ...added]);
      onNotify?.('info', `${added.length} Job Card(s) Added`, added.map((a) => a.fileName).join(', '));
    }
    const notices: string[] = [];
    if (skippedDuplicates.length > 0) {
      notices.push(`Skipped duplicate file(s): ${skippedDuplicates.join(', ')}`);
    }
    if (failedFiles.length > 0) {
      notices.push(`Could not read file(s): ${failedFiles.join(', ')}`);
    }
    if (notices.length > 0) {
      setJobCardNotice(notices.join(' · '));
    }
  };

  const handleJobCardsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    await processJobCardFiles(files);
    if (jobCardInputRef.current) jobCardInputRef.current.value = '';
  };

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim() || !newLocName.trim() || !newFullAddr.trim()) return;
    const item: CustomerLocation = {
      id: `cust_${Date.now()}`,
      customerName: newCustName.trim(),
      locationName: newLocName.trim(),
      fullAddress: newFullAddr.trim(),
      city: newCity.trim(),
      state: newState.trim(),
      pinCode: newPin.trim(),
      status: 'Active',
    };
    await onAddCustomer(item);
    setSelectedLocationId(item.id);
    setLocationQuery(item.locationName);
    setAddressConfirmed(false);
    setPdfGenError('');
    setQuickAddOpen(false);
    setNewCustName('');
    setNewLocName('');
    setNewFullAddr('');
    setNewCity('');
    setNewState('');
    setNewPin('');
    onNotify?.('success', 'Customer Location Added', `${item.customerName} — ${item.locationName}`);
  };

  const handlePrepareAttendanceReport = async (retryOnlyFailed = false) => {
    setExtractionError('');
    setExtractionIsQuota(false);
    setExtractionIsDailyQuota(false);

    if (!templateBytes || !templateLayout) {
      setExtractionError('Please upload the Original Attendance Format PDF (or load the sample format).');
      return;
    }
    if (!effectiveCustomer) {
      setExtractionError('Please select or confirm a customer location from the Customer Directory.');
      return;
    }
    if (jobCards.length === 0) {
      setExtractionError(
        'Please upload at least one handwritten job card, or click "Proceed with manual date entry" above.'
      );
      return;
    }

    const docsToProcess =
      retryOnlyFailed && failedDocIds.length > 0
        ? jobCards.filter((j) => failedDocIds.includes(j.id))
        : jobCards;

    setProcessing(true);
    setTotalDocsInRun(docsToProcess.length);
    setCompletedDocNames([]);
    setPipelineStages([
      { id: 'reading', label: '1. Reading Job Cards', status: 'processing', detail: `0 of ${docsToProcess.length} document(s) read` },
      { id: 'extracting', label: '2. Extracting Present Dates', status: 'pending' },
      { id: 'matching', label: '3. Matching Customer Location', status: 'completed', detail: `${effectiveCustomer.customerName} — ${effectiveCustomer.locationName}` },
      { id: 'address', label: '4. Retrieving Registered Address', status: validatedMapping ? 'completed' : 'processing', detail: validatedMapping?.pdfAddress },
      { id: 'calendar', label: '5. Updating Attendance Calendar', status: 'pending', detail: 'Ready after date review' },
      { id: 'month_year', label: '6. Updating Month and Year', status: 'pending', detail: `${MONTHS[selectedMonth - 1].toUpperCase()} ${selectedYear}` },
      { id: 'validating', label: '7. Validating Original PDF', status: 'pending' },
    ]);
    setProgressText(`Reading ${docsToProcess.length} handwritten job card(s) with Gemini AI...`);

    const extractionItems: Array<{ sourceDocument: string; result: JobCardExtractionResponse }> = [];
    const failedIds: string[] = [];

    try {
      const configuredConcurrency = Math.max(1, Math.min(4, settings.processingConcurrency ?? 2));
      const chunkSize = docsToProcess.length <= configuredConcurrency ? docsToProcess.length : configuredConcurrency;
      let processedCount = 0;
      for (let i = 0; i < docsToProcess.length; i += chunkSize) {
        const chunk = docsToProcess.slice(i, i + chunkSize);
        updateStageStatus('reading', 'processing', `${processedCount} of ${docsToProcess.length} processed`);
        updateStageStatus('extracting', 'processing', `Analyzing ${chunk.map((c) => c.fileName).join(', ')}`);

        const resp = await fetch('/api/extract-job-cards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documents: chunk.map((d) => ({
              id: d.id,
              fileName: d.fileName,
              mimeType: d.mimeType,
              base64Data: d.base64Data,
              hash: d.hash,
            })),
            selectedMonth,
            selectedYear,
          }),
        });

        const data = await resp.json();
        if (!resp.ok) {
          failedIds.push(...docsToProcess.slice(i).map((d) => d.id));
          setFailedDocIds(failedIds);
          const parsed = parseGeminiError(new Error(data.error || 'Job card extraction failed.'));
          const isQuota = resp.status === 429 || data.code === 'QUOTA_EXHAUSTED' || parsed.isQuotaError;
          setExtractionIsQuota(isQuota);
          setExtractionIsDailyQuota(Boolean(data.isDailyQuota) || parsed.isDailyQuota);
          updateStageStatus('reading', 'error', parsed.userMessage);
          updateStageStatus('extracting', 'error');
          throw new Error(parsed.userMessage);
        }

        const chunkResults: Array<{ fileName: string; result: JobCardExtractionResponse }> =
          data.results || [];
        chunkResults.forEach((r) => {
          extractionItems.push({ sourceDocument: r.fileName, result: r.result });
        });
        processedCount += chunk.length;
        setCompletedDocNames((prev) => [...prev, ...chunk.map((c) => c.fileName)]);
        updateStageStatus('reading', 'processing', `${processedCount} of ${docsToProcess.length} processed`);
      }

      updateStageStatus('reading', 'completed', `${docsToProcess.length} of ${docsToProcess.length} job card(s) read`);
      updateStageStatus('extracting', 'completed', `Present dates parsed for ${MONTHS[selectedMonth - 1]} ${selectedYear}`);

      const detectedTech =
        extractionItems.find((i) => i.result.technicianNameDetected?.trim())?.result
          .technicianNameDetected || settings.defaultTechnician;

      const verified = buildVerifiedDateRecords(extractionItems, selectedMonth, selectedYear);

      setEmployeeName(detectedTech);
      setDateRecords(verified);
      setFailedDocIds([]);
      setReconcileNote('');
      setAddressConfirmed(false);
      setPdfGenError('');
      setStage('verify');

      await onAddHistory({
        id: `hist_${Date.now()}`,
        action: 'Job Cards Extracted',
        customerName: effectiveCustomer.customerName,
        locationName: effectiveCustomer.locationName,
        monthLabel: `${MONTHS[selectedMonth - 1]} ${selectedYear}`,
        documentsProcessed: docsToProcess.length,
        datesExtracted: verified.length,
        status: verified.some((v) => v.status === 'Requires Verification') ? 'Warning' : 'Completed',
        notes: `Extracted ${verified.length} date(s) from ${docsToProcess.length} uploaded job card(s).`,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      if (parsed.isQuotaError) {
        setExtractionIsQuota(true);
        setExtractionIsDailyQuota(parsed.isDailyQuota);
      }
      setExtractionError(parsed.userMessage);
      if (extractionItems.length > 0) {
        const partialVerified = buildVerifiedDateRecords(extractionItems, selectedMonth, selectedYear);
        setDateRecords(partialVerified);
      }
    } finally {
      setProcessing(false);
      setProgressText('');
    }
  };

  const handleProceedManualEntry = () => {
    setExtractionError('');
    setExtractionIsQuota(false);
    setExtractionIsDailyQuota(false);
    if (!templateBytes || !templateLayout) {
      setExtractionError('Please upload the Original Attendance Format PDF (or load the sample format).');
      return;
    }
    if (!effectiveCustomer) {
      setExtractionError('Please select or confirm a customer location from the Customer Directory.');
      return;
    }
    setEmployeeName(settings.defaultTechnician);
    if (dateRecords.length === 0) {
      setDateRecords([]);
    }
    setAddressConfirmed(false);
    setPdfGenError('');
    setStage('verify');
  };

  const handleAddManualDate = () => {
    if (!newManualDate) return;
    const [yStr, mStr, dStr] = newManualDate.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const day = Number(dStr);
    if (!isValidCalendarDate(day, month, year)) return;

    const isoDate = formatIsoDate(day, month, year);
    const inSelectedMonth = month === selectedMonth && year === selectedYear;
    const isDuplicate = dateRecords.some((r) => r.isoDate === isoDate);

    const record: ExtractedDateRecord = {
      id: `manual_${Date.now()}`,
      rawText: isoDate,
      isoDate,
      day,
      month,
      year,
      displayDate: formatDisplayDate(day, month, year),
      weekday: getWeekdayName(day, month, year),
      sourceDocument: 'Manual Entry',
      pageNumber: 1,
      confidence: 1,
      status: inSelectedMonth && !isDuplicate ? 'Confirmed' : 'Requires Verification',
      inSelectedMonth,
      isDuplicate,
      notes: isDuplicate
        ? 'Duplicate date'
        : !inSelectedMonth
          ? `Outside ${MONTHS[selectedMonth - 1]} ${selectedYear}`
          : 'Added manually by operator',
    };

    setDateRecords((prev) =>
      [...prev, record].sort((a, b) => a.isoDate.localeCompare(b.isoDate))
    );
    setNewManualDate('');
  };

  const handleUpdateRecordDate = (id: string, newIso: string) => {
    const [yStr, mStr, dStr] = newIso.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const day = Number(dStr);
    if (!day || !month || !year) return;

    const inSelectedMonth = month === selectedMonth && year === selectedYear;
    setDateRecords((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              isoDate: newIso,
              day,
              month,
              year,
              displayDate: formatDisplayDate(day, month, year),
              weekday: getWeekdayName(day, month, year),
              inSelectedMonth,
              isDuplicate: prev.some((other) => other.id !== id && other.isoDate === newIso),
              status: inSelectedMonth ? 'Confirmed' : 'Requires Verification',
            }
          : r
      )
    );
  };

  const handleToggleRecordStatus = (id: string) => {
    setDateRecords((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              status: r.status === 'Confirmed' ? 'Requires Verification' : 'Confirmed',
            }
          : r
      )
    );
  };

  const handleRemoveRecord = (id: string) => {
    setDateRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handleRunDeepReconciliation = async () => {
    if (!effectiveCustomer) return;
    setReconcileLoading(true);
    setReconcileNote('');
    try {
      const resp = await fetch('/api/reconcile-attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: effectiveCustomer.customerName,
          locationName: effectiveCustomer.locationName,
          monthLabel: `${MONTHS[selectedMonth - 1]} ${selectedYear}`,
          extractedDates: dateRecords,
          warnings: templateLayout?.detectionWarnings ?? [],
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Audit failed.');
      setReconcileNote(data.auditSummary);
    } catch (err) {
      setReconcileNote(parseGeminiError(err).userMessage);
    } finally {
      setReconcileLoading(false);
    }
  };

  const handleScoreAttendanceReadiness = async () => {
    if (!effectiveCustomer) return;
    setDecisionLoading(true);
    setDecisionError('');
    try {
      const resp = await fetch('/api/score-attendance-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: effectiveCustomer.customerName,
          locationName: effectiveCustomer.locationName,
          fullAddress: effectiveCustomer.fullAddress,
          monthLabel: `${MONTHS[selectedMonth - 1]} ${selectedYear}`,
          employeeName,
          extractedDates: dateRecords,
          warnings: templateLayout?.detectionWarnings ?? [],
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Decision scoring failed.');
      setDecisionReport(data.report);
    } catch (err) {
      setDecisionError(parseGeminiError(err).userMessage);
    } finally {
      setDecisionLoading(false);
    }
  };

  const handleVerifySelectedSiteOnMaps = async () => {
    if (!effectiveCustomer) return;
    setMapsVerifyLoading(true);
    setMapsVerifyError('');
    try {
      const resp = await fetch('/api/maps-verify-location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: effectiveCustomer.customerName,
          locationName: effectiveCustomer.locationName,
          fullAddress: effectiveCustomer.fullAddress,
          city: effectiveCustomer.city,
          state: effectiveCustomer.state,
          pinCode: effectiveCustomer.pinCode,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Google Maps verification failed.');
      setMapsVerifyResult({
        summaryText: data.summaryText || '',
        places: Array.isArray(data.places) ? data.places : [],
      });
    } catch (err) {
      setMapsVerifyError(parseGeminiError(err).userMessage);
    } finally {
      setMapsVerifyLoading(false);
    }
  };

  const openFieldMapper = (tab: MappableFieldKey) => {
    setMapperInitialTab(tab);
    setMapperModalOpen(true);
  };

  const handleApproveAndGeneratePdf = async () => {
    setPdfGenError('');
    if (!templateBytes || !templateLayout || !effectiveCustomer) return;

    const mappingResult = buildValidatedAddressMapping(effectiveCustomer.id, customers);
    if (!mappingResult.valid) {
      setPdfGenError(mappingResult.error);
      return;
    }

    const { mapping } = mappingResult;
    const monthName = MONTHS[selectedMonth - 1];
    const monthYearText = `${monthName.toUpperCase()} ${selectedYear}`;

    if (!templateLayout.locationField) {
      setPdfGenError(
        'PDF GENERATION STOPPED: The "Location:" field was not detected on the template. Map "1. Location: (Customer Name)" first.'
      );
      return;
    }
    if (!templateLayout.monthField) {
      setPdfGenError(
        'PDF GENERATION STOPPED: The heading month/year position after "MONTH OF" was not detected. Map "2. Heading Month & Year" first.'
      );
      return;
    }
    if (!templateLayout.addressField) {
      setPdfGenError(
        'ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED. Please map the address field on the template.'
      );
      return;
    }
    if (!addressEndsWithLocation(mapping.pdfAddress, mapping.locationName)) {
      setPdfGenError(
        'ADDRESS REPLACEMENT FAILED. Selected location name is missing from the formatted address.'
      );
      return;
    }

    if (!addressConfirmed) {
      setPdfGenError(
        'Please confirm the Customer Name (after Location:), Heading Month & Year, and Address with Location above before generating the final PDF.'
      );
      return;
    }

    const confirmedDays = getUniqueConfirmedDays(dateRecords, selectedMonth, selectedYear);

    setGeneratingPdf(true);
    try {
      const result = await modifyOriginalAttendancePdf({
        originalPdfBytes: templateBytes,
        layout: templateLayout,
        monthYearText,
        selectedMonth,
        selectedYear,
        fullAddress: mapping.pdfAddress,
        customerName: mapping.customerName,
        locationName: mapping.locationName,
        employeeName,
        presentDays: confirmedDays,
      });

      if (
        !result.qualityReport.locationCustomerReplaced ||
        !result.qualityReport.monthReplaced ||
        !result.qualityReport.addressReplaced ||
        result.qualityReport.addressOverflowWarning ||
        result.qualityReport.calendarValidated === false
      ) {
        setPdfGenError(
          result.qualityReport.calendarValidated === false
            ? `DYNAMIC CALENDAR VALIDATION FAILED for ${monthName} ${selectedYear}.`
            : !result.qualityReport.addressReplaced || result.qualityReport.addressOverflowWarning
              ? 'ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED.'
              : 'PDF GENERATION STOPPED: One or more required PDF fields failed replacement.'
        );
        return;
      }

      const verification = await verifyModifiedPdfWithPdfJs({
        generatedPdfBytes: result.pdfBytes,
        pageIndex: templateLayout.targetPageIndex,
        expectedCustomerName: mapping.customerName,
        expectedMonthName: monthName,
        expectedYear: selectedYear,
        expectedSavedAddress: mapping.savedAddress,
        expectedLocationName: mapping.locationName,
        expectedPdfAddress: mapping.pdfAddress,
        locationField: templateLayout.locationField,
        monthField: templateLayout.monthField,
        addressField: templateLayout.addressField,
        dayCells: templateLayout.dayCells,
        expectedDaysInMonth: monthlyCalendar.totalDays,
        expectedPresentDays: confirmedDays,
        isScannedOrImage: templateLayout.isScannedOrImage,
      });

      if (!verification.verified) {
        setPdfGenError(
          verification.detail ||
            'ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED.'
        );
        return;
      }

      const verifiedQualityReport: PdfQualityReport = {
        ...result.qualityReport,
        addressVerifiedInPdf: true,
        addressVerificationDetail: verification.detail,
        checks: [
          ...result.qualityReport.checks,
          {
            id: 'three_point_verified',
            label: 'Post-Generation 3-Point PDF Verification',
            passed: true,
            detail: verification.detail,
            severity: 'critical',
          },
        ],
      };

      const preview =
        verification.previewDataUrl ??
        (await renderPdfFirstPagePreview(result.pdfBytes, templateLayout.targetPageIndex));

      let b64 = '';
      for (let i = 0; i < result.pdfBytes.length; i++) {
        b64 += String.fromCharCode(result.pdfBytes[i]);
      }

      const filename = buildReportFilename(
        mapping.customerName,
        mapping.locationName,
        monthName,
        selectedYear,
        settings.filenameFormat
      );

      const reportRecord: GeneratedReportRecord = {
        id: `rep_${Date.now()}`,
        customerName: mapping.customerName,
        locationName: mapping.locationName,
        fullAddress: mapping.pdfAddress,
        employeeName: employeeName.trim() || settings.defaultTechnician,
        month: monthName,
        year: selectedYear,
        presentDatesCount: confirmedDays.length,
        presentDays: confirmedDays.map((d) => formatIsoDate(d, selectedMonth, selectedYear)),
        filename,
        validationStatus: verifiedQualityReport.overallPassed ? 'Passed' : 'Needs Review',
        templateName: templateFileName,
        createdAt: new Date().toISOString(),
        pdfBytesBase64: btoa(b64),
      };

      await onSaveReport(reportRecord);
      await onAddHistory({
        id: `hist_${Date.now()}`,
        action: 'Attendance PDF Generated',
        customerName: mapping.customerName,
        locationName: mapping.locationName,
        monthLabel: `${monthName} ${selectedYear}`,
        documentsProcessed: jobCards.length,
        datesExtracted: confirmedDays.length,
        status: verifiedQualityReport.overallPassed ? 'Completed' : 'Warning',
        notes: `Generated ${filename} with ${confirmedDays.length} verified "P" marks and all 3 verified PDF replacements.`,
        createdAt: new Date().toISOString(),
      });

      setGeneratedPdfBytes(result.pdfBytes);
      setGeneratedPreviewImg(preview);
      setQualityReport(verifiedQualityReport);
      setGeneratedReport(reportRecord);
      setCompareTab('generated');
      setStage('complete');
      onNotify?.('success', 'Attendance PDF Generated', filename);
    } catch (err) {
      console.error('PDF generation failed:', err);
      const msg = err instanceof Error ? err.message : '';
      setPdfGenError(
        msg
          ? `PDF GENERATION ERROR: ${msg}`
          : 'ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED.'
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadGeneratedPdf = () => {
    if (!generatedPdfBytes || !generatedReport) return;
    const blob = new Blob([generatedPdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = generatedReport.filename;
    a.click();
    URL.revokeObjectURL(url);
    void onAddHistory({
      id: `hist_dl_${Date.now()}`,
      action: 'Report Downloaded',
      customerName: generatedReport.customerName,
      locationName: generatedReport.locationName,
      monthLabel: `${generatedReport.month} ${generatedReport.year}`,
      documentsProcessed: 1,
      datesExtracted: generatedReport.presentDatesCount,
      status: 'Completed',
      notes: `Downloaded ${generatedReport.filename}.`,
      createdAt: new Date().toISOString(),
    });
  };

  const handleResetWorkflow = () => {
    setStage('input');
    setJobCards([]);
    setDateRecords([]);
    setGeneratedReport(null);
    setGeneratedPdfBytes(null);
    setQualityReport(null);
    setExtractionError('');
    setReconcileNote('');
    setDecisionReport(null);
    setDecisionError('');
    setMapsVerifyResult(null);
    setMapsVerifyError('');
    setAddressConfirmed(false);
    setPdfGenError('');
    setPipelineStages(INITIAL_PIPELINE_STAGES);
    setCompletedDocNames([]);
  };

  const handleSaveMappedFields = (updated: {
    addressField: PdfFieldBox | null;
    locationField: PdfFieldBox | null;
    monthField: PdfFieldBox | null;
  }) => {
    const nextLayout: PdfTemplateLayout | null = templateLayout
      ? {
          ...templateLayout,
          addressField: updated.addressField ?? templateLayout.addressField,
          locationField: updated.locationField ?? templateLayout.locationField,
          monthField: updated.monthField ?? templateLayout.monthField,
          detectionWarnings: templateLayout.detectionWarnings.filter(
            (w) =>
              (!updated.addressField || !w.toLowerCase().includes('address')) &&
              (!updated.locationField || !w.toLowerCase().includes('location')) &&
              (!updated.monthField || !w.toLowerCase().includes('month'))
          ),
        }
      : null;

    if (nextLayout) {
      setTemplateLayout(nextLayout);
      if (activePrimaryTemplate) {
        void onUpdateTemplateLayout?.(activePrimaryTemplate.id, nextLayout);
      }
    }
    setMapperModalOpen(false);
    setPdfGenError('');
    onNotify?.('success', 'PDF Field Coordinates Saved');
  };

  const addressMapperModal = templateLayout ? (
    <AddressFieldMapperModal
      isOpen={mapperModalOpen}
      previewImageUrl={templatePreviews[templateLayout.targetPageIndex] ?? null}
      pageWidth={templateLayout.pageWidth}
      pageHeight={templateLayout.pageHeight}
      pageIndex={templateLayout.targetPageIndex}
      existingAddressField={templateLayout.addressField}
      existingLocationField={templateLayout.locationField}
      existingMonthField={templateLayout.monthField}
      initialTab={mapperInitialTab}
      sampleAddress={
        validatedMapping?.pdfAddress ||
        'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory'
      }
      sampleCustomerName={validatedMapping?.customerName || 'ABC Industries'}
      sampleMonthYear={`${MONTHS[selectedMonth - 1].toUpperCase()} ${selectedYear}`}
      onClose={() => setMapperModalOpen(false)}
      onSaveFields={handleSaveMappedFields}
    />
  ) : null;

  const stageStepBar = (
    <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl px-5 py-3.5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3 sm:gap-6 text-xs font-semibold">
        {[
          { key: 'input' as const, num: '1', label: 'Setup & Uploads' },
          { key: 'verify' as const, num: '2', label: 'Verify Attendance' },
          { key: 'complete' as const, num: '3', label: 'Validated PDF Report' },
        ].map((step, idx) => {
          const isCurrent = stage === step.key;
          const isCompleted =
            (step.key === 'input' && stage !== 'input') ||
            (step.key === 'verify' && stage === 'complete');
          return (
            <div key={step.key} className="flex items-center gap-2">
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono text-xs transition-colors ${
                  isCompleted
                    ? 'bg-[#00B887] text-white'
                    : isCurrent
                      ? 'bg-[#164B91] dark:bg-[#3478F6] text-white'
                      : 'bg-[#F5F7FC] dark:bg-[#071426] text-[#5A6B82] dark:text-[#94A7C2] border border-[#DCE3EC] dark:border-[#1E3A63]'
                }`}
              >
                {isCompleted ? '✓' : step.num}
              </span>
              <span
                className={
                  isCurrent || isCompleted
                    ? 'text-[#071426] dark:text-white'
                    : 'text-[#5A6B82] dark:text-[#94A7C2]'
                }
              >
                {step.label}
              </span>
              {idx < 2 && <span className="text-[#DCE3EC] dark:text-[#1E3A63] hidden sm:inline">·</span>}
            </div>
          );
        })}
      </div>
      <span className="text-xs text-[#5A6B82] dark:text-[#94A7C2] font-mono tabular-nums">
        {MONTHS[selectedMonth - 1]} {selectedYear}
      </span>
    </div>
  );

  // =========================================================================
  // STAGE 1: PREPARE MONTHLY ATTENDANCE
  // =========================================================================
  if (stage === 'input') {
    const showAllOnExactSelection =
      selectedDirectoryCustomer !== null &&
      locationQuery.trim() === selectedDirectoryCustomer.locationName;

    const filteredDropdown = customers.filter((c) => {
      if (showAllOnExactSelection) return true;
      const q = locationQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        c.locationName.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        c.fullAddress.toLowerCase().includes(q) ||
        (c.customerCode ?? '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="max-w-5xl space-y-5 animate-view-enter">
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <p className="text-xs font-semibold tracking-wider text-[#00B887] uppercase">
            Sharp Pest Control Services · Original PDF Automation
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white tracking-tight mt-1">
            CREATE ATTENDANCE REPORT
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
            Prepare accurate monthly customer attendance reports from uploaded job cards while preserving your Primary Master Template.
          </p>
        </div>

        {stageStepBar}

        {/* SECTION A: REPORTING PERIOD & DYNAMIC CALENDAR PREVIEW */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#071426] dark:text-white">REPORTING PERIOD</h3>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                  Select any month and year. Date columns, weekdays, and heading automatically recalculate.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#164B91] dark:text-[#60A5FA]">
              {monthlyCalendar.month === 2
                ? monthlyCalendar.isLeap
                  ? 'Gregorian Leap Year (29 Days)'
                  : 'Non-Leap Year (28 Days)'
                : `${monthlyCalendar.totalDays} Calendar Days`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
            <div>
              <label htmlFor="select-month" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Month
              </label>
              <select
                id="select-month"
                value={selectedMonth}
                onChange={(e) => resetCalendarOnPeriodChange(Number(e.target.value), selectedYear)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="select-year" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
                Year
              </label>
              <select
                id="select-year"
                value={selectedYear}
                onChange={(e) => resetCalendarOnPeriodChange(selectedMonth, Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
              >
                {[2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* DYNAMIC CALENDAR PREVIEW */}
          <div
            aria-label="Dynamic Calendar Preview"
            className="border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl bg-[#F5F7FC] dark:bg-[#071426] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-[#164B91] dark:text-[#60A5FA]">
                DYNAMIC CALENDAR PREVIEW
              </p>
              <span className="text-xs font-semibold text-[#00B887] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Calendar Status: Ready.</span>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg px-3 py-2">
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">Selected Month</p>
                <p
                  id="dynamic-preview-month"
                  className="font-bold text-[#071426] dark:text-white mt-0.5 text-sm"
                >
                  {monthlyCalendar.monthName} {monthlyCalendar.year}
                </p>
              </div>
              <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg px-3 py-2">
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">Total Calendar Days</p>
                <p
                  id="dynamic-preview-days"
                  className="font-bold text-[#164B91] dark:text-[#60A5FA] mt-0.5 text-sm font-mono tabular-nums"
                >
                  {monthlyCalendar.totalDays}
                </p>
              </div>
              <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg px-3 py-2">
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">Date Columns</p>
                <p
                  id="dynamic-preview-columns"
                  className="font-bold text-[#164B91] dark:text-[#60A5FA] mt-0.5 text-sm font-mono tabular-nums"
                >
                  {monthlyCalendar.totalDays}
                </p>
              </div>
              <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg px-3 py-2">
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">Calendar Status</p>
                <p
                  id="dynamic-preview-status"
                  className="font-bold text-[#00B887] mt-0.5 text-sm"
                >
                  Ready.
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg p-2.5 overflow-x-auto">
              <div
                className="grid gap-1 min-w-[680px]"
                style={{ gridTemplateColumns: `repeat(${monthlyCalendar.totalDays}, minmax(0, 1fr))` }}
              >
                {monthlyCalendar.days.map((col) => (
                  <div
                    key={col.day}
                    className={`border rounded py-1 text-center ${
                      col.isWeekend
                        ? 'bg-[#F5F7FC] dark:bg-[#071426] border-[#DCE3EC] dark:border-[#1E3A63] text-[#5A6B82] dark:text-[#94A7C2]'
                        : 'bg-white dark:bg-[#102644] border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-white'
                    }`}
                  >
                    <div className="text-[11px] font-bold font-mono tabular-nums leading-tight">
                      {col.dayPadded}
                    </div>
                    <div className="text-[9px] uppercase tracking-tighter text-[#5A6B82] dark:text-[#7F97B8] leading-tight">
                      {col.shortWeekday.slice(0, 2)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION B: PRIMARY TEMPLATE */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#071426] dark:text-white">PRIMARY TEMPLATE</h3>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                  Saved master attendance PDF loads automatically each month. Original logos, borders, and signatures remain untouched.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start">
              <button
                type="button"
                onClick={() => setTemplatePreviewModalOpen(true)}
                disabled={!templatePreviews[templateLayout?.targetPageIndex ?? 0]}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-white dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] disabled:opacity-50"
              >
                <Eye className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
                <span>Preview Template</span>
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('templates')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/20 dark:border-[#3478F6]/30 rounded-xl hover:bg-[#dce7f7] dark:hover:bg-[#1d3e70]"
                >
                  <span>Change via Template Management</span>
                </button>
              )}
            </div>
          </div>

          {templateLayout ? (
            <div className="border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-4 bg-[#F5F7FC] dark:bg-[#071426] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-3">
                <div className="min-w-0">
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Saved Template Name</p>
                  <p className="font-bold text-[#071426] dark:text-white mt-0.5 truncate">
                    {activePrimaryTemplate?.name || templateFileName}
                  </p>
                  <p className="font-mono text-[11px] text-[#5A6B82] dark:text-[#94A7C2] truncate">{templateFileName}</p>
                </div>
                <div>
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Template Status</p>
                  <p className="font-semibold text-[#00B887] mt-0.5 flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {templateLoading
                        ? 'Inspecting...'
                        : 'Primary Master Active · Copy-Only Output'}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Page Count &amp; Dimensions</p>
                  <p className="font-semibold text-[#071426] dark:text-white mt-0.5 font-mono tabular-nums">
                    {templateLayout.pageCount} page(s) · {Math.round(templateLayout.pageWidth)}×
                    {Math.round(templateLayout.pageHeight)} pt ({templateLayout.orientation})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[#5A6B82] dark:text-[#94A7C2]">Location: (Customer)</p>
                    <p
                      className={`font-semibold mt-0.5 truncate ${
                        templateLayout.locationField ? 'text-[#00B887]' : 'text-[#F59E0B]'
                      }`}
                    >
                      {templateLayout.locationField
                        ? templateLayout.locationField.originalText || 'Ready'
                        : 'Map required'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openFieldMapper('location')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] rounded hover:bg-[#dce7f7] shrink-0"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{templateLayout.locationField ? 'Adjust' : 'Map'}</span>
                  </button>
                </div>

                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[#5A6B82] dark:text-[#94A7C2]">Heading Month</p>
                    <p
                      className={`font-semibold mt-0.5 truncate ${
                        templateLayout.monthField ? 'text-[#00B887]' : 'text-[#F59E0B]'
                      }`}
                    >
                      {templateLayout.monthField
                        ? templateLayout.monthField.originalText || 'After MONTH OF'
                        : 'Map required'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openFieldMapper('month')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] rounded hover:bg-[#dce7f7] shrink-0"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{templateLayout.monthField ? 'Adjust' : 'Map'}</span>
                  </button>
                </div>

                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[#5A6B82] dark:text-[#94A7C2]">Address Field</p>
                    <p
                      className={`font-semibold mt-0.5 truncate ${
                        templateLayout.addressField ? 'text-[#00B887]' : 'text-[#F59E0B]'
                      }`}
                    >
                      {templateLayout.addressField
                        ? templateLayout.addressField.originalText || 'Located cleanly'
                        : 'Manual mapping required'}
                    </p>
                  </div>
                  <button
                    type="button"
                    id="open-address-mapper-btn"
                    onClick={() => openFieldMapper('address')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] rounded hover:bg-[#dce7f7] shrink-0"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{templateLayout.addressField ? 'Adjust' : 'Map'}</span>
                  </button>
                </div>

                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-2.5">
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Template Calendar Grid</p>
                  <p className="font-semibold text-[#00B887] mt-0.5 font-mono tabular-nums">
                    {monthlyCalendar.totalDays} of {templateLayout.dayCells.length} cols active
                  </p>
                </div>
              </div>

              {templateLayout.pageCount > 1 && templateBytes && (
                <div className="flex items-center gap-2 pt-1">
                  <label htmlFor="target-page-select" className="text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2]">
                    Customer Page in PDF:
                  </label>
                  <select
                    id="target-page-select"
                    value={templateLayout.targetPageIndex}
                    onChange={(e) => {
                      setManualPageSelected(true);
                      void inspectAndLoadTemplateBytes(
                        templateBytes,
                        templateFileName,
                        Number(e.target.value),
                        { skipSave: true, existingTemplateId: activePrimaryTemplate?.id }
                      );
                    }}
                    className="px-2.5 py-1 text-xs border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-white"
                  >
                    {Array.from({ length: templateLayout.pageCount }, (_, i) => (
                      <option key={i} value={i}>
                        Page {i + 1} of {templateLayout.pageCount}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {templateLayout.detectionWarnings.length > 0 && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {templateLayout.detectionWarnings.join(' ')}
                </p>
              )}
            </div>
          ) : (
            <div className="border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-5 bg-[#F5F7FC] dark:bg-[#071426] flex flex-col sm:flex-row items-center justify-between gap-3">
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                {templateLoading
                  ? 'Automatically loading your saved Primary Attendance Template...'
                  : 'Primary Attendance Template ready to initialize from Template Management.'}
              </p>
              <button
                type="button"
                onClick={handleLoadSampleTemplate}
                className="px-3.5 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/20 dark:border-[#3478F6]/30 rounded-lg hover:bg-[#dce7f7] whitespace-nowrap"
              >
                Load Master Company PDF
              </button>
            </div>
          )}

          {templateError && <p className="text-sm text-[#EF4444] font-medium">{templateError}</p>}
        </section>

        {/* SECTION C: SELECT CUSTOMER LOCATION */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Section C. Select Customer Location
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Search by customer name, branch name, or location to automatically retrieve the registered address.
              </p>
            </div>
          </div>

          <div className="relative">
            <label htmlFor="location-search-input" className="block text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] mb-1.5">
              Search Customer, Branch, or Location Name
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#5A6B82] dark:text-[#94A7C2] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="location-search-input"
                type="text"
                value={locationQuery}
                onFocus={() => setShowDropdown(true)}
                onChange={(e) => {
                  setLocationQuery(e.target.value);
                  setSelectedLocationId(null);
                  setAddressConfirmed(false);
                  setPdfGenError('');
                  setShowDropdown(true);
                }}
                placeholder="Search customer name or branch location (e.g. Ambattur Factory)..."
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl bg-white dark:bg-[#071426] text-[#071426] dark:text-white placeholder:text-[#5A6B82] dark:placeholder:text-[#7F97B8] focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
              />
            </div>

            {showDropdown && filteredDropdown.length > 0 && (
              <div className="mt-1 border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl bg-white dark:bg-[#0D1F38] shadow-xl max-h-56 overflow-y-auto divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63]">
                {filteredDropdown.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedLocationId(c.id);
                      setLocationQuery(c.locationName);
                      setAddressConfirmed(false);
                      setPdfGenError('');
                      setShowDropdown(false);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[#F5F7FC] dark:hover:bg-[#102644] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#071426] dark:text-white truncate">
                        {c.locationName}{' '}
                        <span className="font-normal text-[#5A6B82] dark:text-[#94A7C2]">· {c.customerName}</span>
                      </p>
                      <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] truncate">{c.fullAddress}</p>
                    </div>
                    <span className="text-xs font-mono text-[#5A6B82] dark:text-[#94A7C2] shrink-0">
                      {c.customerCode || c.city}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {locationQuery.trim() && (
            <div className="pt-1">
              {effectiveCustomer ? (
                <div className="space-y-3">
                  <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-[#00B887]/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#00B887]">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Registered Customer Address Retrieved</span>
                      </div>
                      <p className="text-sm font-bold text-[#071426] dark:text-white">
                        {effectiveCustomer.customerName} — {effectiveCustomer.locationName}
                      </p>
                      <p className="text-sm text-[#071426]/85 dark:text-[#DCE3EC]">{effectiveCustomer.fullAddress}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start">
                      <button
                        type="button"
                        onClick={() => void handleVerifySelectedSiteOnMaps()}
                        disabled={mapsVerifyLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#00B887] bg-white dark:bg-[#0D1F38] border border-emerald-300 dark:border-emerald-800/60 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/50 disabled:opacity-50"
                      >
                        {mapsVerifyLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MapPin className="w-3.5 h-3.5" />
                        )}
                        <span>{mapsVerifyLoading ? 'Checking Maps...' : 'Verify on Google Maps'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLocationId(null);
                          setLocationQuery('');
                          setAddressConfirmed(false);
                          setMapsVerifyResult(null);
                          setMapsVerifyError('');
                          setPdfGenError('');
                          setShowDropdown(true);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
                      >
                        Change Location
                      </button>
                    </div>
                  </div>

                  {mapsVerifyError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-900 dark:text-red-200 flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                      <span>{mapsVerifyError}</span>
                    </div>
                  )}

                  {mapsVerifyResult && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-[#F5F7FC] dark:bg-[#071426] p-4 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#00B887]">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Google Maps Grounding Verification</span>
                      </div>
                      {mapsVerifyResult.summaryText && (
                        <p className="text-xs text-[#071426] dark:text-[#DCE3EC] whitespace-pre-wrap leading-relaxed">
                          {mapsVerifyResult.summaryText}
                        </p>
                      )}
                      {mapsVerifyResult.places.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {mapsVerifyResult.places.map((place) => (
                            <a
                              key={place.uri}
                              href={place.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                            >
                              <span>{place.title}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : locationMatch.status === 'ambiguous' ? (
                <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4" />
                    <span>{locationMatch.message}</span>
                  </div>
                  <div className="space-y-1.5">
                    {locationMatch.candidates.map((cand) => (
                      <button
                        key={cand.customer.id}
                        type="button"
                        onClick={() => {
                          setSelectedLocationId(cand.customer.id);
                          setLocationQuery(cand.customer.locationName);
                          setAddressConfirmed(false);
                          setPdfGenError('');
                          setShowDropdown(false);
                        }}
                        className="w-full text-left p-2.5 bg-white dark:bg-[#0D1F38] border border-amber-200 dark:border-amber-800/60 rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#102644] flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-[#071426] dark:text-white">
                            {cand.customer.customerName} — {cand.customer.locationName}
                          </p>
                          <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">{cand.customer.fullAddress}</p>
                        </div>
                        <span className="text-xs font-mono font-semibold text-[#164B91] dark:text-[#60A5FA] shrink-0">
                          {Math.round(cand.score * 100)}% match
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/60 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-[#EF4444] mt-0.5 shrink-0" />
                    <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                      Location not found in Customer Directory. Please add or select the correct location.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewLocName(locationQuery.trim());
                      setQuickAddOpen(true);
                    }}
                    className="px-3.5 py-2 bg-[#164B91] text-white text-xs font-semibold rounded-lg hover:bg-[#0E356B] whitespace-nowrap self-start"
                  >
                    + Add to Directory
                  </button>
                </div>
              )}
            </div>
          )}

          {quickAddOpen && (
            <form
              onSubmit={handleQuickAddCustomer}
              className="border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-4 bg-[#F5F7FC] dark:bg-[#071426] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[#071426] dark:text-white">Save New Customer Location</h4>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  aria-label="Cancel quick add location"
                  className="text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="Customer Name *"
                  className="px-3 py-2 text-sm bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg text-[#071426] dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={newLocName}
                  onChange={(e) => setNewLocName(e.target.value)}
                  placeholder="Location Name *"
                  className="px-3 py-2 text-sm bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg text-[#071426] dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={newFullAddr}
                  onChange={(e) => setNewFullAddr(e.target.value)}
                  placeholder="Full Registered Address *"
                  className="sm:col-span-2 px-3 py-2 text-sm bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg text-[#071426] dark:text-white"
                />
                <input
                  type="text"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="City"
                  className="px-3 py-2 text-sm bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg text-[#071426] dark:text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newState}
                    onChange={(e) => setNewState(e.target.value)}
                    placeholder="State"
                    className="px-3 py-2 text-sm bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg text-[#071426] dark:text-white"
                  />
                  <input
                    type="text"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="PIN Code"
                    className="px-3 py-2 text-sm bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg text-[#071426] dark:text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#00B887] text-white text-xs font-semibold rounded-lg hover:bg-[#009970]"
                >
                  Save &amp; Select Location
                </button>
              </div>
            </form>
          )}
        </section>

        {/* SECTION D: UPLOAD MONTHLY JOB CARDS */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                <Upload className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#071426] dark:text-white">
                  Section D. Upload Monthly Job Cards
                </h3>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                  Upload multiple handwritten pest-control job cards (PDF, PNG, JPG, JPEG). Duplicate files are filtered automatically.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleProceedManualEntry}
              className="text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] hover:underline whitespace-nowrap self-start"
            >
              Proceed with manual date entry →
            </button>
          </div>

          <input
            ref={jobCardInputRef}
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg"
            onChange={handleJobCardsUpload}
            className="hidden"
            id="upload-job-cards"
          />

          <button
            type="button"
            onDragOver={(e) => {
              e.preventDefault();
              setJobCardDragOver(true);
            }}
            onDragLeave={() => setJobCardDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setJobCardDragOver(false);
              const dropped = Array.from(e.dataTransfer.files ?? []);
              if (dropped.length > 0) void processJobCardFiles(dropped);
            }}
            onClick={() => jobCardInputRef.current?.click()}
            className={`w-full border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
              jobCardDragOver
                ? 'border-[#00B887] bg-emerald-50/70 dark:bg-emerald-950/35'
                : 'border-[#DCE3EC] dark:border-[#1E3A63] hover:border-[#3478F6] bg-[#F5F7FC] dark:bg-[#071426]'
            }`}
          >
            <Upload className="w-6 h-6 text-[#164B91] dark:text-[#3478F6] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#071426] dark:text-white">
              {jobCards.length > 0
                ? 'ADD MORE JOB CARDS · Drop files or click to append'
                : 'Drag & drop job cards here, or click to upload'}
            </p>
            <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1 font-mono tabular-nums">
              {jobCards.length > 0
                ? `${jobCards.length} file(s) queued for extraction`
                : 'Multiple PDF or image files supported'}
            </p>
          </button>

          {jobCardNotice && (
            <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">{jobCardNotice}</p>
          )}

          {jobCards.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {jobCards.map((jc) => (
                <div
                  key={jc.id}
                  className="border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-3 flex items-center justify-between gap-3 bg-[#F5F7FC] dark:bg-[#071426]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {jc.mimeType.startsWith('image/') ? (
                      <img
                        src={jc.dataUrl}
                        alt={jc.fileName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-lg object-cover border border-[#DCE3EC] dark:border-[#1E3A63] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-[#164B91] dark:text-[#60A5FA]" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#071426] dark:text-white truncate">{jc.fileName}</p>
                      <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] font-mono tabular-nums">
                        {Math.max(1, Math.round(jc.sizeBytes / 1024))} KB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setJobCards((prev) => prev.filter((item) => item.id !== jc.id))}
                    aria-label={`Remove ${jc.fileName}`}
                    className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#EF4444] rounded-md"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* REAL-TIME 8-STAGE AI PROCESSING PIPELINE PANEL */}
        {(processing || completedDocNames.length > 0 || extractionError) && (() => {
          const readStage = pipelineStages[0];
          const extractStage = pipelineStages[1];
          const matchStage = pipelineStages[2];
          const addressStage = pipelineStages[3];
          const calStage = pipelineStages[4];
          const monthStage = pipelineStages[5];
          const valStage = pipelineStages[6];

          const eightStages = [
            {
              id: '01',
              title: '01. DOCUMENT RECOGNITION',
              status: readStage?.status ?? 'pending',
              detail: readStage?.detail,
            },
            {
              id: '02',
              title: '02. HANDWRITING INTERPRETATION',
              status:
                extractStage?.status === 'completed'
                  ? 'completed'
                  : extractStage?.status === 'error'
                    ? 'error'
                    : readStage?.status === 'processing' || extractStage?.status === 'processing'
                      ? 'processing'
                      : 'pending',
              detail:
                extractStage?.status === 'completed'
                  ? 'Handwritten markings parsed'
                  : processing
                    ? 'Analyzing ink strokes & date entries'
                    : undefined,
            },
            {
              id: '03',
              title: '03. DATE EXTRACTION',
              status: extractStage?.status ?? 'pending',
              detail: extractStage?.detail,
            },
            {
              id: '04',
              title: '04. CUSTOMER IDENTIFICATION',
              status: matchStage?.status ?? 'pending',
              detail: matchStage?.detail,
            },
            {
              id: '05',
              title: '05. LOCATION VERIFICATION',
              status: addressStage?.status ?? 'pending',
              detail: addressStage?.detail,
            },
            {
              id: '06',
              title: '06. CALENDAR ALIGNMENT',
              status: calStage?.status ?? 'pending',
              detail: calStage?.detail,
            },
            {
              id: '07',
              title: '07. TEMPLATE FORMATTING',
              status: monthStage?.status ?? 'pending',
              detail: monthStage?.detail,
            },
            {
              id: '08',
              title: '08. FINAL QUALITY VALIDATION',
              status: valStage?.status ?? 'pending',
              detail: valStage?.detail,
            },
          ] as const;

          const doneCount = eightStages.filter((s) => s.status === 'completed').length;
          const pct = Math.max(
            processing ? 12 : 0,
            Math.round((doneCount / eightStages.length) * 100)
          );

          return (
            <section
              aria-label="AI Processing Pipeline"
              className="bg-white dark:bg-[#0D1F38] border border-[#164B91]/30 dark:border-[#3478F6]/35 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.05)]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#071426] dark:text-white tracking-tight">
                    {processing
                      ? 'SHARP AI IS PROCESSING YOUR DOCUMENTS.'
                      : 'Live Attendance Processing Status'}
                  </h3>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                    {processing ? progressText : 'Real-time extraction & template validation progress'}
                  </p>
                </div>
                {totalDocsInRun > 0 && (
                  <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                    <span className="text-[#00B887] font-semibold">
                      {completedDocNames.length} completed
                    </span>
                    <span className="text-[#5A6B82] dark:text-[#7F97B8]">·</span>
                    <span className="text-[#164B91] dark:text-[#60A5FA] font-semibold">
                      {Math.max(0, totalDocsInRun - completedDocNames.length)} pending
                    </span>
                  </div>
                )}
              </div>

              <div className="h-1.5 w-full rounded-full bg-[#F5F7FC] dark:bg-[#071426] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#164B91] via-[#3478F6] to-[#00B887] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {eightStages.map((step) => {
                  const badgeCls =
                    step.status === 'completed'
                      ? 'border-[#00B887]/40 bg-emerald-50/70 dark:bg-emerald-950/35 text-[#00B887]'
                      : step.status === 'processing'
                        ? 'border-[#3478F6]/50 bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#60A5FA]'
                        : step.status === 'error'
                          ? 'border-[#EF4444]/40 bg-red-50 dark:bg-red-950/40 text-[#EF4444]'
                          : 'border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] text-[#5A6B82] dark:text-[#94A7C2]';

                  return (
                    <div key={step.id} className={`rounded-xl border p-3 transition-colors ${badgeCls}`}>
                      <div className="flex items-center gap-2 text-[11px] font-bold tracking-wide">
                        {step.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : step.status === 'processing' ? (
                          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                        ) : step.status === 'error' ? (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-[#DCE3EC] dark:bg-[#1E3A63] shrink-0" />
                        )}
                        <span className="truncate">{step.title}</span>
                      </div>
                      {step.detail && (
                        <p className="text-[11px] opacity-85 mt-1 truncate">{step.detail}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* SECTION E: PRIMARY ACTION */}
        <section className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          {extractionError && (
            <div
              role="alert"
              className={`rounded-xl border p-4 flex items-start gap-3 ${
                extractionIsQuota
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/70 text-amber-950 dark:text-amber-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
              }`}
            >
              {extractionIsQuota ? (
                <AlertTriangle className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-bold">
                  {extractionIsQuota ? 'AI Extraction Quota Limit Reached' : 'Job Card Extraction Notice'}
                </p>
                <p className="text-xs leading-relaxed break-words">{extractionError}</p>
              </div>
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#071426] dark:text-white">
                AI-assisted extraction with original-format PDF preservation.
              </p>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                All extracted dates are reviewed before updating the master attendance sheet.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {extractionError && jobCards.length > 0 && (
                <button
                  type="button"
                  onClick={handleProceedManualEntry}
                  disabled={processing}
                  className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-bold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/25 dark:border-[#3478F6]/35 rounded-xl hover:bg-[#dce7f7] transition-colors whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" />
                  <span>Review Cards &amp; Enter Dates Manually</span>
                </button>
              )}

              {failedDocIds.length > 0 && !extractionIsDailyQuota && (
                <button
                  type="button"
                  onClick={() => handlePrepareAttendanceReport(true)}
                  disabled={processing}
                  className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-semibold text-[#164B91] dark:text-[#60A5FA] border border-[#164B91] dark:border-[#3478F6] rounded-xl hover:bg-[#EBF1FA] dark:hover:bg-[#163159] whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry Failed</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handlePrepareAttendanceReport(false)}
                disabled={processing}
                className="inline-flex items-center justify-center gap-2.5 px-7 py-3.5 bg-[#00B887] text-white text-sm font-bold rounded-xl hover:bg-[#009970] disabled:opacity-60 transition-all shadow-sm whitespace-nowrap"
              >
                {processing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{processing ? 'PROCESSING JOB CARDS...' : 'PREPARE ATTENDANCE REPORT'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
        {addressMapperModal}
        <PdfPreviewModal
          open={templatePreviewModalOpen}
          onClose={() => setTemplatePreviewModalOpen(false)}
          title={activePrimaryTemplate?.name || templateFileName || 'Primary Master Template'}
          subtitle={`Primary Master Template · Read-Only Preview (${templateLayout?.pageCount ?? 1} page)`}
          fileName={templateFileName || 'PRIMARY_TEMPLATE.pdf'}
          pdfBytes={templateBytes}
          fallbackImageDataUrl={templatePreviews[templateLayout?.targetPageIndex ?? 0] ?? null}
        />
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: ATTENDANCE VERIFICATION INTERFACE
  // =========================================================================
  if (stage === 'verify' && effectiveCustomer) {
    const confirmedCount = getUniqueConfirmedDays(dateRecords, selectedMonth, selectedYear).length;
    const unverifiedCount = dateRecords.filter((r) => r.status === 'Requires Verification').length;

    return (
      <div className="max-w-5xl space-y-5 animate-view-enter">
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#00B887]">
              Attendance Verification · Original PDF Preservation
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
              Review Attendance Information
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setStage('input')}
            className="px-4 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] self-start"
          >
            ← Back to Setup
          </button>
        </div>

        {stageStepBar}

        {/* Pre-Generation 3-Field Preview & Confirmation */}
        <section
          aria-label="Pre-Generation Address Preview"
          className="bg-white dark:bg-[#0D1F38] border border-[#164B91]/25 dark:border-[#3478F6]/35 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#164B91] dark:text-[#60A5FA]">
                  Customer, Reporting Period &amp; Address Verification
                </p>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                  Location ID:{' '}
                  <span className="font-mono text-[#071426] dark:text-white">
                    {validatedMapping?.locationId ?? effectiveCustomer.id}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              id="stage2-map-address-btn"
              onClick={() => openFieldMapper('address')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/20 dark:border-[#3478F6]/35 rounded-lg hover:bg-[#dce7f7] self-start"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Map / Adjust PDF Field Boxes</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5A6B82] dark:text-[#94A7C2]">
                Customer Name
              </p>
              <p id="preview-location-customer" className="font-bold text-[#071426] dark:text-white mt-0.5">
                {validatedMapping?.customerName ?? effectiveCustomer.customerName}
              </p>
              <p className="text-[11px] text-[#5A6B82] dark:text-[#7F97B8] mt-0.5">Prints after &quot;Location:&quot;</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5A6B82] dark:text-[#94A7C2]">
                Selected Location
              </p>
              <p className="font-bold text-[#00B887] mt-0.5">
                {validatedMapping?.locationName ?? effectiveCustomer.locationName}
              </p>
              <p className="text-[11px] text-[#5A6B82] dark:text-[#7F97B8] mt-0.5">Appended to address</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5A6B82] dark:text-[#94A7C2]">
                Reporting Month
              </p>
              <p id="preview-heading-month" className="font-bold text-[#164B91] dark:text-[#60A5FA] mt-0.5">
                {MONTHS[selectedMonth - 1]}
              </p>
              <p className="text-[11px] text-[#5A6B82] dark:text-[#7F97B8] mt-0.5">Heading MONTH OF</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5A6B82] dark:text-[#94A7C2]">
                Reporting Year
              </p>
              <p className="font-bold text-[#164B91] dark:text-[#60A5FA] mt-0.5 font-mono tabular-nums">
                {selectedYear}
              </p>
              <p className="text-[11px] text-[#5A6B82] dark:text-[#7F97B8] mt-0.5">Same heading line</p>
            </div>
            <div>
              <label
                htmlFor="verify-employee-name"
                className="block text-xs font-semibold uppercase tracking-wide text-[#5A6B82] dark:text-[#94A7C2] mb-1"
              >
                Employee Name
              </label>
              <input
                id="verify-employee-name"
                type="text"
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
              />
            </div>
          </div>

          <div className="bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-3.5 space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wide text-[#5A6B82] dark:text-[#94A7C2]">
              Registered Address (with Selected Location Name):
            </p>
            <p
              id="preview-address-to-print"
              className="text-sm font-semibold text-[#071426] dark:text-white break-words"
            >
              {validatedMapping?.pdfAddress ?? effectiveCustomer.fullAddress}
            </p>
            {templateLayout?.addressField?.originalText && (
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                Replaces template text:{' '}
                <span className="font-mono line-through">
                  {templateLayout.addressField.originalText}
                </span>
              </p>
            )}
          </div>

          {(!templateLayout?.locationField ||
            !templateLayout?.monthField ||
            !templateLayout?.addressField) && (
            <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/70 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <span>
                One or more required PDF coordinates need manual mapping before generating:{' '}
                {!templateLayout?.locationField && <strong>Location: (Customer Name)</strong>}{' '}
                {!templateLayout?.monthField && <strong>Heading Month &amp; Year</strong>}{' '}
                {!templateLayout?.addressField && <strong>Address Block</strong>}
              </span>
              <button
                type="button"
                onClick={() =>
                  openFieldMapper(
                    !templateLayout?.locationField
                      ? 'location'
                      : !templateLayout?.monthField
                        ? 'month'
                        : 'address'
                  )
                }
                className="px-3 py-1 bg-[#164B91] text-white font-semibold rounded"
              >
                Map Missing Field
              </button>
            </div>
          )}

          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
            <input
              id="confirm-address-replacement"
              type="checkbox"
              checked={addressConfirmed}
              onChange={(e) => {
                setAddressConfirmed(e.target.checked);
                if (e.target.checked) setPdfGenError('');
              }}
              className="mt-0.5 w-4 h-4 accent-[#00B887] rounded border-[#DCE3EC] dark:border-[#1E3A63]"
            />
            <span className="text-xs font-semibold text-[#071426] dark:text-[#DCE3EC]">
              I confirm: (1) Customer Name prints after &quot;Location:&quot;, (2) Month &amp; Year print after &quot;MONTH OF&quot; on the same line, and (3) Registered Address ends with the selected Location Name.
            </span>
          </label>
        </section>

        {/* Extracted Present Dates Table */}
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="px-6 py-4 border-b border-[#DCE3EC] dark:border-[#1E3A63] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">Verified Present Dates</h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                {confirmedCount} verified date(s) will be marked with &quot;P&quot; ·{' '}
                {unverifiedCount > 0 ? `${unverifiedCount} require manual review` : 'All entries verified'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {jobCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setEvidenceDoc(jobCards[0])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View Handwritten Evidence</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleScoreAttendanceReadiness}
                disabled={decisionLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#00B887] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/60 rounded-lg hover:bg-emerald-100 disabled:opacity-50"
              >
                {decisionLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Gauge className="w-3.5 h-3.5" />
                )}
                <span>{decisionLoading ? 'Scoring...' : 'Score Sign-Off Readiness'}</span>
              </button>
              <button
                type="button"
                onClick={handleRunDeepReconciliation}
                disabled={reconcileLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#EBF1FA] dark:bg-[#163159] border border-[#164B91]/20 dark:border-[#3478F6]/35 rounded-lg hover:bg-[#dce7f7]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{reconcileLoading ? 'Auditing...' : 'Run Deep Verification Audit'}</span>
              </button>
            </div>
          </div>

          {decisionError && (
            <div
              role="alert"
              className="px-6 py-3 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <span>{decisionError}</span>
            </div>
          )}

          {decisionReport && (
            <div className="px-6 py-4 bg-[#F5F7FC] dark:bg-[#071426] border-b border-[#DCE3EC] dark:border-[#1E3A63] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#164B91] dark:text-[#60A5FA]">
                  Calibrated Sign-Off Decision Score
                </span>
                <span className="text-xs font-mono font-bold text-[#00B887]">
                  Readiness: {decisionReport.readinessScore.normalizedPercent}% (
                  {Math.round(decisionReport.readinessScore.confidence * 100)}% confidence)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg p-3">
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Period &amp; Duplicate Consistency</p>
                  <p className="font-mono font-bold text-[#071426] dark:text-white text-sm mt-0.5">
                    {Math.round(decisionReport.periodConsistent.probability * 100)}%
                  </p>
                </div>
                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg p-3">
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Recommended Routing</p>
                  <p className="font-semibold text-[#164B91] dark:text-[#60A5FA] text-sm mt-0.5 capitalize">
                    {decisionReport.recommendedAction.choice.replace(/_/g, ' ')}
                  </p>
                </div>
                <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg p-3">
                  <p className="text-[#5A6B82] dark:text-[#94A7C2]">Rubric Assessment</p>
                  <p className="font-semibold text-[#071426] dark:text-white mt-0.5">
                    {decisionReport.readinessScore.topLevelLabel || 'Scored'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {reconcileNote && (
            <div className="px-6 py-3 bg-[#F5F7FC] dark:bg-[#071426] border-b border-[#DCE3EC] dark:border-[#1E3A63] text-xs text-[#071426] dark:text-[#DCE3EC] whitespace-pre-wrap">
              {reconcileNote}
            </div>
          )}

          {jobCards.length > 0 && dateRecords.length === 0 && (
            <div className="px-6 py-3 bg-[#EBF1FA] dark:bg-[#163159] border-b border-[#164B91]/20 dark:border-[#3478F6]/30 text-xs text-[#164B91] dark:text-[#DCE3EC] flex flex-wrap items-center justify-between gap-2">
              <span>
                Your {jobCards.length} uploaded job card(s) are available for side-by-side review. Open{' '}
                <strong>View Handwritten Evidence</strong> to inspect service dates and add them below.
              </span>
              <button
                type="button"
                onClick={() => setEvidenceDoc(jobCards[0])}
                className="font-semibold underline hover:text-[#0E356B] dark:hover:text-white"
              >
                Open Card Preview
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                  <th className="py-3 px-4">Serial Number</th>
                  <th className="py-3 px-4">Service Date</th>
                  <th className="py-3 px-4">Weekday</th>
                  <th className="py-3 px-4">Extraction Confidence</th>
                  <th className="py-3 px-4">Verification Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] text-sm">
                {dateRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#5A6B82] dark:text-[#94A7C2]">
                      No service dates added yet. Add present dates below before generating the attendance report.
                    </td>
                  </tr>
                ) : (
                  dateRecords.map((rec, index) => {
                    const isInvalid = !rec.inSelectedMonth || rec.isDuplicate;
                    const isVerified = rec.status === 'Confirmed' && !isInvalid;

                    const badgeStyle = isInvalid
                      ? 'bg-red-50 dark:bg-red-950/40 text-[#EF4444] border-red-200 dark:border-red-900/60'
                      : isVerified
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-[#00B887] border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-amber-50 dark:bg-amber-950/40 text-[#F59E0B] border-amber-200 dark:border-amber-800/60';

                    const badgeLabel = isInvalid
                      ? 'Invalid entry'
                      : isVerified
                        ? 'Verified'
                        : 'Manual verification required';

                    return (
                      <tr key={rec.id} className="hover:bg-[#F5F7FC]/70 dark:hover:bg-[#102644]">
                        <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#071426] dark:text-white">
                          {String(index + 1).padStart(2, '0')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              aria-label={`Edit date ${index + 1}`}
                              value={rec.isoDate}
                              onChange={(e) => handleUpdateRecordDate(rec.id, e.target.value)}
                              className="px-2 py-1 text-xs font-mono border border-[#DCE3EC] dark:border-[#1E3A63] rounded bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
                            />
                            <span className="text-xs font-medium text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap">
                              ({rec.displayDate})
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#071426] dark:text-[#DCE3EC] whitespace-nowrap">{rec.weekday}</td>
                        <td className="py-3 px-4">
                          <div className="text-xs font-mono tabular-nums text-[#071426] dark:text-white">
                            {rec.sourceDocument === 'Manual Entry'
                              ? '100% (Manual)'
                              : `${Math.round((rec.confidence || 0) * 100)}%`}
                          </div>
                          <div className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] truncate max-w-[160px]">
                            {rec.sourceDocument} (p.{rec.pageNumber})
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => handleToggleRecordStatus(rec.id)}
                            title="Click to toggle verification status"
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${badgeStyle}`}
                          >
                            {isInvalid ? (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : isVerified ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{badgeLabel}</span>
                          </button>
                          {rec.notes && (
                            <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1">{rec.notes}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveRecord(rec.id)}
                            aria-label={`Remove date ${rec.displayDate}`}
                            className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#EF4444] rounded-md"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {pdfGenError && (
            <div
              role="alert"
              className="mx-6 my-3 rounded-xl border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-start gap-2.5 text-red-900 dark:text-red-200"
            >
              <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <p className="text-xs font-bold leading-relaxed">{pdfGenError}</p>
            </div>
          )}

          {/* Add Missing Date Bar & Approve CTA */}
          <div className="px-6 py-4 bg-[#F5F7FC] dark:bg-[#071426] border-t border-[#DCE3EC] dark:border-[#1E3A63] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="manual-date-input" className="text-xs font-semibold text-[#071426] dark:text-[#DCE3EC]">
                Add Missing Date:
              </label>
              <input
                id="manual-date-input"
                type="date"
                min={formatIsoDate(1, selectedMonth, selectedYear)}
                max={formatIsoDate(monthlyCalendar.totalDays, selectedMonth, selectedYear)}
                value={newManualDate}
                onChange={(e) => setNewManualDate(e.target.value)}
                className="px-3 py-1.5 text-sm border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-white font-mono"
              />
              <button
                type="button"
                onClick={handleAddManualDate}
                disabled={!newManualDate}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159] disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Date</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleApproveAndGeneratePdf}
              disabled={generatingPdf || confirmedCount === 0}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#00B887] text-white text-sm font-bold rounded-xl hover:bg-[#009970] disabled:opacity-50 transition-all shadow-sm whitespace-nowrap"
            >
              {generatingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{generatingPdf ? 'GENERATING ORIGINAL PDF...' : 'APPROVE & GENERATE REPORT'}</span>
            </button>
          </div>
        </div>

        {/* Handwritten Evidence Drawer */}
        {evidenceDoc && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/65 backdrop-blur-[2px]">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Handwritten job card evidence"
              className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-3xl w-full p-6 shadow-2xl max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-[#071426] dark:text-white">
                    Handwritten Job Card Evidence
                  </h4>
                  <select
                    aria-label="Select uploaded job card"
                    value={evidenceDoc.id}
                    onChange={(e) => {
                      const next = jobCards.find((j) => j.id === e.target.value);
                      if (next) setEvidenceDoc(next);
                    }}
                    className="px-2 py-1 text-xs border border-[#DCE3EC] dark:border-[#1E3A63] rounded bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
                  >
                    {jobCards.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.fileName}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setEvidenceDoc(null)}
                  aria-label="Close evidence viewer"
                  className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-4 flex-1 overflow-auto bg-[#F5F7FC] dark:bg-[#071426] rounded-xl p-4 flex items-center justify-center">
                {evidenceDoc.mimeType.startsWith('image/') ? (
                  <img
                    src={evidenceDoc.dataUrl}
                    alt={evidenceDoc.fileName}
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded border border-[#DCE3EC] dark:border-[#1E3A63]"
                  />
                ) : (
                  <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2]">
                    PDF Job Card uploaded: {evidenceDoc.fileName}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
        {addressMapperModal}
      </div>
    );
  }

  // =========================================================================
  // STAGE 3: FINAL DOWNLOAD & PDF QUALITY CONTROL SCREEN
  // =========================================================================
  return (
    <div className="max-w-5xl space-y-5 animate-view-enter">
      {stageStepBar}

      <div className="bg-white dark:bg-[#0D1F38] border border-[#00B887]/45 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#00B887] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg sm:text-xl font-bold text-[#071426] dark:text-white break-words">
              ATTENDANCE REPORT GENERATED SUCCESSFULLY
            </h2>
            <p className="text-xs sm:text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1 font-mono break-all">
              {generatedReport?.filename}
            </p>
          </div>
        </div>
      </div>

      {generatedReport && qualityReport && (
        <>
          <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
            <div>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Customer Name</p>
              <p className="font-semibold text-[#071426] dark:text-white mt-0.5">{generatedReport.customerName}</p>
            </div>
            <div>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Location</p>
              <p className="font-semibold text-[#164B91] dark:text-[#60A5FA] mt-0.5">{generatedReport.locationName}</p>
            </div>
            <div>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Month</p>
              <p className="font-semibold text-[#071426] dark:text-white mt-0.5">{generatedReport.month}</p>
            </div>
            <div>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Year</p>
              <p className="font-semibold text-[#071426] dark:text-white mt-0.5 font-mono tabular-nums">
                {generatedReport.year}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">Total Present Dates</p>
              <p className="font-bold text-[#00B887] mt-0.5 font-mono tabular-nums">
                {generatedReport.presentDatesCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">PDF Validation Status</p>
              <p
                className={`font-bold mt-0.5 ${
                  generatedReport.validationStatus === 'Passed'
                    ? 'text-[#00B887]'
                    : 'text-[#F59E0B]'
                }`}
              >
                {generatedReport.validationStatus}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setPreviewModalOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#071426] dark:text-[#DCE3EC] bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
            >
              <Eye className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA]" />
              <span>PREVIEW REPORT</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadGeneratedPdf}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-white bg-[#164B91] rounded-xl hover:bg-[#0E356B]"
            >
              <Download className="w-4 h-4" />
              <span>DOWNLOAD PDF</span>
            </button>

            <button
              type="button"
              onClick={handleResetWorkflow}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#00B887] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
            >
              <RotateCcw className="w-4 h-4" />
              <span>PREPARE ANOTHER ATTENDANCE REPORT</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 space-y-3 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
              <h3 className="text-sm font-bold text-[#071426] dark:text-white">PDF Quality Control Checks</h3>
              <div className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63]">
                {qualityReport.checks.map((chk) => (
                  <div key={chk.id} className="py-2.5 flex items-start gap-2.5">
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00B887] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="text-xs font-semibold text-[#071426] dark:text-white">{chk.label}</p>
                      <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">{chk.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 space-y-3 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#071426] dark:text-white">
                  Original vs. Generated PDF Comparison
                </h3>
                <div className="flex items-center gap-1 p-1 bg-[#F5F7FC] dark:bg-[#071426] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCompareTab('generated')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      compareTab === 'generated'
                        ? 'bg-white dark:bg-[#0D1F38] text-[#164B91] dark:text-[#60A5FA] shadow-sm'
                        : 'text-[#5A6B82] dark:text-[#94A7C2]'
                    }`}
                  >
                    Generated PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareTab('original')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      compareTab === 'original'
                        ? 'bg-white dark:bg-[#0D1F38] text-[#164B91] dark:text-[#60A5FA] shadow-sm'
                        : 'text-[#5A6B82] dark:text-[#94A7C2]'
                    }`}
                  >
                    Original Template
                  </button>
                </div>
              </div>

              <div className="bg-[#F5F7FC] dark:bg-[#071426] rounded-xl p-3 border border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-center">
                {compareTab === 'generated' && generatedPreviewImg ? (
                  <img
                    src={generatedPreviewImg}
                    alt="Generated Attendance PDF Preview"
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded border border-[#DCE3EC] dark:border-[#1E3A63] bg-white"
                  />
                ) : compareTab === 'original' &&
                  templatePreviews[templateLayout?.targetPageIndex ?? 0] ? (
                  <img
                    src={templatePreviews[templateLayout?.targetPageIndex ?? 0]}
                    alt="Original Master Attendance PDF Preview"
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded border border-[#DCE3EC] dark:border-[#1E3A63] bg-white"
                  />
                ) : (
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] py-8">Preview image unavailable.</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <PdfPreviewModal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        title={generatedReport?.filename || 'Generated Attendance Report'}
        subtitle={
          generatedReport
            ? `${generatedReport.customerName} · ${generatedReport.locationName} · ${generatedReport.month} ${generatedReport.year}`
            : undefined
        }
        fileName={generatedReport?.filename || 'attendance-report.pdf'}
        pdfBytes={generatedPdfBytes}
        fallbackImageDataUrl={generatedPreviewImg}
        onDownload={handleDownloadGeneratedPdf}
      />
    </div>
  );
};
