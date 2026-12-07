import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  analyzePageSpans,
  calculateDateColumnPositions,
  createSampleAttendancePdf,
  modifyOriginalAttendancePdf,
  TextSpanInput,
  updateMonthHeading,
} from './pdfTemplateEngine';
import { PdfTemplateLayout } from '../types/attendance';

test('analyzes horizontal attendance spans and preserves original PDF dimensions during modification', async () => {
  const sampleBytes = await createSampleAttendancePdf({
    monthYear: 'NOVEMBER 2026',
    customerName: 'ABC Industries',
    locationName: 'Old Branch',
    address: 'Old Customer Address, Chennai',
  });

  const origDoc = await PDFDocument.load(sampleBytes);
  const { width, height } = origDoc.getPage(0).getSize();
  assert.equal(Math.round(width), 842);
  assert.equal(Math.round(height), 595);

  // Simulate spans matching the full sample layout coordinates (including banner title on same Y as NOVEMBER 2026)
  const spans: TextSpanInput[] = [
    { str: 'SHARP PEST CONTROL SERVICES', x: 96, y: 538, width: 250, height: 16, fontName: 'Helvetica-Bold' },
    { str: 'MONTHLY SERVICE & TECHNICIAN ATTENDANCE SHEET', x: 96, y: 519, width: 290, height: 10 },
    { str: 'REPORTING MONTH:', x: 585, y: 540, width: 100, height: 9, fontName: 'Helvetica-Bold' },
    { str: 'NOVEMBER 2026', x: 585, y: 521, width: 110, height: 13, fontName: 'Helvetica-Bold' },
    { str: 'Customer Name:', x: 54, y: 468, width: 85, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'ABC Industries', x: 155, y: 468, width: 75, height: 9.5 },
    { str: 'Location:', x: 460, y: 468, width: 48, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'Old Branch Format', x: 525, y: 468, width: 90, height: 9.5 },
    { str: 'Site Address:', x: 54, y: 445, width: 70, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'Old Customer Address, Chennai', x: 155, y: 445, width: 160, height: 9.5 },
    { str: 'Employee Name:', x: 54, y: 418, width: 80, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'R. Karthikeyan', x: 155, y: 418, width: 85, height: 9.5 },
  ];

  const tableX = 42;
  const labelColW = 108;
  const dayColW = (758 - labelColW) / 31;
  for (let d = 1; d <= 31; d++) {
    const colX = tableX + labelColW + (d - 1) * dayColW;
    spans.push({
      str: String(d).padStart(2, '0'),
      x: colX + 5,
      y: 366,
      width: 10,
      height: 8.5,
      fontName: 'Helvetica-Bold',
    });
  }
  spans.push({ str: 'Attendance', x: 52, y: 336, width: 60, height: 9 });

  const analyzed = analyzePageSpans(spans, 0, width, height);
  assert.ok(analyzed.monthField !== null);
  assert.ok(analyzed.addressField !== null);
  assert.ok(analyzed.locationField !== null);
  assert.ok(analyzed.employeeField !== null);
  assert.notEqual(Math.round(analyzed.employeeField.y), Math.round(analyzed.monthField.y));
  assert.equal(analyzed.locationField.originalText, 'Old Branch Format');
  assert.equal(analyzed.dayCells.length, 31);

  const layout: PdfTemplateLayout = {
    ...analyzed,
    pageCount: 1,
    targetPageIndex: 0,
    isScannedOrImage: false,
  };

  const modified = await modifyOriginalAttendancePdf({
    originalPdfBytes: sampleBytes,
    layout,
    monthYearText: 'DECEMBER 2026',
    fullAddress: 'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    employeeName: 'R. Karthikeyan (PCO-104)',
    presentDays: [3, 6, 10, 15, 21],
  });

  assert.equal(modified.qualityReport.overallPassed, true);
  assert.equal(modified.qualityReport.orientationPreserved, true);
  assert.equal(modified.qualityReport.pageCountPreserved, true);
  assert.equal(modified.qualityReport.monthReplaced, true);
  assert.equal(modified.qualityReport.locationCustomerReplaced, true);
  assert.equal(modified.qualityReport.addressReplaced, true);
  assert.equal(modified.qualityReport.markedDaysCount, 5);

  const genDoc = await PDFDocument.load(modified.pdfBytes);
  const genSize = genDoc.getPage(0).getSize();
  assert.equal(Math.round(genSize.width), 842);
  assert.equal(Math.round(genSize.height), 595);
});

