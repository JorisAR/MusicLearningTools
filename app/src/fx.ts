// Track effects as data: what there is, what can be turned, and ready-made chains. effects.ts makes the sound.
import type { Rng } from './harmony';

export type FxType = 'drive' | 'eq' | 'comp' | 'wah' | 'phaser' | 'chorus' | 'tremolo' | 'wide' | 'delay' | 'reverb';
/** One effect on a track. Amounts run from 0 to 1, EQ bands from -12 to 12 dB. */
export interface Fx { type: FxType; on: boolean; p: Record<string, number | string> }

type Param =
  | { label: string; kind: 'amount'; d: number }
  | { label: string; kind: 'db'; d: number }
  | { label: string; kind: 'pick'; d: string; options: [string, string][] };
const amount = (label: string, d: number): Param => ({ label, kind: 'amount', d });
const db = (label: string, d = 0): Param => ({ label, kind: 'db', d });
const choice = (label: string, d: string, options: [string, string][]): Param => ({ label, kind: 'pick', d, options });

export const FX: Record<FxType, { label: string; about: string; params: Record<string, Param> }> = {
  drive: { label: 'Distortion', about: 'From warm breakup to a wall of gain', params: {
    kind: choice('Type', 'overdrive', [['overdrive', 'Overdrive'], ['distortion', 'Distortion'], ['fuzz', 'Fuzz'], ['metal', 'High gain']]),
    gain: amount('Gain', 0.5), tone: amount('Tone', 0.5), level: amount('Level', 0.5) } },
  eq: { label: 'EQ', about: 'Bass, middle and treble', params: { low: db('Bass'), mid: db('Middle'), at: amount('Middle is at', 0.45), high: db('Treble') } },
  comp: { label: 'Compressor', about: 'Evens out loud and soft, adds punch', params: { amount: amount('Amount', 0.5) } },
  wah: { label: 'Auto-wah', about: 'A filter that opens when you play harder', params: { sens: amount('Sensitivity', 0.5), peak: amount('Peak', 0.5) } },
  phaser: { label: 'Phaser', about: 'A slow sweeping swirl', params: { rate: amount('Speed', 0.3), depth: amount('Depth', 0.6) } },
  chorus: { label: 'Chorus', about: 'Thick, shimmering and a little detuned', params: { rate: amount('Speed', 0.4), depth: amount('Depth', 0.4), mix: amount('Mix', 0.5) } },
  tremolo: { label: 'Tremolo', about: 'Pulsing volume', params: { rate: amount('Speed', 0.85), depth: amount('Depth', 0.5) } },
  wide: { label: 'Double', about: 'Sounds like the part was recorded twice, left and right', params: { amount: amount('Width', 0.8) } },
  delay: { label: 'Delay', about: 'Echoes in time with the song', params: {
    time: choice('Echo every', '1/8.', [['slap', 'Slapback'], ['1/16', '1/16'], ['1/8t', '1/8 triplet'], ['1/8', '1/8'], ['1/8.', 'Dotted 1/8'], ['1/4', '1/4'], ['1/2', '1/2']]),
    feedback: amount('Repeats', 0.35), mix: amount('Mix', 0.3) } },
  reverb: { label: 'Reverb', about: 'The space the instrument is in', params: {
    kind: choice('Space', 'plate', [['room', 'Room'], ['plate', 'Plate'], ['hall', 'Hall'], ['spring', 'Spring'], ['gated', 'Gated (80s)']]), mix: amount('Mix', 0.3) } },
};
export const FX_TYPES = Object.keys(FX) as FxType[];

export function newFx(type: FxType, p: Fx['p'] = {}): Fx {
  return { type, on: true, p: { ...Object.fromEntries(Object.entries(FX[type].params).map(([k, x]) => [k, x.d])), ...p } };
}

/** Keep what is valid, from a file or an older version. */
export function normalizeFx(raw: unknown): Fx[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((f) => f && Object.hasOwn(FX, f.type)).slice(0, 12).map((f) => {
    const out = newFx(f.type);
    out.on = f.on !== false;
    for (const [k, x] of Object.entries(FX[out.type].params)) {
      const v = f.p?.[k];
      if (x.kind === 'pick') { if (x.options.some(([o]) => o === v)) out.p[k] = v; } else if (Number.isFinite(v)) out.p[k] = x.kind === 'db' ? Math.max(-12, Math.min(12, v)) : Math.max(0, Math.min(1, v));
    }
    return out;
  });
}

// --- ready-made chains -------------------------------------------------------------------------------

export const isGuitar = (id: string) => /guitar|nylon|steel|banjo/i.test(id);
/** What an instrument is, as far as effects are concerned. */
export type Family = 'heavy' | 'clean' | 'keys' | 'organ' | 'synth' | 'bass' | 'drums' | 'other';
export function familyOf(instrument: string): Family {
  if (instrument.startsWith('drums')) return 'drums';
  if (/bass/i.test(instrument)) return 'bass';
  if (/crunch|drive/.test(instrument)) return 'heavy';
  if (/Guitar/.test(instrument)) return 'clean';
  if (instrument === 'organ') return 'organ';
  if (/piano2?$|wurli|clav/.test(instrument) && instrument !== 'piano') return 'keys';
  if (/pad|synthLead|choir/.test(instrument)) return 'synth';
  return 'other';
}

