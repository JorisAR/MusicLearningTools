// Sound output: instruments, drums, the mix, and a timer that keeps running when the tab is hidden.
import { getAudio, setLatencyHint } from '@engine/lib/audio.js';
import { samples, playNote, playVoice } from './sampler';
import { makeAmp, type AmpId } from './amp';
import { makeEffect, reverbsInto, type Unit } from './effects';
import { isGuitar, familyOf, type Fx } from './fx';

/** set: folder in public/sounds. gain: brings each to the same loudness (K-weighted, about -16 LUFS at full volume on a typical part), measured 2026-12-22; measure again when you change a sound. pan: -1 left to 1 right. room: how much reverb. amp: for guitars. */
interface Sound { label: string; set: string; gain: number; release: number; pan: number; room: number; amp?: AmpId }
const S = (label: string, set: string, gain: number, release: number, pan: number, room: number, amp?: AmpId): Sound => ({ label, set, gain, release, pan, room, amp });
const SOUNDS: Record<string, Sound> = {
  piano: S('Piano', 'grand', 0.98, 0.35, -0.15, 0.16),
  epiano: S('Electric piano', 'rhodes', 0.91, 0.25, -0.2, 0.14),
  epiano2: S('FM e-piano', 'epiano2', 0.91, 0.3, -0.2, 0.16),
  wurli: S('Wurlitzer', 'wurli', 0.92, 0.2, -0.2, 0.14),
  clav: S('Clavinet', 'clav', 1.16, 0.06, -0.25, 0.08),
  organ: S('Organ', 'organ', 0.78, 0.08, -0.25, 0.14),
  vibes: S('Vibraphone', 'vibes', 1.1, 0.6, 0.2, 0.22),
  marimba: S('Marimba', 'marimba', 0.95, 0.4, 0.2, 0.2),
  accordion: S('Accordion', 'accordion', 0.82, 0.12, -0.2, 0.18),
  nylon: S('Nylon guitar', 'nylon', 0.72, 0.3, 0.2, 0.18),
  steel: S('Steel guitar', 'steel', 0.71, 0.3, 0.25, 0.16),
  jazzGuitar: S('Jazz guitar', 'archtop', 0.88, 0.22, 0.22, 0.14, 'jazz'),
  cleanGuitar: S('Clean guitar', 'archtop', 0.8, 0.16, 0.3, 0.16, 'clean'),
  muteGuitar: S('Muted guitar', 'mutes', 1.04, 0.06, -0.3, 0.1, 'clean'),
  crunchGuitar: S('Crunch guitar', 'electric', 0.54, 0.09, -0.3, 0.14, 'crunch'),
  driveGuitar: S('Overdriven guitar', 'electric', 0.58, 0.09, 0.35, 0.12, 'drive'),
  banjo: S('Banjo', 'banjo', 0.81, 0.2, 0.25, 0.14),
  bass: S('Upright bass', 'dbass', 1.57, 0.12, 0.04, 0.06),
  fingerBass: S('Electric bass', 'ebass', 1.35, 0.1, 0, 0.02),
  slapBass: S('Slap bass', 'slapBass', 1.41, 0.12, 0, 0.02),
  synthBass: S('Synth bass', 'synthBass', 1.44, 0.1, 0, 0.02),
  altoSax: S('Alto sax', 'alto', 1.16, 0.14, 0, 0.24),
  tenorSax: S('Tenor sax', 'tenorSax', 1.08, 0.12, 0, 0.24),
  trumpet: S('Trumpet', 'trumpet', 1.05, 0.12, 0.05, 0.24),
  brass: S('Brass section', 'brass', 0.58, 0.12, 0.1, 0.22),
  harmonica: S('Harmonica', 'harmonica', 1.19, 0.12, 0.05, 0.2),
  flute: S('Flute', 'flute', 1.16, 0.15, 0.05, 0.26),
  clarinet: S('Clarinet', 'clarinet', 1.0, 0.12, -0.05, 0.24),
  violin: S('Violin', 'violin', 1.0, 0.2, -0.1, 0.28),
  cello: S('Cello', 'cello', 0.79, 0.25, 0.1, 0.26),
  strings: S('Strings', 'strings', 0.6, 0.5, -0.1, 0.3),
  pad: S('Warm pad', 'pad', 0.47, 0.9, 0.1, 0.3),
  choir: S('Choir', 'choir', 0.48, 0.5, 0, 0.34),
  synthLead: S('Synth lead', 'synthLead', 1.15, 0.1, 0, 0.2),
  drums: S('Drum kit', 'kit', 0.78, 0, 0, 0.1),
  drumsLofi: S('Tape kit', 'kitLofi', 1.32, 0, 0, 0.06),
  drumsElectro: S('Electronic kit', 'kitElectro', 0.55, 0, 0, 0.05),
};

