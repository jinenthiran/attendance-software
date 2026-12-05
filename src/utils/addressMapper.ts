import { CustomerLocation, PdfFieldBox, ValidatedAddressMapping } from '../types/attendance';
import { normalizeText } from './locationMatcher';

export function resolveCustomerByLocationId(
  locationId: string | null | undefined,
  directory: CustomerLocation[]
): CustomerLocation | null {
  if (!locationId) return null;
  return directory.find((c) => c.id === locationId) ?? null;
}

/**
 * Checks whether the given address already ends with the selected location name
 * (ignoring case, trailing punctuation, and whitespace).
 */
export function addressEndsWithLocation(address: string, locationName: string): boolean {
  const cleanAddr = normalizeText(address.replace(/[.,;:\-\s]+$/g, ''));
  const cleanLoc = normalizeText(locationName);
  if (!cleanAddr || !cleanLoc) return false;
  if (cleanAddr === cleanLoc) return true;
  return cleanAddr.endsWith(` ${cleanLoc}`) || cleanAddr.endsWith(cleanLoc);
}

/**
 * Appends the selected location name at the end of the saved address
 * unless it already appears at the end of the address.
 */
export function formatAddressWithLocation(savedAddress: string, locationName: string): string {
  const addr = savedAddress.trim().replace(/[,\s]+$/g, '');
  const loc = locationName.trim();
  if (!addr) return loc;
  if (!loc) return savedAddress.trim();

  if (addressEndsWithLocation(addr, loc)) {
    return savedAddress.trim();
  }
  return `${addr}, ${loc}`;
}