test('handles inline-colon address spans alongside other row fields and multi-line masking without overflow', async () => {
  const sampleBytes = await createSampleAttendancePdf();
  const spans: TextSpanInput[] = [
    { str: 'NOVEMBER 2026', x: 585, y: 521, width: 110, height: 13, fontName: 'Helvetica-Bold' },
    { str: 'Site Address: Old Multi Line Line 1', x: 54, y: 445, width: 220, height: 9.5 },
    { str: 'Old Multi Line Line 2, Chennai - 600001', x: 120, y: 433, width: 180, height: 9.5 },
    { str: 'Phone: 9876543210', x: 560, y: 445, width: 110, height: 9.5 },
    { str: 'Employee Name: R. Karthikeyan', x: 54, y: 405, width: 180, height: 9.5 },
  ];

  const analyzed = analyzePageSpans(spans, 0, 842, 595);
  assert.ok(analyzed.addressField !== null, 'Should detect inline Site Address: span');
  assert.ok(analyzed.addressField.maskBox !== undefined, 'Should compute multi-line maskBox');
  assert.ok(analyzed.addressField.maskBox!.height > 20, 'Mask height should cover both old address lines');
  assert.ok(
    (analyzed.addressField.maxWidth ?? 999) < 500,
    'maxWidth should stop before Phone: column on the same line'
  );

  const modified = await modifyOriginalAttendancePdf({
    originalPdfBytes: sampleBytes,
    layout: {
      ...analyzed,
      pageCount: 1,
      targetPageIndex: 0,
      isScannedOrImage: false,
    },
    monthYearText: 'DECEMBER 2026',
    fullAddress: 'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    presentDays: [5],
  });

  assert.equal(modified.qualityReport.addressReplaced, true);
});

test('splits MONTH OF heading on same line and replaces Location: Madipakkam with Customer Name', async () => {
  const sampleBytes = await createSampleAttendancePdf();
  const spans: TextSpanInput[] = [
    {
      str: 'MONTHLY ATTENDANCE REPORT FOR THE MONTH OF NOVEMBER 2026',
      x: 96,
      y: 517,
      width: 410,
      height: 11.5,
      fontName: 'Helvetica-Bold',
    },
    {
      str: 'Location: Madipakkam',
      x: 54,
      y: 468,
      width: 120,
      height: 9.5,
      fontName: 'Helvetica-Bold',
    },
    {
      str: 'Address: Old Address Street, Chennai',
      x: 54,
      y: 443,
      width: 240,
      height: 9.5,
      fontName: 'Helvetica',
    },
  ];

  const analyzed = analyzePageSpans(spans, 0, 842, 595);
  assert.ok(analyzed.monthField !== null);
  assert.equal(analyzed.monthField.headingMode, 'after_month_of');
  assert.equal(analyzed.monthField.originalText, 'NOVEMBER 2026');
  assert.equal(analyzed.monthField.isBold, true);
  assert.ok(analyzed.monthField.x > 360, 'Month replacement X must start after MONTH OF, not overwrite heading');
  assert.equal(analyzed.monthField.y, 517);

  assert.ok(analyzed.locationField !== null);
  assert.equal(analyzed.locationField.originalText, 'Madipakkam');
  assert.equal(analyzed.locationField.isBold, true);
  assert.ok(analyzed.locationField.x > 95, 'Location replacement X must preserve Location: label');

  assert.ok(analyzed.addressField !== null);

  const modified = await modifyOriginalAttendancePdf({
    originalPdfBytes: sampleBytes,
    layout: {
      ...analyzed,
      pageCount: 1,
      targetPageIndex: 0,
      isScannedOrImage: false,
    },
    monthYearText: 'DECEMBER 2026',
    customerName: 'ABC INDUSTRIES',
    locationName: 'Madipakkam',
    fullAddress: '46, 2nd Main Road, S. Kolathur, Engineers Avenue, Mylai Kapaleeshwarar Nagar, Madipakkam',
    presentDays: [5],
  });

  assert.equal(modified.qualityReport.monthReplaced, true);
  assert.equal(modified.qualityReport.locationCustomerReplaced, true);
  assert.equal(modified.qualityReport.addressReplaced, true);
});

