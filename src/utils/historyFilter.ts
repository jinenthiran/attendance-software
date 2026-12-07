import { ProcessingHistoryItem } from '../types/attendance';

export interface HistoryFilterCriteria {
  search?: string;
  customerFilter?: string;
  locationFilter?: string;
  monthFilter?: string;
  yearFilter?: string;
  statusFilter?: 'All' | 'Completed' | 'Warning' | 'Failed';
  startDate?: string; // YYYY-MM-DD (local start of day)
  endDate?: string;   // YYYY-MM-DD (local end of day)
}

function parseLocalDayBoundary(dateStr: string, endOfDay: boolean): number | null {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt.getTime();
}

export function isWithinDateRange(
  createdAt: string,
  startDate?: string,
  endDate?: string
): boolean {
  const hasStart = Boolean(startDate?.trim());
  const hasEnd = Boolean(endDate?.trim());
  if (!hasStart && !hasEnd) return true;

  const timestamp = new Date(createdAt).getTime();
  if (Number.isNaN(timestamp)) return false;

  if (hasStart) {
    const startMs = parseLocalDayBoundary(startDate!, false);
    if (startMs !== null && timestamp < startMs) return false;
  }

  if (hasEnd) {
    const endMs = parseLocalDayBoundary(endDate!, true);
    if (endMs !== null && timestamp > endMs) return false;
  }

  return true;
}

export function filterHistoryItems(
  history: ProcessingHistoryItem[],
  criteria: HistoryFilterCriteria
): ProcessingHistoryItem[] {
  const q = (criteria.search ?? '').trim().toLowerCase();
  const customerFilter = criteria.customerFilter ?? 'All';
  const locationFilter = criteria.locationFilter ?? 'All';
  const monthFilter = criteria.monthFilter ?? 'All';
  const yearFilter = criteria.yearFilter ?? 'All';
  const statusFilter = criteria.statusFilter ?? 'All';

  return history.filter((item) => {
    if (customerFilter !== 'All' && item.customerName !== customerFilter) return false;
    if (locationFilter !== 'All' && item.locationName !== locationFilter) return false;
    if (
      monthFilter !== 'All' &&
      !item.monthLabel.toLowerCase().includes(monthFilter.toLowerCase())
    ) {
      return false;
    }
    if (yearFilter !== 'All' && !item.monthLabel.includes(yearFilter)) return false;
    if (statusFilter !== 'All' && item.status !== statusFilter) return false;
    if (!isWithinDateRange(item.createdAt, criteria.startDate, criteria.endDate)) {
      return false;
    }
    if (!q) return true;
    return (
      item.customerName.toLowerCase().includes(q) ||
      item.locationName.toLowerCase().includes(q) ||
      item.monthLabel.toLowerCase().includes(q) ||
      item.action.toLowerCase().includes(q) ||
      item.notes.toLowerCase().includes(q)
    );
  });
}

export type HistorySortField = 'createdAt' | 'action' | 'customerName' | 'status';
export type HistorySortDirection = 'asc' | 'desc';

const STATUS_SEVERITY_RANK: Record<ProcessingHistoryItem['status'], number> = {
  Completed: 1,
  Warning: 2,
  Failed: 3,
};

export function getStatusSeverityRank(status: ProcessingHistoryItem['status']): number {
  return STATUS_SEVERITY_RANK[status] ?? 0;
}

export function sortHistoryItems(
  items: ProcessingHistoryItem[],
  sortField: HistorySortField,
  sortDirection: HistorySortDirection
): ProcessingHistoryItem[] {
  const dir = sortDirection === 'asc' ? 1 : -1;

  return [...items].sort((a, b) => {
    let cmp = 0;

    if (sortField === 'action') {
      cmp = a.action.localeCompare(b.action, undefined, { sensitivity: 'base' });
    } else if (sortField === 'customerName') {
      cmp = a.customerName.localeCompare(b.customerName, undefined, { sensitivity: 'base' });
      if (cmp === 0) {
        cmp = a.locationName.localeCompare(b.locationName, undefined, { sensitivity: 'base' });
      }
    } else if (sortField === 'status') {
      cmp = getStatusSeverityRank(a.status) - getStatusSeverityRank(b.status);
    } else {
      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();
      const safeA = Number.isNaN(timeA) ? 0 : timeA;
      const safeB = Number.isNaN(timeB) ? 0 : timeB;
      cmp = safeA - safeB;
    }

    if (cmp !== 0) {
      return cmp * dir;
    }

    // Deterministic tie-breaker: newest timestamp first, then customer name ascending
    const timeA = new Date(a.createdAt).getTime();
    const timeB = new Date(b.createdAt).getTime();
    if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
      return timeB - timeA;
    }
    return a.customerName.localeCompare(b.customerName, undefined, { sensitivity: 'base' });
  });
}

