// In-browser audio analysis: tempo, beats, chords (and optionally a melody) from a recording.
// Pure functions on mono Float32Array samples, so they also run in tests.
// This is "rough sketch" quality: steady-tempo music with clear harmony works best.

import { detectPitch, freqToMidi } from '../lib/pitch.js';
import { KEYS, FLAT_NAMES, mod12 } from '../lib/theory.js';

// --- FFT -------------------------------------------------------------------------------

const fftCache = new Map();
function fftTables(n) {
  if (fftCache.has(n)) return fftCache.get(n);
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((-2 * Math.PI * i) / n);
    sin[i] = Math.sin((-2 * Math.PI * i) / n);
  }
  const hann = new Float64Array(n);
  for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  const t = { rev, cos, sin, hann };
  fftCache.set(n, t);
  return t;
}

/** Magnitude spectrum (n/2 bins) of a Hann-windowed frame starting at `start`. */
export function magnitudes(x, start, n, out = new Float64Array(n / 2)) {
  const { rev, cos, sin, hann } = fftTables(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[rev[i]] = (x[start + i] || 0) * hann[i];
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size)
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const tr = re[i + j + half] * cos[k] - im[i + j + half] * sin[k];
        const ti = re[i + j + half] * sin[k] + im[i + j + half] * cos[k];
        re[i + j + half] = re[i + j] - tr;
        im[i + j + half] = im[i + j] - ti;
        re[i + j] += tr;
        im[i + j] += ti;
      }
  }
  for (let i = 0; i < n / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  return out;
}

// --- features ----------------------------------------------------------------------------

/**
 * Per-frame features: onset strength (spectral flux) and 12-bin chroma.
 * Calls onProgress(0..1) and yields to the UI between chunks.
 */
