// Plays the recordings in public/sounds. Built by scripts/build_sounds.py, listed in sounds.json as
// [note or drum voice, plays up to this velocity, take, how far the recording is out of tune].
import table from './sounds.json';
import { getAudio } from '@engine/lib/audio.js';

type Row = [number | string, number, number, number?];
interface Take { row: Row; buf: AudioBuffer | null; a: number; b: number } // a..b: the part that loops

const TABLE = table as unknown as Record<string, Row[]>;
const HOLDS = new Set(['organ', 'strings', 'pad', 'choir', 'synthLead', 'alto', 'tenorSax', 'trumpet', 'flute', 'clarinet', 'violin', 'cello', 'brass', 'harmonica', 'accordion']);
const url = (set: string, r: Row) => `${import.meta.env.BASE_URL}sounds/${set}/${r[0]}-${r[1]}-${r[2]}.mp3`;

/** Let a held sound go on past the end of its recording: level the middle and fade its end into its start. */
function makeLoop(t: Take) {
  const buf = t.buf!;
  const x = buf.getChannelData(0);
  const sr = buf.sampleRate;
  const a = Math.round(x.length * 0.45);
  const b = Math.round(x.length * 0.78);
  const fade = Math.min(Math.round(sr * 0.25), b - a, a);
  const level = (at: number) => { let s = 0; for (let i = at - fade; i < at; i++) s += x[i] * x[i]; return Math.sqrt(s / fade) + 1e-6; };
  const fix = Math.min(3, Math.max(0.33, level(a) / level(b)));
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = a; i < b; i++) d[i] *= fix ** ((i - a) / (b - a));
    for (let i = 0; i < fade; i++) {
      const k = (i / fade) * (Math.PI / 2);
      d[b - fade + i] = d[b - fade + i] * Math.cos(k) + d[a - fade + i] * Math.sin(k);
    }
  }
  t.a = a / sr;
  t.b = b / sr;
}

class SampleSet {
  takes: Take[];
  ready: Promise<void> | null = null;
  done = false;
  private turn = 0;
  constructor(readonly id: string) { this.takes = (TABLE[id] ?? []).map((row) => ({ row, buf: null, a: 0, b: 0 })); }

  load(): Promise<void> {
    return (this.ready ??= Promise.all(this.takes.map(async (t) => {
      const get = async () => {
        const r = await fetch(url(this.id, t.row));
        if (!r.ok) throw new Error(String(r.status));
        return getAudio().ctx.decodeAudioData(await r.arrayBuffer());
      };
      try { t.buf = await get().catch(get); } catch { return; } // a missing take is covered by the others
      if (HOLDS.has(this.id)) makeLoop(t);
    })).then(() => {
      this.done = this.takes.some((t) => t.buf);
      if (!this.done) this.ready = null; // try again next time
    }));
  }

  /** The right recording for a velocity, taking turns between takes. */
  pick(pitch: number | string, vel: number, wander = false): Take | null {
    const have = this.takes.filter((t) => t.buf && (typeof pitch === 'number' || t.row[0] === pitch));
    if (!have.length) return null;
    // The softest layer that reaches this velocity. Layers may be recorded on different notes.
    const layer = have.reduce((m, t) => (t.row[1] >= vel ? Math.min(m, t.row[1]) : m), 999);
    const top = have.reduce((m, t) => Math.max(m, t.row[1]), 0);
    const list = have.filter((t) => t.row[1] === (layer === 999 ? top : layer));
    let takes = typeof pitch === 'string' ? list : nearest(list, pitch);
    // One recording per note sounds like a machine when it repeats, so take turns with the one next to it.
    if (wander && takes.length === 1 && typeof pitch === 'number') takes = [...takes, ...nearest(list.filter((t) => t !== takes[0]), pitch).filter((t) => Math.abs((t.row[0] as number) - pitch) <= 2)];
    return takes[this.turn++ % takes.length];
  }
}
function nearest(list: Take[], pitch: number) {
  let d = Infinity;
  for (const t of list) d = Math.min(d, Math.abs((t.row[0] as number) - pitch));
  const note = list.find((t) => Math.abs((t.row[0] as number) - pitch) === d)?.row[0];
  return list.filter((t) => t.row[0] === note);
}

