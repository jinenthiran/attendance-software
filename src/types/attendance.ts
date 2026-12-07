export type NavSection =
  | 'dashboard'
  | 'prepare'
  | 'analyzer'
  | 'directory'
  | 'locations'
  | 'site3d'
  | 'templates'
  | 'reports'
  | 'history'
  | 'settings';

export interface CustomerLocation {
  id: string;
  customerName: string;
  locationName: string;
  fullAddress: string;
  city: string;
  state: string;
  pinCode: string;
  customerCode?: string;
  status: 'Active' | 'Inactive';
  createdAt?: string;
  updatedAt?: string;
}

export interface LocationMatchCandidate {
  customer: CustomerLocation;
  score: number;
  matchType: 'exact' | 'partial' | 'fuzzy' | 'semantic';
  reason: string;
}

export interface LocationMatchResult {
  status: 'exact' | 'ambiguous' | 'suggested' | 'not_found';
  bestMatch: CustomerLocation | null;
  candidates: LocationMatchCandidate[];
  message: string;
}

export interface ExtractedDateRecord {
  id: string;
  rawText: string;
  isoDate: string; // YYYY-MM-DD
  day: number;
  month: number;
  year: number;
  displayDate: string; // DD-MMM-YYYY
  weekday: string;
  sourceDocument: string;
  pageNumber: number;
  confidence: number; // 0 to 1
  status: 'Confirmed' | 'Requires Verification';
  inSelectedMonth: boolean;
  isDuplicate: boolean;
  technicianName?: string;
  inTime?: string;
  outTime?: string;
  notes?: string;
}

export interface JobCardDocumentInput {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  hash: string;
  dataUrl: string;
  base64Data: string;
}

export interface JobCardExtractionResponse {
  customerNameDetected: string;
  locationNameDetected: string;
  technicianNameDetected: string;
  monthDetected: number | null;
  yearDetected: number | null;
  dates: Array<{
    rawDate: string;
    day: number | null;
    month: number | null;
    year: number | null;
    pageNumber: number;
    confidence: number;
    unclearHandwriting: boolean;
    inTime?: string;
    outTime?: string;
    notes?: string;
  }>;
  warnings: string[];
}

export interface PdfFieldBox {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  originalText: string;
  isBold?: boolean;
  fontFamily?: 'sans' | 'serif';
  maxWidth?: number;
  maxLines?: number;
  textAlign?: 'left' | 'center' | 'right';
  maskBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  backgroundColor?: {
    r: number;
    g: number;
    b: number;
  };
  textColor?: {
    r: number;
    g: number;
    b: number;
  };
  headingMode?: 'after_month_of' | 'full_month';
}

export interface ValidatedAddressMapping {
  customerId: string;
  locationId: string;
  customerName: string;
  locationName: string;
  savedAddress: string;
  pdfAddress: string;
  fullAddress: string;
}

export interface PdfDayCellCoord {
  day: number;
  pageIndex: number;
  x: number;
  y: number;
  cellWidth: number;
  cellHeight: number;
  fontSize: number;
  headerY?: number;
  headerHeight?: number;
  colLeftX?: number;
  colRightX?: number;
}

export interface PdfCalendarTableMeta {
  layoutType: 'horizontal_register' | 'monthly_grid';
  maxTemplateDays: number;
  headerY: number;
  headerHeight: number;
  markRowY: number;
  markRowHeight: number;
  gridLeftX: number;
  gridRightX: number;
  headerFontSize: number;
  isBoldHeader: boolean;
  colWidth: number;
  weekdayRowY?: number;
  headerBgColor?: {
    r: number;
    g: number;
    b: number;
  };
  cellBgColor?: {
    r: number;
    g: number;
    b: number;
  };
}

export interface PdfTemplateLayout {
  pageCount: number;
  targetPageIndex: number;
  pageWidth: number;
  pageHeight: number;
  orientation: 'portrait' | 'landscape';
  isScannedOrImage: boolean;
  monthField: PdfFieldBox | null;
  addressField: PdfFieldBox | null;
  customerNameField: PdfFieldBox | null;
  locationField: PdfFieldBox | null;
  employeeField: PdfFieldBox | null;
  dayCells: PdfDayCellCoord[];
  calendarTable?: PdfCalendarTableMeta | null;
  rawTextPreview: string;
  detectionWarnings: string[];
}

export interface AttendanceTemplateRecord {
  id: string;
  name: string;
  fileName: string;
  fileType: string;
  pageWidth: number;
  pageHeight: number;
  pageCount: number;
  orientation: 'portrait' | 'landscape';
  detectedMonthLabel?: string;
  detectedAddressSnippet?: string;
  detectedDayColumnsCount: number;
  savedLayout?: PdfTemplateLayout;
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QualityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  severity: 'critical' | 'warning';
}

export interface PdfQualityReport {
  overallPassed: boolean;
  originalWidth: number;
  originalHeight: number;
  generatedWidth: number;
  generatedHeight: number;
  orientationPreserved: boolean;
  pageCountPreserved: boolean;
  monthReplaced: boolean;
  locationCustomerReplaced?: boolean;
  addressReplaced: boolean;
  addressOverflowWarning: boolean;
  addressVerifiedInPdf?: boolean;
  addressVerificationDetail?: string;
  markedDaysCount: number;
  calendarDaysCount?: number;
  dateColumnsCount?: number;
  removedInvalidColumns?: number[];
  calendarValidated?: boolean;
  checks: QualityCheckItem[];
}

export interface GeneratedReportRecord {
  id: string;
  customerName: string;
  locationName: string;
  fullAddress: string;
  employeeName: string;
  month: string;
  year: number;
  presentDatesCount: number;
  presentDays: string[];
  filename: string;
  validationStatus: 'Passed' | 'Needs Review';
  templateName: string;
  createdAt: string;
  pdfBytesBase64?: string;
}

export interface ProcessingHistoryItem {
  id: string;
  action: string;
  customerName: string;
  locationName: string;
  monthLabel: string;
  documentsProcessed: number;
  datesExtracted: number;
  status: 'Completed' | 'Warning' | 'Failed';
  notes: string;
  createdAt: string;
}

export interface AppSettings {
  companyName: string;
  defaultTechnician: string;
  fuzzyMatchThreshold: number;
  companyLogoDataUrl?: string;
  defaultTemplateId?: string;
  filenameFormat?: string;
  processingConcurrency?: number;
  retryAttempts?: number;
  autoVerifyHighConfidence?: boolean;
}
