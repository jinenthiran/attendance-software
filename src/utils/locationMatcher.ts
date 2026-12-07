import { CustomerLocation, LocationMatchCandidate, LocationMatchResult } from '../types/attendance';

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

export function stringSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const dist = levenshteinDistance(na, nb);
  return Math.max(0, 1 - dist / maxLen);
}

function tokenOverlapScore(query: string, target: string): number {
  const qTokens = normalizeText(query).split(' ').filter(Boolean);
  const tTokens = normalizeText(target).split(' ').filter(Boolean);
  if (qTokens.length === 0 || tTokens.length === 0) return 0;

  let matched = 0;
  for (const qt of qTokens) {
    const exactOrClose = tTokens.some(
      (tt) => tt === qt || tt.includes(qt) || qt.includes(tt) || stringSimilarity(qt, tt) >= 0.8
    );
    if (exactOrClose) matched++;
  }
  return matched / qTokens.length;
}

export function matchCustomerLocation(
  queryLocation: string,
  directory: CustomerLocation[],
  options?: {
    customerHint?: string;
    addressHint?: string;
    threshold?: number;
    semanticScores?: Record<string, number>;
  }
): LocationMatchResult {
  const trimmed = queryLocation.trim();
  const threshold = options?.threshold ?? 0.55;

  if (!trimmed) {
    return {
      status: 'not_found',
      bestMatch: null,
      candidates: [],
      message: 'Please enter or select a customer location.',
    };
  }

  const activeDir = directory.filter((c) => c.status !== 'Inactive');
  const pool = activeDir.length > 0 ? activeDir : directory;

  const normQuery = normalizeText(trimmed);

  // 1. Exact normalized location match first
  const exactMatches = pool.filter((c) => normalizeText(c.locationName) === normQuery);
  if (exactMatches.length === 1) {
    const match = exactMatches[0];
    return {
      status: 'exact',
      bestMatch: match,
      candidates: [
        {
          customer: match,
          score: 1,
          matchType: 'exact',
          reason: 'Exact location name match in Customer Directory',
        },
      ],
      message: `Matched exact location: ${match.customerName} — ${match.locationName}`,
    };
  }

  if (exactMatches.length > 1) {
    // Disambiguate with customerHint if provided
    if (options?.customerHint) {
      const hintNorm = normalizeText(options.customerHint);
      const customerExact = exactMatches.find((m) => normalizeText(m.customerName) === hintNorm);
      if (customerExact) {
        return {
          status: 'exact',
          bestMatch: customerExact,
          candidates: exactMatches.map((c) => ({
            customer: c,
            score: c.id === customerExact.id ? 1 : 0.85,
            matchType: 'exact',
            reason: 'Exact location and customer name match',
          })),
          message: `Matched exact location: ${customerExact.customerName} — ${customerExact.locationName}`,
        };
      }
    }

    return {
      status: 'ambiguous',
      bestMatch: null,
      candidates: exactMatches.map((c) => ({
        customer: c,
        score: 0.95,
        matchType: 'exact',
        reason: 'Multiple customers share this location name; please confirm.',
      })),
      message: 'Multiple locations match this name. Please select the intended customer.',
    };
  }

  // 2. Score spelling variations, partial matches, customer hints, address evidence, and optional semantic scores
  const scored: LocationMatchCandidate[] = pool.map((customer) => {
    const normLoc = normalizeText(customer.locationName);
    const locSim = stringSimilarity(normQuery, normLoc);
    const locToken = tokenOverlapScore(normQuery, normLoc);
    const containsBonus = normLoc.includes(normQuery) || normQuery.includes(normLoc) ? 0.25 : 0;

    let score = Math.max(locSim, locToken * 0.9) + containsBonus;

    const reasons: string[] = [];
    if (containsBonus > 0) reasons.push('Partial location match');
    else if (locSim >= 0.72) reasons.push('Close spelling match');

    if (options?.customerHint) {
      const custSim = Math.max(
        stringSimilarity(options.customerHint, customer.customerName),
        tokenOverlapScore(options.customerHint, customer.customerName)
      );
      if (custSim > 0.5) {
        score += custSim * 0.2;
        reasons.push('Customer name evidence');
      }
    }

    if (options?.addressHint) {
      const addrOverlap = tokenOverlapScore(options.addressHint, customer.fullAddress);
      if (addrOverlap > 0.3) {
        score += addrOverlap * 0.2;
        reasons.push('Address evidence');
      }
    }

    const semScore = options?.semanticScores?.[customer.id];
    if (typeof semScore === 'number' && semScore > 0.65) {
      score = Math.max(score, semScore);
      reasons.push('Semantic similarity');
    }

    const bounded = Math.min(0.99, Number(score.toFixed(3)));
    const matchType: LocationMatchCandidate['matchType'] =
      containsBonus > 0
        ? 'partial'
        : semScore && semScore >= score
          ? 'semantic'
          : 'fuzzy';

    return {
      customer,
      score: bounded,
      matchType,
      reason: reasons.join(' + ') || 'Directory similarity match',
    };
  });

  const filtered = scored
    .filter((item) => item.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  if (filtered.length === 0) {
    return {
      status: 'not_found',
      bestMatch: null,
      candidates: [],
      message: 'Location not found in Customer Directory. Please add or select the correct location.',
    };
  }

  const top = filtered[0];
  const second = filtered[1];

  // If top two candidates are very close, request user confirmation
  if (second && top.score - second.score < 0.08) {
    return {
      status: 'ambiguous',
      bestMatch: null,
      candidates: filtered,
      message: 'Multiple possible locations found. Please confirm the exact customer location.',
    };
  }

  if (top.score >= 0.82) {
    return {
      status: 'suggested',
      bestMatch: top.customer,
      candidates: filtered,
      message: `Matched ${top.customer.customerName} — ${top.customer.locationName} (${Math.round(top.score * 100)}% confidence)`,
    };
  }

  return {
    status: 'ambiguous',
    bestMatch: null,
    candidates: filtered,
    message: 'Low confidence match. Please confirm or add the location in the Customer Directory.',
  };
}

export type MandatoryCustomerField = 'Customer Name' | 'Location Name' | 'Full Address';

export interface ParsedImportRow {
  rowNumber: number;
  data: Omit<CustomerLocation, 'id'>;
  missingFields: MandatoryCustomerField[];
  isValid: boolean;
}

export function parseSpreadsheetRowsWithValidation(
  rows: Array<Record<string, unknown>>
): ParsedImportRow[] {
  const pickField = (row: Record<string, unknown>, candidates: string[]): string => {
    const entries = Object.entries(row);
    for (const candidate of candidates) {
      const target = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
      const found = entries.find(([key]) => {
        const normKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
        return normKey === target || normKey.includes(target);
      });
      if (found && found[1] !== undefined && found[1] !== null) {
        return String(found[1]).trim();
      }
    }
    return '';
  };

  const results: ParsedImportRow[] = [];

  rows.forEach((row, idx) => {
    const customerName = pickField(row, ['Customer Name', 'Customer', 'Client Name', 'Client']);
    const locationName = pickField(row, [
      'Location Name',
      'Location',
      'Branch',
      'Site Name',
      'Site',
    ]);
    const fullAddress = pickField(row, [
      'Full Address',
      'Address',
      'Site Address',
      'Registered Address',
    ]);
    const city = pickField(row, ['City', 'Town']);
    const state = pickField(row, ['State', 'Province']);
    const pinCode = pickField(row, ['PIN Code', 'Pincode', 'PIN', 'Zip', 'Postal Code']);
    const customerCode = pickField(row, [
      'Customer Identification Number',
      'Customer ID',
      'Customer Code',
      'Code',
      'CIN',
    ]);
    const rawStatus = pickField(row, ['Status', 'State Status']).toLowerCase();
    const status: 'Active' | 'Inactive' = rawStatus === 'inactive' ? 'Inactive' : 'Active';

    const hasAnyValue = Boolean(
      customerName || locationName || fullAddress || city || state || pinCode || customerCode
    );
    if (!hasAnyValue) {
      return;
    }

    const missingFields: MandatoryCustomerField[] = [];
    if (!customerName) missingFields.push('Customer Name');
    if (!locationName) missingFields.push('Location Name');
    if (!fullAddress) missingFields.push('Full Address');

    results.push({
      rowNumber: idx + 2,
      data: {
        customerName,
        locationName,
        fullAddress,
        city,
        state,
        pinCode,
        ...(customerCode ? { customerCode } : {}),
        status,
      },
      missingFields,
      isValid: missingFields.length === 0,
    });
  });

  return results;
}

export function mapSpreadsheetRowsToCustomers(
  rows: Array<Record<string, unknown>>
): Array<Omit<CustomerLocation, 'id'>> {
  return parseSpreadsheetRowsWithValidation(rows)
    .filter((item) => item.isValid)
    .map((item) => item.data);
}
