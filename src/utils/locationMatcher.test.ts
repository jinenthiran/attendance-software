import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapSpreadsheetRowsToCustomers,
  matchCustomerLocation,
  parseSpreadsheetRowsWithValidation,
} from './locationMatcher';
import { CustomerLocation } from '../types/attendance';

const directory: CustomerLocation[] = [
  {
    id: 'cust-1',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pinCode: '600058',
    customerCode: 'SHP-1001',
    status: 'Active',
  },
  {
    id: 'cust-2',
    customerName: 'XYZ Enterprises',
    locationName: 'Guindy Office',
    fullAddress: 'Guindy Industrial Estate, Chennai, Tamil Nadu',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pinCode: '600032',
    customerCode: 'SHP-1002',
    status: 'Active',
  },
  {
    id: 'cust-3',
    customerName: 'Apex Logistics Pvt Ltd',
    locationName: 'Sriperumbudur Warehouse',
    fullAddress: 'Survey No. 118, SIPCOT Industrial Park, Sriperumbudur, Tamil Nadu',
    city: 'Kanchipuram',
    state: 'Tamil Nadu',
    pinCode: '602105',
    status: 'Active',
  },
];

test('matches exact location name and returns saved address without alteration', () => {
  const res = matchCustomerLocation('Ambattur Factory', directory);
  assert.equal(res.status, 'exact');
  assert.equal(res.bestMatch?.customerName, 'ABC Industries');
  assert.equal(
    res.bestMatch?.fullAddress,
    'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu'
  );
});

test('supports spelling variations and partial location matches', () => {
  const res = matchCustomerLocation('Ambatur Factry', directory);
  assert.ok(res.bestMatch !== null || res.candidates.length > 0);
  const top = res.bestMatch ?? res.candidates[0].customer;
  assert.equal(top.id, 'cust-1');
});

test('returns not_found with directory guidance when no match exists', () => {
  const res = matchCustomerLocation('Coimbatore Textile Hub', directory);
  assert.equal(res.status, 'not_found');
  assert.equal(res.bestMatch, null);
  assert.match(res.message, /Location not found in Customer Directory/);
});

test('maps spreadsheet rows cleanly into customer records', () => {
  const mapped = mapSpreadsheetRowsToCustomers([
    {
      'Customer Name': 'Titan Precision Ltd',
      'Location Name': 'Hosur Plant 2',
      'Full Address': 'Plot 42, SIPCOT Phase II, Hosur, Tamil Nadu',
      City: 'Hosur',
      State: 'Tamil Nadu',
      'PIN Code': '635126',
      'Customer Identification Number': 'SHP-2040',
      Status: 'Active',
    },
  ]);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].customerName, 'Titan Precision Ltd');
  assert.equal(mapped[0].locationName, 'Hosur Plant 2');
  assert.equal(mapped[0].customerCode, 'SHP-2040');
});

test('parseSpreadsheetRowsWithValidation flags missing mandatory fields without dropping incomplete rows', () => {
  const parsed = parseSpreadsheetRowsWithValidation([
    {
      'Customer Name': 'Delta Motors',
      'Location Name': 'Oragadam Plant',
      'Full Address': 'Plot 12, SIPCOT Oragadam, Tamil Nadu',
      City: 'Kanchipuram',
    },
    {
      'Customer Name': '',
      'Location Name': 'Guindy Depot',
      'Full Address': 'Guindy Estate, Chennai',
    },
    {
      'Customer Name': 'Beta Pharma',
      'Location Name': '',
      'Full Address': '',
      City: 'Chennai',
    },
    {
      'Customer Name': '',
      'Location Name': '',
      'Full Address': '',
    },
  ]);

  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].isValid, true);
  assert.deepEqual(parsed[0].missingFields, []);

  assert.equal(parsed[1].isValid, false);
  assert.deepEqual(parsed[1].missingFields, ['Customer Name']);
  assert.equal(parsed[1].rowNumber, 3);

  assert.equal(parsed[2].isValid, false);
  assert.deepEqual(parsed[2].missingFields, ['Location Name', 'Full Address']);
});
