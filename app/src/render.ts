// A song, or a stretch of it, rendered to a WAV file faster than real time, with the same sounds and effects as playback.
import { Channel, hasBass, inContext, loadInstrument, sound } from './audio';
import type { Compiled } from './compile';

export interface RenderOptions {
  /** Song seconds at speed 1. */
  from: number; to: number;
  times: number; speed: number;
  /** Called with 0 to 1 while it works. */
  progress?: (done: number) => void;
}
const RATE = 44100;
const TAIL = 2.5; // let the reverb and echoes ring out

/** Muted tracks are left out, so you can play that part yourself. */
export async function renderSong(c: Compiled, o: RenderOptions): Promise<AudioBuffer> {
  const { tracks } = c.song;
  const solo = tracks.some((t) => t.solo);
  const heard = tracks.filter((t) => !t.mute && (!solo || t.solo));
  await Promise.all([...new Set(heard.map((t) => t.instrument))].map(loadInstrument));
  const pass = (o.to - o.from) / o.speed;
  const length = pass * o.times + TAIL;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * RATE), RATE);
  const bpm = c.song.tempos[0].bpm * o.speed;
  inContext(ctx, () => {
    const seen = new Map<string, number>();
    const inputs = tracks.map((t) => {
      const nth = seen.get(t.instrument) ?? 0;
      seen.set(t.instrument, nth + 1);
      if (!heard.includes(t)) return null;
      const ch = new Channel();
      ch.set(t.instrument, t.volume, t.pan ?? nth % 2 === 1, t.fx, bpm, hasBass(tracks));
      return ch.input;
    });
    for (let k = 0; k < o.times; k++) {
      const start = k * pass;
      for (const n of c.notes) {
        const dest = inputs[n.track];
        if (!dest || n.endSec <= o.from || n.sec >= o.to) continue;
        const drums = tracks[n.track].kind === 'drums';
        // A note already ringing where the stretch starts is played from there, as the player does.
        if (n.sec < o.from && (drums || n.endSec - o.from < 0.12)) continue;
        const at = Math.max(n.sec, o.from);
        sound(tracks[n.track].instrument, n.pitch, start + (at - o.from) / o.speed, (n.endSec - at) / o.speed, n.vel, dest, n.slur && at === n.sec, n.palm);
      }
    }
  });
  if (o.progress) for (let t = 2; t < length; t += 2) ctx.suspend(t).then(() => { o.progress!(t / length); ctx.resume(); });
  return ctx.startRendering();
}

/** 16-bit WAV, brought up to just below full scale. */
export function toWav(b: AudioBuffer): Blob {
  const chans = [b.getChannelData(0), b.getChannelData(1)];
  let peak = 0;
  for (const d of chans) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const gain = peak > 0 ? 0.89 / peak : 1;
  const n = b.length;
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); text(8, 'WAVE');
  text(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
  out.setUint32(24, b.sampleRate, true); out.setUint32(28, b.sampleRate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, n * 4, true);
  for (let i = 0, p = 44; i < n; i++) for (const d of chans) { out.setInt16(p, Math.max(-1, Math.min(1, d[i] * gain)) * 32767, true); p += 2; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
