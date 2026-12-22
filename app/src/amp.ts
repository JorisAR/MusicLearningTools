// Guitar amplifiers. The recordings are plain pickup signals, so a guitar track runs through one of
// these before its fader. Notes of a chord distort together, as they do in a real amp.

// Heavy amps are checked against how a miked rock guitar measures: level from 125 to 500 Hz, a few dB less
// at 1 and 2 kHz for the bite, and next to nothing above 6 kHz, where distortion only fizzes.

type Band = [type: BiquadFilterType, hz: number, db: number, q?: number];
interface Amp { tone: Band[]; drive: number; bias: number; second?: { tone: Band[]; drive: number }; cab: Band[]; level: number }

const OPEN_BACK: Band[] = [['highpass', 95, 0, 0.8], ['lowshelf', 260, -3], ['peaking', 2400, 4, 0.9], ['lowpass', 5000, 0, 0.8], ['lowpass', 6500, 0, 0.6]];
/** Four 12-inch speakers in a closed box with a microphone in front: a thump, a dip where it would honk, bite, and a steep end. */
const CLOSED: Band[] = [['highpass', 78, 0, 1.1], ['peaking', 130, 2, 1], ['peaking', 430, -5, 0.8], ['peaking', 2700, 3, 0.8], ['lowpass', 4900, 0, 1], ['lowpass', 5200, 0, 0.6], ['lowpass', 6500, 0, 0.7]];
const AMPS = {
  jazz: { tone: [['highpass', 70, 0], ['peaking', 220, 2, 0.8]], drive: 1.2, bias: 0.05, cab: [['highpass', 75, 0, 0.8], ['highshelf', 1100, -7], ['lowpass', 3800, 0, 0.7]], level: 1 },
  clean: { tone: [['highpass', 110, 0], ['peaking', 250, -2, 0.8], ['peaking', 1500, 3, 0.7]], drive: 1.8, bias: 0.08, cab: OPEN_BACK, level: 0.6 },
  crunch: { tone: [['highpass', 135, 0], ['peaking', 750, 3, 0.6], ['highshelf', 1500, 10]], drive: 5, bias: 0.12, second: { tone: [['highpass', 110, 0], ['lowpass', 7500, 0]], drive: 1.6 }, cab: CLOSED, level: 0.26 },
  drive: { tone: [['highpass', 150, 0], ['peaking', 750, 4, 0.6], ['highshelf', 1500, 10]], drive: 14, bias: 0.12, second: { tone: [['highpass', 120, 0], ['lowpass', 6500, 0]], drive: 3 }, cab: CLOSED, level: 0.155 },
} satisfies Record<string, Amp>;
export type AmpId = keyof typeof AMPS;

/** Tube-like clipping: soft, and a little lopsided, which adds even harmonics. */
function curve(gain: number, bias: number): Float32Array<ArrayBuffer> {
  const n = 4097;
  const out = new Float32Array(n);
  const rest = Math.tanh(bias);
  for (let i = 0; i < n; i++) out[i] = (Math.tanh(((i / (n - 1)) * 2 - 1) * gain * 2 + bias) - rest) / (1 + rest);
  return out;
}

export function makeAmp(ctx: BaseAudioContext, id: AmpId): { input: AudioNode; output: AudioNode; close(): void } {
  const amp: Amp = AMPS[id];
  const nodes: AudioNode[] = [];
  const add = <T extends AudioNode>(n: T) => { nodes[nodes.length - 1]?.connect(n); nodes.push(n); return n; };
  const eq = (bands: Band[]) => bands.forEach(([type, hz, db, q]) => {
    const f = add(ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = hz;
    f.gain.value = db;
    f.Q.value = type === 'peaking' ? q ?? 1 : 20 * Math.log10(q ?? 0.707); // pass filters take Q in dB
  });
  const clip = (gain: number, bias: number) => {
    add(ctx.createGain()).gain.value = 0.5; // the curve covers twice full scale, so loud chords don't hit its end
    const w = add(ctx.createWaveShaper());
    w.curve = curve(gain, bias);
    w.oversample = '4x';
  };
  add(ctx.createGain());
  eq(amp.tone);
  clip(amp.drive, amp.bias);
  if (amp.second) {
    eq(amp.second.tone);
    clip(amp.second.drive, -amp.bias);
  }
  eq(amp.cab);
  add(ctx.createGain()).gain.value = amp.level;
  return { input: nodes[0], output: nodes[nodes.length - 1], close: () => nodes.forEach((n) => n.disconnect()) };
}