export const KITS = ['drums', 'drumsLofi', 'drumsElectro'];
export const isKit = (id: string) => KITS.includes(id);
export const INSTRUMENTS: { group: string; ids: string[] }[] = [
  { group: 'Keys', ids: ['piano', 'epiano', 'wurli', 'epiano2', 'clav', 'organ', 'accordion', 'vibes', 'marimba'] },
  { group: 'Guitar and bass', ids: ['nylon', 'steel', 'jazzGuitar', 'cleanGuitar', 'muteGuitar', 'crunchGuitar', 'driveGuitar', 'banjo', 'bass', 'fingerBass', 'slapBass', 'synthBass'] },
  { group: 'Winds and strings', ids: ['altoSax', 'tenorSax', 'trumpet', 'brass', 'harmonica', 'flute', 'clarinet', 'violin', 'cello', 'strings'] },
  { group: 'Pads and leads', ids: ['pad', 'choir', 'synthLead'] },
];
const of = (id: string): Sound => SOUNDS[id] ?? SOUNDS.piano;
export const instrumentLabel = (id: string): string => of(id).label;
export const isBass = (id: string) => /bass/i.test(id);
/** Whether the song has a bass part, so the other instruments leave it the low end. Muted counts: then you're playing it. */
export const hasBass = (tracks: { instrument: string }[]) => tracks.some((t) => isBass(t.instrument));

/** Closest sound for a General MIDI program number. */
export function fromProgram(p: number): string {
  if (p < 4) return 'piano';
  if (p < 8) return p === 5 ? 'epiano2' : p > 5 ? 'clav' : 'epiano';
  if (p < 16) return p === 12 || p === 13 ? 'marimba' : 'vibes';
  if (p < 24) return p === 22 ? 'harmonica' : p > 20 ? 'accordion' : 'organ';
  if (p < 32) return ['nylon', 'steel', 'jazzGuitar', 'cleanGuitar', 'muteGuitar', 'crunchGuitar', 'driveGuitar', 'cleanGuitar'][p - 24];
  if (p < 40) return ['bass', 'fingerBass', 'fingerBass', 'fingerBass', 'slapBass', 'slapBass', 'synthBass', 'synthBass'][p - 32];
  if (p < 48) return p === 42 || p === 43 ? 'cello' : p < 42 ? 'violin' : 'strings';
  if (p < 56) return p > 51 ? 'choir' : 'strings';
  if (p < 64) return p === 61 ? 'brass' : 'trumpet';
  if (p < 72) return p === 66 || p === 67 ? 'tenorSax' : p === 71 ? 'clarinet' : 'altoSax';
  if (p < 80) return 'flute';
  if (p === 105) return 'banjo';
  return p < 88 ? 'synthLead' : 'pad';
}

/**
 * A phone asked for the shortest delay gets a buffer of a few milliseconds, and crackles whenever it's late
 * filling one. Over Bluetooth that short delay is lost anyway. So phones keep more sound ready.
 */
export type Buffering = 'steady' | 'quick';
export const useBuffering = (b: Buffering) => setLatencyHint(b === 'steady' ? 0.1 : 'interactive');
/** The soonest a sound can start and still be complete: `min` seconds, or longer when the device keeps more ready. */
export const soon = (min: number) => audioCtx().currentTime + Math.max(min, (audioCtx().baseLatency || 0) + 0.03);

