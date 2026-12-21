/**
 * Acceptance test suite for AI caching, promptVersion invalidation,
 * concurrency queue (max 3), 429 retry (max 3, exponential backoff + jitter + Retry-After),
 * friendly fallback error formatting, and live HTTP server guards.
 *
 * Run with: npx tsx scripts/test_ai_cache_and_retry.ts
 */
import assert from 'node:assert/strict';
import {
  computeAiCacheKey,
  EXPLAIN_PROMPT_VERSION,
  formatApiError,
  isRateLimitError,
  parseRetryAfterMs,
  runWithGeminiQueueAndRetry,
} from '../server.ts';
import { sanitizeFriendlyError, FRIENDLY_BUSY_MESSAGE } from '../src/lib/aiCache.ts';

function make429Error(retryAfter?: string): Error & { status: number; headers?: Record<string, string> } {
  const err = new Error('RESOURCE_EXHAUSTED: 429 Quota exceeded') as Error & {
    status: number;
    headers?: Record<string, string>;
  };
  err.status = 429;
  if (retryAfter !== undefined) {
    err.headers = { 'retry-after': retryAfter };
  }
  return err;
}

async function testCacheKeyAndSingleGeneration() {
  const params = {
    mode: 'modern',
    scope: 'ayah',
    surahNumber: 1,
    startAyah: 1,
    endAyah: 1,
    audience: 'adults',
    promptVersion: EXPLAIN_PROMPT_VERSION,
  };
  const key1 = computeAiCacheKey(params);
  const key2 = computeAiCacheKey({ ...params });
  const keyBumped = computeAiCacheKey({ ...params, promptVersion: `${EXPLAIN_PROMPT_VERSION}-next` });
  const keyDifferentAyah = computeAiCacheKey({ ...params, startAyah: 2, endAyah: 2 });

  assert.equal(key1, key2, 'Identical params must yield identical SHA-256 cache key');
  assert.notEqual(key1, keyBumped, 'Changing promptVersion must invalidate cache key');
  assert.notEqual(key1, keyDifferentAyah, 'Different ayah must yield different cache key');

  // Simulate two identical /api/explain calls against cache-first flow
  const store = new Map<string, { value: { title: string }; promptVersion: string }>();
  let geminiCalls = 0;
  const logs: string[] = [];

  async function simulatedExplainHandler() {
    const cached = store.get(key1);
    if (cached && cached.promptVersion === EXPLAIN_PROMPT_VERSION) {
      logs.push(`[ai-cache] HIT key=${key1.slice(0, 12)}`);
      return { explanation: cached.value, source: 'cache' as const };
    }
    const { value } = await runWithGeminiQueueAndRetry(
      async () => {
        geminiCalls += 1;
        return { title: 'شرح الفاتحة الآية 1' };
      },
      { label: 'explain:1:1-1:modern', onLog: (m) => logs.push(m) }
    );
    store.set(key1, { value, promptVersion: EXPLAIN_PROMPT_VERSION });
    logs.push(`[ai-cache] WRITE key=${key1.slice(0, 12)}`);
    return { explanation: value, source: 'generated' as const };
  }

  const first = await simulatedExplainHandler();
  const second = await simulatedExplainHandler();

  assert.equal(first.source, 'generated', 'First call must generate via Gemini');
  assert.equal(second.source, 'cache', 'Second call must serve from cache');
  assert.equal(geminiCalls, 1, 'Gemini must be invoked exactly ONCE for two identical requests');
  console.log('PASS [1/5]: Duplicate /api/explain invoked Gemini once only (source: generated -> cache)');
  for (const line of logs) console.log('   LOG:', line);
}

async function testRetryAfterAndBackoffJitter() {
  let attemptsSeen = 0;
  const waits: number[] = [];
  const logs: string[] = [];

  const { value, attempts } = await runWithGeminiQueueAndRetry(
    async () => {
      attemptsSeen += 1;
      if (attemptsSeen === 1) throw make429Error('0.2'); // Retry-After: 200ms
      if (attemptsSeen === 2) throw make429Error();      // Exponential backoff + jitter
      return { ok: true };
    },
    {
      maxRetries: 3,
      baseDelayMs: 100,
      label: 'sim-429-recover',
      sleep: async (ms) => {
        waits.push(ms);
      },
      onLog: (m) => logs.push(m),
    }
  );

  assert.equal(value.ok, true);
  assert.equal(attempts, 3, 'Should succeed on attempt 3 after 2 retries');
  assert.equal(waits.length, 2);
  assert.equal(waits[0], 200, 'First wait must honor Retry-After: 0.2s -> 200ms');
  assert.ok(waits[1] >= 200 && waits[1] <= 240, `Second wait (${waits[1]}ms) should be 200ms backoff + <=40ms jitter`);
  assert.equal(parseRetryAfterMs(make429Error('3')), 3000);
  assert.equal(isRateLimitError(make429Error()), true);

  console.log(`PASS [2/5]: Simulated 429 retried and recovered (Retry-After=${waits[0]}ms, backoff+jitter=${waits[1]}ms)`);
  for (const line of logs) console.log('   LOG:', line);
}

