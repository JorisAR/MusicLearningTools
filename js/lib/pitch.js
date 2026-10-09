// Monophonic pitch detection (YIN). Used by the tuner and by audio import.
// de Cheveigné & Kawahara, "YIN, a fundamental frequency estimator for speech and music" (2002).

/**
 * @param buf         Float32Array of samples (one frame; 2048–4096 works well)
 * @param sampleRate  Hz
 * @returns { freq, clarity } or null when there's no clear pitch (silence / noise)
 */
export function detectPitch(buf, sampleRate, { minFreq = 50, maxFreq = 1400, threshold = 0.15, minRms = 0.008 } = {}) {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < minRms) return null;

  const maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(buf.length / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const W = buf.length - maxTau;
  const d = new Float32Array(maxTau + 1);
  // Difference function.
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const diff = buf[i] - buf[i + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  // Cumulative mean normalised difference.
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += d[tau];
    d[tau] = running ? (d[tau] * tau) / running : 1;
  }
  // First dip under the threshold (then walk to its local minimum).
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) return null;
  // Parabolic interpolation for sub-sample accuracy.
  const a = d[tau - 1] ?? d[tau];
  const b = d[tau];
  const c = d[tau + 1] ?? d[tau];
  const denom = a + c - 2 * b;
  const shift = denom ? (a - c) / (2 * denom) : 0;
  return { freq: sampleRate / (tau + shift), clarity: 1 - b };
}

/** Frequency → fractional MIDI number (A4 = 69 at `a4` Hz). */
export const freqToMidi = (f, a4 = 440) => 69 + 12 * Math.log2(f / a4);
export const midiToFreq = (m, a4 = 440) => a4 * Math.pow(2, (m - 69) / 12);
