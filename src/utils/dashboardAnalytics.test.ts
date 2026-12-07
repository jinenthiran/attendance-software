import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerDistribution,
  buildMonthlyProcessingActivity,
  buildProcessingPerformance,
  extractUniqueEmployees,
  filterReportsByPeriod,
} from './dashboardAnalytics';
import { GeneratedReportRecord, ProcessingHistoryItem } from '../types/attendance';

const sampleReports: GeneratedReportRecord[] = [
  {
    id: 'r1',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot 25, Ambattur',
    employeeName: 'R. Karthikeyan',
    month: 'November',
    year: 2026,
    presentDatesCount: 12,
    presentDays: [],
    filename: 'r1.pdf',
    validationStatus: 'Passed',
    templateName: 'Master.pdf',
    createdAt: '2026-11-30T10:00:00.000Z',
  },
  {
    id: 'r2',
    customerName: 'ABC Industries',
    locationName: 'Guindy Annex',
    fullAddress: 'Guindy Estate',
    employeeName: 'R. Karthikeyan',
    month: 'October',
    year: 2026,
    presentDatesCount: 8,
    presentDays: [],
    filename: 'r2.pdf',
    validationStatus: 'Needs Review',
    templateName: 'Master.pdf',
    createdAt: '2026-10-30T10:00:00.000Z',
  },
  {
    id: 'r3',
    customerName: 'Orion Tech Park',
    locationName: 'OMR Campus',
    fullAddress: 'OMR Chennai',
    employeeName: 'S. Murugan',
    month: 'May',
    year: 2026,
    presentDatesCount: 15,
    presentDays: [],
    filename: 'r3.pdf',
    validationStatus: 'Passed',
    templateName: 'Master.pdf',
    createdAt: '2026-05-30T10:00:00.000Z',
  },
];

const sampleHistory: ProcessingHistoryItem[] = [
  {
    id: 'h1',
    action: 'Attendance PDF Generated',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    monthLabel: 'November 2026',
    documentsProcessed: 3,
    datesExtracted: 12,
    status: 'Completed',
    notes: 'OK',
    createdAt: '2026-11-30T10:00:00.000Z',
  },
  {
    id: 'h2',
    action: 'Batch OCR Warning',
    customerName: 'ABC Industries',
    locationName: 'Guindy Annex',
    monthLabel: 'October 2026',
    documentsProcessed: 2,
    datesExtracted: 8,
    status: 'Warning',
    notes: '1 unclear mark',
    createdAt: '2026-10-30T10:00:00.000Z',
  },
  {
    id: 'h3',
    action: 'Template Missing',
    customerName: 'Orion Tech Park',
    locationName: 'OMR Campus',
    monthLabel: 'September 2026',
    documentsProcessed: 1,
    datesExtracted: 0,
    status: 'Failed',
    notes: 'Corrupt scan',
    createdAt: '2026-09-12T10:00:00.000Z',
  },
];

test('filterReportsByPeriod filters reports within trailing 3m and 12m windows', () => {
  const threeMonth = filterReportsByPeriod(sampleReports, '3m', 'December', 2026);
  assert.equal(threeMonth.length, 2);
  const allMonth = filterReportsByPeriod(sampleReports, 'all', 'December', 2026);
  assert.equal(allMonth.length, 3);
});

test('buildCustomerDistribution groups by customer and sorts descending', () => {
  const dist = buildCustomerDistribution(sampleReports);
  assert.equal(dist.length, 2);
  assert.equal(dist[0].customerName, 'ABC Industries');
  assert.equal(dist[0].reportsCount, 2);
  assert.equal(dist[0].attendanceDays, 20);
  assert.equal(dist[0].locationsCount, 2);
});

test('buildProcessingPerformance summarizes completed, warning, failed counts accurately', () => {
  const perf = buildProcessingPerformance(sampleHistory, sampleReports);
  assert.equal(perf.totalOperations, 3);
  assert.equal(perf.completedCount, 1);
  assert.equal(perf.warningCount, 1);
  assert.equal(perf.failedCount, 1);
  assert.equal(perf.passedReportsCount, 2);
  assert.equal(perf.reviewReportsCount, 1);
  assert.equal(perf.successRatePercent, 33);
});

test('buildMonthlyProcessingActivity aggregates documentsProcessed and datesExtracted per month', () => {
  const monthly = buildMonthlyProcessingActivity(sampleHistory, 'December', 2026, 6);
  assert.equal(monthly.length, 6);
  const nov = monthly.find((m) => m.monthKey === '2026-11');
  assert.ok(nov);
  assert.equal(nov.eventsCount, 1);
  assert.equal(nov.documentsProcessed, 3);
  assert.equal(nov.datesExtracted, 12);
});

test('extractUniqueEmployees extracts unique employees with aggregated report counts', () => {
  const employees = extractUniqueEmployees(sampleReports, 'T. Kumar');
  assert.equal(employees.length, 3);
  assert.equal(employees[0].employeeName, 'R. Karthikeyan');
  assert.equal(employees[0].reportsCount, 2);
  assert.equal(employees[0].totalDaysMarked, 20);
});
