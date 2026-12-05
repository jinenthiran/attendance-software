import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addressEndsWithLocation,
  buildValidatedAddressMapping,
  formatAddressWithLocation,
  resolveCustomerByLocationId,
  verifyExtractedPdfContainsAddress,
  verifyGeneratedPdfSpansThreeRequirements,
} from './addressMapper';
import { SEED_CUSTOMERS } from './seedData';

test('resolves exact address strictly by location ID and appends location name without duplication', () => {
  const ambattur = buildValidatedAddressMapping('cust-abc-ambattur', SEED_CUSTOMERS);
  assert.equal(ambattur.valid, true);
  if (ambattur.valid) {
    assert.equal(ambattur.mapping.locationId, 'cust-abc-ambattur');
    assert.equal(ambattur.mapping.customerName, 'ABC Industries');
    assert.equal(ambattur.mapping.locationName, 'Ambattur Factory');
    assert.equal(
      ambattur.mapping.savedAddress,
      'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058'
    );
    assert.equal(
      ambattur.mapping.pdfAddress,
      'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory'
    );
  }

  assert.equal(
    formatAddressWithLocation(
      '46, 2nd Main Road, S. Kolathur, Engineers Avenue, Mylai Kapaleeshwarar Nagar',
      'Madipakkam'
    ),
    '46, 2nd Main Road, S. Kolathur, Engineers Avenue, Mylai Kapaleeshwarar Nagar, Madipakkam'
  );

  // Do not duplicate location name if it already appears at the end
  assert.equal(
    formatAddressWithLocation(
      '46, 2nd Main Road, Engineers Avenue, Madipakkam',
      'Madipakkam'
    ),
    '46, 2nd Main Road, Engineers Avenue, Madipakkam'
  );
  assert.equal(
    addressEndsWithLocation(
      '46, 2nd Main Road, Engineers Avenue, Madipakkam',
      'Madipakkam'
    ),
    true
  );
});

test('fails validation when location ID is missing or unknown', () => {
  assert.equal(resolveCustomerByLocationId('non-existent', SEED_CUSTOMERS), null);
  const res = buildValidatedAddressMapping('non-existent', SEED_CUSTOMERS);
  assert.equal(res.valid, false);
  if (!res.valid) {
    assert.match(res.error, /ADDRESS REPLACEMENT FAILED/);
  }
});

test('verifies extracted PDF page text contains all tokens of replaced address', () => {
  const expected = 'Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory';
  const goodText =
    'SHARP PEST CONTROL SERVICES Site Address: Plot No. 25, Industrial Estate, Ambattur, Chennai, Tamil Nadu - 600058, Ambattur Factory';
  const badText =
    'SHARP PEST CONTROL SERVICES Site Address: Old Customer Address, Chennai';

  assert.equal(verifyExtractedPdfContainsAddress(goodText, expected).matched, true);
  const badRes = verifyExtractedPdfContainsAddress(badText, expected);
  assert.equal(badRes.matched, false);
  assert.ok(badRes.missingTokens.includes('ambattur'));
  assert.ok(badRes.missingTokens.includes('600058'));
});

test('verifies all three PDF requirements directly against extracted spans', () => {
  const ok = verifyGeneratedPdfSpansThreeRequirements({
    spans: [
      { str: 'MONTHLY ATTENDANCE REPORT FOR THE MONTH OF', x: 100, y: 530, width: 320, height: 13 },
      { str: 'DECEMBER 2026', x: 425, y: 530, width: 110, height: 13 },
      { str: 'Location:', x: 54, y: 470, width: 55, height: 10 },
      { str: 'ABC Industries', x: 115, y: 470, width: 90, height: 10 },
      { str: 'Site Address:', x: 54, y: 445, width: 70, height: 10 },
      {
        str: '46, 2nd Main Road, S. Kolathur, Madipakkam',
        x: 130,
        y: 445,
        width: 240,
        height: 10,
      },
    ],
    expectedCustomerName: 'ABC Industries',
    expectedMonthName: 'December',
    expectedYear: 2026,
    expectedSavedAddress: '46, 2nd Main Road, S. Kolathur',
    expectedLocationName: 'Madipakkam',
    expectedPdfAddress: '46, 2nd Main Road, S. Kolathur, Madipakkam',
    locationField: { pageIndex: 0, x: 115, y: 470, width: 90, height: 11, fontSize: 10, originalText: 'Old' },
    monthField: { pageIndex: 0, x: 425, y: 530, width: 110, height: 13, fontSize: 13, originalText: 'NOV 2026' },
    addressField: {
      pageIndex: 0,
      x: 130,
      y: 445,
      width: 240,
      height: 12,
      fontSize: 10,
      originalText: 'Old Addr',
      maskBox: { x: 127, y: 440, width: 250, height: 20 },
    },
  });

  assert.equal(ok.allPassed, true);

  // Fails if Location still holds location name instead of Customer Name
  const wrongLoc = verifyGeneratedPdfSpansThreeRequirements({
    spans: [
      { str: 'MONTHLY ATTENDANCE REPORT FOR THE MONTH OF DECEMBER 2026', x: 100, y: 530, width: 420, height: 13 },
      { str: 'Location: Madipakkam', x: 54, y: 470, width: 120, height: 10 },
      { str: '46, 2nd Main Road, S. Kolathur, Madipakkam', x: 130, y: 445, width: 240, height: 10 },
    ],
    expectedCustomerName: 'ABC Industries',
    expectedMonthName: 'December',
    expectedYear: 2026,
    expectedSavedAddress: '46, 2nd Main Road, S. Kolathur',
    expectedLocationName: 'Madipakkam',
    expectedPdfAddress: '46, 2nd Main Road, S. Kolathur, Madipakkam',
    locationField: { pageIndex: 0, x: 105, y: 470, width: 80, height: 11, fontSize: 10, originalText: 'Madipakkam' },
    monthField: { pageIndex: 0, x: 410, y: 530, width: 110, height: 13, fontSize: 13, originalText: 'NOV 2026' },
    addressField: {
      pageIndex: 0,
      x: 130,
      y: 445,
      width: 240,
      height: 12,
      fontSize: 10,
      originalText: 'Old Addr',
      maskBox: { x: 127, y: 440, width: 250, height: 20 },
    },
  });
  assert.equal(wrongLoc.allPassed, false);
  assert.equal(wrongLoc.customerAfterLocationPassed, false);
  assert.equal(wrongLoc.monthInHeadingPassed, true);
  assert.equal(wrongLoc.addressWithLocationPassed, true);
});
