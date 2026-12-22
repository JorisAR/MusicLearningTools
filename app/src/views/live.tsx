// Live: hold a chord and the band follows. The band is the one from Backing tracks, with the same mixer and effects.
import { useEffect, useRef, useState } from 'preact/hooks';
import { effect } from '@preact/signals';
import { Dice, Field, Icon, IconButton, Seg, Select, Sheet, Stepper, Toggle } from '../ui/bits';
import { Keys } from '../ui/instruments';
import { KeyPicker } from './section';
import { Parts } from './parts';
import { plan as band } from './backing';
import { drawPiece, feelOf, inKey, rollPlan, works, type BackingPlan } from '../bands';
import { GENRES } from '../genres';
import { LIVE_BARS, bandSong, chordOn, cue, heldChord, newShow, onChord, padsFor, slotAt, takeSong, type Cue, type Level, type Take } from '../live';
import { tapTempo } from '../tap';
import { controlName, keyboards, listenToMidi, midiState, onControl, onNote } from '../midi';
import { Channel, INSTRUMENTS, audioCtx, instrumentLabel, isBass, loadInstrument, sound } from '../audio';
import { REST } from '../model';
import { buffering, compiled, gaps, loop, nowBar, openSong, player, playing, pref, ramp, say, seekTick, song, swapNow, togglePlay, waiting } from '../state';
import { saveSong } from '../storage';
import { isNative } from '../native';
import { pretty } from '@engine/lib/theory.js';

const split = pref('liveSplit', 60); // chords are played below this; 128: anywhere
const easy = pref('liveEasy', true);
const keep = pref('liveKeep', true);
const sync = pref('liveSync', true);
const voice = pref('liveVoice', 'piano'); // '': the keyboard makes its own sound
const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const DRAFT = 'live-draft';
const fills = pref('liveFills', true);
const level = pref<Level>('liveLevel', 1);
const LEVELS: Record<Level, string> = { 0: 'Light', 1: 'Normal', 2: 'Full' };

/** What keys, pads and buttons of a MIDI keyboard can do. */
const DOES = { play: 'Play or stop', fill: 'Fill', intro: 'Start with the intro', ending: 'Ending', next: 'Next section', s1: 'Section 1', s2: 'Section 2', s3: 'Section 3', s4: 'Section 4', lighter: 'Lighter band', fuller: 'Fuller band', tap: 'Tap tempo' } as const;
type Does = keyof typeof DOES;
const HOT: Record<string, Does> = { f: 'fill', i: 'intro', e: 'ending', n: 'next', t: 'tap' };
const wired = pref<Partial<Record<Does, string>>>('liveControls', {});

