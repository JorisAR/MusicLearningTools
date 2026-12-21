// Backing tracks: draw a new one from a genre, keep the pieces you like, change anything while it plays.
// What plays here is a draft. "Open as a song" saves it as an ordinary song.
import { useEffect, useState } from 'preact/hooks';
import { Dice, Field, Icon, IconButton, Select, Stepper, Toggle } from '../ui/bits';
import { KeyPicker } from './section';
import { MeterInput } from './pattern';
import { Practice } from './practice';
import { familyOf, rigOptions } from '../fx';
import { FORMS, KEY_PLANS, chorusBars, drawPiece, drawRig, feelOf, inKey, makeBacking, meterOf, newB, readChords, rollPlan, type BackingPlan, type Part, type Piece } from '../bands';
import { GENRES } from '../genres';
import { PROGRESSIONS, newSeed, progressionText } from '../harmony';
import { BASS_STYLES, COMP_RHYTHMS, DRUM_STYLES } from '../groove';
import { INSTRUMENTS, KITS, audioCtx, instrumentLabel, isBass } from '../audio';
import { song, compiled, openSong, playing, waiting, togglePlay, loop, pref, ramp, gaps, nowChord, nowBar, tick, seekTick, say } from '../state';
import { saveSong } from '../storage';
import { newId } from '../model';
import { pretty } from '@engine/lib/theory.js';

const DRAFT = 'backing-draft';
const saved = pref<BackingPlan | null>('backing2', null);
/** Where new tracks come from: any genre, one genre, or one feel. */
const from = pref<{ genre?: string; feel?: string }>('backingFrom', {});
const hold = pref<Piece[]>('backingHold', []);
const past: BackingPlan[] = [];
const FULL_CYCLE: Record<string, number> = { fourth: 12, half: 12, whole: 6, minor: 4 };
const sounds = (bass: boolean) => INSTRUMENTS.map((g) => ({ group: g.group, items: g.ids.filter((x) => isBass(x) === bass).map((x) => [x, instrumentLabel(x)] as [string, string]) })).filter((g) => g.items.length);

let playNow = false;
/** From anywhere: make something up and play it. */
export function surprise() {
  audioCtx(); // wake the audio while we're still inside the tap
  from.value = {};
  hold.value = [];
  if (saved.value) past.push(saved.value);
  saved.value = rollPlan();
  playNow = true;
  location.hash = '#/backing';
}

