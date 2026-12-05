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
} from 'lucide-react';
import {
  AppSettings,
  AttendanceTemplateRecord,
  CustomerLocation,
  ExtractedDateRecord,
  GeneratedReportRecord,
  JobCardDocumentInput,
  JobCardExtractionResponse,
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
  getUniqueConfirmedDays,
  getWeekdayName,
  MONTHS,
} from '../utils/dateVerifier';
import {
  createSampleAttendancePdf,
  modifyOriginalAttendancePdf,
  wrapImageAsOriginalPdf,
} from '../utils/pdfTemplateEngine';
import {
  inspectPdfWithPdfJs,
  renderPdfFirstPagePreview,
  verifyModifiedPdfWithPdfJs,
} from '../utils/pdfInspector';
import { parseGeminiError } from '../utils/geminiErrors';
import { AddressFieldMapperModal, MappableFieldKey } from './AddressFieldMapperModal';

interface PrepareAttendanceViewProps {
  customers: CustomerLocation[];
  settings: AppSettings;
  preloadedTemplate: { bytes: Uint8Array; fileName: string } | null;
  onClearPreloadedTemplate: () => void;
  onAddCustomer: (customer: CustomerLocation) => Promise<void> | void;
  onSaveTemplate: (record: AttendanceTemplateRecord) => Promise<void> | void;
  onSaveReport: (report: GeneratedReportRecord) => Promise<void> | void;
  onAddHistory: (item: ProcessingHistoryItem) => Promise<void> | void;
}

