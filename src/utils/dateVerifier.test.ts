import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportFilename,
  buildVerifiedDateRecords,
  generateMonthlyCalendar,
  getDaysInMonth,
  getUniqueConfirmedDays,
  getWeekday,
  isLeapYear,
  parseDateString,
} from './dateVerifier';

test('parses common handwritten date formats cleanly', () => {
  assert.deepEqual(parseDateString('03/12/2026'), { day: 3, month: 12, year: 2026 });
  assert.deepEqual(parseDateString('15-12-2026'), { day: 15, month: 12, year: 2026 });
  assert.deepEqual(parseDateString('21 Dec 2026'), { day: 21, month: 12, year: 2026 });
  assert.equal(parseDateString('31/02/2026'), null);
});

test('validates Gregorian leap years and exact days per month', () => {
  assert.equal(isLeapYear(2027), false);
  assert.equal(isLeapYear(2028), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2400), true);

  assert.equal(getDaysInMonth(1, 2027), 31); // January 2027
  assert.equal(getDaysInMonth(2, 2027), 28); // February 2027
  assert.equal(getDaysInMonth(2, 2028), 29); // February 2028
  assert.equal(getDaysInMonth(2, 2100), 28); // February 2100
  assert.equal(getDaysInMonth(2, 2400), 29); // February 2400
  assert.equal(getDaysInMonth(4, 2027), 30); // April 2027
  assert.equal(getDaysInMonth(12, 2026), 31); // December 2026
});

test('generates dynamic monthly calendar with accurate weekdays and padded columns', () => {
  const feb2027 = generateMonthlyCalendar(2, 2027);
  assert.equal(feb2027.totalDays, 28);
  assert.equal(feb2027.isLeap, false);
  assert.equal(feb2027.days[0].dayPadded, '01');
  assert.equal(feb2027.days[0].weekday, 'Monday');
  assert.equal(feb2027.days[27].dayPadded, '28');
  assert.equal(feb2027.days[27].weekday, 'Sunday');

  const feb2028 = generateMonthlyCalendar(2, 2028);
  assert.equal(feb2028.totalDays, 29);
  assert.equal(feb2028.isLeap, true);
  assert.equal(getWeekday(29, 2, 2028), 'Tuesday');

  const apr2027 = generateMonthlyCalendar(4, 2027);
  assert.equal(apr2027.totalDays, 30);
  assert.equal(apr2027.days[29].day, 30);
});

test('deduplicates repeated dates and flags out-of-month or unclear handwriting', () => {
  const records = buildVerifiedDateRecords(
    [
      {
        sourceDocument: 'card-1.jpg',
        result: {
          customerNameDetected: 'ABC Industries',
          locationNameDetected: 'Ambattur Factory',
          technicianNameDetected: 'R. Karthikeyan',
          monthDetected: 12,
          yearDetected: 2026,
          warnings: [],
          dates: [
            { rawDate: '03/12/2026', day: 3, month: 12, year: 2026, pageNumber: 1, confidence: 0.96, unclearHandwriting: false },
            { rawDate: '06/12/2026', day: 6, month: 12, year: 2026, pageNumber: 1, confidence: 0.95, unclearHandwriting: false },
            { rawDate: '03/12/2026', day: 3, month: 12, year: 2026, pageNumber: 2, confidence: 0.94, unclearHandwriting: false },
            { rawDate: '15/12/2026', day: 15, month: 12, year: 2026, pageNumber: 2, confidence: 0.62, unclearHandwriting: true },
            { rawDate: '29/11/2026', day: 29, month: 11, year: 2026, pageNumber: 2, confidence: 0.92, unclearHandwriting: false },
          ],
        },
      },
    ],
    12,
    2026
  );

  assert.equal(records.length, 5);
  assert.equal(records.filter((r) => r.status === 'Confirmed').length, 2);
  assert.equal(records.find((r) => r.isDuplicate)?.status, 'Requires Verification');
  assert.equal(records.find((r) => !r.inSelectedMonth)?.status, 'Requires Verification');
  assert.deepEqual(getUniqueConfirmedDays(records, 12, 2026), [3, 6]);
});

test('formats canonical SHARP_ATTENDANCE filename', () => {
  const name = buildReportFilename('ABC Industries', 'Ambattur Factory', 'December', 2026);
  assert.equal(name, 'SHARP_ATTENDANCE_ABC_INDUSTRIES_AMBATTUR_FACTORY_DECEMBER_2026.pdf');
});