export function Live() {
  const [plan, setPlan] = useState<BackingPlan>(() => (band.value && works(band.value) ? band.value : (band.value = rollPlan())));
  const { genre, feel } = feelOf(plan);
  const pads = padsFor(plan, feel.color);
  const [sym, setSym] = useState(pads[0]);
  const [show, setShow] = useState(() => newShow(plan.sections[0].id, level.value));
  const [held, setHeld] = useState<number[]>([]);
  const [sheet, setSheet] = useState<'parts' | 'controls' | null>(null);
  const [learning, setLearning] = useState<Does | null>(null); // waits for a key, pad or button
  const [took, setTook] = useState(false); // there is a take to keep
  // What the listeners below need, always up to date.
  const now = useRef({ plan, sym, show, learning });
  Object.assign(now.current, { plan, sym, learning });
  const take = useRef<Take>({ slots: [], chords: [], notes: [] });
  const from = useRef(0); // the bar the take begins in
  const on = playing.value;

  const base = useRef(bandSong(plan, show, sym));
  /** Give the band a new song, with the mixer as it stands. `cut`: hear it at once, instead of after what is lined up. */
  const swap = (s: typeof base.current, cut: boolean, fresh = false) => {
    const mixed = song.value.id !== DRAFT || fresh ? s : { ...s, tracks: s.tracks.map((t, i) => { const o = song.value.tracks[i]; return o ? { ...t, mute: o.mute, solo: o.solo, volume: o.volume } : t; }) };
    if (cut) swapNow(mixed); else song.value = mixed;
    if (loop.value?.b !== compiled.value.length) loop.value = { a: 0, b: compiled.value.length };
  };
  /** Go on with this show: work out the next eight bars, if they changed. */
  const go = (s: typeof show) => {
    const key = (x: typeof show) => JSON.stringify(Array.from({ length: LIVE_BARS }, (_, n) => slotAt(x, x.bar + ((n - x.bar) % LIVE_BARS + LIVE_BARS) % LIVE_BARS)));
    const same = key(s) === key(now.current.show);
    now.current.show = s;
    setShow(s);
    if (same) return;
    base.current = bandSong(now.current.plan, s, now.current.sym);
    swap(base.current, false);
  };
  /** Where we are in bars, counted on through every round of the loop. */
  const place = () => {
    const c = compiled.peek();
    const len = c.bars[0].len;
    const at = c.secToTick(player.position()) / len;
    const { bar } = now.current.show;
    const ahead = ((Math.floor(at) - bar) % LIVE_BARS + LIVE_BARS) % LIVE_BARS; // the screen may be a moment behind
    return bar + (ahead > LIVE_BARS / 2 ? 0 : ahead + (at % 1));
  };
  const chord = (to: string) => {
    if (to !== now.current.sym) {
      now.current.sym = to;
      setSym(to);
      swap(onChord(base.current, to), true);
      if (playing.value) take.current.chords.push({ at: place() - from.current, sym: to });
    }
    if (sync.value && !playing.value && to !== REST) togglePlay();
  };
  const ask = (c: Cue) => {
    const s = now.current.show;
    // In the last quarter of a bar it's too late for that bar.
    if (playing.value) return go(cue(s, c, place() - s.bar > 0.75));
    if ('section' in c) go(newShow(c.section, s.slots[0].level, !!s.slots[0].intro));
    else if ('level' in c) go({ ...s, slots: s.slots.map((x) => ({ ...x, level: c.level })) });
  };
  const section = (id: string) => ask({ section: id, fill: fills.value });
  const setLevel = (l: Level) => { level.value = l; ask({ level: l }); };
  const intro = () => { const s = now.current.show; if (!playing.value) go(newShow(s.slots[0].id, s.slots[0].level, !s.slots[0].intro)); };
  const change = (p: BackingPlan) => {
    const { plan: old, sym: was, show: s } = now.current;
    // The chord moves along when the key does.
    const i = padsFor(old, feelOf(old).feel.color).indexOf(was);
    const to = i < 0 && old.key === p.key ? was : padsFor(p, feelOf(p).feel.color)[Math.max(0, i)];
    const here = slotAt(s, s.bar);
    const id = p.sections.some((x) => x.id === here.id) ? here.id : p.sections[0].id;
    const slots = playing.value ? Array.from({ length: s.bar + 1 }, () => ({ id, level: here.level })) : newShow(id, here.level, !!s.slots[0].intro).slots;
    band.value = p;
    Object.assign(now.current, { plan: p, sym: to, show: { bar: s.bar, slots } });
    setPlan(p); setSym(to); setShow(now.current.show);
    base.current = bandSong(p, now.current.show, to);
    swap(base.current, true, true);
    if (playing.value) begin(); // another band is another take
  };
  /** The tempo changes under the band's hands: same take, same bar. */
  const tempo = (bpm: number) => {
    const p = { ...now.current.plan, bpm: Math.max(30, Math.min(320, Math.round(bpm))) };
    band.value = p;
    now.current.plan = p;
    setPlan(p);
    base.current = bandSong(p, now.current.show, now.current.sym);
    swap(base.current, false);
  };
  const begin = () => {
    from.current = now.current.show.bar;
    take.current = { slots: [], chords: [{ at: 0, sym: now.current.sym }], notes: [] };
  };
  const tapped = useRef(tapTempo());
  const tap = () => { const v = tapped.current(); if (v) tempo(v); };
  const run = (x: Does) => {
    const { show: s, plan: p } = now.current;
    const here = slotAt(s, s.bar).id;
    if (x === 'play') togglePlay();
    else if (x === 'fill') ask({ fill: true });
    else if (x === 'ending') ask({ ending: true });
    else if (x === 'intro') { if (!playing.value) { if (!s.slots[0].intro) intro(); togglePlay(); } }
    else if (x === 'next') section(p.sections[(p.sections.findIndex((y) => y.id === here) + 1) % p.sections.length].id);
    else if (x === 'tap') tap();
    else if (x === 'lighter' || x === 'fuller') setLevel(Math.max(0, Math.min(2, level.value + (x === 'fuller' ? 1 : -1))) as Level);
    else { const y = p.sections[+x[1] - 1]; if (y) section(y.id); }
  };
  const doing = useRef(run);
  doing.current = run;

  useEffect(() => {
    openSong(onChord(base.current, now.current.sym));
    [ramp.value, gaps.value] = [null, null];
    loop.value = { a: 0, b: compiled.value.length };
    if (midiState.value === 'idle' && isNative) listenToMidi();

    // A take runs from play to stop. Every take starts on the first bar.
    let was = false;
    const mine = new Map<number, { at: number; vel: number }>(); // your notes that still sound
    const letGo = (pitch: number, at: number) => {
      const n = mine.get(pitch);
      if (!n) return;
      mine.delete(pitch);
      take.current.notes.push({ at: n.at, dur: Math.max(0.01, at - n.at), pitch, vel: n.vel });
    };
    const stopTake = effect(() => {
      const is = playing.value;
      if (is === was) return;
      was = is;
      if (is) return begin();
      const s = now.current.show;
      for (const pitch of [...mine.keys()]) letGo(pitch, s.bar + 1 - from.current);
      take.current.slots = Array.from({ length: s.bar + 1 - from.current }, (_, n) => slotAt(s, from.current + n));
      setTook(true);
      const last = slotAt(s, s.bar);
      setTimeout(() => {
        if (song.peek().id !== DRAFT || playing.peek()) return;
        seekTick(0);
        go(newShow(last.id, last.level));
      });
    });
    let bar = nowBar.value.index;
    const stopBars = effect(() => {
      const i = nowBar.value.index;
      if (i === bar) return;
      const by = (i - bar + LIVE_BARS) % LIVE_BARS;
      bar = i;
      if (!playing.peek() || song.peek().id !== DRAFT) return;
      setTimeout(() => {
        if (!playing.peek()) return;
        const s = { ...now.current.show, bar: now.current.show.bar + by };
        go(s);
        if (slotAt(s, s.bar).silent) togglePlay(); // that was the ending
      });
    });

    // Your own notes, and the chords in them.
    const down = new Set<number>();
    const ringing = new Map<number, (at: number) => void>();
    let ch: Channel | null = null;
    let settle = 0;
    const offControl = onControl((code) => {
      const l = now.current.learning;
      if (l) {
        wired.value = { ...Object.fromEntries(Object.entries(wired.value).filter(([, c]) => c !== code)), [l]: code };
        now.current.learning = null;
        setLearning(null);
        return true;
      }
      const hit = (Object.keys(DOES) as Does[]).find((x) => wired.value[x] === code);
      if (hit) doing.current(hit);
      return !!hit;
    });
    const off = onNote(({ pitch, vel, ch: channel }) => {
      if (channel === 9) return; // drum pads aren't chords
      const solo = split.value < 128 && pitch >= split.value;
      ringing.get(pitch)?.(audioCtx().currentTime);
      ringing.delete(pitch);
      if (vel) {
        down.add(pitch);
        if (solo && playing.value) mine.set(pitch, { at: Math.max(0, place() - from.current), vel });
        if (solo && voice.value) {
          (ch ??= new Channel()).set(voice.value, 0.8);
          const stop = sound(voice.value, pitch, audioCtx().currentTime, 60, vel, ch.input);
          if (stop) ringing.set(pitch, stop);
        }
      } else { down.delete(pitch); if (playing.value) letGo(pitch, place() - from.current); }
      setHeld([...down]);
      if (solo) return;
      const low = () => [...down].filter((p) => p < split.value);
      clearTimeout(settle);
      // Fingers never land together, so wait a moment. Letting go doesn't change the chord.
      if (vel) settle = window.setTimeout(() => {
        const { plan: p } = now.current;
        const list = low();
        const to = list.length ? heldChord(list, p, feelOf(p).feel.color, easy.value) : null;
        if (to) chord(to);
      }, 35);
      else if (!keep.value && !low().length) settle = window.setTimeout(() => chord(REST), 60);
    });
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && e.target.matches('input:not([type=range]), select, textarea')) || document.querySelector('dialog[open]')) return;
      const n = /^[1-7]$/.test(e.key) ? +e.key - 1 : -1;
      if (n >= 0) chord(padsFor(now.current.plan, feelOf(now.current.plan).feel.color)[n]);
      else if (e.key === ' ') togglePlay();
      else if (HOT[e.key.toLowerCase()]) doing.current(HOT[e.key.toLowerCase()]);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => {
      stopTake(); stopBars(); off(); offControl(); clearTimeout(settle);
      window.removeEventListener('keydown', key);
      ringing.forEach((stop) => stop(audioCtx().currentTime));
      ch?.close();
      if (song.value.id === DRAFT && playing.value) togglePlay();
      loop.value = null;
    };
  }, []);
  const v = voice.value;
  useEffect(() => { if (v) loadInstrument(v); }, [v]);

  const saveTake = async () => {
    if (on) await togglePlay();
    const s = takeSong(plan, take.current, voice.value);
    s.title = `${feel.label}, played live`;
    s.tracks = s.tracks.map((t, i) => { const o = song.value.id === DRAFT ? song.value.tracks[i] : null; return o ? { ...t, mute: o.mute, volume: o.volume } : t; });
    try { await saveSong(s); } catch { say('It couldn’t be saved: this browser is blocking storage.'); }
    openSong(s);
    location.hash = `#/song/${s.id}/play`;
  };

  const down = new Set(held);
  const here = slotAt(show, show.bar);
  const after = slotAt(show, show.bar + 1 + (slotAt(show, show.bar + 1).id === here.id ? 1 : 0)).id; // the section that is lined up, if any
  const coming = after !== here.id ? after : null;
  const ending = show.slots.some((x, n) => n >= show.bar && x.end);
  const midi = keyboards.value.length ? keyboards.value.join(', ') : midiState.value === 'on' ? 'No keyboard found. Plug one in and it appears here.' : midiState.value === 'blocked' ? 'The browser blocked MIDI. Allow it for this page and try again.' : midiState.value === 'missing' ? 'This browser can’t read MIDI keyboards. Chrome and Edge can, and so can the Android app.' : 'Not connected';

  return (
    <div class="page backing-page">
      <div class="page-in backing live">
        <div class="backing-head">
          <div>
            <h1>Play with a band</h1>
            <p class="hint">Hold a chord and they follow. {feel.label}, {plan.meter.join('/')} at {plan.bpm} bpm.</p>
          </div>
          <div class="row">
            <Dice label="Another band" onClick={() => change(rollPlan({ genre: plan.genre, not: plan.feel, from: plan, hold: ['key'] }))} />
          </div>
        </div>

        <section class="piece">
          <div class="live-chord" aria-live="off"><b>{sym === REST ? '–' : pretty(sym)}</b></div>
          <div class="live-pads" role="group" aria-label="Chords of the key">
            {pads.map((p, i) => <button type="button" key={i} class={p === sym ? 'on' : ''} onPointerDown={(e) => { if (!e.button) { audioCtx(); chord(p); } }} onClick={(e) => { if (!e.detail) chord(p); }}>{pretty(p)}<span class="hide-mid">{i + 1}</span></button>)}
            <button type="button" class={sym === REST ? 'on' : ''} onClick={() => chord(REST)}>Rest</button>
          </div>
          <Keys from={36} to={84} mark={(n) => (down.has(n) ? { color: n < split.value ? 'var(--accent)' : 'var(--cool)' } : null)} onTap={(n) => chord(chordOn(n % 12, plan, feel.color))} />
          <p class="hint">{held.length || keyboards.value.length ? '' : 'Tap a chord, or a key for the chord on that note.'}</p>
        </section>

        <section class="piece">
          <header><h2>Section</h2><span class="hint">{ending ? 'Ending. Hold the last chord.' : coming ? 'Changes at the bar line' : here.intro && on ? 'Intro' : ''}</span></header>
          <div class="live-parts" role="group" aria-label="Section">
            {plan.sections.map((s) => <button type="button" key={s.id} class={`${s.id === here.id ? 'on' : ''} ${s.id === coming ? 'next' : ''}`} aria-pressed={s.id === here.id} onClick={() => section(s.id)}>{s.name}</button>)}
          </div>
          <div class="live-parts" role="group" aria-label="Fill, intro and ending">
            <button type="button" class={show.slots[0].intro && (!on || here.intro) ? 'next' : ''} aria-pressed={!!show.slots[0].intro} disabled={on} onClick={intro}>Intro</button>
            <button type="button" class={on && here.fill ? 'next' : ''} disabled={!on} onPointerDown={(e) => { if (!e.button) ask({ fill: true }); }} onClick={(e) => { if (!e.detail) ask({ fill: true }); }}>Fill</button>
            <button type="button" class={ending ? 'next' : ''} aria-pressed={ending} disabled={!on} onClick={() => ask({ ending: true })}>Ending</button>
          </div>
          <div class="row">
            <Seg label="How much the band plays" value={String(level.value)} options={([0, 1, 2] as Level[]).map((l) => [String(l), LEVELS[l]] as [string, string])} onChange={(l) => setLevel(+l as Level)} />
            <Toggle on={fills.value} onChange={(x) => (fills.value = x)}>Fill before a change</Toggle>
          </div>
        </section>

        <div class="backing-cols">
          <section class="piece">
            <header><h2>Band</h2><a class="btn small" href="#/backing">Change the band</a></header>
            <Select label="Feel" value={`${genre.id} ${feel.id}`} options={GENRES.map((g) => ({ group: g.label, items: g.feels.map((f) => [`${g.id} ${f.id}`, f.label] as [string, string]) }))} onChange={(x) => { const [g, f] = x.split(' '); change(rollPlan({ genre: g, feel: f, from: plan, hold: ['key'] })); }} />
            <div class="row"><KeyPicker value={plan} onChange={(k) => change(k.key === plan.key ? { ...plan, scale: k.scale } : inKey({ ...plan, scale: k.scale }, k.key))} /></div>
            <div class="row"><Stepper label="Tempo" min={30} max={320} by={2} value={plan.bpm} onChange={tempo} /><span class="hint">bpm</span><button type="button" class="btn" onPointerDown={tap} onKeyDown={(e) => { if (e.key === 'Enter') tap(); }}>Tap tempo</button><Dice label="Other players" onClick={() => change(drawPiece(plan, 'parts'))} /></div>
          </section>
          <section class="piece">
            <header><h2>Your keyboard</h2></header>
            <div class="row live-midi"><span class="hint">{midi}</span>{!keyboards.value.length && midiState.value !== 'on' && midiState.value !== 'missing' && <button type="button" class="btn small" onClick={listenToMidi}>Connect a MIDI keyboard</button>}</div>
            <Field label="Chords are read">
              <Select label="Chords are read" value={String(split.value)} options={[['128', 'On the whole keyboard'], ...[48, 53, 55, 57, 60, 62, 64, 67, 72].map((n) => [String(n), `Below ${NOTES[n % 12]}${n / 12 - 1 | 0}`] as [string, string])]} onChange={(x) => (split.value = +x)} />
            </Field>
            {split.value < 128 && <Field label="Notes above that sound like" hint={isNative && buffering.value === 'steady' ? 'Notes come a little late? Choose Quick response under Sound in Settings.' : undefined}>
              <Select label="Your sound" value={v} options={[{ group: 'No sound', items: [['', 'My keyboard makes its own']] }, ...INSTRUMENTS.map((g) => ({ group: g.group, items: g.ids.filter((x) => !isBass(x)).map((x) => [x, instrumentLabel(x)] as [string, string]) })).filter((g) => g.items.length)]} onChange={(x) => (voice.value = x)} />
            </Field>}
            <div class="row">
              <Toggle on={easy.value} onChange={(x) => (easy.value = x)}>One finger is enough</Toggle>
              <Toggle on={keep.value} onChange={(x) => (keep.value = x)}>Hold the last chord</Toggle>
              <Toggle on={sync.value} onChange={(x) => (sync.value = x)}>First chord starts the band</Toggle>
            </div>
            <div class="row"><button type="button" class="btn" onClick={() => setSheet('controls')}>Use keys and pads as buttons</button></div>
          </section>
        </div>
      </div>
      <div class="backing-bar">
        <button type="button" class="play-btn" aria-label={on ? 'Pause' : 'Play'} onClick={togglePlay}><Icon name={on ? 'pause' : 'play'} size={28} /></button>
        <div class="backing-now" aria-live="off">{on ? waiting.value ? <span>Loading sounds…</span> : <span>Bar {show.bar + 1}</span> : null}</div>
        <IconButton icon="mixer" label="Parts: volume and mute" onClick={() => setSheet('parts')} />
        <button type="button" class="btn main" disabled={!on && !took} onClick={saveTake}>Keep as a song</button>
      </div>
      {sheet === 'parts' && <Parts onClose={() => setSheet(null)} />}
      {sheet === 'controls' && (
        <Sheet title="Keys and pads as buttons" onClose={() => { setSheet(null); setLearning(null); }}>
          <p class="hint">Choose what you want, then press a pad, button or key on your MIDI keyboard. A key you use here no longer plays a note in Live.</p>
          {!keyboards.value.length && <div class="row live-midi"><span class="hint">{midi}</span>{midiState.value !== 'on' && midiState.value !== 'missing' && <button type="button" class="btn small" onClick={listenToMidi}>Connect a MIDI keyboard</button>}</div>}
          <div class="live-controls">
            {(Object.keys(DOES) as Does[]).map((x) => (
              <div key={x}>
                <span>{DOES[x]}</span>
                <button type="button" class={`btn small ${learning === x ? 'main' : ''}`} onClick={() => setLearning(learning === x ? null : x)}>{learning === x ? 'Press it now…' : wired.value[x] ? controlName(wired.value[x]!) : 'Choose'}</button>
                <IconButton icon="x" label={`Clear ${DOES[x]}`} disabled={!wired.value[x]} onClick={() => { const w = { ...wired.value }; delete w[x]; wired.value = w; }} />
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