type WorkflowStage = 'input' | 'verify' | 'complete';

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
  preloadedTemplate,
  onClearPreloadedTemplate,
  onAddCustomer,
  onSaveTemplate,
  onSaveReport,
  onAddHistory,
}) => {
  const [stage, setStage] = useState<WorkflowStage>('input');

  // Section A: Month & Year
  const [selectedMonth, setSelectedMonth] = useState<number>(12); // December
  const [selectedYear, setSelectedYear] = useState<number>(2026);

  // Section B: Original Attendance Format Template
  const [templateBytes, setTemplateBytes] = useState<Uint8Array | null>(null);
  const [templateFileName, setTemplateFileName] = useState<string>('');
  const [templateLayout, setTemplateLayout] = useState<PdfTemplateLayout | null>(null);
  const [templatePreviews, setTemplatePreviews] = useState<string[]>([]);
  const [templatePageTexts, setTemplatePageTexts] = useState<string[]>([]);
  const [manualPageSelected, setManualPageSelected] = useState(false);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const [mapperModalOpen, setMapperModalOpen] = useState(false);
  const [mapperInitialTab, setMapperInitialTab] = useState<MappableFieldKey>('address');
  const templateInputRef = useRef<HTMLInputElement | null>(null);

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
  const [jobCardNotice, setJobCardNotice] = useState('');
  const jobCardInputRef = useRef<HTMLInputElement | null>(null);

  // Processing & Extraction state
  const [processing, setProcessing] = useState(false);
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

  const inspectAndLoadTemplateBytes = async (
    pdfBytes: Uint8Array,
    fileName: string,
    forcedPageIndex?: number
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

      await onSaveTemplate({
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
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Unable to inspect uploaded template.');
    } finally {
      setTemplateLoading(false);
    }
  };

  useEffect(() => {
    if (preloadedTemplate) {
      void inspectAndLoadTemplateBytes(preloadedTemplate.bytes, preloadedTemplate.fileName);
      onClearPreloadedTemplate();
    }
  }, [preloadedTemplate]);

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

  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = new Uint8Array(await file.arrayBuffer());
    const pdfBytes =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
        ? raw
        : await wrapImageAsOriginalPdf(raw, file.type || 'image/jpeg');
    await inspectAndLoadTemplateBytes(pdfBytes, file.name);
    if (templateInputRef.current) templateInputRef.current.value = '';
  };

  const handleLoadSampleTemplate = async () => {
    const bytes = await createSampleAttendancePdf();
    await inspectAndLoadTemplateBytes(bytes, 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf');
  };

  const handleJobCardsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setJobCardNotice('');

    const added: JobCardDocumentInput[] = [];
    const skippedDuplicates: string[] = [];

    for (const file of files) {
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
    }

    if (added.length > 0) {
      setJobCards((prev) => [...prev, ...added]);
    }
    if (skippedDuplicates.length > 0) {
      setJobCardNotice(`Skipped duplicate file(s): ${skippedDuplicates.join(', ')}`);
    }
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
        'Please upload at least one handwritten job card, or use Manual Verification Entry below.'
      );
      return;
    }

    const docsToProcess =
      retryOnlyFailed && failedDocIds.length > 0
        ? jobCards.filter((j) => failedDocIds.includes(j.id))
        : jobCards;

    setProcessing(true);
    setProgressText(`Reading ${docsToProcess.length} handwritten job card(s) with Gemini AI...`);

    try {
      const resp = await fetch('/api/extract-job-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documents: docsToProcess.map((d) => ({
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
        setFailedDocIds(docsToProcess.map((d) => d.id));
        const parsed = parseGeminiError(new Error(data.error || 'Job card extraction failed.'));
        const isQuota = resp.status === 429 || data.code === 'QUOTA_EXHAUSTED' || parsed.isQuotaError;
        setExtractionIsQuota(isQuota);
        setExtractionIsDailyQuota(Boolean(data.isDailyQuota) || parsed.isDailyQuota);
        throw new Error(parsed.userMessage);
      }

      const extractionItems: Array<{ sourceDocument: string; result: JobCardExtractionResponse }> =
        (data.results || []).map(
          (r: { fileName: string; result: JobCardExtractionResponse }) => ({
            sourceDocument: r.fileName,
            result: r.result,
          })
        );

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
    setDateRecords([]);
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
    if (!day || !month || !year) return;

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

    // Pre-generation 3-point validation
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
        result.qualityReport.addressOverflowWarning
      ) {
        setPdfGenError(
          !result.qualityReport.addressReplaced || result.qualityReport.addressOverflowWarning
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
        selectedYear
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
    } catch {
      setPdfGenError('ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED.');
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
    setAddressConfirmed(false);
    setPdfGenError('');
  };

  const handleSaveMappedFields = (updated: {
    addressField: PdfFieldBox | null;
    locationField: PdfFieldBox | null;
    monthField: PdfFieldBox | null;
  }) => {
    setTemplateLayout((prev) =>
      prev
        ? {
            ...prev,
            addressField: updated.addressField ?? prev.addressField,
            locationField: updated.locationField ?? prev.locationField,
            monthField: updated.monthField ?? prev.monthField,
            detectionWarnings: prev.detectionWarnings.filter(
              (w) =>
                (!updated.addressField || !w.toLowerCase().includes('address')) &&
                (!updated.locationField || !w.toLowerCase().includes('location')) &&
                (!updated.monthField || !w.toLowerCase().includes('month'))
            ),
          }
        : prev
    );
    setMapperModalOpen(false);
    setPdfGenError('');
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
        c.fullAddress.toLowerCase().includes(q)
      );
    });

    return (
      <div className="max-w-5xl space-y-6">
        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6">
          <p className="text-xs font-semibold tracking-wide text-[#059669] uppercase">
            Sharp Pest Control Services
          </p>
          <h2 className="text-xl font-bold text-[#172B4D] mt-1">PREPARE MONTHLY ATTENDANCE</h2>
          <p className="text-sm text-slate-600 mt-1">
            Select the reporting month, upload the original company attendance format, match the customer location, and upload handwritten job cards.
          </p>
        </div>

        {/* A. SELECT MONTH */}
        <section className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#172B4D]">A. Select Month</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
            <div>
              <label htmlFor="select-month" className="block text-xs font-semibold text-slate-600 mb-1.5">
                Reporting Month
              </label>
              <select
                id="select-month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm border border-[#C0C7D1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="select-year" className="block text-xs font-semibold text-slate-600 mb-1.5">
                Reporting Year
              </label>
              <select
                id="select-year"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm border border-[#C0C7D1] rounded-lg bg-white font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
              >
                {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* B. UPLOAD ATTENDANCE TEMPLATE */}
        <section className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#172B4D]">
                B. Upload Original Attendance Format
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Master PDF or image template (PDF, PNG, JPG, JPEG). Logos, borders, tables, and signatures are preserved intact.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadSampleTemplate}
              className="px-3.5 py-2 text-xs font-semibold text-[#123B78] bg-[#EBF1FA] border border-[#123B78]/20 rounded-lg hover:bg-[#dce7f7] whitespace-nowrap self-start"
            >
              Load Sample Company PDF
            </button>
          </div>

          <input
            ref={templateInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            onChange={handleTemplateUpload}
            className="hidden"
            id="upload-original-template"
          />

          <div className="flex flex-col md:flex-row gap-4 items-start">
            <button
              type="button"
              onClick={() => templateInputRef.current?.click()}
              className="w-full md:w-72 border-2 border-dashed border-[#C0C7D1] hover:border-[#123B78] rounded-xl p-5 text-center transition-colors bg-[#F4F6FA]/60"
            >
              <Upload className="w-6 h-6 text-[#123B78] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#172B4D]">
                {templateLoading
                  ? 'Inspecting PDF...'
                  : templateFileName
                    ? 'Replace Original Format'
                    : 'Upload Original Attendance Format'}
              </p>
              <p className="text-xs text-slate-500 mt-1">Accepts PDF, PNG, JPG, JPEG</p>
            </button>

            {templateLayout && (
              <div className="flex-1 w-full border border-[#C0C7D1]/80 rounded-xl p-4 bg-[#F4F6FA]/50 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCheck2 className="w-4 h-4 text-[#059669] shrink-0" />
                    <span className="text-sm font-semibold text-[#172B4D] truncate">
                      {templateFileName}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-600 shrink-0">
                    {Math.round(templateLayout.pageWidth)}×{Math.round(templateLayout.pageHeight)} pt ({templateLayout.orientation})
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                  <div className="bg-white border border-[#C0C7D1]/60 rounded-lg p-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-slate-500">Location: (Customer)</p>
                      <p
                        className={`font-semibold mt-0.5 truncate ${
                          templateLayout.locationField ? 'text-[#059669]' : 'text-amber-700'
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
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#123B78] bg-[#EBF1FA] rounded hover:bg-[#dce7f7] shrink-0"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>{templateLayout.locationField ? 'Adjust' : 'Map'}</span>
                    </button>
                  </div>

                  <div className="bg-white border border-[#C0C7D1]/60 rounded-lg p-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-slate-500">Heading Month</p>
                      <p
                        className={`font-semibold mt-0.5 truncate ${
                          templateLayout.monthField ? 'text-[#059669]' : 'text-amber-700'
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
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#123B78] bg-[#EBF1FA] rounded hover:bg-[#dce7f7] shrink-0"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>{templateLayout.monthField ? 'Adjust' : 'Map'}</span>
                    </button>
                  </div>

                  <div className="bg-white border border-[#C0C7D1]/60 rounded-lg p-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-slate-500">Address Field</p>
                      <p
                        className={`font-semibold mt-0.5 truncate ${
                          templateLayout.addressField ? 'text-[#059669]' : 'text-amber-700'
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
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#123B78] bg-[#EBF1FA] rounded hover:bg-[#dce7f7] shrink-0"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>{templateLayout.addressField ? 'Adjust' : 'Map'}</span>
                    </button>
                  </div>

                  <div className="bg-white border border-[#C0C7D1]/60 rounded-lg p-2.5">
                    <p className="text-slate-500">Calendar Columns</p>
                    <p className="font-semibold text-[#059669] mt-0.5 font-mono tabular-nums">
                      {templateLayout.dayCells.length} day cells mapped
                    </p>
                  </div>
                </div>

                {templateLayout.pageCount > 1 && templateBytes && (
                  <div className="flex items-center gap-2 pt-1">
                    <label htmlFor="target-page-select" className="text-xs font-semibold text-slate-600">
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
                          Number(e.target.value)
                        );
                      }}
                      className="px-2.5 py-1 text-xs border border-[#C0C7D1] rounded-md bg-white"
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
                  <p className="text-xs text-amber-700">
                    {templateLayout.detectionWarnings.join(' ')}
                  </p>
                )}
              </div>
            )}
          </div>
          {templateError && <p className="text-sm text-red-600">{templateError}</p>}
        </section>

        {/* C. SELECT CUSTOMER / ENTER LOCATION */}
        <section className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#172B4D]">
            C. Select Customer / Enter Location
          </h3>

          <div className="relative">
            <label htmlFor="location-search-input" className="block text-xs font-semibold text-slate-600 mb-1.5">
              Type or select a saved customer location (e.g. Ambattur Factory)
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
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
                placeholder="Search or enter branch / factory location..."
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
              />
            </div>

            {showDropdown && filteredDropdown.length > 0 && (
              <div className="mt-1 border border-[#C0C7D1] rounded-lg bg-white shadow-lg max-h-56 overflow-y-auto divide-y divide-[#C0C7D1]/40">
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
                    className="w-full px-4 py-2.5 text-left hover:bg-[#F4F6FA] transition-colors flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#172B4D]">
                        {c.locationName}{' '}
                        <span className="font-normal text-slate-500">· {c.customerName}</span>
                      </p>
                      <p className="text-xs text-slate-500 truncate">{c.fullAddress}</p>
                    </div>
                    <span className="text-xs font-mono text-slate-400 shrink-0">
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
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#059669]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Matched Registered Customer &amp; Address</span>
                    </div>
                    <p className="text-sm font-bold text-[#172B4D] mt-1">
                      {effectiveCustomer.customerName} — {effectiveCustomer.locationName}
                    </p>
                    <p className="text-sm text-slate-700 mt-0.5">{effectiveCustomer.fullAddress}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLocationId(null);
                      setLocationQuery('');
                      setAddressConfirmed(false);
                      setPdfGenError('');
                      setShowDropdown(true);
                    }}
                    className="text-xs font-medium text-slate-600 hover:text-[#172B4D] underline self-start"
                  >
                    Change
                  </button>
                </div>
              ) : locationMatch.status === 'ambiguous' ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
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
                        className="w-full text-left p-2.5 bg-white border border-amber-200 rounded-lg hover:bg-[#F4F6FA] flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-[#172B4D]">
                            {cand.customer.customerName} — {cand.customer.locationName}
                          </p>
                          <p className="text-xs text-slate-600">{cand.customer.fullAddress}</p>
                        </div>
                        <span className="text-xs font-mono font-semibold text-[#123B78] shrink-0">
                          {Math.round(cand.score * 100)}% match
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-red-900">
                        Location not found in Customer Directory. Please add or select the correct location.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewLocName(locationQuery.trim());
                      setQuickAddOpen(true);
                    }}
                    className="px-3.5 py-2 bg-[#123B78] text-white text-xs font-semibold rounded-lg hover:bg-[#0D2B59] whitespace-nowrap self-start"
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
              className="border border-[#C0C7D1] rounded-xl p-4 bg-[#F4F6FA] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[#172B4D]">Save New Customer Location</h4>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  aria-label="Cancel quick add location"
                  className="text-slate-500 hover:text-[#172B4D]"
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
                  className="px-3 py-2 text-sm bg-white border border-[#C0C7D1] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={newLocName}
                  onChange={(e) => setNewLocName(e.target.value)}
                  placeholder="Location Name *"
                  className="px-3 py-2 text-sm bg-white border border-[#C0C7D1] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={newFullAddr}
                  onChange={(e) => setNewFullAddr(e.target.value)}
                  placeholder="Full Registered Address *"
                  className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-[#C0C7D1] rounded-lg"
                />
                <input
                  type="text"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="City"
                  className="px-3 py-2 text-sm bg-white border border-[#C0C7D1] rounded-lg"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newState}
                    onChange={(e) => setNewState(e.target.value)}
                    placeholder="State"
                    className="px-3 py-2 text-sm bg-white border border-[#C0C7D1] rounded-lg"
                  />
                  <input
                    type="text"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="PIN Code"
                    className="px-3 py-2 text-sm bg-white border border-[#C0C7D1] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#059669] text-white text-xs font-semibold rounded-lg hover:bg-emerald-700"
                >
                  Save &amp; Select Location
                </button>
              </div>
            </form>
          )}
        </section>

        {/* D. UPLOAD HANDWRITTEN JOB CARDS */}
        <section className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#172B4D]">D. Upload Monthly Job Cards</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload handwritten pest-control job cards (PDF, PNG, JPG, JPEG). Multiple files supported with automatic duplicate detection.
              </p>
            </div>
            <button
              type="button"
              onClick={handleProceedManualEntry}
              className="text-xs font-semibold text-[#123B78] hover:underline whitespace-nowrap self-start"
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
            onClick={() => jobCardInputRef.current?.click()}
            className="w-full border-2 border-dashed border-[#C0C7D1] hover:border-[#123B78] rounded-xl p-6 text-center transition-colors bg-[#F4F6FA]/60"
          >
            <Upload className="w-6 h-6 text-[#123B78] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#172B4D]">Upload Monthly Job Cards</p>
            <p className="text-xs text-slate-500 mt-1">
              Select one or multiple job card scans or PDFs
            </p>
          </button>

          {jobCardNotice && (
            <p className="text-xs text-amber-700 font-medium">{jobCardNotice}</p>
          )}

          {jobCards.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {jobCards.map((jc) => (
                <div
                  key={jc.id}
                  className="border border-[#C0C7D1] rounded-lg p-3 flex items-center justify-between gap-3 bg-white"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {jc.mimeType.startsWith('image/') ? (
                      <img
                        src={jc.dataUrl}
                        alt={jc.fileName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded object-cover border border-[#C0C7D1]/60 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded bg-[#EBF1FA] flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-[#123B78]" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#172B4D] truncate">{jc.fileName}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        {Math.round(jc.sizeBytes / 1024)} KB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setJobCards((prev) => prev.filter((item) => item.id !== jc.id))}
                    aria-label={`Remove ${jc.fileName}`}
                    className="p-1.5 text-slate-500 hover:text-red-600 rounded-md"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* E. PREPARE ATTENDANCE REPORT */}
        <section className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 space-y-4">
          {extractionError && (
            <div
              role="alert"
              className={`rounded-xl border p-4 flex items-start gap-3 ${
                extractionIsQuota
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {extractionIsQuota ? (
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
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
              {progressText ? (
                <p className="text-sm text-[#123B78] font-medium">{progressText}</p>
              ) : (
                <p className="text-sm text-slate-600">
                  Ready to extract present dates, verify month &amp; address, and prepare the original-format PDF.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {extractionError && jobCards.length > 0 && (
                <button
                  type="button"
                  onClick={handleProceedManualEntry}
                  disabled={processing}
                  className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-bold text-white bg-[#059669] rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap"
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
                  className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-semibold text-[#123B78] border border-[#123B78] rounded-lg hover:bg-[#EBF1FA] whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry Failed</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handlePrepareAttendanceReport(false)}
                disabled={processing}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-[#123B78] text-white text-sm font-bold rounded-lg hover:bg-[#0D2B59] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <span>{processing ? 'PROCESSING JOB CARDS...' : 'PREPARE ATTENDANCE REPORT'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
        {addressMapperModal}
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: SIMPLE VERIFICATION SCREEN
  // =========================================================================
  if (stage === 'verify' && effectiveCustomer) {
    const confirmedCount = getUniqueConfirmedDays(dateRecords, selectedMonth, selectedYear).length;
    const unverifiedCount = dateRecords.filter((r) => r.status === 'Requires Verification').length;

    return (
      <div className="max-w-5xl space-y-6">
        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#059669]">
              Step 2 · Verification Before Final PDF Generation
            </p>
            <h2 className="text-xl font-bold text-[#172B4D] mt-1">
              Verify Attendance Details &amp; Present Dates
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setStage('input')}
            className="px-4 py-2 text-xs font-semibold text-[#172B4D] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA] self-start"
          >
            ← Back to Inputs
          </button>
        </div>

        {/* Pre-Generation 3-Field Preview & Confirmation */}
        <section
          aria-label="Pre-Generation Address Preview"
          className="bg-white border-2 border-[#123B78]/25 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#C0C7D1]/60 pb-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[#123B78]">
                Pre-Generation PDF Replacement Preview
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Single source of truth from Customer &amp; Location Directory (Location ID:{' '}
                <span className="font-mono text-[#172B4D]">
                  {validatedMapping?.locationId ?? effectiveCustomer.id}
                </span>
                )
              </p>
            </div>
            <button
              type="button"
              id="stage2-map-address-btn"
              onClick={() => openFieldMapper('address')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#123B78] bg-[#EBF1FA] border border-[#123B78]/20 rounded-lg hover:bg-[#dce7f7] self-start"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Map / Adjust PDF Field Boxes</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                LOCATION: (CUSTOMER NAME)
              </p>
              <p id="preview-location-customer" className="font-bold text-[#172B4D] mt-0.5">
                {validatedMapping?.customerName ?? effectiveCustomer.customerName}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Prints after &quot;Location:&quot;
              </p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                HEADING (AFTER MONTH OF):
              </p>
              <p id="preview-heading-month" className="font-bold text-[#123B78] mt-0.5">
                {MONTHS[selectedMonth - 1].toUpperCase()} {selectedYear}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Same line, original font</p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                SELECTED LOCATION:
              </p>
              <p className="font-bold text-[#059669] mt-0.5">
                {validatedMapping?.locationName ?? effectiveCustomer.locationName}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Appended to saved address</p>
            </div>
            <div>
              <label
                htmlFor="verify-employee-name"
                className="block text-xs font-bold uppercase tracking-wide text-slate-500 mb-1"
              >
                EMPLOYEE / PCO:
              </label>
              <input
                id="verify-employee-name"
                type="text"
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25"
              />
            </div>
          </div>

          <div className="bg-[#F4F6FA] border border-[#C0C7D1]/70 rounded-lg p-3.5 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              ADDRESS TO BE PRINTED (DIRECTORY ADDRESS + LOCATION NAME):
            </p>
            <p
              id="preview-address-to-print"
              className="text-sm font-semibold text-[#172B4D] break-words"
            >
              {validatedMapping?.pdfAddress ?? effectiveCustomer.fullAddress}
            </p>
            {templateLayout?.addressField?.originalText && (
              <p className="text-xs text-slate-500">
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
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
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
                className="px-3 py-1 bg-[#123B78] text-white font-semibold rounded"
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
              className="mt-0.5 w-4 h-4 accent-[#059669] rounded border-[#C0C7D1]"
            />
            <span className="text-xs font-semibold text-[#172B4D]">
              I confirm: (1) Customer Name prints after &quot;Location:&quot;, (2) Month &amp; Year print after &quot;MONTH OF&quot; on the same line, and (3) Registered Address ends with the selected Location Name.
            </span>
          </label>
        </section>

        {/* Extracted Present Dates Table */}
        <div className="bg-white border border-[#C0C7D1]/80 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#C0C7D1]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#172B4D]">EXTRACTED PRESENT DATES</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {confirmedCount} confirmed date(s) will be marked with &quot;P&quot; ·{' '}
                {unverifiedCount > 0 ? `${unverifiedCount} require manual review` : 'All dates verified'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {jobCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setEvidenceDoc(jobCards[0])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#172B4D] border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA]"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View Handwritten Evidence</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRunDeepReconciliation}
                disabled={reconcileLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#123B78] bg-[#EBF1FA] border border-[#123B78]/20 rounded-lg hover:bg-[#dce7f7]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{reconcileLoading ? 'Auditing...' : 'Run Deep Verification Audit'}</span>
              </button>
            </div>
          </div>

          {reconcileNote && (
            <div className="px-6 py-3 bg-[#F4F6FA] border-b border-[#C0C7D1]/50 text-xs text-[#172B4D] whitespace-pre-wrap">
              {reconcileNote}
            </div>
          )}

          {jobCards.length > 0 && dateRecords.length === 0 && (
            <div className="px-6 py-3 bg-[#EBF1FA] border-b border-[#123B78]/20 text-xs text-[#123B78] flex flex-wrap items-center justify-between gap-2">
              <span>
                Your {jobCards.length} uploaded job card(s) are available for side-by-side review. Open{' '}
                <strong>View Handwritten Evidence</strong> to read service dates and add them below.
              </span>
              <button
                type="button"
                onClick={() => setEvidenceDoc(jobCards[0])}
                className="font-semibold underline hover:text-[#0D2B59]"
              >
                Open Card Preview
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA] text-xs font-semibold text-slate-600 border-b border-[#C0C7D1]/60">
                  <th className="py-3 px-4">Serial Number</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Weekday</th>
                  <th className="py-3 px-4">Source Card</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C0C7D1]/40 text-sm">
                {dateRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No dates added yet. Add present dates below before generating the attendance PDF.
                    </td>
                  </tr>
                ) : (
                  dateRecords.map((rec, index) => (
                    <tr key={rec.id} className="hover:bg-[#F4F6FA]/60">
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#172B4D]">
                        {index + 1}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <input
                            type="date"
                            aria-label={`Edit date ${index + 1}`}
                            value={rec.isoDate}
                            onChange={(e) => handleUpdateRecordDate(rec.id, e.target.value)}
                            className="px-2 py-1 text-xs font-mono border border-[#C0C7D1] rounded bg-white"
                          />
                          <span className="text-xs font-medium text-slate-600">
                            ({rec.displayDate})
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{rec.weekday}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {rec.sourceDocument} (p.{rec.pageNumber})
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleRecordStatus(rec.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                            rec.status === 'Confirmed'
                              ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {rec.status === 'Confirmed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          <span>{rec.status}</span>
                        </button>
                        {rec.notes && (
                          <p className="text-xs text-slate-500 mt-1">{rec.notes}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveRecord(rec.id)}
                          aria-label={`Remove date ${rec.displayDate}`}
                          className="p-1.5 text-slate-500 hover:text-red-600 rounded-md"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {pdfGenError && (
            <div
              role="alert"
              className="mx-6 my-3 rounded-lg border border-red-300 bg-red-50 p-3.5 flex items-start gap-2.5 text-red-900"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p className="text-xs font-bold leading-relaxed">{pdfGenError}</p>
            </div>
          )}

          {/* Add Missing Date Bar */}
          <div className="px-6 py-4 bg-[#F4F6FA] border-t border-[#C0C7D1]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <label htmlFor="manual-date-input" className="text-xs font-semibold text-[#172B4D]">
                Add Missing Date:
              </label>
              <input
                id="manual-date-input"
                type="date"
                value={newManualDate}
                onChange={(e) => setNewManualDate(e.target.value)}
                className="px-3 py-1.5 text-sm border border-[#C0C7D1] rounded-lg bg-white font-mono"
              />
              <button
                type="button"
                onClick={handleAddManualDate}
                disabled={!newManualDate}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#123B78] bg-white border border-[#C0C7D1] rounded-lg hover:bg-[#EBF1FA] disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Date</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleApproveAndGeneratePdf}
              disabled={generatingPdf || confirmedCount === 0}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#059669] text-white text-sm font-bold rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{generatingPdf ? 'GENERATING ORIGINAL PDF...' : 'APPROVE & GENERATE PDF'}</span>
            </button>
          </div>
        </div>

        {/* Handwritten Evidence Drawer */}
        {evidenceDoc && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172B4D]/60">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Handwritten job card evidence"
              className="bg-white border border-[#C0C7D1] rounded-xl max-w-3xl w-full p-6 shadow-xl max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#C0C7D1]/50">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-[#172B4D]">
                    Handwritten Job Card Evidence
                  </h4>
                  <select
                    aria-label="Select uploaded job card"
                    value={evidenceDoc.id}
                    onChange={(e) => {
                      const next = jobCards.find((j) => j.id === e.target.value);
                      if (next) setEvidenceDoc(next);
                    }}
                    className="px-2 py-1 text-xs border border-[#C0C7D1] rounded"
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
                  className="p-1.5 text-slate-500 hover:text-[#172B4D]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-4 flex-1 overflow-auto bg-[#F4F6FA] rounded-lg p-4 flex items-center justify-center">
                {evidenceDoc.mimeType.startsWith('image/') ? (
                  <img
                    src={evidenceDoc.dataUrl}
                    alt={evidenceDoc.fileName}
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded border border-[#C0C7D1]"
                  />
                ) : (
                  <p className="text-sm text-slate-600">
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
    <div className="max-w-5xl space-y-6">
      <div className="bg-white border border-emerald-300 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg sm:text-xl font-bold text-[#172B4D] break-words">
              ATTENDANCE REPORT GENERATED SUCCESSFULLY.
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 font-mono break-all">
              {generatedReport?.filename}
            </p>
          </div>
        </div>
      </div>

      {generatedReport && qualityReport && (
        <>
          <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Customer Name</p>
              <p className="font-semibold text-[#172B4D] mt-0.5">{generatedReport.customerName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Location</p>
              <p className="font-semibold text-[#123B78] mt-0.5">{generatedReport.locationName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Month</p>
              <p className="font-semibold text-[#172B4D] mt-0.5">{generatedReport.month}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Year</p>
              <p className="font-semibold text-[#172B4D] mt-0.5 font-mono tabular-nums">
                {generatedReport.year}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total Present Dates</p>
              <p className="font-bold text-[#059669] mt-0.5 font-mono tabular-nums">
                {generatedReport.presentDatesCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">PDF Validation Status</p>
              <p
                className={`font-bold mt-0.5 ${
                  generatedReport.validationStatus === 'Passed'
                    ? 'text-[#059669]'
                    : 'text-amber-700'
                }`}
              >
                {generatedReport.validationStatus}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setPreviewModalOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#172B4D] bg-white border border-[#C0C7D1] rounded-lg hover:bg-[#F4F6FA]"
            >
              <Eye className="w-4 h-4 text-[#123B78]" />
              <span>PREVIEW REPORT</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadGeneratedPdf}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-white bg-[#123B78] rounded-lg hover:bg-[#0D2B59]"
            >
              <Download className="w-4 h-4" />
              <span>DOWNLOAD PDF</span>
            </button>

            <button
              type="button"
              onClick={handleResetWorkflow}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
            >
              <RotateCcw className="w-4 h-4" />
              <span>PREPARE ANOTHER ATTENDANCE REPORT</span>
            </button>
          </div>

          {/* Quality Control Comparison & Checklist */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#172B4D]">PDF Quality Control Checks</h3>
              <div className="divide-y divide-[#C0C7D1]/40">
                {qualityReport.checks.map((chk) => (
                  <div key={chk.id} className="py-2.5 flex items-start gap-2.5">
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="text-xs font-semibold text-[#172B4D]">{chk.label}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{chk.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 bg-white border border-[#C0C7D1]/80 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#172B4D]">
                  Original vs. Generated PDF Comparison
                </h3>
                <div className="flex items-center gap-1 p-1 bg-[#F4F6FA] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCompareTab('generated')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md ${
                      compareTab === 'generated'
                        ? 'bg-white text-[#123B78] shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Generated PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareTab('original')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md ${
                      compareTab === 'original'
                        ? 'bg-white text-[#123B78] shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Original Template
                  </button>
                </div>
              </div>

              <div className="bg-[#F4F6FA] rounded-lg p-3 border border-[#C0C7D1]/60 flex items-center justify-center">
                {compareTab === 'generated' && generatedPreviewImg ? (
                  <img
                    src={generatedPreviewImg}
                    alt="Generated Attendance PDF Preview"
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded border border-[#C0C7D1] bg-white"
                  />
                ) : compareTab === 'original' &&
                  templatePreviews[templateLayout?.targetPageIndex ?? 0] ? (
                  <img
                    src={templatePreviews[templateLayout?.targetPageIndex ?? 0]}
                    alt="Original Master Attendance PDF Preview"
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded border border-[#C0C7D1] bg-white"
                  />
                ) : (
                  <p className="text-xs text-slate-500 py-8">Preview image unavailable.</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {previewModalOpen && generatedPreviewImg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172B4D]/60">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Full attendance report preview"
            className="bg-white border border-[#C0C7D1] rounded-xl max-w-5xl w-full p-6 shadow-xl max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#C0C7D1]/50">
              <h3 className="text-sm font-bold text-[#172B4D]">{generatedReport?.filename}</h3>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                aria-label="Close full report preview"
                className="p-1.5 text-slate-500 hover:text-[#172B4D]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 flex-1 overflow-auto bg-[#F4F6FA] rounded-lg p-4 flex items-center justify-center">
              <img
                src={generatedPreviewImg}
                alt="Generated Attendance Report Full Preview"
                referrerPolicy="no-referrer"
                className="max-w-full rounded border border-[#C0C7D1] bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