const sets = new Map<string, SampleSet>();
export function samples(id: string) {
  if (!sets.has(id)) sets.set(id, new SampleSet(id));
  return sets.get(id)!;
}

/** Louder playing is louder, on top of the change in tone the recordings bring. */
const loud = (vel: number) => (Math.max(1, vel) / 100) ** 1.5;

/** Gives back a way to let go of the note sooner. */
export function playNote(set: string, pitch: number, time: number, dur: number, vel: number, dest: AudioNode, gain: number, release: number, guitar = false, slur = false, loose = 0.06, palm = false): ((at: number) => void) | void {
  const t = samples(set).pick(pitch, vel, guitar);
  if (!t) return;
  const ctx = dest.context;
  const src = ctx.createBufferSource();
  src.buffer = t.buf;
  src.playbackRate.value = 2 ** ((pitch - (t.row[0] as number) - (t.row[3] ?? 0) + (guitar ? (Math.random() - 0.5) * loose : 0)) / 12); // no two strums are quite in tune
  if (t.b) Object.assign(src, { loop: true, loopStart: t.a, loopEnd: t.b });
  const g = ctx.createGain();
  const full = gain * loud(vel);
  // Joined to the note before: no new tongue or bow stroke, so come in after it, as the other one fades.
  if (slur && t.b) { g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(full, time + 0.04); }
  else g.gain.value = full;
  const end = time + Math.max(0.04, dur);
  g.gain.setTargetAtTime(0, end, release / 3);
  if (palm) { // the palm takes the top off, and the amp turns what is left into a thump
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 650;
    f.Q.value = -3;
    g.gain.value *= 1.4;
    src.connect(f).connect(g).connect(dest);
  } else if (guitar && vel < 78) { // a light touch is duller, and there is only one recording of each note
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900 * 2 ** (vel / 24);
    f.Q.value = -3;
    src.connect(f).connect(g).connect(dest);
  } else src.connect(g).connect(dest);
  src.start(time, slur && t.b ? 0.12 : 0);
  src.stop(end + release * 2);
  let over = false;
  src.onended = () => { over = true; g.disconnect(); };
  return (at) => {
    if (over) return;
    g.gain.cancelScheduledValues(at);
    g.gain.setTargetAtTime(0, at, release / 3);
    src.stop(at + release * 2);
  };
}

// Closing the hi-hat stops an open one ringing.
const ringing = new WeakMap<AudioNode, GainNode>();
const DRUM_GAIN: Record<string, number> = { kick: 1.15, snare: 0.9, ghost: 1.4, rim: 0.7, hat: 0.42, hatOpen: 0.4, pedal: 0.35, ride: 0.42, bell: 0.4, crash: 0.6, tomLow: 1, tomHigh: 0.95, shaker: 0.3, tambourine: 0.32, cowbell: 0.3, claves: 0.32, agogo: 0.3, congaHigh: 0.55, congaLow: 0.65, clap: 0.6 };
export function playVoice(set: string, voice: string, time: number, vel: number, dest: AudioNode) {
  const t = samples(set).pick(voice, vel) ?? samples('kit').pick(voice === 'clap' ? 'rim' : voice, vel);
  if (!t) return;
  const ctx = dest.context;
  const src = ctx.createBufferSource();
  src.buffer = t.buf;
  src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.012;
  const g = ctx.createGain();
  g.gain.value = (DRUM_GAIN[voice] ?? 0.8) * loud(vel);
  if (voice === 'hat' || voice === 'pedal' || voice === 'hatOpen') {
    ringing.get(dest)?.gain.setTargetAtTime(0, time, 0.015);
    if (voice === 'hatOpen') ringing.set(dest, g);
    else ringing.delete(dest);
  }
  src.connect(g).connect(dest);
  src.start(time);
  src.onended = () => g.disconnect();
}