interface Rig { label: string; group: string; fx: Fx[] }
const F = newFx;
const drive = (kind: string, gain: number, tone = 0.5, level = 0.5) => F('drive', { kind, gain, tone, level });
const eq = (low: number, mid: number, high: number, at = 0.45) => F('eq', { low, mid, high, at });
const comp = (x: number) => F('comp', { amount: x });
const wide = (x: number) => F('wide', { amount: x });
const verb = (kind: string, mix: number) => F('reverb', { kind, mix });
const echo = (time: string, feedback: number, mix: number) => F('delay', { time, feedback, mix });
/** Levels: a chain comes out about as loud as the dry instrument, within 2 dB (measured 2026-12-22 on crunch and overdriven guitar). */
export const RIGS: Record<string, Rig> = {
  blues: { label: 'Blues club', group: 'Guitar', fx: [drive('overdrive', 0.25, 0.45), verb('spring', 0.25)] },
  rock: { label: 'Classic rock', group: 'Guitar', fx: [drive('overdrive', 0.5, 0.6, 0.34), eq(-1, 2, 2), wide(0.6), verb('room', 0.2)] },
  wall: { label: 'Hard rock wall', group: 'Guitar', fx: [drive('distortion', 0.55, 0.55, 0.36), eq(0, 0, 2), wide(1), verb('plate', 0.12)] },
  punk: { label: 'Punk', group: 'Guitar', fx: [drive('distortion', 0.45, 0.7, 0.29), eq(-1, 3, 2), wide(0.8), verb('room', 0.15)] },
  metal: { label: 'Metal', group: 'Guitar', fx: [drive('metal', 0.6, 0.55, 0.48), eq(1, -4, 3, 0.35), wide(1), verb('room', 0.08)] },
  fuzz: { label: 'Fuzz', group: 'Guitar', fx: [drive('fuzz', 0.55, 0.45, 0.36), verb('spring', 0.2)] },
  solo: { label: 'Soaring lead', group: 'Guitar', fx: [drive('overdrive', 0.7, 0.5, 0.33), eq(0, 4, 0), echo('1/8.', 0.4, 0.3), verb('hall', 0.25)] },
  eighties: { label: '80s clean', group: 'Guitar', fx: [comp(0.5), F('chorus', { rate: 0.4, depth: 0.5, mix: 0.6 }), echo('1/8.', 0.3, 0.25), verb('plate', 0.3)] },
  jangle: { label: 'Jangle', group: 'Guitar', fx: [comp(0.55), drive('overdrive', 0.12, 0.7), eq(-2, 0, 4), F('chorus', { depth: 0.2, mix: 0.35 }), verb('plate', 0.2)] },
  dream: { label: 'Dreamy', group: 'Guitar', fx: [F('chorus', { depth: 0.35, mix: 0.45 }), echo('1/8.', 0.55, 0.4), verb('hall', 0.55)] },
  surf: { label: 'Surf', group: 'Guitar', fx: [eq(-1, 0, 3), F('tremolo', { rate: 0.88, depth: 0.45 }), verb('spring', 0.55)] },
  slap: { label: 'Slapback', group: 'Guitar', fx: [comp(0.4), eq(-1, 1, 3), echo('slap', 0.12, 0.35), verb('spring', 0.15)] },
  wahwah: { label: 'Funky wah', group: 'Guitar', fx: [comp(0.6), F('wah'), verb('room', 0.12)] },
  phase: { label: 'Phaser', group: 'Guitar', fx: [comp(0.5), F('phaser', { rate: 0.35, depth: 0.7 }), verb('room', 0.15)] },
  dub: { label: 'Dub echo', group: 'Guitar', fx: [eq(-4, 2, -2), echo('1/8.', 0.62, 0.4), verb('spring', 0.4)] },
  swirl: { label: 'Swirling', group: 'Keys and synths', fx: [F('phaser', { rate: 0.25, depth: 0.6 }), verb('plate', 0.2)] },
  pulse: { label: 'Vintage tremolo', group: 'Keys and synths', fx: [F('tremolo', { rate: 0.84, depth: 0.4 }), drive('overdrive', 0.12, 0.4), verb('room', 0.15)] },
  rotary: { label: 'Rotary organ', group: 'Keys and synths', fx: [F('tremolo', { rate: 0.95, depth: 0.2 }), F('chorus', { rate: 0.95, depth: 0.2, mix: 0.6 }), verb('room', 0.2)] },
  rockorgan: { label: 'Rock organ', group: 'Keys and synths', fx: [drive('overdrive', 0.35, 0.55), F('chorus', { rate: 0.95, depth: 0.25, mix: 0.6 }), verb('plate', 0.2)] },
  bigsynth: { label: 'Big and wide', group: 'Keys and synths', fx: [F('chorus', { rate: 0.35, depth: 0.5, mix: 0.6 }), echo('1/8.', 0.35, 0.25), verb('hall', 0.35)] },
  space: { label: 'Far away', group: 'Keys and synths', fx: [eq(-3, 0, -3), echo('1/4', 0.5, 0.35), verb('hall', 0.7)] },
  punch: { label: 'Punchy bass', group: 'Bass', fx: [comp(0.6), eq(2, -2, 2, 0.3)] },
  growl: { label: 'Growling bass', group: 'Bass', fx: [comp(0.5), drive('overdrive', 0.4, 0.55, 0.44), eq(2, 1, 1)] },
  grind: { label: 'Distorted bass', group: 'Bass', fx: [comp(0.5), drive('distortion', 0.5, 0.5, 0.42), eq(3, 0, 0)] },
  rubber: { label: 'Envelope bass', group: 'Bass', fx: [comp(0.5), F('wah', { sens: 0.5, peak: 0.6 })] },
  bigroom: { label: 'Big room', group: 'Drums', fx: [comp(0.55), eq(2, -3, 2, 0.3), verb('room', 0.4)] },
  arena: { label: 'Arena', group: 'Drums', fx: [comp(0.6), eq(3, -4, 3, 0.3), verb('hall', 0.28)] },
  gated: { label: '80s gated', group: 'Drums', fx: [comp(0.5), eq(2, -2, 2, 0.3), verb('gated', 0.5)] },
  crushed: { label: 'Crushed', group: 'Drums', fx: [drive('overdrive', 0.35, 0.6), comp(0.8), verb('room', 0.2)] },
  dubkit: { label: 'Dub kit', group: 'Drums', fx: [echo('1/8.', 0.4, 0.14), verb('spring', 0.25)] },
};
const GROUP: Record<Family, string> = { heavy: 'Guitar', clean: 'Guitar', keys: 'Keys and synths', organ: 'Keys and synths', synth: 'Keys and synths', other: 'Keys and synths', bass: 'Bass', drums: 'Drums' };
export const rigFx = (id?: string): Fx[] => structuredClone(RIGS[id ?? '']?.fx ?? []);
/** Chains for a select box, the ones made for this instrument first. */
export function rigOptions(instrument: string): { group: string; items: [string, string][] }[] {
  const mine = GROUP[familyOf(instrument)];
  const groups = [...new Set(Object.values(RIGS).map((r) => r.group))].sort((a, b) => +(b === mine) - +(a === mine));
  return groups.map((group) => ({ group, items: Object.entries(RIGS).filter(([, r]) => r.group === group).map(([id, r]) => [id, r.label] as [string, string]) }));
}
/** The chain these effects are, if nothing was changed. Paired guitars go without the doubling (bands.ts), which doesn't count. */
export function rigOf(fx: Fx[]): string {
  const now = JSON.stringify(fx);
  return fx.length ? Object.keys(RIGS).find((id) => [RIGS[id].fx, RIGS[id].fx.filter((f) => f.type !== 'wide')].some((x) => JSON.stringify(x) === now)) ?? '' : '';
}

