const SOUND_PREF_KEY = 'rattil_page_flip_sound_v1';

let sharedAudioCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

export function isPageFlipSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

export function setPageFlipSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('rattil:page-flip-sound-changed', { detail: enabled }));
  } catch {
    // ignore storage failures
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/** Pre-builds a 1-second soft pink-tinted noise buffer mimicking thin Mushaf paper fiber texture */
function getPaperNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.9);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Paul Kellet's gentle pink noise filter for warm organic paper sound
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
    b6 = white * 0.115926;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

function schedulePaperRustle(
  ctx: AudioContext,
  direction: 'next' | 'prev',
  isSpread: boolean
): void {
  const now = ctx.currentTime;
  const jitter = 0.94 + Math.random() * 0.12; // subtle natural variation
  const duration = (isSpread ? 0.62 : 0.48) * jitter;
  const noise = getPaperNoiseBuffer(ctx);
  const dirBias = direction === 'next' ? 1 : 0.95;

  // 1) Whisper-soft silky paper glide (warm lowpass removes harsh hiss)
  const src = ctx.createBufferSource();
  src.buffer = noise;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(520 * dirBias, now);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.Q.setValueAtTime(0.68, now);
  bandpass.frequency.setValueAtTime(920 * dirBias * jitter, now);
  bandpass.frequency.exponentialRampToValueAtTime(1750 * dirBias * jitter, now + duration * 0.34);
  bandpass.frequency.exponentialRampToValueAtTime(780 * dirBias * jitter, now + duration * 0.78);
  bandpass.frequency.exponentialRampToValueAtTime(960 * dirBias * jitter, now + duration);

  const soften = ctx.createBiquadFilter();
  soften.type = 'lowpass';
  soften.frequency.setValueAtTime(2050, now);

  const gain = ctx.createGain();
  const peakGain = isSpread ? 0.068 : 0.048;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain * 0.55, now + 0.085);
  gain.gain.linearRampToValueAtTime(peakGain, now + duration * 0.36);
  gain.gain.exponentialRampToValueAtTime(peakGain * 0.28, now + duration * 0.76);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(highpass);
  highpass.connect(bandpass);
  bandpass.connect(soften);
  soften.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.06);

  // 2) Barely-audible gentle settle cushion as the sheet lands flat
  const settleStart = now + duration * 0.78;
  const patSrc = ctx.createBufferSource();
  patSrc.buffer = noise;

  const patFilter = ctx.createBiquadFilter();
  patFilter.type = 'lowpass';
  patFilter.frequency.setValueAtTime(360 * jitter, settleStart);

  const patGain = ctx.createGain();
  patGain.gain.setValueAtTime(0.0001, settleStart);
  patGain.gain.linearRampToValueAtTime(isSpread ? 0.024 : 0.016, settleStart + 0.03);
  patGain.gain.exponentialRampToValueAtTime(0.0001, settleStart + 0.18);

  patSrc.connect(patFilter);
  patFilter.connect(patGain);
  patGain.connect(ctx.destination);
  patSrc.start(settleStart);
  patSrc.stop(settleStart + 0.2);
}

let autoUnlockInstalled = false;

/**
 * Unlocks Web Audio on the user's first touch/click/key gesture so subsequent
 * mobile notification sounds play reliably when returning to or opening the app.
 */
export function installAudioAutoUnlock(): void {
  if (autoUnlockInstalled || typeof window === 'undefined') return;
  autoUnlockInstalled = true;
  const unlock = () => {
    try {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    } catch {
      // ignore restricted audio contexts
    }
  };
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

function scheduleGentleNotificationRustle(ctx: AudioContext): void {
  const now = ctx.currentTime;
  const duration = 0.42;
  const noise = getPaperNoiseBuffer(ctx);

  // Soft silky single-sheet paper glide (slightly lighter & quieter than a full page turn)
  const src = ctx.createBufferSource();
  src.buffer = noise;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(600, now);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.Q.setValueAtTime(0.72, now);
  bandpass.frequency.setValueAtTime(980, now);
  bandpass.frequency.exponentialRampToValueAtTime(1680, now + duration * 0.36);
  bandpass.frequency.exponentialRampToValueAtTime(840, now + duration);

  const soften = ctx.createBiquadFilter();
  soften.type = 'lowpass';
  soften.frequency.setValueAtTime(1950, now);

  const gain = ctx.createGain();
  const peak = 0.044;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peak * 0.6, now + 0.06);
  gain.gain.linearRampToValueAtTime(peak, now + duration * 0.35);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(highpass);
  highpass.connect(bandpass);
  bandpass.connect(soften);
  soften.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.05);

  // Gentle settle whisper
  const settleStart = now + duration * 0.72;
  const patSrc = ctx.createBufferSource();
  patSrc.buffer = noise;

  const patFilter = ctx.createBiquadFilter();
  patFilter.type = 'lowpass';
  patFilter.frequency.setValueAtTime(380, settleStart);

  const patGain = ctx.createGain();
  patGain.gain.setValueAtTime(0.0001, settleStart);
  patGain.gain.linearRampToValueAtTime(0.015, settleStart + 0.025);
  patGain.gain.exponentialRampToValueAtTime(0.0001, settleStart + 0.16);

  patSrc.connect(patFilter);
  patFilter.connect(patGain);
  patGain.connect(ctx.destination);
  patSrc.start(settleStart);
  patSrc.stop(settleStart + 0.18);
}

/**
 * Plays a subtle, gentle paper-flip sound cue when a reminder notification appears.
 */
export function playGentleNotificationSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      scheduleGentleNotificationRustle(ctx);
    } else if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') scheduleGentleNotificationRustle(ctx);
        })
        .catch(() => {});
    }
  } catch {
    // silently ignore autoplay or audio API restrictions
  }
}

/**
 * Plays a subtle, realistic synthesized thin-paper Mushaf page-flip sound.
 * Uses zero network requests and varies slightly on every flip so it sounds completely organic.
 */
export function playPageFlipSound(
  direction: 'next' | 'prev' = 'next',
  isSpread = true
): void {
  if (!isPageFlipSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      schedulePaperRustle(ctx, direction, isSpread);
    } else if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') schedulePaperRustle(ctx, direction, isSpread);
        })
        .catch(() => {});
    }
  } catch {
    // silently ignore autoplay or audio API restrictions
  }
}
