export interface DecisionNoulSummary {
  probability: number;
  confidence: number;
}

export interface DecisionChoiceSummary {
  choice: string;
  confidence: number;
  probabilities: Array<{ option: string; probability: number }>;
}

export interface DecisionScoreSummary {
  score: number;
  maxIndex: number;
  normalizedPercent: number;
  confidence: number;
  topLevelIndex: number;
  topLevelLabel: string;
  legend: Record<string, string>;
}

export interface AttendanceDecisionReport {
  periodConsistent: DecisionNoulSummary;
  recommendedAction: DecisionChoiceSummary;
  readinessScore: DecisionScoreSummary;
}

export interface LocationDecisionReport {
  addressComplete: DecisionNoulSummary;
  facilityCategory: DecisionChoiceSummary;
  addressQualityScore: DecisionScoreSummary;
}

export interface MapsGroundingPlace {
  title: string;
  uri: string;
  placeId?: string;
  reviewSnippets: string[];
}

export const ATTENDANCE_READINESS_CRITERIA = [
  'Critical gaps: missing dates, period mismatch, or unresolved invalid entries.',
  'Needs verification: multiple low-confidence or unconfirmed dates require review.',
  'Minor review: mostly verified with minor manual date checks recommended.',
  'Audit-ready: consistent service dates and verified metadata ready for PDF generation.',
] as const;

export const ATTENDANCE_ACTION_CRITERIA: Record<string, string> = {
  auto_approve: 'All dates match reporting period with high confidence and no warnings.',
  manual_audit_required: 'Contains duplicate dates, out-of-month entries, or template field gaps.',
  reject_incomplete: 'Missing mandatory dates or location verification.',
  spot_check_dates: 'Mostly valid with a few low-confidence dates needing operator review.',
};

export const LOCATION_QUALITY_CRITERIA = [
  'Incomplete: missing street/site specifics or ambiguous city/PIN.',
  'Minimal: basic area listed but lacks street, plot, or landmark details.',
  'Dispatchable: clear branch and area details suitable for routine routing.',
  'Complete enterprise address: full street/industrial details, city, state, and PIN.',
] as const;

export const FACILITY_CATEGORY_CRITERIA: Record<string, string> = {
  commercial_office: 'Corporate office, IT park, business tower, or branch office.',
  food_warehouse: 'Cold storage, food processing plant, kitchen, or distribution hub.',
  healthcare_hospitality: 'Hospital, clinic, hotel, or pharmaceutical facility.',
  industrial_plant: 'Manufacturing plant, factory, industrial estate, or SIPCOT unit.',
  other: 'Residential complex, retail store, or other commercial site.',
};

export interface RawDecisionAnswer {
  type?: string;
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
}

function clampUnit(n: unknown, fallback = 0): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function parseNoul(answer: RawDecisionAnswer | undefined, name: string): DecisionNoulSummary {
  if (!answer || answer.type !== 'noul' || typeof answer.noul !== 'number') {
    throw new Error(`Missing or invalid noul answer for "${name}".`);
  }
  return {
    probability: clampUnit(answer.noul),
    confidence: clampUnit(answer.confidence, Math.max(answer.noul, 1 - answer.noul)),
  };
}

function parseChoice(answer: RawDecisionAnswer | undefined, name: string): DecisionChoiceSummary {
  if (!answer || answer.type !== 'choice' || typeof answer.choice !== 'string') {
    throw new Error(`Missing or invalid choice answer for "${name}".`);
  }
  const probs = Object.entries(answer.probabilities ?? {})
    .map(([option, probability]) => ({
      option,
      probability: clampUnit(probability),
    }))
    .sort((a, b) => b.probability - a.probability);

  return {
    choice: answer.choice,
    confidence: clampUnit(answer.confidence),
    probabilities: probs,
  };
}

function parseScore(
  answer: RawDecisionAnswer | undefined,
  criteriaLength: number,
  name: string
): DecisionScoreSummary {
  if (!answer || answer.type !== 'score' || typeof answer.score !== 'number') {
    throw new Error(`Missing or invalid score answer for "${name}".`);
  }
  const maxIndex = Math.max(1, criteriaLength - 1);
  const clampedScore = Math.max(0, Math.min(maxIndex, answer.score));
  const sortedLevels = Object.entries(answer.probabilities ?? {}).sort(
    ([, a], [, b]) => Number(b) - Number(a)
  );
  const topKey = sortedLevels[0]?.[0] ?? String(Math.round(clampedScore));
  const legend = answer.legend ?? {};

  return {
    score: Number(clampedScore.toFixed(3)),
    maxIndex,
    normalizedPercent: Math.round((clampedScore / maxIndex) * 100),
    confidence: clampUnit(answer.confidence),
    topLevelIndex: Number(topKey),
    topLevelLabel: legend[topKey] ?? '',
    legend,
  };
}

