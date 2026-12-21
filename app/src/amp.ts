// Guitar amplifiers. The recordings are plain pickup signals, so a guitar track runs through one of
// these before its fader. Notes of a chord distort together, as they do in a real amp.

type Band = [type: BiquadFilterType, hz: number, db: number, q?: number];
interface Amp { tone: Band[]; drive: number; bias: number; second?: number; cab: Band[]; level: number }

const OPEN_BACK: Band[] = [['highpass', 95, 0, 0.8], ['lowshelf', 260, -3], ['peaking', 2400, 4, 0.9], ['lowpass', 5000, 0, 0.8], ['lowpass', 6500, 0, 0.6]];
const CLOSED: Band[] = [['highpass', 95, 0, 0.9], ['lowshelf', 300, -5], ['peaking', 2300, 7, 0.7], ['lowpass', 4700, 0, 0.8], ['lowpass', 5600, 0, 0.7]];
const AMPS = {
  jazz: { tone: [['highpass', 70, 0], ['peaking', 220, 2, 0.8]], drive: 1.2, bias: 0.05, cab: [['highpass', 75, 0, 0.8], ['highshelf', 1100, -7], ['lowpass', 3800, 0, 0.7]], level: 1 },
  clean: { tone: [['highpass', 110, 0], ['peaking', 250, -2, 0.8], ['peaking', 1500, 3, 0.7]], drive: 1.8, bias: 0.08, cab: OPEN_BACK, level: 0.6 },
  crunch: { tone: [['highpass', 260, 0], ['peaking', 1000, 5, 0.7], ['highshelf', 1600, 6]], drive: 7, bias: 0.15, cab: [['highpass', 100, 0, 0.8], ['lowshelf', 320, -6], ['peaking', 2600, 6, 0.8], ['lowpass', 5200, 0, 0.8], ['lowpass', 6500, 0, 0.65]], level: 0.34 },
  drive: { tone: [['highpass', 300, 0], ['peaking', 850, 6, 0.7], ['highshelf', 1800, 4]], drive: 13, bias: 0.12, second: 2.6, cab: CLOSED, level: 0.16 },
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
    eq([['highpass', 60, 0], ['lowpass', 8000, 0]]);
    clip(amp.second, -amp.bias);
  }
  eq(amp.cab);
  add(ctx.createGain()).gain.value = amp.level;
  return { input: nodes[0], output: nodes[nodes.length - 1], close: () => nodes.forEach((n) => n.disconnect()) };
}