export async function features(x, sr, { n = 2048, hop = 512, onProgress } = {}) {
  const frames = Math.max(0, Math.floor((x.length - n) / hop) + 1);
  const onset = new Float64Array(frames);
  const chroma = Array.from({ length: frames }, () => new Float64Array(12));
  // Map FFT bins to pitch classes (55 Hz – 4 kHz).
  const binPc = new Int8Array(n / 2).fill(-1);
  for (let b = 1; b < n / 2; b++) {
    const f = (b * sr) / n;
    if (f >= 55 && f <= 4000) binPc[b] = mod12(Math.round(freqToMidi(f)));
  }
  let prev = new Float64Array(n / 2);
  let cur = new Float64Array(n / 2);
  for (let i = 0; i < frames; i++) {
    magnitudes(x, i * hop, n, cur);
    let flux = 0;
    const c = chroma[i];
    for (let b = 1; b < n / 2; b++) {
      const m = Math.log1p(100 * cur[b]);
      const d = m - Math.log1p(100 * prev[b]);
      if (d > 0) flux += d;
      if (binPc[b] >= 0) c[binPc[b]] += cur[b];
    }
    onset[i] = flux;
    [prev, cur] = [cur, prev];
    if (i % 400 === 0) {
      onProgress?.(i / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { onset, chroma, hop, sr, frames };
}

/**
 * Tempo (BPM) from the onset envelope's autocorrelation. Each candidate is scored at several
 * multiples of its beat period (a comb), which pins the tempo down far more precisely than a
 * single lag; a gentle prior prefers ~110 BPM over its double/half.
 */
export function estimateTempo(onset, frameSec, { min = 60, max = 190 } = {}) {
  const n = onset.length;
  const mean = onset.reduce((a, b) => a + b, 0) / (n || 1);
  const env = onset.map((v) => Math.max(0, v - mean));
  const acf = (lag) => {
    const l0 = Math.floor(lag);
    const fr = lag - l0;
    let s = 0;
    for (let i = 0; i + l0 + 1 < n; i++) s += env[i] * (env[i + l0] * (1 - fr) + env[i + l0 + 1] * fr);
    return s / Math.max(1, n - l0);
  };
  const score = (bpm) => {
    const lag = 60 / bpm / frameSec;
    let s = 0;
    for (let k = 1; k <= 4 && k * lag < n / 2; k++) s += acf(k * lag);
    return s * Math.exp(-0.5 * Math.pow(Math.log2(bpm / 110) / 0.9, 2));
  };
  let best = { bpm: 120, s: -Infinity };
  for (let bpm = min; bpm <= max; bpm += 1) {
    const s = score(bpm);
    if (s > best.s) best = { bpm, s };
  }
  for (let bpm = best.bpm - 1; bpm <= best.bpm + 1; bpm += 0.1) {
    const s = score(bpm);
    if (s > best.s) best = { bpm, s };
  }
  return Math.round(best.bpm * 10) / 10;
}

/**
 * Beat times (seconds) on a constant-tempo grid, phase chosen to sit on the onsets.
 * offsetSec: an attack shows up in the flux about half a window early, so frame times are shifted by it.
 */
export function trackBeats(onset, frameSec, bpm, offsetSec = 0) {
  const period = 60 / bpm / frameSec; // frames per beat
  let best = { phase: 0, score: -Infinity };
  for (let ph = 0; ph < period; ph += 0.5) {
    let s = 0;
    for (let t = ph; t < onset.length; t += period) s += onset[Math.round(t)] || 0;
    if (s > best.score) best = { phase: ph, score: s };
  }
  const beats = [];
  for (let t = best.phase; t < onset.length; t += period) beats.push(t * frameSec + offsetSec);
  const beatSec = period * frameSec;
  // Don't lose a first beat that sits slightly before the first detected one.
  while (beats.length && beats[0] - beatSec > -0.4 * beatSec) beats.unshift(Math.max(0, beats[0] - beatSec));
  return beats;
}

// --- chords ------------------------------------------------------------------------------

const QUALITIES = [
  { q: '', iv: [0, 4, 7] },
  { q: 'm', iv: [0, 3, 7] },
  { q: '7', iv: [0, 4, 7, 10] },
  { q: 'maj7', iv: [0, 4, 7, 11] },
  { q: 'm7', iv: [0, 3, 7, 10] },
];
const TEMPLATES = [];
for (let root = 0; root < 12; root++)
  for (const { q, iv } of QUALITIES) {
    const t = new Float64Array(12);
    iv.forEach((i, k) => (t[mod12(root + i)] = k === 0 ? 1.2 : 1));
    const norm = Math.hypot(...t);
    TEMPLATES.push({ root, q, t: t.map((v) => v / norm), size: iv.length });
  }

/** Best chord templates per chroma vector, smoothed with a change penalty (Viterbi). */
export function recogniseChords(chromas, { changePenalty = 0.18, minEnergy = 1e-6 } = {}) {
  const N = chromas.length;
  const S = TEMPLATES.length;
  const score = chromas.map((c) => {
    const norm = Math.hypot(...c);
    if (norm < minEnergy) return null;
    return TEMPLATES.map((tp) => {
      let dot = 0;
      for (let i = 0; i < 12; i++) dot += (c[i] / norm) * tp.t[i];
      return dot - (tp.size === 4 ? 0.02 : 0); // triads win ties
    });
  });
  let dp = new Float64Array(S);
  const back = [];
  for (let n = 0; n < N; n++) {
    const sc = score[n];
    const next = new Float64Array(S);
    const ptr = new Int32Array(S);
    let bestPrev = 0;
    for (let k = 1; k < S; k++) if (dp[k] > dp[bestPrev]) bestPrev = k;
    for (let k = 0; k < S; k++) {
      const stay = dp[k];
      const change = dp[bestPrev] - changePenalty;
      ptr[k] = stay >= change ? k : bestPrev;
      next[k] = Math.max(stay, change) + (sc ? sc[k] : 0);
    }
    back.push(ptr);
    dp = next;
  }
  let k = 0;
  for (let i = 1; i < S; i++) if (dp[i] > dp[k]) k = i;
  const out = new Array(N);
  for (let n = N - 1; n >= 0; n--) {
    out[n] = score[n] ? TEMPLATES[k] : null;
    k = back[n][k];
  }
  return out.map((tp) => (tp ? { root: tp.root, q: tp.q } : null));
}

export const chordName = (c, flats = false) => (c ? (flats ? FLAT_NAMES : KEYS)[c.root] + c.q : null);

// --- melody -------------------------------------------------------------------------------

/** Monophonic melody notes [{ time, dur, midi }] — for solo or hummed recordings. */
export async function trackMelody(x, sr, { hop = 1024, n = 2048, onProgress } = {}) {
  const notes = [];
  let cur = null;
  const frameSec = hop / sr;
  const frames = Math.floor((x.length - n) / hop);
  for (let i = 0; i < frames; i++) {
    const r = detectPitch(x.subarray(i * hop, i * hop + n), sr, { minFreq: 70, maxFreq: 1200, threshold: 0.12 });
    const midi = r && r.clarity > 0.85 ? Math.round(freqToMidi(r.freq)) : null;
    const t = i * frameSec;
    if (cur && midi === cur.midi) cur.dur = t + frameSec - cur.time;
    else {
      if (cur && cur.dur >= 0.07) notes.push(cur);
      cur = midi != null ? { time: t, dur: frameSec, midi } : null;
    }
    if (i % 200 === 0) {
      onProgress?.(i / frames);
      await new Promise((res) => setTimeout(res, 0));
    }
  }
  if (cur && cur.dur >= 0.07) notes.push(cur);
  // Merge notes split by a single unclear frame.
  return notes.filter((nt, i) => !(i > 0 && notes[i - 1].midi === nt.midi && nt.time - (notes[i - 1].time + notes[i - 1].dur) < frameSec * 1.5 && ((notes[i - 1].dur = nt.time + nt.dur - notes[i - 1].time), true)));
}

// --- everything together --------------------------------------------------------------------

/**
 * Analyse mono samples. Returns { bpm, beats, chords: [{ beat, sym }], melody, duration }.
 * opts: { beatsPerChord (1|2), melody: boolean, onProgress(stage, 0..1) }
 */
export async function analyse(x, sr, { beatsPerChord = 1, melody = false, onProgress } = {}) {
  const feat = await features(x, sr, { onProgress: (p) => onProgress?.('Listening for rhythm & harmony', p) });
  const frameSec = feat.hop / sr;
  const bpm = estimateTempo(feat.onset, frameSec);
  const offset = 2048 / 2 / sr; // half the analysis window
  const beats = trackBeats(feat.onset, frameSec, bpm, offset);
  // Average chroma over each chord window (one or two beats).
  const windows = [];
  for (let b = 0; b + beatsPerChord <= beats.length; b += beatsPerChord) {
    const f0 = Math.max(0, Math.round((beats[b] - offset) / frameSec));
    const f1 = Math.round(((beats[b + beatsPerChord] ?? beats[b] + (60 / bpm) * beatsPerChord) - offset) / frameSec);
    const c = new Float64Array(12);
    for (let f = f0; f < Math.min(f1, feat.frames); f++) for (let i = 0; i < 12; i++) c[i] += feat.chroma[f][i];
    windows.push(c);
  }
  const rec = recogniseChords(windows);
  const chords = rec.map((c, i) => ({ beat: i * beatsPerChord, sym: chordName(c) })).filter((c, i, arr) => c.sym && (i === 0 || c.sym !== arr[i - 1].sym));
  const mel = melody ? await trackMelody(x, sr, { onProgress: (p) => onProgress?.('Following the melody', p) }) : [];
  return { bpm, beats, chords, melody: mel, duration: x.length / sr };
}

/**
 * Turn an analysis into a song. Bars start where chord changes line up best with bar lines.
 * opts: { beatsPerBar (4|3), tempoFactor (1, 2 or 0.5), title }
 */
export async function analysisToSong(result, { beatsPerBar = 4, tempoFactor = 1, title = 'From audio' } = {}) {
  const { buildSong } = await import('./midi.js');
  const factor = tempoFactor;
  // Beat grid at the chosen tempo (double/half the detected one).
  let beats = result.beats;
  if (factor === 2) beats = beats.flatMap((b, i) => (i + 1 < beats.length ? [b, (b + beats[i + 1]) / 2] : [b]));
  if (factor === 0.5) beats = beats.filter((_, i) => i % 2 === 0);
  const chordAtBeat = result.chords.map((c) => ({ ...c, beat: factor === 2 ? c.beat * 2 : factor === 0.5 ? Math.floor(c.beat / 2) : c.beat }));

  // Downbeat: the offset where most chord changes fall on a bar line.
  let off = 0;
  let best = -1;
  for (let o = 0; o < beatsPerBar; o++) {
    const hits = chordAtBeat.filter((c) => (c.beat - o) % beatsPerBar === 0).length;
    if (hits > best) (best = hits), (off = o);
  }
  const PPQ = 480;
  const tickOfBeat = (b) => (b - off) * PPQ;
  const beatPos = (t) => {
    if (t <= beats[0]) return (t - beats[0]) / (beats[1] - beats[0] || 0.5);
    for (let i = 0; i + 1 < beats.length; i++) if (t < beats[i + 1]) return i + (t - beats[i]) / (beats[i + 1] - beats[i]);
    const last = beats.length - 1;
    return last + (t - beats[last]) / (beats[last] - beats[last - 1] || 0.5);
  };
  const totalBeats = beats.length - off;
  const textChords = [];
  let cur = null;
  for (let b = off; b < off + totalBeats; b++) {
    const change = chordAtBeat.find((c) => c.beat === b);
    if (change) cur = change.sym;
    if (!cur) {
      const before = [...chordAtBeat].reverse().find((c) => c.beat < b);
      cur = before?.sym ?? null;
    }
    // A chord at each change and at every bar line (so held chords don't read as N.C.).
    if (cur && (change || (b - off) % beatsPerBar === 0)) textChords.push({ tick: tickOfBeat(b), sym: cur });
  }
  const notes = result.melody
    .map((n) => {
      const s = Math.round((beatPos(n.time) - off) * 4) * (PPQ / 4); // quantize to 16ths
      const e = Math.round((beatPos(n.time + n.dur) - off) * 4) * (PPQ / 4);
      return { tick: s, dur: Math.max(PPQ / 4, e - s), pitch: n.midi, vel: 90 };
    })
    .filter((n) => n.tick >= 0);
  const list = notes.length ? [{ id: 'melody', ch: 0, name: 'Melody', notes }] : [];
  const song = buildSong({ list, sigs: [{ tick: 0, num: beatsPerBar, den: 4 }], textChords, tempo: Math.round(result.bpm * factor), title });
  // Give the sketch a simple backing to play along with.
  for (const s of song.sections) {
    if (s.bass.gen) s.bass = { gen: { style: 'root5' } };
    if (s.drums.gen) s.drums = { gen: { style: beatsPerBar === 3 ? 'brushes' : 'rock' } };
  }
  return song;
}

/** Decode any audio file the browser understands into mono samples at 22.05 kHz (max `maxSec`). */
export async function decodeToMono(arrayBuffer, ctx, { sampleRate = 22050, maxSec = 240 } = {}) {
  const decoded = await ctx.decodeAudioData(arrayBuffer);
  const dur = Math.min(decoded.duration, maxSec);
  const off = new OfflineAudioContext(1, Math.ceil(dur * sampleRate), sampleRate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  return { samples: rendered.getChannelData(0), sampleRate, duration: dur, truncated: decoded.duration > maxSec };
}