export function Backing() {
  const [plan, setPlan] = useState<BackingPlan>(() => (saved.value ??= rollPlan()));
  const { genre, feel } = feelOf(plan);
  const m = meterOf(plan);
  const bad = [...readChords(plan.chords, m).bad, ...(plan.form.includes('B') ? readChords(plan.chordsB, m).bad : [])];
  const works = (p: BackingPlan) => { const r = readChords(p.chords, meterOf(p)); return !r.bad.length && r.chords.length > 0 && !(p.form.includes('B') && readChords(p.chordsB, meterOf(p)).bad.length); };
  const ok = works(plan);
  const mine = PROGRESSIONS.find((x) => progressionText(x, plan.key) === plan.chords.trim());
  const live = song.value.id === DRAFT;
  const on = live && playing.value;

  useEffect(() => {
    if (playNow) setTimeout(listen);
    playNow = false;
    return () => { if (song.value.id === DRAFT && playing.value) togglePlay(); };
  }, []);

  const draft = (p: BackingPlan) => ({ ...makeBacking(p), id: DRAFT, library: true });
  /** Change the plan and swap the music under the playhead. */
  const put = (next: BackingPlan) => {
    setPlan(next);
    if (!works(next)) return;
    saved.value = next;
    if (song.value.id !== DRAFT) return;
    const at = nowBar.value.index;
    const before = compiled.value.bars.length;
    loop.value = null;
    song.value = draft(next);
    const { bars, length } = compiled.value;
    if (bars.length !== before || JSON.stringify(next.meter) !== JSON.stringify(plan.meter)) seekTick(bars[at % bars.length].tick);
    loop.value = { a: 0, b: length };
  };
  const set = (patch: Partial<BackingPlan>) => put({ ...plan, ...patch });
  const practiceStays = (fn: () => void) => {
    const keep = [ramp.value, gaps.value] as const;
    fn();
    loop.value = { a: 0, b: compiled.value.length };
    [ramp.value, gaps.value] = keep;
  };
  function listen() {
    if (song.value.id !== DRAFT) practiceStays(() => openSong(draft(saved.value ?? plan)));
    togglePlay();
  }
  /** A whole other track. It starts from the top, and keeps playing if it was. */
  const swap = (next: BackingPlan) => {
    const was = on;
    if (was) togglePlay();
    setPlan(next);
    saved.value = next;
    if (song.value.id === DRAFT) {
      loop.value = null;
      song.value = draft(next);
      loop.value = { a: 0, b: compiled.value.length };
      seekTick(0);
    }
    if (was) togglePlay();
  };
  const roll = (where = from.value) => {
    from.value = where;
    past.push(plan);
    if (past.length > 40) past.shift();
    // Tapping a genre or feel overrules keeping the feel.
    const keep = where.genre ? hold.value.filter((x) => x !== 'feel') : hold.value;
    swap(rollPlan({ ...where, not: where.feel ? undefined : plan.feel, from: plan, hold: keep }));
  };
  const open = async () => {
    const s = { ...makeBacking(plan), id: newId() };
    try { await saveSong(s); } catch { say('It couldn’t be saved: this browser is blocking storage.'); }
    const was = on;
    practiceStays(() => openSong(s));
    location.hash = `#/song/${s.id}/play`;
    if (was) togglePlay();
  };

  const fits = [...new Set(feel.chords)].map((id) => PROGRESSIONS.find((x) => x.id === id)!);
  const others = PROGRESSIONS.filter((x) => !fits.includes(x));
  const item = (x: (typeof PROGRESSIONS)[number]) => [x.id, x.label] as [string, string];
  const section = live ? compiled.value.sections.findLast((x) => x.tick <= tick.value)?.name : '';
  const part = (i: number, patch: Partial<Part>) => set({ parts: plan.parts.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const rig = (label: string, instrument: string, value: string | undefined, onChange: (v: string) => void) => <Select label={label} value={value ?? ''} options={[{ group: 'Effects', items: [['', 'No effects']] }, ...rigOptions(instrument)]} onChange={onChange} />;
  const names = [...new Set([...plan.parts.map((x) => x.instrument), plan.bass.instrument])].map((x, i) => (i ? instrumentLabel(x).toLowerCase() : instrumentLabel(x)));

  const piece = (id: Piece, label: string, children: any) => {
    const held = hold.value.includes(id);
    return (
      <section class="piece">
        <header>
          <h2>{label}</h2>
          <IconButton icon={held ? 'lock' : 'unlock'} on={held} label={`Keep ${label.toLowerCase()} in the next track`} onClick={() => (hold.value = held ? hold.value.filter((x) => x !== id) : [...hold.value, id])} />
          <Dice label={`Other ${label.toLowerCase()}`} onClick={() => { past.push(plan); put(drawPiece(plan, id)); }} />
        </header>
        {children}
      </section>
    );
  };
  const chip = (label: string, active: boolean, onClick: () => void) => <button type="button" key={label} class={active ? 'on' : ''} aria-pressed={active} onClick={onClick}>{label}</button>;

  return (
    <div class="page backing-page">
      <div class="page-in backing">
        <div class="backing-head">
          <div>
            <h1>{feel.label} in {pretty(plan.key)}</h1>
            <p class="hint">{genre.label}, {plan.meter.join('/')} at {plan.bpm} bpm. {names.join(', ')}.</p>
          </div>
          <button type="button" class="btn" disabled={!ok} onClick={open}>Open as a song</button>
        </div>
        <div class="stack" style={{ gap: '10px' }}>
          <div class="chips" role="group" aria-label="Genre">
            {chip('Any genre', !from.value.genre, () => roll({}))}
            {GENRES.map((g) => chip(g.label, from.value.genre === g.id, () => roll({ genre: g.id })))}
          </div>
          {from.value.genre && (
            <div class="chips sub" role="group" aria-label="Feel">
              {chip('Any feel', !from.value.feel, () => roll({ genre: from.value.genre }))}
              {GENRES.find((g) => g.id === from.value.genre)?.feels.map((f) => chip(f.label, from.value.feel === f.id, () => roll({ genre: from.value.genre, feel: f.id })))}
            </div>
          )}
          <p class="hint">Every tap makes a new track. Lock a piece below to keep it.</p>
        </div>

        <div class="backing-cols">
          <div class="stack">
            {piece('chords', 'Chords', (
              <>
                <Select label="Progression" value={mine?.id ?? ''} options={[...(mine ? [] : [{ group: 'Now', items: [['', 'Made up, or your own']] as [string, string][] }]), { group: `Fits ${feel.label.toLowerCase()}`, items: fits.map(item) }, { group: 'More', items: others.map(item) }]}
                  onChange={(id) => { const x = PROGRESSIONS.find((q) => q.id === id); if (x) set({ chords: progressionText(x, plan.key), scale: x.scale }); }} />
                <textarea aria-label="Chords" rows={3} spellcheck={false} autocapitalize="off" value={plan.chords} onInput={(e) => set({ chords: e.currentTarget.value })} />
                <Select label="Form" value={plan.form} options={Object.entries(FORMS)} onChange={(form) => set({ form, ...(form !== 'A' && !plan.chordsB.trim() ? { chordsB: newB(plan) } : {}) })} />
                {plan.form !== 'A' && (
                  <div class="row" style={{ flexWrap: 'nowrap' }}>
                    <textarea aria-label="Chords of the B part" rows={2} spellcheck={false} autocapitalize="off" value={plan.chordsB} onInput={(e) => set({ chordsB: e.currentTarget.value })} />
                    <Dice label="Another B part" onClick={() => set({ chordsB: newB(plan) })} />
                  </div>
                )}
                {bad.length ? <p class="bad" role="alert">Not a chord: {bad.join(', ')}</p> : <p class="hint">One bar between each |. Type your own if you like: Dm7 G7 | Cmaj7</p>}
              </>
            ))}
            {piece('key', 'Key', <div class="row"><KeyPicker value={plan} onChange={(k) => put(k.key === plan.key ? { ...plan, scale: k.scale } : inKey({ ...plan, scale: k.scale }, k.key))} /></div>)}
            {piece('tempo', 'Tempo', (
              <>
                <div class="row"><Stepper label="Tempo" min={30} max={320} by={2} value={plan.bpm} onChange={(bpm) => set({ bpm: Math.round(bpm) })} /><span class="hint">bpm</span></div>
                <label class="slide"><span class="hint">Swing</span><input type="range" min={0} max={0.5} step={0.01} aria-label="Swing" value={plan.swing} onChange={(e) => set({ swing: +e.currentTarget.value })} /></label>
                <MeterInput num={m.num} den={m.den} groups={m.groups} onChange={(x) => set({ meter: [x.num, x.den], groups: x.groups })} />
              </>
            ))}
          </div>
          <div class="stack">
            {piece('drums', 'Drums', (
              <div class="row three">
                <Select label="Drum style" value={plan.drums.style} options={Object.entries(DRUM_STYLES)} onChange={(style) => set({ drums: { ...plan.drums, style } })} />
                <Select label="Drum kit" value={plan.drums.kit} options={KITS.map((k) => [k, instrumentLabel(k)] as [string, string])} onChange={(kit) => set({ drums: { ...plan.drums, kit } })} />
                {rig('Drum effects', 'drums', plan.drums.rig, (rig) => set({ drums: { ...plan.drums, rig } }))}
              </div>
            ))}
            {piece('bass', 'Bass', (
              <div class="row three">
                <Select label="Bass style" value={plan.bass.style} options={Object.entries(BASS_STYLES)} onChange={(style) => set({ bass: { ...plan.bass, style } })} />
                <Select label="Bass sound" value={plan.bass.instrument} options={sounds(true)} onChange={(instrument) => set({ bass: { ...plan.bass, instrument } })} />
                {rig('Bass effects', plan.bass.instrument, plan.bass.rig, (rig) => set({ bass: { ...plan.bass, rig } }))}
              </div>
            ))}
            {piece('parts', 'Band', (
              <>
                {plan.parts.map((x, i) => (
                  <div class="part" key={i}>
                    <Select label={`Part ${i + 1} sound`} value={x.instrument} options={sounds(false)} onChange={(instrument) => part(i, { instrument, ...(familyOf(instrument) !== familyOf(x.instrument) && { rig: drawRig(plan, instrument) }) })} />
                    <Select label={`Part ${i + 1} rhythm`} value={x.rhythm} options={Object.entries(COMP_RHYTHMS)} onChange={(rhythm) => part(i, { rhythm })} />
                    {rig(`Part ${i + 1} effects`, x.instrument, x.rig, (v) => part(i, { rig: v }))}
                    <Dice label={`Another variation of part ${i + 1}`} onClick={() => part(i, { seed: newSeed() })} />
                    <IconButton icon="x" label={`Remove part ${i + 1}`} disabled={plan.parts.length < 2} onClick={() => set({ parts: plan.parts.filter((_, k) => k !== i) })} />
                  </div>
                ))}
                <div class="row">
                  {plan.parts.length < 4 && <button type="button" class="btn small" onClick={() => { const extra = drawPiece(plan, 'parts').parts; set({ parts: [...plan.parts, { ...extra[extra.length - 1], volume: 0.32, seed: newSeed() }] }); }}><Icon name="plus" size={14} />Add a part</button>}
                  {plan.parts.length > 1 && <Toggle on={plan.build} onChange={(build) => set({ build })}>Start small, build up</Toggle>}
                </div>
              </>
            ))}
            <section class="piece">
              <header><h2>Practice</h2></header>
              <Field label="Key of each chorus" hint={plan.plan === 'stay' ? `A chorus is ${ok ? chorusBars(plan) : 8} bars.` : 'Each chorus gets its own section, so you can loop or skip to a key.'}>
                <Select label="Key of each chorus" value={plan.plan} options={Object.entries(KEY_PLANS).map(([k, v]) => [k, v[0]])} onChange={(v) => set({ plan: v, times: FULL_CYCLE[v] ?? 4 })} />
              </Field>
              <Field label="Choruses"><Stepper label="Choruses" min={1} max={24} value={plan.times} onChange={(v) => set({ times: Math.round(v) })} /></Field>
              <Practice />
            </section>
          </div>
        </div>
      </div>
      <div class="backing-bar">
        <button type="button" class="play-btn" aria-label={on ? 'Pause' : 'Play'} disabled={!ok} onClick={listen}><Icon name={on ? 'pause' : 'play'} size={28} /></button>
        <div class="backing-now" aria-live="off">
          {on ? waiting.value ? <span>Loading sounds…</span> : <><b>{pretty(nowChord.value?.sym ?? '')}</b><span>{section}, bar {nowBar.value.index + 1}</span></> : null}
        </div>
        <IconButton icon="undo" label="Go back to the one before" disabled={!past.length} onClick={() => { const p = past.pop(); if (p) swap(p); }} />
        <button type="button" class="btn main" onClick={() => roll()}><Icon name="dice" />New track</button>
      </div>
    </div>
  );
}