test('handles newlines, non-breaking spaces, smart quotes, dashes, and rupee glyphs without WinAnsi errors', async () => {
  const sampleBytes = await createSampleAttendancePdf();
  const analyzed = analyzePageSpans(
    [
      { str: 'MONTHLY ATTENDANCE REPORT FOR THE MONTH OF NOVEMBER 2026', x: 96, y: 517, width: 407, height: 11.5, fontName: 'Helvetica-Bold' },
      { str: 'Location:', x: 54, y: 468, width: 43, height: 9.5, fontName: 'Helvetica-Bold' },
      { str: 'Madipakkam', x: 155, y: 468, width: 57, height: 9.5, fontName: 'Helvetica-Bold' },
      { str: 'Site Address:', x: 54, y: 443, width: 58, height: 9.5, fontName: 'Helvetica-Bold' },
      { str: 'Old Address', x: 155, y: 443, width: 120, height: 9.5 },
      { str: '05', x: 239, y: 366, width: 10, height: 8.5, fontName: 'Helvetica-Bold' },
    ],
    0,
    842,
    595
  );

  const modified = await modifyOriginalAttendancePdf({
    originalPdfBytes: sampleBytes,
    layout: {
      ...analyzed,
      pageCount: 1,
      targetPageIndex: 0,
      isScannedOrImage: false,
    },
    monthYearText: 'DECEMBER 2026',
    customerName: 'ABC\u00A0Industries – “Unit 1”',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot 25,\nIndustrial Estate — Phase II,\u00A0Chennai ₹600058, Ambattur Factory',
    employeeName: 'R.\u00A0Karthikeyan',
    presentDays: [5],
  });

  assert.equal(modified.qualityReport.addressReplaced, true);
  assert.equal(modified.qualityReport.locationCustomerReplaced, true);
});

function buildStandardSampleLayout(): PdfTemplateLayout {
  const tableX = 42;
  const labelColW = 108;
  const dayColW = (758 - labelColW) / 31;
  const spans: TextSpanInput[] = [
    {
      str: 'MONTHLY ATTENDANCE REPORT FOR THE MONTH OF NOVEMBER 2026',
      x: 96,
      y: 517,
      width: 407,
      height: 11.5,
      fontName: 'Helvetica-Bold',
    },
    { str: 'Location:', x: 54, y: 468, width: 43, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'Madipakkam', x: 155, y: 468, width: 57, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'Employee Name:', x: 460, y: 468, width: 76.5, height: 9.5, fontName: 'Helvetica-Bold' },
    { str: 'R. Karthikeyan (PCO-104)', x: 560, y: 468, width: 111, height: 9.5 },
    { str: 'Site Address:', x: 54, y: 443, width: 58, height: 9.5, fontName: 'Helvetica-Bold' },
    {
      str: 'Old Customer Address, Industrial Estate, Chennai, Tamil Nadu',
      x: 155,
      y: 443,
      width: 260,
      height: 9.5,
    },
    { str: 'Attendance', x: 52, y: 336, width: 60, height: 9, fontName: 'Helvetica-Bold' },
    ...Array.from({ length: 31 }, (_, i) => {
      const d = i + 1;
      const colX = tableX + labelColW + (d - 1) * dayColW;
      return {
        str: String(d).padStart(2, '0'),
        x: colX + 5,
        y: 366,
        width: 10,
        height: 8.5,
        fontName: 'Helvetica-Bold',
      };
    }),
  ];

  const analyzed = analyzePageSpans(spans, 0, 842, 595);
  return {
    ...analyzed,
    pageCount: 1,
    targetPageIndex: 0,
    isScannedOrImage: false,
  };
}

