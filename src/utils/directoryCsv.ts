import { CustomerLocation } from '../types/attendance';

export const DIRECTORY_CSV_HEADERS = [
  'Location ID',
  'Customer Identification Number',
  'Customer Name',
  'Location Name',
  'Full Address',
  'City',
  'State',
  'PIN Code',
  'Status',
] as const;

export function escapeCsvCell(value: string | number | undefined | null): string {
  const str = value == null ? '' : String(value);
  if (/[\t",\r\n]/.test(str) || str.startsWith(' ') || str.endsWith(' ')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatDirectoryCsvFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `customers_export_${year}${month}${day}.csv`;
}

export function buildDirectoryCsv(customers: CustomerLocation[]): string {
  const headerLine = DIRECTORY_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const dataLines = customers.map((c) =>
    [
      c.id,
      c.customerCode ?? '',
      c.customerName,
      c.locationName,
      c.fullAddress,
      c.city,
      c.state,
      c.pinCode,
      c.status,
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',')
  );

  return [headerLine, ...dataLines].join('\r\n');
}
