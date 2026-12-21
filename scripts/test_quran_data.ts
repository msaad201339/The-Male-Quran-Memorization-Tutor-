/**
 * Acceptance tests for local verified Uthmani Quran data and server checksum enforcement:
 * 1. Exact ayah count = 6236 and surah count = 114.
 * 2. Every single surah's ayah count matches the canonical known count (Al-Fatiha 7, Al-Baqarah 286, An-Nas 6, etc.).
 * 3. SHA-256 of public/data/quran-uthmani.json matches public/data/manifest.json.
 * 4. Mutating a single character in a temporary copy causes server.ts to refuse to boot with a checksum error message.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Canonical Hafs 'an Asim ayah counts per surah (1..114), sum = 6236
const KNOWN_SURAH_AYAH_COUNTS: number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109,
  123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
  34, 30, 73, 54, 45, 83, 182, 88, 75, 85,
  54, 53, 89, 59, 37, 35, 38, 29, 18, 45,
  60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
  14, 11, 11, 18, 12, 12, 30, 52, 52, 44,
  28, 28, 20, 56, 40, 31, 50, 40, 46, 42,
  29, 19, 36, 25, 22, 17, 19, 26, 30, 20,
  15, 21, 11, 8, 8, 19, 5, 8, 8, 11,
  11, 8, 3, 9, 5, 4, 7, 3, 6, 3,
  5, 4, 5, 6,
];

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(`FAIL: ${message}`);
}

async function runChecksumFailureTest(quranJsonPath: string, manifestPath: string): Promise<{ exitCode: number | null; stderr: string; stdout: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quran-checksum-test-'));
  try {
    const raw = fs.readFileSync(quranJsonPath, 'utf8');
    // Flip exactly 1 character inside the file (keep valid JSON length by changing one char in text)
    const idx = raw.indexOf('بِسْمِ');
    if (idx < 0) throw new Error('Could not locate sample character for tamper test.');
    const mutated = `${raw.slice(0, idx)}ت${raw.slice(idx + 1)}`;
    assert(mutated !== raw, 'Mutation must change the file.');

    fs.writeFileSync(path.join(tmpDir, 'quran-uthmani.json'), mutated, 'utf8');
    fs.copyFileSync(manifestPath, path.join(tmpDir, 'manifest.json'));

    return await new Promise((resolve) => {
      const child = spawn('npx', ['tsx', 'server.ts'], {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          PORT: '3999',
          QURAN_DATA_DIR: tmpDir,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => (stdout += d.toString()));
      child.stderr.on('data', (d) => (stderr += d.toString()));

      const timeout = setTimeout(() => {
        child.kill('SIGTERM');
      }, 10000);

      child.on('close', (code) => {
        clearTimeout(timeout);
        resolve({ exitCode: code, stderr, stdout });
      });
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const dataDir = path.join(ROOT_DIR, 'public', 'data');
  const quranJsonPath = path.join(dataDir, 'quran-uthmani.json');
  const manifestPath = path.join(dataDir, 'manifest.json');

  assert(fs.existsSync(quranJsonPath), 'public/data/quran-uthmani.json does not exist.');
  assert(fs.existsSync(manifestPath), 'public/data/manifest.json does not exist.');

  const rawBuf = fs.readFileSync(quranJsonPath);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    sha256: string;
    source: string;
    downloadedAt: string;
    version: string;
  };
  const data = JSON.parse(rawBuf.toString('utf8')) as {
    surahs: { number: number; name: string; numberOfAyahs: number; juz: number; startPage: number }[];
    ayahs: { surah: number; ayah: number; text: string; page: number; juz: number; hizb: number; ruku: number }[];
  };

  // Test 1: SHA-256 matches manifest
  const actualSha = crypto.createHash('sha256').update(rawBuf).digest('hex');
  assert(actualSha === manifest.sha256, `SHA-256 mismatch: expected ${manifest.sha256}, got ${actualSha}`);
  console.log(`PASS [1/4]: SHA-256 verified (${actualSha})`);

  // Test 2: Exact surah & ayah counts
  assert(data.surahs.length === 114, `Expected 114 surahs, got ${data.surahs.length}`);
  assert(data.ayahs.length === 6236, `Expected 6236 ayahs, got ${data.ayahs.length}`);
  console.log(`PASS [2/4]: Surah count = ${data.surahs.length}, Ayah count = ${data.ayahs.length}`);

  // Test 3: Every surah's ayah count matches known Hafs count & required fields exist
  const countBySurah = new Map<number, number>();
  for (const a of data.ayahs) {
    assert(
      typeof a.surah === 'number' &&
        typeof a.ayah === 'number' &&
        typeof a.text === 'string' &&
        a.text.length > 0 &&
        typeof a.page === 'number' &&
        a.page >= 1 &&
        a.page <= 604 &&
        typeof a.juz === 'number' &&
        a.juz >= 1 &&
        a.juz <= 30 &&
        typeof a.hizb === 'number' &&
        a.hizb >= 1 &&
        a.hizb <= 60 &&
        typeof a.ruku === 'number' &&
        a.ruku >= 1,
      `Invalid ayah record schema at ${a.surah}:${a.ayah}`
    );
    countBySurah.set(a.surah, (countBySurah.get(a.surah) || 0) + 1);
  }

  for (let s = 1; s <= 114; s++) {
    const actual = countBySurah.get(s) || 0;
    const expected = KNOWN_SURAH_AYAH_COUNTS[s - 1];
    assert(actual === expected, `Surah ${s} ayah count mismatch: expected ${expected}, got ${actual}`);
  }
  console.log(
    `PASS [3/4]: All 114 surahs match canonical ayah counts (Al-Fatiha=${countBySurah.get(1)}, Al-Baqarah=${countBySurah.get(2)}, An-Nas=${countBySurah.get(114)})`
  );

  // Test 4: Mutating 1 character stops the server with a checksum error
  const tamperRes = await runChecksumFailureTest(quranJsonPath, manifestPath);
  const combinedOut = `${tamperRes.stdout}\n${tamperRes.stderr}`;
  assert(tamperRes.exitCode !== 0, `Expected server to exit non-zero on checksum mismatch, got ${tamperRes.exitCode}`);
  assert(
    /checksum/i.test(combinedOut),
    `Expected checksum error message in output, got: ${combinedOut.slice(0, 400)}`
  );
  console.log(`PASS [4/4]: Single-character mutation stopped server (exit=${tamperRes.exitCode})`);
  console.log(`   Server error line: ${combinedOut.split(/\r?\n/).find((l) => /checksum/i.test(l))?.trim()}`);

  console.log('\nALL ACCEPTANCE TESTS PASSED.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