test('generates dynamic PDFs for Jan 2027 (31), Feb 2027 (28), Feb 2028 (29), Apr 2027 (30), and Dec 2026 (31) without altering master bytes', async () => {
  const masterBytes = await createSampleAttendancePdf();
  const masterSnapshot = new Uint8Array(masterBytes);
  const layout = buildStandardSampleLayout();

  const scenarios = [
    {
      month: 1,
      year: 2027,
      expectedDays: 31,
      expectedRemoved: [] as number[],
      presentDays: [2, 10, 18, 25, 31],
      expectedMarked: 5,
    },
    {
      month: 2,
      year: 2027,
      expectedDays: 28,
      expectedRemoved: [29, 30, 31],
      // Include out-of-range days 29 and 31 to verify strict monthly filtering
      presentDays: [3, 14, 28, 29, 31],
      expectedMarked: 3,
    },
    {
      month: 2,
      year: 2028,
      expectedDays: 29,
      expectedRemoved: [30, 31],
      presentDays: [1, 15, 29, 30],
      expectedMarked: 3,
    },
    {
      month: 4,
      year: 2027,
      expectedDays: 30,
      expectedRemoved: [31],
      presentDays: [3, 7, 12, 19, 27, 27], // duplicate 27 must not double count
      expectedMarked: 5,
    },
    {
      month: 12,
      year: 2026,
      expectedDays: 31,
      expectedRemoved: [] as number[],
      presentDays: [4, 11, 19, 24, 31],
      expectedMarked: 5,
    },
  ];

  for (const sc of scenarios) {
    const heading = updateMonthHeading(sc.month, sc.year);
    const colCalc = calculateDateColumnPositions(sc.expectedDays, layout, sc.month, sc.year);
    assert.equal(colCalc.activeColumns.length, sc.expectedDays);
    assert.deepEqual(
      colCalc.removedColumns.map((c) => c.day),
      sc.expectedRemoved
    );

    const modified = await modifyOriginalAttendancePdf({
      originalPdfBytes: masterBytes,
      layout,
      monthYearText: heading,
      selectedMonth: sc.month,
      selectedYear: sc.year,
      fullAddress: 'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory',
      customerName: 'ABC Industries',
      locationName: 'Ambattur Factory',
      employeeName: 'R. Karthikeyan (PCO-104)',
      presentDays: sc.presentDays,
    });

    assert.equal(modified.qualityReport.overallPassed, true, `${heading} should pass QC`);
    assert.equal(modified.qualityReport.calendarDaysCount, sc.expectedDays);
    assert.equal(modified.qualityReport.dateColumnsCount, sc.expectedDays);
    assert.deepEqual(modified.qualityReport.removedInvalidColumns, sc.expectedRemoved);
    assert.equal(modified.qualityReport.calendarValidated, true);
    assert.equal(modified.qualityReport.markedDaysCount, sc.expectedMarked);
    assert.equal(modified.qualityReport.orientationPreserved, true);
    assert.equal(modified.qualityReport.pageCountPreserved, true);

    const outDoc = await PDFDocument.load(modified.pdfBytes);
    const { width, height } = outDoc.getPage(0).getSize();
    assert.equal(Math.round(width), 842);
    assert.equal(Math.round(height), 595);
  }

  // Original master PDF bytes must remain byte-for-byte untouched
  assert.deepEqual(masterBytes, masterSnapshot);
});

test('expands equal-width date columns proportionally when a 30-day layout targets a 31-day month', () => {
  const layout = buildStandardSampleLayout();
  const layout30: PdfTemplateLayout = {
    ...layout,
    dayCells: layout.dayCells.slice(0, 30),
  };
  const expanded = calculateDateColumnPositions(31, layout30, 1, 2027);
  assert.equal(expanded.activeColumns.length, 31);
  assert.equal(expanded.activeColumns[0].day, 1);
  assert.equal(expanded.activeColumns[30].day, 31);
  const widths = expanded.activeColumns.map((c) => c.cellWidth);
  assert.ok(widths.every((w) => Math.abs(w - widths[0]) < 0.01));
});



