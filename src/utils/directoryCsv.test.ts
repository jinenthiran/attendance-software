import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectoryCsv,
  escapeCsvCell,
  formatDirectoryCsvFilename,
} from './directoryCsv';
import { CustomerLocation } from '../types/attendance';

test('escapeCsvCell quotes commas, double quotes, and newlines per RFC 4180', () => {
  assert.equal(escapeCsvCell('Chennai'), 'Chennai');
  assert.equal(
    escapeCsvCell('Plot No. 25, Ambattur, Chennai'),
    '"Plot No. 25, Ambattur, Chennai"'
  );
  assert.equal(escapeCsvCell('Unit "A", Wing 2'), '"Unit ""A"", Wing 2"');
  assert.equal(escapeCsvCell('Line 1\nLine 2'), '"Line 1\nLine 2"');
  assert.equal(escapeCsvCell(undefined), '');
});

test('buildDirectoryCsv exports header and all customer directory rows cleanly', () => {
  const sample: CustomerLocation[] = [
    {
      id: 'cust-1',
      customerCode: 'SHP-1001',
      customerName: 'ABC Industries',
      locationName: 'Ambattur Factory',
      fullAddress: 'Plot No. 25, Industrial Estate, Ambattur, Chennai - 600058',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pinCode: '600058',
      status: 'Active',
    },
    {
      id: 'cust-2',
      customerName: 'Apex "North" Logistics',
      locationName: 'Sriperumbudur Hub',
      fullAddress: 'Survey No. 118, SIPCOT Park',
      city: 'Kanchipuram',
      state: 'Tamil Nadu',
      pinCode: '602105',
      status: 'Inactive',
    },
  ];

  const csv = buildDirectoryCsv(sample);
  const lines = csv.split('\r\n');

  assert.equal(lines.length, 3);
  assert.equal(
    lines[0],
    'Location ID,Customer Identification Number,Customer Name,Location Name,Full Address,City,State,PIN Code,Status'
  );
  assert.equal(
    lines[1],
    'cust-1,SHP-1001,ABC Industries,Ambattur Factory,"Plot No. 25, Industrial Estate, Ambattur, Chennai - 600058",Chennai,Tamil Nadu,600058,Active'
  );
  assert.equal(
    lines[2],
    'cust-2,,"Apex ""North"" Logistics",Sriperumbudur Hub,"Survey No. 118, SIPCOT Park",Kanchipuram,Tamil Nadu,602105,Inactive'
  );
});

test('buildDirectoryCsv still returns header line when directory is empty', () => {
  const csv = buildDirectoryCsv([]);
  assert.equal(
    csv,
    'Location ID,Customer Identification Number,Customer Name,Location Name,Full Address,City,State,PIN Code,Status'
  );
});

test('formatDirectoryCsvFilename generates YYYYMMDD timestamped filename', () => {
  assert.equal(
    formatDirectoryCsvFilename(new Date(2023, 9, 27)),
    'customers_export_20231027.csv'
  );
  assert.equal(
    formatDirectoryCsvFilename(new Date(2026, 0, 5)),
    'customers_export_20260105.csv'
  );
});
