// The sound of the effects in fx.ts. Each one is a small graph with an input, an output and live controls.
import type { Fx } from './fx';

/** `amp`: the signal goes into a guitar amp next, so distortion leaves the speaker out. */
export interface Place { amp: boolean; bass: boolean; drums: boolean }
export interface Unit { input: AudioNode; output: AudioNode; set(p: Fx['p'], bpm: number): void; close(): void }

const amt = (p: Fx['p'], k: string) => +p[k];
const dB = (x: number) => 10 ** (x / 20);
/** Speed knob to Hz: one sweep in ten seconds up to eight a second. */
const hertz = (x: number) => 0.1 * 80 ** x;
const BEATS: Record<string, number> = { '1/16': 0.25, '1/8t': 1 / 3, '1/8': 0.5, '1/8.': 0.75, '1/4': 1, '1/2': 2 };
export const delaySeconds = (time: string, bpm: number) => (BEATS[time] ? Math.min(2.4, (BEATS[time] * 60) / bpm) : 0.105);

type Shape = (x: number) => number;
const curves = new Map<string, Float32Array<ArrayBuffer>>();
function curve(name: string, f: Shape) {
  if (!curves.has(name)) {
    const n = 8193;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = f((i / (n - 1)) * 2 - 1);
    curves.set(name, out);
  }
  return curves.get(name)!;
}
const lopsided = (k: number, bias: number): Shape => (x) => Math.tanh(k * x + bias) - Math.tanh(bias);
const hard: Shape = (x) => { const y = 4 * x; return y / (1 + Math.abs(y) ** 3) ** (1 / 3); };

// tight: how much bass goes before the clipping. push: a bump in the middle. level: makes up for the added loudness.
interface Dirt { tight: number; push: number; from: number; to: number; shape: string; second?: number; scoop?: number; level: number }
const DIRT: Record<string, Dirt> = {
  overdrive: { tight: 140, push: 5, from: 2, to: 26, shape: 'soft', level: 0.24 },
  distortion: { tight: 130, push: 2, from: 6, to: 70, shape: 'hard', level: 0.25 * dB(-1.5) },
  fuzz: { tight: 70, push: 0, from: 12, to: 150, shape: 'fuzz', level: 0.22 * dB(-1) },
  metal: { tight: 170, push: 6, from: 10, to: 90, shape: 'soft', second: 5, scoop: -4, level: 0.22 * dB(-2) },
};
const SHAPES: Record<string, Shape> = { soft: lopsided(2, 0.18), hard, fuzz: lopsided(5, 0.5) };

