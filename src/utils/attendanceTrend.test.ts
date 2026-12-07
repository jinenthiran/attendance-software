import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSixMonthAttendanceTrend } from './attendanceTrend';
import { GeneratedReportRecord } from '../types/attendance';

function makeReport(overrides: Partial<GeneratedReportRecord>): GeneratedReportRecord {
  return {
    id: overrides.id ?? 'rep-1',
    customerName: overrides.customerName ?? 'ABC Industries',
    locationName: overrides.locationName ?? 'Ambattur Factory',
    fullAddress: overrides.fullAddress ?? 'Plot 25, Ambattur, Chennai',
    employeeName: overrides.employeeName ?? 'R. Karthikeyan',
    month: overrides.month ?? 'November',
    year: overrides.year ?? 2026,
    presentDatesCount: overrides.presentDatesCount ?? 5,
    presentDays: overrides.presentDays ?? ['2026-11-01'],
    filename: overrides.filename ?? 'report.pdf',
    validationStatus: overrides.validationStatus ?? 'Passed',
    templateName: overrides.templateName ?? 'SHARP_MASTER.pdf',
    createdAt: overrides.createdAt ?? '2026-11-30T10:00:00.000Z',
  };
}

test('buildSixMonthAttendanceTrend produces 6 chronological months ending at anchor period', () => {
  const trend = buildSixMonthAttendanceTrend([], 'December', 2026);
  assert.equal(trend.length, 6);
  assert.deepEqual(
    trend.map((p) => p.monthKey),
    ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
  );
  assert.deepEqual(
    trend.map((p) => p.shortLabel),
    ["Jul '26", "Aug '26", "Sep '26", "Oct '26", "Nov '26", "Dec '26"]
  );
});

test('buildSixMonthAttendanceTrend wraps across year boundaries cleanly', () => {
  const trend = buildSixMonthAttendanceTrend([], 'February', 2026);
  assert.deepEqual(
    trend.map((p) => p.monthKey),
    ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02']
  );
});

test('buildSixMonthAttendanceTrend aggregates Total Attendance and Missing Records accurately', () => {
  const reports: GeneratedReportRecord[] = [
    makeReport({ id: 'r1', month: 'November', year: 2026, presentDatesCount: 6, validationStatus: 'Passed' }),
    makeReport({ id: 'r2', month: 'November', year: 2026, presentDatesCount: 4, validationStatus: 'Passed' }),
    makeReport({ id: 'r3', month: 'October', year: 2026, presentDatesCount: 3, validationStatus: 'Needs Review' }),
    makeReport({ id: 'r4', month: 'October', year: 2026, presentDatesCount: 0, presentDays: [], validationStatus: 'Passed' }),
    makeReport({ id: 'r5', month: 'September', year: 2026, presentDatesCount: 2, fullAddress: '  ', validationStatus: 'Passed' }),
    // Outside 6-month window (June 2026 when anchor is December 2026) -> ignored
    makeReport({ id: 'r6', month: 'June', year: 2026, presentDatesCount: 15, validationStatus: 'Passed' }),
  ];

  const trend = buildSixMonthAttendanceTrend(reports, 'December', 2026);
  const byKey = new Map(trend.map((p) => [p.monthKey, p]));

  assert.equal(byKey.get('2026-11')?.totalAttendance, 10);
  assert.equal(byKey.get('2026-11')?.missingRecords, 0);
  assert.equal(byKey.get('2026-11')?.reportCount, 2);

  assert.equal(byKey.get('2026-10')?.totalAttendance, 3);
  assert.equal(byKey.get('2026-10')?.missingRecords, 2);

  assert.equal(byKey.get('2026-09')?.totalAttendance, 2);
  assert.equal(byKey.get('2026-09')?.missingRecords, 1);

  assert.equal(byKey.get('2026-12')?.totalAttendance, 0);
  assert.equal(byKey.get('2026-12')?.missingRecords, 0);
});
