import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHistoryItems, isWithinDateRange, sortHistoryItems } from './historyFilter';
import { ProcessingHistoryItem } from '../types/attendance';

function localIsoAt(year: number, month: number, day: number, hour = 12): string {
  return new Date(year, month - 1, day, hour, 0, 0, 0).toISOString();
}

const SAMPLE_HISTORY: ProcessingHistoryItem[] = [
  {
    id: 'h1',
    action: 'Attendance PDF Generated',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    monthLabel: 'November 2026',
    documentsProcessed: 2,
    datesExtracted: 6,
    status: 'Completed',
    notes: 'Generated November PDF',
    createdAt: localIsoAt(2026, 11, 30, 17),
  },
  {
    id: 'h2',
    action: 'Attendance PDF Generated',
    customerName: 'XYZ Enterprises',
    locationName: 'Guindy Office',
    monthLabel: 'November 2026',
    documentsProcessed: 1,
    datesExtracted: 4,
    status: 'Completed',
    notes: 'Generated November PDF',
    createdAt: localIsoAt(2026, 11, 29, 10),
  },
  {
    id: 'h3',
    action: 'Job Cards Verified',
    customerName: 'Orion Tech Park',
    locationName: 'OMR Perungudi',
    monthLabel: 'October 2026',
    documentsProcessed: 3,
    datesExtracted: 8,
    status: 'Warning',
    notes: 'Manual verification required',
    createdAt: localIsoAt(2026, 10, 15, 9),
  },
  {
    id: 'h4',
    action: 'Directory Match Failed',
    customerName: 'Apex Logistics',
    locationName: 'Sriperumbudur',
    monthLabel: 'December 2026',
    documentsProcessed: 1,
    datesExtracted: 0,
    status: 'Failed',
    notes: 'Unknown branch name',
    createdAt: localIsoAt(2026, 12, 1, 8),
  },
];

test('isWithinDateRange inclusively matches local day boundaries', () => {
  const target = localIsoAt(2026, 11, 30, 23);
  assert.equal(isWithinDateRange(target, '2026-11-30', '2026-11-30'), true);
  assert.equal(isWithinDateRange(target, '2026-12-01', ''), false);
  assert.equal(isWithinDateRange(target, '', '2026-11-29'), false);
});

test('filterHistoryItems filters accurately by startDate, endDate, and combined criteria', () => {
  const fromNov30 = filterHistoryItems(SAMPLE_HISTORY, { startDate: '2026-11-30' });
  assert.deepEqual(
    fromNov30.map((h) => h.id),
    ['h1', 'h4']
  );

  const upToNov29 = filterHistoryItems(SAMPLE_HISTORY, { endDate: '2026-11-29' });
  assert.deepEqual(
    upToNov29.map((h) => h.id),
    ['h2', 'h3']
  );

  const novWindow = filterHistoryItems(SAMPLE_HISTORY, {
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    search: 'Guindy',
  });
  assert.deepEqual(
    novWindow.map((h) => h.id),
    ['h2']
  );

  const inverted = filterHistoryItems(SAMPLE_HISTORY, {
    startDate: '2026-12-05',
    endDate: '2026-11-01',
  });
  assert.equal(inverted.length, 0);
});

test('sortHistoryItems sorts alphabetically by action and customerName without mutating input', () => {
  const snapshot = SAMPLE_HISTORY.map((item) => item.id);

  const byActionAsc = sortHistoryItems(SAMPLE_HISTORY, 'action', 'asc');
  assert.deepEqual(
    byActionAsc.map((h) => h.id),
    ['h1', 'h2', 'h4', 'h3']
  );

  const byActionDesc = sortHistoryItems(SAMPLE_HISTORY, 'action', 'desc');
  assert.deepEqual(
    byActionDesc.map((h) => h.id),
    ['h3', 'h4', 'h1', 'h2']
  );

  const byCustomerAsc = sortHistoryItems(SAMPLE_HISTORY, 'customerName', 'asc');
  assert.deepEqual(
    byCustomerAsc.map((h) => h.customerName),
    ['ABC Industries', 'Apex Logistics', 'Orion Tech Park', 'XYZ Enterprises']
  );

  const byCustomerDesc = sortHistoryItems(SAMPLE_HISTORY, 'customerName', 'desc');
  assert.deepEqual(
    byCustomerDesc.map((h) => h.customerName),
    ['XYZ Enterprises', 'Orion Tech Park', 'Apex Logistics', 'ABC Industries']
  );

  assert.deepEqual(
    SAMPLE_HISTORY.map((item) => item.id),
    snapshot
  );
});

test('sortHistoryItems sorts by status severity (Completed -> Warning -> Failed) and reverse', () => {
  const severityAsc = sortHistoryItems(SAMPLE_HISTORY, 'status', 'asc');
  assert.deepEqual(
    severityAsc.map((h) => h.status),
    ['Completed', 'Completed', 'Warning', 'Failed']
  );

  const severityDesc = sortHistoryItems(SAMPLE_HISTORY, 'status', 'desc');
  assert.deepEqual(
    severityDesc.map((h) => h.status),
    ['Failed', 'Warning', 'Completed', 'Completed']
  );

  const byNewest = sortHistoryItems(SAMPLE_HISTORY, 'createdAt', 'desc');
  assert.deepEqual(
    byNewest.map((h) => h.id),
    ['h4', 'h1', 'h2', 'h3']
  );
});

