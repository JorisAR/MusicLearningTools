// MIDI keyboards: Web MIDI in the browser, our own plugin (MidiInputPlugin.java) in the Android app.
import { signal } from '@preact/signals';
import { registerPlugin } from '@capacitor/core';
import { isNative } from './native';

/** The names of the keyboards we listen to. */
export const keyboards = signal<string[]>([]);
export const midiState = signal<'idle' | 'on' | 'blocked' | 'missing'>('idle');
type Note = { pitch: number; vel: number; ch?: number }; // vel 0: released. ch 9: drum pads, on most keyboards
const ears = new Set<(n: Note) => void>();
export const onNote = (fn: (n: Note) => void) => { ears.add(fn); return () => void ears.delete(fn); };
export const send = (n: Note) => ears.forEach((fn) => fn(n));

/** A key, pad or button on the keyboard: "note 9 36" or "cc 0 20", with the channel in the middle. */
let control: ((code: string) => boolean) | null = null;
/** Look at everything that is pressed first. Return true to keep it from being played as a note. */
export const onControl = (fn: (code: string) => boolean) => { control = fn; return () => { if (control === fn) control = null; }; };
export const controlName = (code: string) => { const [kind, ch, n] = code.split(' '); return kind === 'cc' ? `Button ${n}` : ch === '9' ? `Pad ${n}` : `${['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][+n % 12]}${Math.floor(+n / 12) - 1}`; };
const caught = new Set<string>(); // pressed as a button, so letting go isn't a note either
const down = new Set<string>();

let pedal = false;
const kept = new Set<number>(); // let go, but the pedal holds them
/** Bytes as they come from a keyboard, one or more messages at a time. */
export function readMidi(bytes: ArrayLike<number>) {
  let status = 0;
  for (let i = 0; i < bytes.length;) {
    if (bytes[i] >= 0xf8) { i++; continue; } // clock and active sensing, anywhere
    if (bytes[i] & 0x80) status = bytes[i++];
    if (status >= 0xf0) { while (i < bytes.length && !(bytes[i] & 0x80)) i++; if (bytes[i] === 0xf7) i++; continue; }
    if (!status) { i++; continue; }
    const kind = status >> 4;
    const a = bytes[i++];
    const b = kind === 0xc || kind === 0xd ? 0 : bytes[i++];
    if (a === undefined || b === undefined) return;
    const ch = status & 15;
    const key = `note ${ch} ${a}`;
    if (kind === 9 && b) {
      if (control?.(key)) { caught.add(key); continue; }
      kept.delete(a);
      send({ pitch: a, vel: b, ch });
    } else if ((kind === 8 || kind === 9) && caught.delete(key)) continue;
    else if (kind === 8 || kind === 9) { if (pedal) kept.add(a); else send({ pitch: a, vel: 0, ch }); }
    else if (kind === 0xb && a === 64) {
      pedal = b >= 64;
      if (!pedal) { for (const p of kept) send({ pitch: p, vel: 0 }); kept.clear(); }
    } else if (kind === 0xb && a < 120) { // a button, or a knob that passes the middle
      const cc = `cc ${ch} ${a}`;
      if (b < 64) down.delete(cc);
      else if (!down.has(cc)) { down.add(cc); control?.(cc); }
    }
  }
}

interface MidiInput { start(): Promise<{ names: string[] }> }
let asked: Promise<void> | null = null;
/** Start listening. The browser may ask the user first. Keyboards may come and go after that. */
export const listenToMidi = () => (asked ??= start().catch(() => { midiState.value = 'blocked'; asked = null; }));
async function start() {
  if (isNative) {
    const { names } = await registerPlugin<MidiInput>('MidiInput').start();
    keyboards.value = names;
    midiState.value = 'on';
    return;
  }
  if (!navigator.requestMIDIAccess) { midiState.value = 'missing'; return; }
  const access = await navigator.requestMIDIAccess();
  const wire = () => {
    const list = [...access.inputs.values()].filter((x) => x.state === 'connected');
    for (const x of list) x.onmidimessage = (e) => { if (e.data) readMidi(e.data); };
    keyboards.value = list.map((x) => x.name ?? 'Keyboard');
  };
  access.onstatechange = wire;
  wire();
  midiState.value = 'on';
}
if (isNative) {
  window.addEventListener('midi-in', (e) => readMidi((e as Event & { bytes: number[] }).bytes));
  window.addEventListener('midi-devices', (e) => { keyboards.value = (e as Event & { names: string[] }).names; });
}
