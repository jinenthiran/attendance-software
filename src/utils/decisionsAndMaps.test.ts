import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAttendanceDecisionInput,
  buildLocationDecisionInput,
  extractMapsGroundingSources,
  parseAttendanceDecisionAnswers,
  parseLocationDecisionAnswers,
} from './decisionsAndMaps';

test('parseAttendanceDecisionAnswers normalizes noul, choice, and rubric score cleanly', () => {
  const parsed = parseAttendanceDecisionAnswers({
    period_consistent: { type: 'noul', noul: 0.94, confidence: 0.94 },
    recommended_action: {
      type: 'choice',
      choice: 'auto_approve',
      confidence: 0.88,
      probabilities: { auto_approve: 0.88, spot_check_dates: 0.1, manual_audit_required: 0.02 },
    },
    readiness_score: {
      type: 'score',
      score: 2.7,
      confidence: 0.81,
      probabilities: { '0': 0.01, '1': 0.04, '2': 0.19, '3': 0.76 },
      legend: {
        '0': 'Critical gaps',
        '1': 'Needs verification',
        '2': 'Minor review',
        '3': 'Audit-ready',
      },
    },
  });

  assert.equal(parsed.periodConsistent.probability, 0.94);
  assert.equal(parsed.recommendedAction.choice, 'auto_approve');
  assert.equal(parsed.recommendedAction.probabilities[0].option, 'auto_approve');
  assert.equal(parsed.readinessScore.normalizedPercent, 90);
  assert.equal(parsed.readinessScore.topLevelLabel, 'Audit-ready');
});

test('parseLocationDecisionAnswers parses facility category and quality rubric', () => {
  const parsed = parseLocationDecisionAnswers({
    address_complete: { type: 'noul', noul: 0.91, confidence: 0.91 },
    facility_category: {
      type: 'choice',
      choice: 'industrial_plant',
      confidence: 0.85,
      probabilities: { industrial_plant: 0.85, food_warehouse: 0.1, other: 0.05 },
    },
    address_quality_score: {
      type: 'score',
      score: 2.85,
      confidence: 0.86,
      probabilities: { '0': 0, '1': 0.05, '2': 0.1, '3': 0.85 },
      legend: { '3': 'Complete enterprise address' },
    },
  });

  assert.equal(parsed.addressComplete.probability, 0.91);
  assert.equal(parsed.facilityCategory.choice, 'industrial_plant');
  assert.equal(parsed.addressQualityScore.normalizedPercent, 95);
  assert.equal(parsed.addressQualityScore.topLevelLabel, 'Complete enterprise address');
});

test('parseAttendanceDecisionAnswers throws when answers are missing', () => {
  assert.throws(() => parseAttendanceDecisionAnswers(undefined), /no answers/i);
});

test('extractMapsGroundingSources extracts deduplicated safe HTTPS links and review snippets', () => {
  const places = extractMapsGroundingSources([
    {
      maps: {
        uri: 'https://maps.google.com/?cid=123',
        title: 'Ambattur Industrial Estate',
        placeId: 'places/ChIJ123',
        placeAnswerSources: {
          reviewSnippets: [{ content: 'Major manufacturing hub in Chennai.' }],
        },
      },
    },
    {
      maps: {
        uri: 'https://maps.google.com/?cid=123',
        title: 'Duplicate Entry',
      },
    },
    {
      maps: {
        uri: 'javascript:alert(1)',
        title: 'Unsafe URL',
      },
    },
  ]);

  assert.equal(places.length, 1);
  assert.equal(places[0].title, 'Ambattur Industrial Estate');
  assert.equal(places[0].uri, 'https://maps.google.com/?cid=123');
  assert.deepEqual(places[0].reviewSnippets, ['Major manufacturing hub in Chennai.']);
});

test('decision input builders serialize structured fields cleanly', () => {
  const locJson = buildLocationDecisionInput({
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot 25, Industrial Estate',
    city: 'Chennai',
    pinCode: '600058',
  });
  assert.match(locJson, /"customerName":"ABC Industries"/);

  const attJson = buildAttendanceDecisionInput({
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot 25',
    monthLabel: 'December 2026',
    employeeName: 'R. Kumar',
    extractedDates: [{ isoDate: '2026-12-05', confidence: 0.95, status: 'Confirmed' }],
    warnings: [],
  });
  assert.match(attJson, /"totalDates":1/);
});
