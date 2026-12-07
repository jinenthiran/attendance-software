import { GeneratedReportRecord } from '../types/attendance';
import { MONTHS } from './dateVerifier';

export interface MonthlyAttendanceTrendPoint {
  monthKey: string; // YYYY-MM
  shortLabel: string; // e.g. "Nov 26"
  fullLabel: string; // e.g. "November 2026"
  totalAttendance: number;
  missingRecords: number;
  reportCount: number;
}

function resolveMonthIndex(monthName: string): number | null {
  const normalized = monthName.trim().toLowerCase();
  if (!normalized) return null;

  const exactIdx = MONTHS.findIndex((m) => m.toLowerCase() === normalized);
  if (exactIdx !== -1) return exactIdx;

  const prefixIdx = MONTHS.findIndex((m) => m.toLowerCase().startsWith(normalized.slice(0, 3)));
  return prefixIdx !== -1 ? prefixIdx : null;
}

function resolveReportYearMonth(report: GeneratedReportRecord): { year: number; monthIndex: number } | null {
  const monthIdx = resolveMonthIndex(report.month);
  if (monthIdx !== null && Number.isFinite(report.year) && report.year > 1900) {
    return { year: report.year, monthIndex: monthIdx };
  }

  const parsedCreated = new Date(report.createdAt);
  if (!Number.isNaN(parsedCreated.getTime())) {
    return {
      year: parsedCreated.getFullYear(),
      monthIndex: parsedCreated.getMonth(),
    };
  }

  return null;
}

export function buildSixMonthAttendanceTrend(
  reports: GeneratedReportRecord[],
  anchorMonthName: string,
  anchorYear: number
): MonthlyAttendanceTrendPoint[] {
  const fallbackNow = new Date();
  const parsedAnchorIdx = resolveMonthIndex(anchorMonthName);
  const endMonthIndex = parsedAnchorIdx ?? fallbackNow.getMonth();
  const endYear = Number.isFinite(anchorYear) && anchorYear > 1900 ? anchorYear : fallbackNow.getFullYear();

  const buckets: MonthlyAttendanceTrendPoint[] = [];
  const bucketByKey = new Map<string, MonthlyAttendanceTrendPoint>();

  for (let offset = 5; offset >= 0; offset--) {
    const dt = new Date(endYear, endMonthIndex - offset, 1);
    const yr = dt.getFullYear();
    const mIdx = dt.getMonth();
    const monthKey = `${yr}-${String(mIdx + 1).padStart(2, '0')}`;
    const fullMonth = MONTHS[mIdx];
    const point: MonthlyAttendanceTrendPoint = {
      monthKey,
      shortLabel: `${fullMonth.slice(0, 3)} '${String(yr).slice(-2)}`,
      fullLabel: `${fullMonth} ${yr}`,
      totalAttendance: 0,
      missingRecords: 0,
      reportCount: 0,
    };
    buckets.push(point);
    bucketByKey.set(monthKey, point);
  }

  for (const report of reports) {
    const ym = resolveReportYearMonth(report);
    if (!ym) continue;
    const key = `${ym.year}-${String(ym.monthIndex + 1).padStart(2, '0')}`;
    const target = bucketByKey.get(key);
    if (!target) continue;

    const attendanceCount = Math.max(
      0,
      report.presentDatesCount > 0
        ? report.presentDatesCount
        : Array.isArray(report.presentDays)
          ? report.presentDays.length
          : 0
    );

    const hasMissingData =
      report.validationStatus !== 'Passed' ||
      attendanceCount === 0 ||
      !report.fullAddress?.trim();

    target.reportCount += 1;
    target.totalAttendance += attendanceCount;
    if (hasMissingData) {
      target.missingRecords += 1;
    }
  }

  return buckets;
}
