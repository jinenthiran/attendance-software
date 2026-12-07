import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkArray, formatHumanRetryDuration, parseGeminiError } from './geminiErrors';

test('parseGeminiError detects daily free-tier 429 quota JSON and strips raw JSON blob', () => {
  const raw429 = `Job card extraction error: {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.\\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-4-hydrogen, description: Generate content requests per day limit exceeded on Free Tier.\\nPlease retry in 3h15m25.653729385s.","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"20"}]},{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"11725s"}]}}`;

  const parsed = parseGeminiError(new Error(raw429));
  assert.equal(parsed.status, 429);
  assert.equal(parsed.isQuotaError, true);
  assert.equal(parsed.isDailyQuota, true);
  assert.equal(parsed.retryAfterSeconds, 11725);
  assert.ok(parsed.userMessage.includes('20 requests/day'));
  assert.ok(parsed.userMessage.includes('3h 15m'));
  assert.ok(!parsed.userMessage.includes('{'));
  assert.ok(!parsed.userMessage.includes('RESOURCE_EXHAUSTED'));
});

test('parseGeminiError distinguishes short burst 429 rate limits from daily quotas', () => {
  const burstErr = `{"error":{"code":429,"message":"Rate limit exceeded. Please retry in 8s.","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"8s"}]}}`;
  const parsed = parseGeminiError(new Error(burstErr));
  assert.equal(parsed.status, 429);
  assert.equal(parsed.isQuotaError, true);
  assert.equal(parsed.isDailyQuota, false);
  assert.equal(parsed.retryAfterSeconds, 8);
  assert.ok(parsed.userMessage.includes('8s'));
});

test('parseGeminiError handles missing API key cleanly', () => {
  const parsed = parseGeminiError(
    new Error('GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.')
  );
  assert.equal(parsed.status, 400);
  assert.equal(parsed.isQuotaError, false);
  assert.ok(parsed.userMessage.includes('Settings > Secrets'));
});

test('parseGeminiError detects transient 503 high demand errors cleanly', () => {
  const err503 = `{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}`;
  const parsed = parseGeminiError(new Error(err503));
  assert.equal(parsed.status, 503);
  assert.equal(parsed.isTransientError, true);
  assert.equal(parsed.isQuotaError, false);
  assert.ok(!parsed.userMessage.includes('{'));
});

test('formatHumanRetryDuration and chunkArray work as expected', () => {
  assert.equal(formatHumanRetryDuration(11725), '3h 15m');
  assert.equal(formatHumanRetryDuration(45), '45s');
  assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 4), [[1, 2, 3, 4], [5]]);
});
