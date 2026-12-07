import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { GeneratedReportRecord } from '../types/attendance';
import {
  buildBillingReconciliationZip,
  buildReconciliationSummaryCsv,
  deduplicateZipFilename,
  formatBillingZipFilename,
  resolveSelectedReports,
} from './billingReconciliationZip';

const SAMPLE_REPORTS: GeneratedReportRecord[] = [
  {
    id: 'rep_1',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    employeeName: 'R. Karthikeyan (PCO-104)',
    month: 'November',
    year: 2026,
    presentDatesCount: 6,
    presentDays: ['2026-11-02', '2026-11-06', '2026-11-11', '2026-11-16', '2026-11-20', '2026-11-26'],
    fullAddress: 'Plot 25, Ambattur',
    filename: 'SHARP_ATTENDANCE_ABC_INDUSTRIES_AMBATTUR_FACTORY_NOVEMBER_2026.pdf',
    createdAt: '2026-12-01T10:30:00.000Z',
    validationStatus: 'Passed',
    templateName: 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf',
  },
  {
    id: 'rep_2',
    customerName: 'XYZ Enterprises',
    locationName: 'Guindy Office',
    employeeName: 'S. Murugan (PCO-108)',
    month: 'November',
    year: 2026,
    presentDatesCount: 4,
    presentDays: ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'],
    fullAddress: 'Guindy Estate',
    filename: 'SHARP_ATTENDANCE_XYZ_ENTERPRISES_GUINDY_OFFICE_NOVEMBER_2026.pdf',
    createdAt: '2026-12-01T11:15:00.000Z',
    validationStatus: 'Passed',
    templateName: 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf',
  },
  {
    id: 'rep_3',
    customerName: 'Orion Tech Park',
    locationName: 'OMR Perungudi Campus',
    employeeName: 'K. Vignesh (PCO-112)',
    month: 'December',
    year: 2026,
    presentDatesCount: 8,
    presentDays: ['2026-12-01', '2026-12-04'],
    fullAddress: '142 OMR',
    filename: 'SHARP_ATTENDANCE_ORION_TECH_PARK_DECEMBER_2026.pdf',
    createdAt: '2026-12-05T09:00:00.000Z',
    validationStatus: 'Needs Review',
    templateName: 'SHARP_MASTER_ATTENDANCE_FORMAT.pdf',
  },
];

test('resolveSelectedReports uses explicitly selected IDs over filtered list and falls back to filtered list when empty', () => {
  const onlyFirstTwo = SAMPLE_REPORTS.slice(0, 2);
  const selected = resolveSelectedReports(SAMPLE_REPORTS, onlyFirstTwo, ['rep_3', 'rep_1']);
  assert.deepEqual(
    selected.map((r) => r.id),
    ['rep_1', 'rep_3']
  );

  const fallback = resolveSelectedReports(SAMPLE_REPORTS, onlyFirstTwo, []);
  assert.deepEqual(
    fallback.map((r) => r.id),
    ['rep_1', 'rep_2']
  );
});

test('formatBillingZipFilename creates single-period billing filename or date-stamped multi-period filename', () => {
  const singleMonth = formatBillingZipFilename(SAMPLE_REPORTS.slice(0, 2), new Date('2026-12-06T00:00:00Z'));
  assert.equal(singleMonth, 'SHARP_BILLING_RECONCILIATION_NOVEMBER_2026.zip');

  const multiMonth = formatBillingZipFilename(SAMPLE_REPORTS, new Date('2026-12-06T00:00:00Z'));
  assert.equal(multiMonth, 'SHARP_BILLING_RECONCILIATION_2026-12-06.zip');
});

test('deduplicateZipFilename keeps first occurrence unchanged and appends counters to collisions', () => {
  const used = new Set<string>();
  assert.equal(deduplicateZipFilename('report.pdf', used), 'report.pdf');
  assert.equal(deduplicateZipFilename('report.pdf', used), 'report (2).pdf');
  assert.equal(deduplicateZipFilename('report.pdf', used), 'report (3).pdf');
});

test('buildReconciliationSummaryCsv outputs valid rows and aggregated total present days', () => {
  const csv = buildReconciliationSummaryCsv(SAMPLE_REPORTS.slice(0, 2), SAMPLE_REPORTS);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].startsWith('Report No.,Customer Name,Location,Employee / PCO'));
  assert.ok(lines[1].includes('SHP-2026-003'));
  assert.ok(lines[1].includes('ABC Industries'));
  assert.ok(lines[3].includes('TOTAL,2 Report(s),,,,,10,'));
});

test('buildBillingReconciliationZip packages all selected PDFs and BILLING_RECONCILIATION_SUMMARY.csv', async () => {
  const result = await buildBillingReconciliationZip({
    targets: [SAMPLE_REPORTS[0], { ...SAMPLE_REPORTS[1], filename: SAMPLE_REPORTS[0].filename }],
    allReports: SAMPLE_REPORTS,
    getPdfBytes: async (rep) => new TextEncoder().encode(`PDF:${rep.id}`),
    date: new Date('2026-12-06T00:00:00Z'),
  });

  assert.equal(result.zipFilename, 'SHARP_BILLING_RECONCILIATION_NOVEMBER_2026.zip');
  assert.equal(result.reportCount, 2);
  assert.equal(result.totalPresentDays, 10);

  const parsedZip = await JSZip.loadAsync(await result.blob.arrayBuffer());
  const fileNames = Object.keys(parsedZip.files).sort();
  assert.deepEqual(fileNames, [
    'BILLING_RECONCILIATION_SUMMARY.csv',
    'SHARP_ATTENDANCE_ABC_INDUSTRIES_AMBATTUR_FACTORY_NOVEMBER_2026 (2).pdf',
    'SHARP_ATTENDANCE_ABC_INDUSTRIES_AMBATTUR_FACTORY_NOVEMBER_2026.pdf',
  ]);

  const summaryText = await parsedZip.file('BILLING_RECONCILIATION_SUMMARY.csv')!.async('string');
  assert.ok(summaryText.includes('TOTAL,2 Report(s),,,,,10,'));
});