let offline: BaseAudioContext | null = null;
/** The live context, or the one a song is being rendered into (render.ts). */
export const audioCtx = (): AudioContext => (offline ?? getAudio().ctx) as AudioContext;
/** Build a graph in another context: everything made inside fn goes there. */
export function inContext<T>(ctx: BaseAudioContext, fn: () => T): T {
  const before = offline; // they nest: the reverbs build theirs inside a render
  offline = ctx;
  try { return fn(); } finally { offline = before; }
}
const outs = new WeakMap<BaseAudioContext, GainNode>();
const rooms = new WeakMap<BaseAudioContext, ConvolverNode>();
/** Everything goes through one compressor so stacked tracks don't clip. */
export function output(): GainNode {
  const ctx = audioCtx();
  let out = outs.get(ctx);
  if (out) return out;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  out = ctx.createGain();
  out.gain.value = 0.8;
  // The compressor lets the first few milliseconds of a hit through, so peaks above 0.8 are rounded off to stay under 1.
  const into = ctx.createGain();
  into.gain.value = 0.5; // a shaper only takes -1 to 1
  const round = ctx.createWaveShaper();
  round.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = (i - 2048) / 1024; const a = Math.abs(x); return a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)); });
  out.connect(comp).connect(into).connect(round).connect(ctx.destination);
  outs.set(ctx, out);
  return out;
}

/** One small room that every track sends a little of its sound to. */
function room(): AudioNode {
  const ctx = audioCtx();
  let roomIn = rooms.get(ctx);
  if (roomIn) return roomIn;
  const n = Math.round(ctx.sampleRate * 1.05); // -48 dB by then. Longer costs a phone a lot and adds nothing you can hear
  const ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) { // noise that fades and gets darker, after a short gap
      const t = i / ctx.sampleRate;
      const dark = Math.min(0.75, 0.25 + t);
      low = low * dark + (Math.random() * 2 - 1) * (1 - dark);
      d[i] = t < 0.012 ? 0 : low * Math.exp(-t * 5.2);
    }
  }
  roomIn = ctx.createConvolver();
  roomIn.buffer = ir;
  roomIn.connect(output());
  rooms.set(ctx, roomIn);
  return roomIn;
}

reverbsInto((ctx) => inContext(ctx, output));

/** Below this a part is mud under the bass, when there is one (Hz). Bass and drums keep everything. */
const LOW_CUT: Record<string, number> = { heavy: 85, clean: 100, keys: 90, organ: 90, synth: 100, other: 100, bass: 10, drums: 10 };