export function makeEffect(ctx: BaseAudioContext, fx: Fx, place: Place): Unit {
  const all: AudioNode[] = [];
  const oscs: OscillatorNode[] = [];
  const keep = <T extends AudioNode>(n: T) => { all.push(n); return n; };
  const gain = (v = 1) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };
  const filter = (type: BiquadFilterType, hz: number, q = 0.707, g = 0) => {
    const f = keep(ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = hz;
    f.gain.value = g;
    f.Q.value = type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(q) : q;
    return f;
  };
  const delay = (max: number, v: number) => { const d = keep(ctx.createDelay(max)); d.delayTime.value = v; return d; };
  const pan = (v: number) => { const p = keep(ctx.createStereoPanner()); p.pan.value = v; return p; };
  const shaper = (name: string, f: Shape, over = true) => { const w = keep(ctx.createWaveShaper()); w.curve = curve(name, f); if (over) w.oversample = '4x'; return w; };
  const lfo = (to: AudioParam, depth = 0) => {
    const o = keep(ctx.createOscillator());
    const g = gain(depth);
    o.connect(g).connect(to);
    o.start();
    oscs.push(o);
    return { rate: o.frequency, depth: g.gain };
  };
  const line = (...nodes: AudioNode[]) => { nodes.reduce((a, b) => a.connect(b)); return nodes[nodes.length - 1]; };
  /** Glide to a value, so turning a knob doesn't click. The first time it jumps. */
  let first = true;
  const to = (param: AudioParam, v: number, slow = 0.02) => { if (first) param.value = v; else param.setTargetAtTime(v, ctx.currentTime, slow); };

  const input = gain();
  const output = gain();
  let set: Unit['set'] = () => {};

  switch (fx.type) {
    case 'drive': {
      const d = DIRT[String(fx.p.kind)] ?? DIRT.overdrive;
      const pre = gain();
      const tone = filter('lowpass', 3000);
      const out = gain();
      const clip = shaper(d.shape, SHAPES[d.shape]);
      let end = line(input, filter('highpass', place.drums ? 40 : d.tight), filter('peaking', 850, 0.7, d.push), pre, clip);
      if (d.second) end = line(end, filter('highpass', 90), filter('lowpass', 7500), gain(d.second * 0.4), shaper('hard', hard));
      end = line(end, filter('highpass', place.bass ? 120 : 45), tone);
      if (d.scoop) end = line(end, filter('peaking', 480, 0.8, d.scoop));
      if (!place.amp && !place.drums) end = line(end, filter('peaking', 2300, 0.8, 4), filter('lowpass', 5000, 0.8), filter('lowpass', 6200, 0.65)); // a speaker
      line(end, out, output);
      if (place.bass || place.drums) line(input, filter('lowpass', place.bass ? 220 : 110), output); // the bottom stays clean
      set = (p) => {
        to(pre.gain, d.from * (d.to / d.from) ** amt(p, 'gain'));
        to(tone.frequency, 1100 * 8 ** amt(p, 'tone'));
        // more gain sounds louder: take that back, so a pedal doesn't change the mix (measured 2026-12-22, K-weighted)
        const even = place.drums ? -3 : place.bass ? 0 : place.amp ? -(1 + 4 * amt(p, 'gain')) : 0.5 - 4 * amt(p, 'gain');
        to(out.gain, d.level * (place.amp ? 1 : place.bass ? 0.36 : 0.85) * dB(even + (amt(p, 'level') - 0.5) * 24));
      };
      break;
    }
    case 'eq': {
      const low = filter('lowshelf', place.bass || place.drums ? 110 : 180);
      const mid = filter('peaking', 800, 0.8);
      const high = filter('highshelf', place.bass ? 1800 : 3200);
      line(input, low, mid, high, output);
      set = (p) => { to(low.gain, amt(p, 'low')); to(mid.gain, amt(p, 'mid')); to(mid.frequency, 250 * 16 ** amt(p, 'at')); to(high.gain, amt(p, 'high')); };
      break;
    }
    case 'comp': {
      const c = keep(ctx.createDynamicsCompressor());
      c.attack.value = place.drums ? 0.012 : 0.006;
      c.release.value = 0.14;
      c.knee.value = 12;
      const out = gain();
      line(input, c, out, output);
      set = (p) => { const a = amt(p, 'amount'); to(c.threshold, -10 - 28 * a); to(c.ratio, 2 + 6 * a); to(out.gain, dB(3.25 * a - (place.drums ? 1.8 : 7.8))); }; // it makes up some gain itself; this evens out the rest (measured)
      break;
    }
    case 'wah': {
      const f = filter('bandpass', place.bass ? 180 : 420, 2);
      const dry = gain(place.bass ? 0.75 : 0.2);
      const wet = gain();
      const after = gain(place.amp || place.bass ? 1 : dB(12.5)); // without an amp after it, it loses a lot of level
      const rect = shaper('abs', Math.abs, false);
      const env = filter('lowpass', 9);
      const sens = gain();
      const cap = shaper('cap', (x) => Math.max(0, Math.tanh(2.2 * x)), false);
      const cents = gain(3300);
      line(input, f, wet, after, output);
      line(input, dry, after);
      line(input, rect, env, sens, cap, cents);
      cents.connect(f.detune);
      set = (p) => { to(sens.gain, 1.5 * 12 ** amt(p, 'sens')); to(f.Q, 1 + 5 * amt(p, 'peak')); to(wet.gain, 1.7 + 0.8 * amt(p, 'peak')); };
      break;
    }
    case 'phaser': {
      const stages = [350, 520, 800, 1200, 1800, 2700].map((hz) => filter('allpass', hz, 0.6));
      const sweep = stages.map((s) => lfo(s.detune));
      line(input, ...stages, gain(0.72), output);
      line(input, gain(0.72), output);
      set = (p) => { for (const s of sweep) { to(s.rate, hertz(amt(p, 'rate'))); to(s.depth, 1900 * amt(p, 'depth')); } };
      break;
    }
    case 'chorus': {
      const dry = gain();
      const sum = gain();
      line(input, dry, sum, output);
      const voices = ([[0.013, -0.8, 1], [0.019, 0.8, 1.13]] as const).map(([d, side, rate]) => {
        const line1 = delay(0.05, d);
        const wet = gain();
        line(input, line1, filter('highpass', 150), wet, pan(side), sum);
        return { wet, rate, mod: lfo(line1.delayTime) };
      });
      set = (p) => {
        const hz = hertz(amt(p, 'rate'));
        const mix = amt(p, 'mix');
        to(dry.gain, 1 - 0.3 * mix);
        to(sum.gain, dB(-5 * mix)); // the voices add up
        for (const v of voices) { to(v.wet.gain, 0.9 * mix); to(v.mod.rate, hz * v.rate); to(v.mod.depth, Math.min(0.006, (0.012 * amt(p, 'depth')) / (1 + hz))); }
      };
      break;
    }
    case 'tremolo': {
      const g = gain();
      const m = lfo(g.gain);
      line(input, g, output);
      set = (p) => { const d = amt(p, 'depth'); to(g.gain, 1 - d * 0.1); to(m.depth, d * 0.55); to(m.rate, hertz(amt(p, 'rate'))); };
      break;
    }
    case 'wide': {
      const l = pan(0);
      const r = pan(0);
      const late = delay(0.06, 0.021);
      const m = lfo(late.delayTime, 0.0011); // the second take drifts a little and has its own tone
      m.rate.value = 0.37;
      line(input, gain(0.7), l, output);
      line(input, late, filter('peaking', 1300, 0.7, -2.5), filter('peaking', 3000, 0.8, 2), gain(0.72), r, output);
      set = (p) => { to(l.pan, -0.92 * amt(p, 'amount')); to(r.pan, 0.92 * amt(p, 'amount')); };
      break;
    }
    case 'delay': {
      const d = delay(2.5, 0.3);
      const back = gain();
      const wet = gain();
      line(input, output);
      line(input, d, filter('lowpass', 3400), filter('highpass', 180), wet, output);
      line(d, filter('lowpass', 3000), filter('highpass', 160), back, d);
      set = (p, bpm) => { to(d.delayTime, delaySeconds(String(p.time), bpm), 0.05); to(back.gain, 0.85 * amt(p, 'feedback')); to(wet.gain, 1.1 * amt(p, 'mix')); };
      break;
    }
    case 'reverb': { // only the send: a channel feeds it after its fader. Tracks with the same space share one.
      const send = gain();
      line(input, send, space(ctx, String(fx.p.kind)));
      set = (p) => to(send.gain, 1.3 * amt(p, 'mix') ** 1.3);
    }
  }
  set(fx.p, 100);
  return {
    input, output,
    set: (p, bpm) => { set(p, bpm); first = false; },
    close: () => { oscs.forEach((o) => o.stop()); all.forEach((n) => n.disconnect()); },
  };
}

