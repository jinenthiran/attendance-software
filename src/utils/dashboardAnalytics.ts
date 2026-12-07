import {
  GeneratedReportRecord,
  ProcessingHistoryItem,
} from '../types/attendance';
import { MONTHS } from './dateVerifier';

export type AnalyticsTimeframe = '3m' | '6m' | '12m' | 'all';

export interface CustomerDistributionPoint {
  customerName: string;
  shortName: string;
  reportsCount: number;
  attendanceDays: number;
  locationsCount: number;
}

export interface ProcessingPerformanceSummary {
  statusSlices: Array<{
    name: string;
    value: number;
    color: string;
  }>;
  totalOperations: number;
  completedCount: number;
  warningCount: number;
  failedCount: number;
  passedReportsCount: number;
  reviewReportsCount: number;
  successRatePercent: number;
}

export interface MonthlyActivityPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  eventsCount: number;
  documentsProcessed: number;
  datesExtracted: number;
}

export interface EmployeeSummary {
  employeeName: string;
  reportsCount: number;
  totalDaysMarked: number;
  lastCustomerName: string;
  lastLocationName: string;
}

function resolveMonthIdx(monthName: string): number | null {
  const normalized = monthName.trim().toLowerCase();
  if (!normalized) return null;
  const exact = MONTHS.findIndex((m) => m.toLowerCase() === normalized);
  if (exact !== -1) return exact;
  const prefix = MONTHS.findIndex((m) => m.toLowerCase().startsWith(normalized.slice(0, 3)));
  return prefix !== -1 ? prefix : null;
}

function getMonthCountForTimeframe(timeframe: AnalyticsTimeframe): number | null {
  if (timeframe === '3m') return 3;
  if (timeframe === '6m') return 6;
  if (timeframe === '12m') return 12;
  return null;
}

function getAnchorDate(anchorMonthName: string, anchorYear: number): Date {
  const idx = resolveMonthIdx(anchorMonthName);
  const now = new Date();
  const yr = Number.isFinite(anchorYear) && anchorYear > 1900 ? anchorYear : now.getFullYear();
  const m = idx !== null ? idx : now.getMonth();
  return new Date(yr, m + 1, 0, 23, 59, 59, 999);
}

function getStartBoundary(
  anchorMonthName: string,
  anchorYear: number,
  timeframe: AnalyticsTimeframe
): Date | null {
  const months = getMonthCountForTimeframe(timeframe);
  if (months === null) return null;
  const idx = resolveMonthIdx(anchorMonthName);
  const now = new Date();
  const yr = Number.isFinite(anchorYear) && anchorYear > 1900 ? anchorYear : now.getFullYear();
  const m = idx !== null ? idx : now.getMonth();
  return new Date(yr, m - (months - 1), 1, 0, 0, 0, 0);
}

export function filterReportsByPeriod(
  reports: GeneratedReportRecord[],
  timeframe: AnalyticsTimeframe,
  anchorMonthName: string,
  anchorYear: number
): GeneratedReportRecord[] {
  const start = getStartBoundary(anchorMonthName, anchorYear, timeframe);
  if (!start) return reports;
  const end = getAnchorDate(anchorMonthName, anchorYear);

  return reports.filter((r) => {
    const mIdx = resolveMonthIdx(r.month);
    if (mIdx !== null && Number.isFinite(r.year) && r.year > 1900) {
      const reportDate = new Date(r.year, mIdx, 15);
      return reportDate >= start && reportDate <= end;
    }
    const created = new Date(r.createdAt);
    if (Number.isNaN(created.getTime())) return true;
    return created >= start && created <= end;
  });
}

export function filterHistoryByPeriod(
  history: ProcessingHistoryItem[],
  timeframe: AnalyticsTimeframe,
  anchorMonthName: string,
  anchorYear: number
): ProcessingHistoryItem[] {
  const start = getStartBoundary(anchorMonthName, anchorYear, timeframe);
  if (!start) return history;
  const end = getAnchorDate(anchorMonthName, anchorYear);

  return history.filter((item) => {
    const created = new Date(item.createdAt);
    if (Number.isNaN(created.getTime())) return true;
    return created >= start && created <= end;
  });
}

export function buildCustomerDistribution(
  reports: GeneratedReportRecord[],
  limit = 6
): CustomerDistributionPoint[] {
  const map = new Map<
    string,
    {
      customerName: string;
      reportsCount: number;
      attendanceDays: number;
      locations: Set<string>;
    }
  >();

  for (const r of reports) {
    const key = r.customerName.trim() || 'Unknown Customer';
    const existing = map.get(key) ?? {
      customerName: key,
      reportsCount: 0,
      attendanceDays: 0,
      locations: new Set<string>(),
    };
    existing.reportsCount += 1;
    existing.attendanceDays += Math.max(
      0,
      r.presentDatesCount > 0 ? r.presentDatesCount : r.presentDays?.length ?? 0
    );
    if (r.locationName?.trim()) {
      existing.locations.add(r.locationName.trim());
    }
    map.set(key, existing);
  }

  return Array.from(map.values())
    .sort((a, b) => {
      if (b.reportsCount !== a.reportsCount) return b.reportsCount - a.reportsCount;
      return b.attendanceDays - a.attendanceDays;
    })
    .slice(0, limit)
    .map((entry) => ({
      customerName: entry.customerName,
      shortName:
        entry.customerName.length > 16
          ? `${entry.customerName.slice(0, 14).trim()}…`
          : entry.customerName,
      reportsCount: entry.reportsCount,
      attendanceDays: entry.attendanceDays,
      locationsCount: entry.locations.size,
    }));
}