export function buildAttendanceDecisionInput(payload: {
  customerName: string;
  locationName: string;
  fullAddress: string;
  monthLabel: string;
  employeeName: string;
  extractedDates: Array<{
    isoDate?: string;
    confidence?: number;
    status?: string;
    inSelectedMonth?: boolean;
    isDuplicate?: boolean;
    notes?: string;
  }>;
  warnings: string[];
}): string {
  return JSON.stringify({
    customerName: payload.customerName,
    locationName: payload.locationName,
    fullAddress: payload.fullAddress,
    reportingPeriod: payload.monthLabel,
    technicianName: payload.employeeName,
    totalDates: payload.extractedDates.length,
    dates: payload.extractedDates.map((d) => ({
      isoDate: d.isoDate,
      confidence: d.confidence,
      status: d.status,
      inSelectedMonth: d.inSelectedMonth,
      isDuplicate: d.isDuplicate,
      notes: d.notes,
    })),
    templateWarnings: payload.warnings,
  });
}

export function parseAttendanceDecisionAnswers(
  answers: Record<string, RawDecisionAnswer> | undefined
): AttendanceDecisionReport {
  if (!answers) {
    throw new Error('Decisions API returned no answers for attendance scoring.');
  }
  return {
    periodConsistent: parseNoul(answers.period_consistent, 'period_consistent'),
    recommendedAction: parseChoice(answers.recommended_action, 'recommended_action'),
    readinessScore: parseScore(
      answers.readiness_score,
      ATTENDANCE_READINESS_CRITERIA.length,
      'readiness_score'
    ),
  };
}

export function buildLocationDecisionInput(payload: {
  customerName: string;
  locationName: string;
  fullAddress: string;
  city?: string;
  state?: string;
  pinCode?: string;
  customerCode?: string;
}): string {
  return JSON.stringify({
    customerName: payload.customerName,
    locationName: payload.locationName,
    fullAddress: payload.fullAddress,
    city: payload.city || '',
    state: payload.state || '',
    pinCode: payload.pinCode || '',
    customerCode: payload.customerCode || '',
  });
}

export function parseLocationDecisionAnswers(
  answers: Record<string, RawDecisionAnswer> | undefined
): LocationDecisionReport {
  if (!answers) {
    throw new Error('Decisions API returned no answers for location scoring.');
  }
  return {
    addressComplete: parseNoul(answers.address_complete, 'address_complete'),
    facilityCategory: parseChoice(answers.facility_category, 'facility_category'),
    addressQualityScore: parseScore(
      answers.address_quality_score,
      LOCATION_QUALITY_CRITERIA.length,
      'address_quality_score'
    ),
  };
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface RawGroundingChunk {
  maps?: {
    uri?: string;
    title?: string;
    placeId?: string;
    placeAnswerSources?: {
      reviewSnippets?: Array<{
        content?: string;
        reviewUri?: string;
        authorAttribution?: { displayName?: string };
      }>;
    };
  };
}

export function extractMapsGroundingSources(
  groundingChunks: RawGroundingChunk[] | undefined
): MapsGroundingPlace[] {
  if (!Array.isArray(groundingChunks)) return [];
  const seen = new Set<string>();
  const places: MapsGroundingPlace[] = [];

  for (const chunk of groundingChunks) {
    const maps = chunk?.maps;
    if (!maps || !isSafeHttpUrl(maps.uri)) continue;
    const uri = maps.uri.trim();
    if (seen.has(uri)) continue;
    seen.add(uri);

    const snippets = (maps.placeAnswerSources?.reviewSnippets ?? [])
      .map((s) => (typeof s?.content === 'string' ? s.content.trim() : ''))
      .filter(Boolean);

    places.push({
      title: (maps.title || 'View on Google Maps').trim(),
      uri,
      ...(maps.placeId ? { placeId: maps.placeId } : {}),
      reviewSnippets: snippets,
    });
  }

  return places;
}
