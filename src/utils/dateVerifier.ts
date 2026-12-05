import { ExtractedDateRecord, JobCardExtractionResponse } from '../types/attendance';

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function getDaysInMonth(month: number, year: number): number {
  return new Date(year, month, 0).getDate();
}

export function formatDisplayDate(day: number, month: number, year: number): string {
  const dd = String(day).padStart(2, '0');
  const mmm = SHORT_MONTHS[month - 1] ?? 'Jan';
  return `${dd}-${mmm}-${year}`;
}

export function formatIsoDate(day: number, month: number, year: number): string {
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function getWeekdayName(day: number, month: number, year: number): string {
  const d = new Date(year, month - 1, day);
  return WEEKDAYS[d.getDay()] ?? 'Unknown';
}

export function parseDateString(
  raw: string,
  fallbackMonth?: number,
  fallbackYear?: number
): { day: number; month: number; year: number } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (isValidCalendarDate(day, month, year)) return { day, month, year };
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (or 2-digit year)
  const dmyMatch = cleaned.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    if (isValidCalendarDate(day, month, year)) return { day, month, year };
    return null;
  }

  // DD MMM YYYY or DD-MMM-YYYY
  const textMatch = cleaned.match(/^(\d{1,2})[\s\-,.]+([A-Za-z]{3,9})[\s\-,.]*(\d{2,4})?$/);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const monthToken = textMatch[2].toLowerCase().slice(0, 3);
    const monthIdx = SHORT_MONTHS.findIndex((m) => m.toLowerCase() === monthToken);
    if (monthIdx !== -1) {
      const month = monthIdx + 1;
      let year = textMatch[3] ? Number(textMatch[3]) : (fallbackYear ?? new Date().getFullYear());
      if (year < 100) year += 2000;
      if (isValidCalendarDate(day, month, year)) return { day, month, year };
    }
  }

  // Day only (e.g. "03" or "3") when month & year are explicitly known from job card header
  if (/^\d{1,2}$/.test(cleaned) && fallbackMonth && fallbackYear) {
    const day = Number(cleaned);
    if (isValidCalendarDate(day, fallbackMonth, fallbackYear)) {
      return { day, month: fallbackMonth, year: fallbackYear };
    }
  }

  return null;
}

export function isValidCalendarDate(day: number, month: number, year: number): boolean {
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) return false;
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return false;
  const maxDay = getDaysInMonth(month, year);
  return day >= 1 && day <= maxDay;
}

export function buildVerifiedDateRecords(
  extractions: Array<{ sourceDocument: string; result: JobCardExtractionResponse }>,
  selectedMonth: number,
  selectedYear: number
): ExtractedDateRecord[] {
  const seenDates = new Set<string>();
  const records: ExtractedDateRecord[] = [];
  let counter = 1;

  for (const item of extractions) {
    const { sourceDocument, result } = item;
    for (const rawEntry of result.dates) {
      let day = rawEntry.day;
      let month = rawEntry.month;
      let year = rawEntry.year;

      if (!day || !month || !year) {
        const parsed = parseDateString(
          rawEntry.rawDate,
          result.monthDetected ?? selectedMonth,
          result.yearDetected ?? selectedYear
        );
        if (parsed) {
          day = parsed.day;
          month = parsed.month;
          year = parsed.year;
        }
      }

      if (!day || !month || !year || !isValidCalendarDate(day, month, year)) {
        records.push({
          id: `date-${counter++}`,
          rawText: rawEntry.rawDate || 'Unreadable date',
          isoDate: '',
          day: 0,
          month: selectedMonth,
          year: selectedYear,
          displayDate: rawEntry.rawDate || 'Unreadable',
          weekday: 'Unknown',
          sourceDocument,
          pageNumber: rawEntry.pageNumber || 1,
          confidence: rawEntry.confidence ?? 0.3,
          status: 'Requires Verification',
          inSelectedMonth: false,
          isDuplicate: false,
          technicianName: result.technicianNameDetected || undefined,
          inTime: rawEntry.inTime,
          outTime: rawEntry.outTime,
          notes: rawEntry.notes || 'Unreadable or incomplete handwritten date',
        });
        continue;
      }

      const isoDate = formatIsoDate(day, month, year);
      const inSelectedMonth = month === selectedMonth && year === selectedYear;
      const isDuplicate = seenDates.has(isoDate);

      // Only add valid unique dates in tracking set once
      if (!isDuplicate && inSelectedMonth) {
        seenDates.add(isoDate);
      }

      const needsManualReview =
        rawEntry.unclearHandwriting ||
        rawEntry.confidence < 0.8 ||
        !inSelectedMonth ||
        isDuplicate;

      records.push({
        id: `date-${counter++}`,
        rawText: rawEntry.rawDate,
        isoDate,
        day,
        month,
        year,
        displayDate: formatDisplayDate(day, month, year),
        weekday: getWeekdayName(day, month, year),
        sourceDocument,
        pageNumber: rawEntry.pageNumber || 1,
        confidence: rawEntry.confidence ?? 0.9,
        status: needsManualReview ? 'Requires Verification' : 'Confirmed',
        inSelectedMonth,
        isDuplicate,
        technicianName: result.technicianNameDetected || undefined,
        inTime: rawEntry.inTime,
        outTime: rawEntry.outTime,
        notes: isDuplicate
          ? 'Duplicate date detected across job cards'
          : !inSelectedMonth
            ? `Date falls outside ${MONTHS[selectedMonth - 1]} ${selectedYear}`
            : rawEntry.unclearHandwriting
              ? 'Flagged for unclear handwriting'
              : rawEntry.notes,
      });
    }
  }

  return records.sort((a, b) => {
    if (!a.isoDate && !b.isoDate) return 0;
    if (!a.isoDate) return 1;
    if (!b.isoDate) return -1;
    return a.isoDate.localeCompare(b.isoDate);
  });
}

export function getUniqueConfirmedDays(records: ExtractedDateRecord[], selectedMonth: number, selectedYear: number): number[] {
  const days = new Set<number>();
  for (const r of records) {
    if (r.status === 'Confirmed' && r.month === selectedMonth && r.year === selectedYear && r.day >= 1 && r.day <= 31) {
      days.add(r.day);
    }
  }
  return Array.from(days).sort((a, b) => a - b);
}

export function buildReportFilename(
  customerName: string,
  locationName: string,
  monthName: string,
  year: number
): string {
  const clean = (s: string) =>
    s
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'UNKNOWN';

  return `SHARP_ATTENDANCE_${clean(customerName)}_${clean(locationName)}_${clean(monthName)}_${year}.pdf`;
}