// --- spaces ----------------------------------------------------------------------------------------

/** seconds, gap before it starts, how fast it fades, how dark it gets */
const SPACES: Record<string, [number, number, number, number]> = { room: [0.7, 0.006, 9, 0.35], plate: [1.8, 0.002, 3.6, 0.2], hall: [3.4, 0.024, 1.9, 0.6], spring: [1.6, 0.012, 3.6, 0.45], gated: [0.34, 0.004, 0.6, 0.15] };
const spaces = new WeakMap<BaseAudioContext, Map<string, ConvolverNode>>();
let sink: (ctx: BaseAudioContext) => AudioNode = (ctx) => ctx.destination;
/** Where the reverbs come out. */
export const reverbsInto = (fn: typeof sink) => { sink = fn; };

export function space(ctx: BaseAudioContext, kind: string): ConvolverNode {
  if (!spaces.has(ctx)) spaces.set(ctx, new Map());
  const made = spaces.get(ctx)!;
  if (made.has(kind)) return made.get(kind)!;
  const [secs, gap, fade, dark] = SPACES[kind] ?? SPACES.plate;
  const rate = ctx.sampleRate;
  const n = Math.round(rate * secs);
  const ir = ctx.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let low = 0;
    for (let i = Math.round(gap * rate); i < n; i++) {
      const t = i / rate;
      const k = Math.min(0.92, 0.12 + dark * Math.min(1, t * 1.6 + 0.35)); // darker as it fades
      low = low * k + (Math.random() * 2 - 1) * Math.sqrt(1 - k * k);
      let v = low * Math.exp(-t * fade);
      if (kind === 'spring') v *= 0.45 + 0.9 * Math.max(0, Math.sin(2 * Math.PI * t * (21 + 6 * ch) + 14 * Math.sqrt(t))) ** 3; // the coil bounces
      if (kind === 'gated' && t > secs - 0.03) v *= (secs - t) / 0.03;
      d[i] = v;
    }
  }
  const c = ctx.createConvolver();
  c.buffer = ir;
  const cut = ctx.createBiquadFilter(); // keep the bottom out of it, or the mix gets muddy
  cut.type = 'highpass';
  cut.frequency.value = 170;
  c.connect(cut).connect(sink(ctx));
  made.set(kind, c);
  return c;
}