/** A mixer channel: effects, an amplifier for guitars, volume, place in the stereo picture, and a send to the room. */
export class Channel {
  readonly input: GainNode;
  private fader: GainNode;
  private low: BiquadFilterNode; // keeps the bottom end for the bass and kick when the song has a bass
  private pan: StereoPannerNode;
  private send: GainNode;
  private amp: ReturnType<typeof makeAmp> | null = null;
  private units: Unit[] = [];
  private sends: Unit[] = []; // reverbs, fed after the fader so they follow volume and mute
  private silent = false;
  private wired = ''; // the amp and effects that are connected now
  constructor() {
    const ctx = audioCtx();
    this.input = ctx.createGain();
    this.fader = ctx.createGain();
    this.fader.gain.value = 0;
    this.low = ctx.createBiquadFilter();
    this.low.type = 'highpass';
    this.low.frequency.value = 10;
    this.low.Q.value = 0.6;
    this.low.connect(this.fader);
    this.pan = ctx.createStereoPanner();
    this.send = ctx.createGain();
    this.fader.connect(this.pan).connect(output());
    this.pan.connect(this.send).connect(room());
  }
  /** Fade out and let go. */
  close() {
    this.fader.gain.setTargetAtTime(0, audioCtx().currentTime, 0.03);
    setTimeout(() => { for (const n of [this.input, this.low, this.fader, this.pan, this.send]) n.disconnect(); this.amp?.close(); [...this.units, ...this.sends].forEach((u) => u.close()); }, 400);
  }
  /** `pan` true: play from the other side, when two tracks share an instrument. */
  /** band: the song has a bass, so the others leave it the low end. */
  set(instrument: string, volume: number, pan: number | boolean = false, effects: Fx[] = [], bpm = 100, band = false) {
    const ctx = audioCtx();
    const now = ctx.currentTime;
    const s = of(instrument);
    // Distortion, compressor and wah are pedals: they go in front of a guitar's amp. Everything else comes after it.
    const pedal = (f: Fx) => !!s.amp && /drive|comp|wah/.test(f.type);
    const reverbs = effects.filter((f) => f.on && f.type === 'reverb');
    const on = effects.filter((f) => f.on && f.type !== 'reverb');
    const chain = [...on.filter(pedal), ...on.filter((f) => !pedal(f))];
    const wired = `${instrument}|${[...chain, ...reverbs].map((f) => f.type + (f.p.kind ?? '')).join()}`;
    if (wired !== this.wired) {
      this.wired = wired;
      this.input.disconnect();
      this.amp?.close();
      this.units.forEach((u) => u.close());
      for (const u of this.sends) { this.pan.disconnect(u.input); u.close(); }
      const place = { amp: false, bass: isBass(instrument), drums: isKit(instrument) };
      this.sends = reverbs.map((f) => makeEffect(ctx, f, place));
      for (const u of this.sends) this.pan.connect(u.input);
      this.amp = s.amp ? makeAmp(ctx, s.amp) : null;
      this.units = chain.map((f) => makeEffect(ctx, f, { ...place, amp: pedal(f) }));
      const parts: { input: AudioNode; output: AudioNode }[] = [...this.units];
      if (this.amp) parts.splice(on.filter(pedal).length, 0, this.amp);
      let from: AudioNode = this.input;
      for (const x of parts) { from.connect(x.input); from = x.output; }
      from.connect(this.low);
    }
    // A muted track gets no input, so its amp and effects have nothing to work out. That saves a phone a lot.
    if (this.silent !== !volume) {
      this.silent = !volume;
      this.input.gain.cancelScheduledValues(now);
      this.input.gain.setTargetAtTime(volume ? 1 : 0, now, 0.01);
      this.input.gain.setValueAtTime(volume ? 1 : 0, now + 0.12);
    }
    chain.forEach((f, i) => this.units[i].set(f.p, bpm));
    reverbs.forEach((f, i) => this.sends[i].set(f.p, bpm));
    this.fader.gain.setTargetAtTime(isKit(instrument) ? volume * s.gain : volume, now, 0.015);
    this.pan.pan.setTargetAtTime(typeof pan === 'number' ? pan : pan ? -s.pan : s.pan, now, 0.015);
    this.send.gain.setTargetAtTime(s.room, now, 0.015);
    this.low.frequency.setTargetAtTime(band ? LOW_CUT[familyOf(instrument)] ?? 90 : 10, now, 0.015);
  }
}

