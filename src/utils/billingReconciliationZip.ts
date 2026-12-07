import JSZip from 'jszip';
import { GeneratedReportRecord } from '../types/attendance';
import { escapeCsvCell } from './directoryCsv';

export const RECONCILIATION_CSV_HEADERS = [
  'Report No.',
  'Customer Name',
  'Location',
  'Employee / PCO',
  'Month',
  'Year',
  'Total Present Days',
  'Present Dates',
  'Validation Status',
  'PDF Filename',
  'Generated Date',
] as const;

export function formatReportNumber(
  report: GeneratedReportRecord,
  indexInAll: number,
  totalReports: number
): string {
  const safeIndex = indexInAll >= 0 ? indexInAll : 0;
  const num = String(Math.max(1, totalReports - safeIndex)).padStart(3, '0');
  return `SHP-${report.year}-${num}`;
}

export function resolveSelectedReports(
  allReports: GeneratedReportRecord[],
  filteredReports: GeneratedReportRecord[],
  selectedIds: string[]
): GeneratedReportRecord[] {
  if (selectedIds.length > 0) {
    const selectedSet = new Set(selectedIds);
    return allReports.filter((report) => selectedSet.has(report.id));
  }
  return filteredReports;
}

export function formatBillingZipFilename(
  targets: GeneratedReportRecord[],
  date: Date = new Date()
): string {
  if (targets.length > 0) {
    const periods = new Set(
      targets.map(
        (r) => `${r.month.trim().toUpperCase()}_${String(r.year)}`
      )
    );
    if (periods.size === 1) {
      const [singlePeriod] = Array.from(periods);
      const safePeriod = singlePeriod.replace(/[^A-Z0-9_]/g, '_');
      return `SHARP_BILLING_RECONCILIATION_${safePeriod}.zip`;
    }
  }
  const isoDay = date.toISOString().slice(0, 10);
  return `SHARP_BILLING_RECONCILIATION_${isoDay}.zip`;
}

export function deduplicateZipFilename(
  rawFilename: string,
  usedNames: Set<string>
): string {
  const cleanName = rawFilename.trim() || 'attendance_report.pdf';
  if (!usedNames.has(cleanName)) {
    usedNames.add(cleanName);
    return cleanName;
  }

  const dotIdx = cleanName.lastIndexOf('.');
  const base = dotIdx > 0 ? cleanName.slice(0, dotIdx) : cleanName;
  const ext = dotIdx > 0 ? cleanName.slice(dotIdx) : '';

  let counter = 2;
  let candidate = `${base} (${counter})${ext}`;
  while (usedNames.has(candidate)) {
    counter += 1;
    candidate = `${base} (${counter})${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

export function buildReconciliationSummaryCsv(
  targets: GeneratedReportRecord[],
  allReports: GeneratedReportRecord[]
): string {
  const headerLine = RECONCILIATION_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  let grandTotalPresentDays = 0;

  const dataLines = targets.map((rep) => {
    const originalIdx = allReports.findIndex((r) => r.id === rep.id);
    const reportNo = formatReportNumber(rep, originalIdx, allReports.length);
    grandTotalPresentDays += rep.presentDatesCount;

    return [
      reportNo,
      rep.customerName,
      rep.locationName,
      rep.employeeName,
      rep.month,
      rep.year,
      rep.presentDatesCount,
      rep.presentDays.join(' | '),
      rep.validationStatus === 'Passed' ? 'Completed' : 'Needs Review',
      rep.filename,
      rep.createdAt ? rep.createdAt.slice(0, 10) : '',
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',');
  });

  const totalsLine = [
    'TOTAL',
    `${targets.length} Report(s)`,
    '',
    '',
    '',
    '',
    grandTotalPresentDays,
    '',
    '',
    '',
    '',
  ]
    .map((cell) => escapeCsvCell(cell))
    .join(',');

  return [headerLine, ...dataLines, totalsLine].join('\r\n');
}

export interface BillingZipResult {
  blob: Blob;
  zipFilename: string;
  reportCount: number;
  totalPresentDays: number;
}

export async function buildBillingReconciliationZip(params: {
  targets: GeneratedReportRecord[];
  allReports: GeneratedReportRecord[];
  getPdfBytes: (report: GeneratedReportRecord) => Promise<Uint8Array>;
  date?: Date;
}): Promise<BillingZipResult> {
  const { targets, allReports, getPdfBytes, date = new Date() } = params;
  if (targets.length === 0) {
    throw new Error('Select at least one report to bundle for billing reconciliation.');
  }

  const zip = new JSZip();
  const usedNames = new Set<string>(['BILLING_RECONCILIATION_SUMMARY.csv']);
  let totalPresentDays = 0;

  for (const report of targets) {
    const bytes = await getPdfBytes(report);
    const entryName = deduplicateZipFilename(report.filename, usedNames);
    zip.file(entryName, bytes);
    totalPresentDays += report.presentDatesCount;
  }

  const summaryCsv = buildReconciliationSummaryCsv(targets, allReports);
  zip.file('BILLING_RECONCILIATION_SUMMARY.csv', summaryCsv);

  const blob = await zip.generateAsync({ type: 'blob' });
  const zipFilename = formatBillingZipFilename(targets, date);

  return {
    blob,
    zipFilename,
    reportCount: targets.length,
    totalPresentDays,
  };
}