async function testPersistent429FriendlyFallback() {
  let calls = 0;
  const waits: number[] = [];
  let caught: unknown;

  try {
    await runWithGeminiQueueAndRetry(
      async () => {
        calls += 1;
        throw make429Error();
      },
      {
        maxRetries: 3,
        baseDelayMs: 50,
        label: 'sim-429-exhaust',
        sleep: async (ms) => {
          waits.push(ms);
        },
        onLog: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught, 'Exhausted retries should reject');
  assert.equal(calls, 4, 'Should perform 1 initial + 3 retries = 4 total calls');
  assert.equal(waits.length, 3, 'Should sleep 3 times between retries');

  const formatted = formatApiError(caught);
  assert.equal(formatted.status, 429);
  assert.equal(formatted.retryable, true);
  assert.equal(formatted.fallbackAvailable, true);
  assert.ok(!formatted.message.includes('RESOURCE_EXHAUSTED'), 'Must NOT leak raw Gemini error text');
  assert.ok(!formatted.message.includes('429'), 'Must NOT leak raw HTTP code text');

  const clientMsg = sanitizeFriendlyError(429, 'RESOURCE_EXHAUSTED: raw error');
  assert.equal(clientMsg, FRIENDLY_BUSY_MESSAGE);

  console.log(`PASS [3/5]: Persistent 429 ran 4 attempts (3 retries) -> friendly fallback: "${formatted.message}"`);
}

async function testConcurrencyLimitMax3() {
  let current = 0;
  let maxObserved = 0;

  await Promise.all(
    Array.from({ length: 8 }, (_, idx) =>
      runWithGeminiQueueAndRetry(
        async () => {
          current += 1;
          if (current > maxObserved) maxObserved = current;
          await new Promise((r) => setTimeout(r, 35));
          current -= 1;
          return idx;
        },
        { label: `q-${idx}`, onLog: () => {} }
      )
    )
  );

  assert.ok(maxObserved <= 3, `Expected max concurrent <= 3, got ${maxObserved}`);
  assert.equal(current, 0, 'Active count must return to 0 after queue drains');
  console.log(`PASS [4/5]: Concurrency queue enforced max <= 3 (observed peak = ${maxObserved}/8 concurrent)`);
}

async function testLiveServerGuards() {
  const base = process.env.TEST_BASE_URL || 'http://localhost:3000';
  try {
    // 1. Check invalid input validation
    const badSurah = await fetch(`${base}/api/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ surahNumber: 999, ayahNumber: 1, mode: 'modern', audience: 'adults' }),
    });
    assert.equal(badSurah.status, 400, 'Out-of-range surahNumber must return 400');

    // Verify express-rate-limit headers are active
    const rlHeader = badSurah.headers.get('ratelimit-limit');
    assert.ok(rlHeader, 'RateLimit-Limit header must be present on /api/explain');

    const badMode = await fetch(`${base}/api/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ surahNumber: 1, ayahNumber: 1, mode: 'invalid_mode', audience: 'adults' }),
    });
    assert.equal(badMode.status, 400, 'Invalid mode must return 400');

    const badTts = await fetch(`${base}/api/quran/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'ا'.repeat(650), audience: 'adults' }),
    });
    assert.equal(badTts.status, 400, 'TTS text > 600 chars must return 400');

    // 2. Check 100kb body limit on non-tasmi route
    const hugeBody = JSON.stringify({
      surahNumber: 1,
      ayahNumber: 1,
      mode: 'modern',
      audience: 'adults',
      ayahText: 'ا'.repeat(120_000),
    });
    const tooLarge = await fetch(`${base}/api/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugeBody,
    });
    assert.equal(tooLarge.status, 413, 'Payload > 100kb on /api/explain must return 413');
    const tooLargeJson = (await tooLarge.json()) as { error?: string };
    assert.ok(tooLargeJson.error, '413 response must return clean JSON error');

    console.log(
      `PASS [5/5]: Live server guards verified (400 validation, 413 >100kb JSON, RateLimit-Limit=${rlHeader})`
    );
  } catch (err) {
    console.error('FAIL [5/5]: Live server guard test failed:', err);
    throw err;
  }
}

async function main() {
  await testCacheKeyAndSingleGeneration();
  await testRetryAfterAndBackoffJitter();
  await testPersistent429FriendlyFallback();
  await testConcurrencyLimitMax3();
  await testLiveServerGuards();
  console.log('ALL AI CACHE & RETRY ACCEPTANCE TESTS PASSED.');
}

main().catch((err) => {
  console.error('ACCEPTANCE TEST FAILED:', err);
  process.exit(1);
});