export function buildProcessingPerformance(
  history: ProcessingHistoryItem[],
  reports: GeneratedReportRecord[]
): ProcessingPerformanceSummary {
  let completedCount = 0;
  let warningCount = 0;
  let failedCount = 0;

  for (const h of history) {
    if (h.status === 'Completed') completedCount += 1;
    else if (h.status === 'Warning') warningCount += 1;
    else failedCount += 1;
  }

  let passedReportsCount = 0;
  let reviewReportsCount = 0;
  for (const r of reports) {
    if (r.validationStatus === 'Passed') passedReportsCount += 1;
    else reviewReportsCount += 1;
  }

  const totalOperations = completedCount + warningCount + failedCount;
  const successRatePercent =
    totalOperations > 0
      ? Math.round((completedCount / totalOperations) * 100)
      : reports.length > 0
        ? Math.round((passedReportsCount / reports.length) * 100)
        : 0;

  const statusSlices = [
    { name: 'Completed', value: completedCount, color: '#00B887' },
    { name: 'Warning', value: warningCount, color: '#F59E0B' },
    { name: 'Failed', value: failedCount, color: '#EF4444' },
  ].filter((slice) => slice.value > 0);

  return {
    statusSlices,
    totalOperations,
    completedCount,
    warningCount,
    failedCount,
    passedReportsCount,
    reviewReportsCount,
    successRatePercent,
  };
}

export function buildMonthlyProcessingActivity(
  history: ProcessingHistoryItem[],
  anchorMonthName: string,
  anchorYear: number,
  monthsCount = 6
): MonthlyActivityPoint[] {
  const now = new Date();
  const parsedIdx = resolveMonthIdx(anchorMonthName);
  const endMonthIdx = parsedIdx ?? now.getMonth();
  const endYear = Number.isFinite(anchorYear) && anchorYear > 1900 ? anchorYear : now.getFullYear();
  const span = Math.max(3, Math.min(12, monthsCount));

  const buckets: MonthlyActivityPoint[] = [];
  const byKey = new Map<string, MonthlyActivityPoint>();

  for (let offset = span - 1; offset >= 0; offset--) {
    const dt = new Date(endYear, endMonthIdx - offset, 1);
    const yr = dt.getFullYear();
    const mIdx = dt.getMonth();
    const monthKey = `${yr}-${String(mIdx + 1).padStart(2, '0')}`;
    const fullMonth = MONTHS[mIdx];
    const point: MonthlyActivityPoint = {
      monthKey,
      shortLabel: `${fullMonth.slice(0, 3)} '${String(yr).slice(-2)}`,
      fullLabel: `${fullMonth} ${yr}`,
      eventsCount: 0,
      documentsProcessed: 0,
      datesExtracted: 0,
    };
    buckets.push(point);
    byKey.set(monthKey, point);
  }

  for (const item of history) {
    let key: string | null = null;
    if (item.monthLabel?.trim()) {
      const parts = item.monthLabel.trim().split(/\s+/);
      const mIdx = resolveMonthIdx(parts[0] || '');
      const yr = Number(parts[1]);
      if (mIdx !== null && Number.isFinite(yr) && yr > 1900) {
        key = `${yr}-${String(mIdx + 1).padStart(2, '0')}`;
      }
    }
    if (!key) {
      const dt = new Date(item.createdAt);
      if (!Number.isNaN(dt.getTime())) {
        key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      }
    }
    if (!key) continue;
    const bucket = byKey.get(key);
    if (!bucket) continue;

    bucket.eventsCount += 1;
    bucket.documentsProcessed += Math.max(0, item.documentsProcessed || 0);
    bucket.datesExtracted += Math.max(0, item.datesExtracted || 0);
  }

  return buckets;
}

export function extractUniqueEmployees(
  reports: GeneratedReportRecord[],
  defaultTechnician?: string
): EmployeeSummary[] {
  const map = new Map<string, EmployeeSummary>();

  for (const r of reports) {
    const name = r.employeeName?.trim();
    if (!name) continue;
    const existing = map.get(name);
    const days = Math.max(0, r.presentDatesCount || r.presentDays?.length || 0);
    if (!existing) {
      map.set(name, {
        employeeName: name,
        reportsCount: 1,
        totalDaysMarked: days,
        lastCustomerName: r.customerName,
        lastLocationName: r.locationName,
      });
    } else {
      existing.reportsCount += 1;
      existing.totalDaysMarked += days;
    }
  }

  if (defaultTechnician?.trim() && !map.has(defaultTechnician.trim())) {
    map.set(defaultTechnician.trim(), {
      employeeName: defaultTechnician.trim(),
      reportsCount: 0,
      totalDaysMarked: 0,
      lastCustomerName: 'Default Assignee',
      lastLocationName: 'All Active Sites',
    });
  }

  return Array.from(map.values()).sort((a, b) => b.reportsCount - a.reportsCount);
}