const VOICE: Record<number, string> = {
  35: 'kick', 36: 'kick', 37: 'rim', 38: 'snare', 39: 'clap', 40: 'ghost', 41: 'tomLow', 42: 'hat', 43: 'tomLow', 44: 'pedal', 45: 'tomLow', 46: 'hatOpen',
  47: 'tomHigh', 48: 'tomHigh', 49: 'crash', 50: 'tomHigh', 51: 'ride', 53: 'bell', 54: 'tambourine', 55: 'crash', 56: 'cowbell', 57: 'crash', 59: 'ride', 62: 'congaHigh', 63: 'congaHigh', 64: 'congaLow', 67: 'agogo', 68: 'agogo', 75: 'claves', 76: 'claves', 77: 'claves', 69: 'shaker', 70: 'shaker', 82: 'shaker',
};
export const DRUM_ROWS = [
  { pitch: 49, name: 'Crash' }, { pitch: 53, name: 'Ride bell' }, { pitch: 51, name: 'Ride' }, { pitch: 46, name: 'Open hat' }, { pitch: 42, name: 'Hi-hat' }, { pitch: 44, name: 'Pedal hat' },
  { pitch: 70, name: 'Shaker' }, { pitch: 54, name: 'Tambourine' }, { pitch: 56, name: 'Cowbell' }, { pitch: 75, name: 'Claves' }, { pitch: 67, name: 'Agogo' }, { pitch: 63, name: 'High conga' }, { pitch: 64, name: 'Low conga' }, { pitch: 48, name: 'High tom' }, { pitch: 45, name: 'Low tom' }, { pitch: 37, name: 'Rim' }, { pitch: 39, name: 'Clap' }, { pitch: 40, name: 'Ghost' }, { pitch: 38, name: 'Snare' }, { pitch: 36, name: 'Kick' },
];

// The special kits borrow what they don't have from the main one.
const setsOf = (id: string) => (isKit(id) && id !== 'drums' ? [of(id).set, 'kit'] : familyOf(id) === 'heavy' ? [of(id).set, 'mutes'] : [of(id).set]);
export const loadInstrument = (id: string): Promise<unknown> => Promise.all(setsOf(id).map((x) => samples(x).load()));
export const isLoaded = (id: string) => setsOf(id).every((x) => samples(x).done);
export function sound(instrument: string, pitch: number, time: number, dur: number, vel: number, dest: AudioNode, slur = false, palm = false): ((at: number) => void) | void {
  const s = of(instrument);
  if (isKit(instrument)) {
    const v = VOICE[pitch];
    if (v) playVoice(s.set, v, time, vel, dest);
  } else {
    const guitar = isGuitar(instrument);
    const heavy = familyOf(instrument) === 'heavy';
    // Distortion turns a chord that is a little out of tune into a growl, so its strings stay in tune with each other.
    return playNote(heavy && palm ? 'mutes' : s.set, pitch, time, dur, vel, dest, s.gain, guitar && dur < 0.06 ? 0.045 : s.release, guitar || instrument === 'slapBass', slur, heavy ? 0.012 : 0.06, heavy && palm); // that short on a guitar is a hand on the strings
  }
}

let trial: Channel | null = null;
/** Play something right now, for auditioning. */
export async function preview(instrument: string, pitches: number[], dur = 0.5, strum = 0, fx: Fx[] = [], bpm = 100) {
  audioCtx(); // wake the audio while we're still inside the tap
  if (!isLoaded(instrument)) await loadInstrument(instrument);
  const t = soon(0.03);
  (trial ??= new Channel()).set(instrument, 0.8, false, fx, bpm);
  pitches.forEach((p, i) => sound(instrument, p, t + i * strum, dur, 88, trial!.input));
}

export interface LineNote { instrument: string; pitch: number; at: number; dur: number; vel?: number }
let line = 0;
let lineOn: Channel[] = [];
/** Play a few notes in time, for the games. Gives the time it starts, or null if something else took over while it loaded. */
export async function playLine(notes: LineNote[]): Promise<number | null> {
  audioCtx();
  hush();
  const mine = line;
  const ids = [...new Set(notes.map((n) => n.instrument))];
  await Promise.all(ids.filter((x) => !isLoaded(x)).map(loadInstrument));
  if (mine !== line) return null;
  const t = soon(0.06);
  const to = new Map(ids.map((x) => { const c = new Channel(); c.set(x, 0.8); return [x, c]; }));
  lineOn = [...to.values()];
  for (const n of notes) sound(n.instrument, n.pitch, t + n.at, n.dur, n.vel ?? 88, to.get(n.instrument)!.input);
  return t;
}
/** Stop what `playLine` is playing. */
export function hush() {
  line++;
  lineOn.forEach((c) => c.close());
  lineOn = [];
}

/** A timer that browsers don't slow down when the page is hidden. */
export function steadyTimer(ms: number, fn: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}