/** Two to four effects that make sense together, for an instrument. */
export function randomFx(instrument: string, rng: Rng = Math.random): Fx[] {
  const fam = familyOf(instrument);
  const one = <T,>(l: T[]) => l[Math.floor(rng() * l.length)];
  const odds: Record<FxType, number> = {
    comp: 0.4, drive: { heavy: 0.8, clean: 0.35, keys: 0.3, organ: 0.45, synth: 0.2, bass: 0.45, drums: 0.25, other: 0.08 }[fam], eq: 0.3,
    wah: /clean|keys|bass/.test(fam) ? 0.2 : 0.03, phaser: fam === 'drums' ? 0.05 : 0.2, chorus: fam === 'drums' ? 0 : 0.3, tremolo: /drums|bass/.test(fam) ? 0.03 : 0.2,
    wide: /drums|bass/.test(fam) ? 0 : 0.3, delay: /drums|bass/.test(fam) ? 0.12 : 0.4, reverb: fam === 'bass' ? 0.1 : 0.7,
  };
  const order: FxType[] = ['comp', 'wah', 'drive', 'eq', 'phaser', 'chorus', 'tremolo', 'wide', 'delay', 'reverb'];
  let types = order.filter((t) => rng() < odds[t]);
  while (types.length > 4) types.splice(Math.floor(rng() * types.length), 1);
  if (!types.length) types = [fam === 'bass' ? 'comp' : 'reverb'];
  return types.map((type) => {
    const p: Fx['p'] = {};
    for (const [k, x] of Object.entries(FX[type].params)) {
      if (x.kind === 'pick') p[k] = one(x.options)[0];
      else if (x.kind === 'db') p[k] = Math.round((rng() * 10 - 5));
      else if (k !== 'level') p[k] = Math.round(Math.min(0.9, Math.max(0.1, x.d + (rng() - 0.5) * 0.6)) * 100) / 100;
    }
    return newFx(type, p);
  });
}