export type AddressMappingValidationResult =
  | {
      valid: true;
      customer: CustomerLocation;
      mapping: ValidatedAddressMapping;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Resolves the customer record strictly by Location ID from the Customer & Location Directory
 * and validates that customer, location, and registered address belong together.
 */
export function buildValidatedAddressMapping(
  locationId: string | null | undefined,
  directory: CustomerLocation[]
): AddressMappingValidationResult {
  if (!locationId) {
    return {
      valid: false,
      error: 'ADDRESS REPLACEMENT FAILED. No location ID was selected from the Customer Directory.',
    };
  }

  const record = resolveCustomerByLocationId(locationId, directory);
  if (!record) {
    return {
      valid: false,
      error: 'ADDRESS REPLACEMENT FAILED. Selected location ID was not found in the Customer Directory.',
    };
  }

  const customerName = record.customerName.trim();
  const locationName = record.locationName.trim();
  const savedAddress = record.fullAddress.trim();

  if (!customerName || !locationName || !savedAddress) {
    return {
      valid: false,
      error:
        'ADDRESS REPLACEMENT FAILED. Selected Customer Directory record is missing Customer Name, Location Name, or Registered Address.',
    };
  }

  const pdfAddress = formatAddressWithLocation(savedAddress, locationName);

  return {
    valid: true,
    customer: record,
    mapping: {
      customerId: record.customerCode?.trim() || record.id,
      locationId: record.id,
      customerName,
      locationName,
      savedAddress,
      pdfAddress,
      fullAddress: pdfAddress,
    },
  };
}

/**
 * Verifies that extracted text from the target PDF page actually contains
 * the registered address tokens.
 */
export function verifyExtractedPdfContainsAddress(
  extractedPageText: string,
  expectedAddress: string
): { matched: boolean; matchedTokens: string[]; missingTokens: string[] } {
  const normPage = normalizeText(extractedPageText);
  const expectedTokens = Array.from(
    new Set(
      normalizeText(expectedAddress)
        .split(' ')
        .filter((t) => t.length >= 2)
    )
  );

  if (expectedTokens.length === 0) {
    return { matched: false, matchedTokens: [], missingTokens: [] };
  }

  const pageWords = new Set(normPage.split(' ').filter(Boolean));
  const matchedTokens: string[] = [];
  const missingTokens: string[] = [];

  for (const tok of expectedTokens) {
    if (pageWords.has(tok) || normPage.includes(tok)) {
      matchedTokens.push(tok);
    } else {
      missingTokens.push(tok);
    }
  }

  return {
    matched: missingTokens.length === 0,
    matchedTokens,
    missingTokens,
  };
}

export interface PdfExtractedSpanItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ThreePointPdfVerificationResult {
  allPassed: boolean;
  customerAfterLocationPassed: boolean;
  monthInHeadingPassed: boolean;
  addressWithLocationPassed: boolean;
  failures: string[];
  detail: string;
}

/**
 * Verifies all three mandatory visual/text conditions directly against
 * extracted PDF.js spans of the generated PDF page:
 * 1. Customer name appears after "Location:".
 * 2. Selected month and year appear after "MONTH OF" on the same line (when present) / in heading.
 * 3. Saved address ends with the selected location name.
 */
export function verifyGeneratedPdfSpansThreeRequirements(params: {
  spans: PdfExtractedSpanItem[];
  expectedCustomerName: string;
  expectedMonthName: string;
  expectedYear: number;
  expectedSavedAddress: string;
  expectedLocationName: string;
  expectedPdfAddress: string;
  locationField: PdfFieldBox | null;
  monthField: PdfFieldBox | null;
  addressField: PdfFieldBox | null;
}): ThreePointPdfVerificationResult {
  const failures: string[] = [];

  // Group extracted spans into horizontal rows (within 6pt Y) sorted left-to-right
  const rows: Array<{ y: number; spans: PdfExtractedSpanItem[]; text: string }> = [];
  for (const sp of params.spans) {
    if (!sp.str.trim()) continue;
    const row = rows.find((r) => Math.abs(r.y - sp.y) <= 6);
    if (row) {
      row.spans.push(sp);
      row.spans.sort((a, b) => a.x - b.x);
      row.text = row.spans.map((s) => s.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
    } else {
      rows.push({ y: sp.y, spans: [sp], text: sp.str.trim() });
    }
  }

  // 1. Verify Customer Name appears after "Location:"
  let customerAfterLocationPassed = false;
  const normCust = normalizeText(params.expectedCustomerName);
  const locRow = params.locationField
    ? rows.find((r) => Math.abs(r.y - params.locationField!.y) <= 8)
    : rows.find((r) => /\blocation\s*:/i.test(r.text));

  if (locRow && normCust) {
    const locMatch = locRow.text.match(/\blocation\s*:\s*(.*)$/i);
    if (locMatch) {
      const afterLabelNorm = normalizeText(locMatch[1]);
      const custTokens = normCust.split(' ').filter(Boolean);
      customerAfterLocationPassed = custTokens.every((t) => afterLabelNorm.includes(t));
    } else if (params.locationField) {
      const rightText = normalizeText(
        locRow.spans
          .filter((s) => s.x >= params.locationField!.x - 10)
          .map((s) => s.str)
          .join(' ')
      );
      const custTokens = normCust.split(' ').filter(Boolean);
      customerAfterLocationPassed = custTokens.every((t) => rightText.includes(t));
    }
  }
  if (!customerAfterLocationPassed) {
    failures.push(
      `Customer name "${params.expectedCustomerName}" was not verified after "Location:" on the generated PDF.`
    );
  }

  // 2. Verify Month and Year appear after "MONTH OF" on the same line (or at monthField row)
  let monthInHeadingPassed = false;
  const normMonth = normalizeText(params.expectedMonthName);
  const yearStr = String(params.expectedYear);
  const monthRow = params.monthField
    ? rows.find((r) => Math.abs(r.y - params.monthField!.y) <= 8)
    : rows.find((r) => /\bmonth\s+of\b/i.test(r.text));

  if (monthRow) {
    const monthOfMatch = monthRow.text.match(/\bmonth\s+of\b[\s:\-]*(.*)$/i);
    if (monthOfMatch) {
      const afterMonthOf = normalizeText(monthOfMatch[1]);
      monthInHeadingPassed = afterMonthOf.includes(normMonth) && afterMonthOf.includes(yearStr);
    } else {
      const rowNorm = normalizeText(monthRow.text);
      monthInHeadingPassed = rowNorm.includes(normMonth) && rowNorm.includes(yearStr);
    }
  }
  if (!monthInHeadingPassed) {
    failures.push(
      `Reporting month "${params.expectedMonthName.toUpperCase()} ${yearStr}" was not verified on the heading line of the generated PDF.`
    );
  }

  // 3. Verify saved address + selected location name appear in the address block
  let addressWithLocationPassed = false;
  const fullPageText = rows.map((r) => r.text).join(' ');
  const addrRegionText = params.addressField
    ? rows
        .filter((r) => {
          const af = params.addressField!;
          const topBound = (af.maskBox ? af.maskBox.y + af.maskBox.height : af.y + af.height + 6) + 6;
          const bottomBound = (af.maskBox ? af.maskBox.y : af.y - 45) - 6;
          return r.y <= topBound && r.y >= bottomBound;
        })
        .map((r) =>
          r.spans
            .filter((s) => s.x >= params.addressField!.x - 16)
            .map((s) => s.str)
            .join(' ')
        )
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    : fullPageText;

  const addrTokensCheck = verifyExtractedPdfContainsAddress(
    addrRegionText || fullPageText,
    params.expectedPdfAddress
  );
  const endsWithLoc = addressEndsWithLocation(
    addrRegionText || params.expectedPdfAddress,
    params.expectedLocationName
  );
  addressWithLocationPassed =
    addrTokensCheck.matched &&
    endsWithLoc &&
    addressEndsWithLocation(params.expectedPdfAddress, params.expectedLocationName);

  if (!addressWithLocationPassed) {
    failures.push(
      'ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED.'
    );
  }

  const allPassed = customerAfterLocationPassed && monthInHeadingPassed && addressWithLocationPassed;
  return {
    allPassed,
    customerAfterLocationPassed,
    monthInHeadingPassed,
    addressWithLocationPassed,
    failures,
    detail: allPassed
      ? `Verified Customer ("${params.expectedCustomerName}" after Location:), Heading ("${params.expectedMonthName.toUpperCase()} ${yearStr}"), and Address ending with "${params.expectedLocationName}".`
      : failures.join(' '),
  };
}
