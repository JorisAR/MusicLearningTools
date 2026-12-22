// Train: short games for your ears, your neck and your timing.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, Seg } from '../ui/bits';
import { Keys, Neck, type Mark } from '../ui/instruments';
import { isBlack } from '../ui/surface';
import { audioCtx, hush, playLine, preview, type LineNote } from '../audio';
import { keyboards, listenToMidi, midiState, onNote } from '../midi';
import { pref } from '../state';
import { isNative } from '../native';
import { EASY_INTERVALS, INTERVALS, MOVES, askChord, askMove, askPhrase, askRhythm, judge, pcsOf, pickOther, playMove, samePhrase, type Judged } from '../games';
import { SHARP_NAMES, pretty } from '@engine/lib/theory.js';

const best = pref<Record<string, number>>('best', {});
const hard = pref<Record<string, boolean>>('trainHard', {});
const onNeck = pref('trainNeck', false);
const nameOf = (midi: number) => pretty(SHARP_NAMES[midi % 12]);
/** The nearest white key that way, so the drawing starts and ends on one. */
const white = (m: number, by: number) => (isBlack(m) ? m + by : m);
const good = (label: string): Mark => ({ color: 'var(--cool)', label });
const wrong = (label: string): Mark => ({ color: 'var(--bad)', label });

const GAMES: { id: string; name: string; about: string; play: () => ComponentChildren }[] = [
  { id: 'neck', name: 'Notes on the neck', about: 'Find a note on one string', play: () => <NeckGame /> },
  { id: 'build', name: 'Build the chord', about: 'Play every note of a chord', play: () => <BuildGame /> },
  { id: 'ear', name: 'Hear the chord', about: 'Major, minor or something else', play: () => <EarGame /> },
  { id: 'interval', name: 'Hear the interval', about: 'How far apart are two notes', play: () => <IntervalGame /> },
  { id: 'move', name: 'Name the chords', about: 'Four chords and their numerals', play: () => <MoveGame /> },
  { id: 'phrase', name: 'Copy the phrase', about: 'Play back what you hear', play: () => <PhraseGame /> },
  { id: 'rhythm', name: 'Tap the rhythm', about: 'Hear a bar, then tap it', play: () => <RhythmGame /> },
];

export function Train() {
  const [id, setId] = useState<string | null>(null);
  const game = GAMES.find((g) => g.id === id);
  useEffect(() => hush, [id]);
  if (!game) return (
    <div class="page"><div class="page-in train-page">
      <h1>Train</h1>
      <div class="games">
        {GAMES.map((g) => {
          const top = Math.max(best.value[g.id] ?? 0, best.value[`${g.id}+`] ?? 0);
          return <button type="button" key={g.id} onClick={() => setId(g.id)}><b>{g.name}</b><span>{g.about}</span><span class="num">{top ? `Best streak ${top}` : 'Not played yet'}</span></button>;
        })}
      </div>
    </div></div>
  );
  return (
    <div class="page"><div class="page-in train-page">
      <div class="songs-head"><h1>{game.name}</h1><button type="button" class="btn" onClick={() => setId(null)}><Icon name="left" size={16} />All games</button></div>
      <div class="train-page" key={game.id}>{game.play()}</div>
    </div></div>
  );
}

function useStreak(id: string) {
  const [streak, setStreak] = useState(0);
  return {
    streak,
    hit: () => { const n = streak + 1; setStreak(n); if (n > (best.value[id] ?? 0)) best.value = { ...best.value, [id]: n }; },
    miss: () => setStreak(0),
    reset: () => setStreak(0),
    line: `Streak ${streak}, best ${best.value[id] ?? 0}`,
  };
}
/** Easy or hard, with a best streak for each. */
function useLevel(id: string) {
  const up = !!hard.value[id];
  return { up, id: up ? `${id}+` : id, set: (x: boolean) => (hard.value = { ...hard.value, [id]: x }) };
}
const Level = ({ level, easy, more, onChange }: { level: { up: boolean; set: (x: boolean) => void }; easy: string; more: string; onChange: (hard: boolean) => void }) =>
  <Seg label="Level" value={level.up ? 'hard' : 'easy'} options={[['easy', easy], ['hard', more]]} onChange={(v) => { level.set(v === 'hard'); onChange(v === 'hard'); }} />;

/** Notes from a MIDI keyboard. */
function useKeyboard(fn: (pitch: number) => void) {
  const now = useRef(fn);
  now.current = fn;
  useEffect(() => {
    if (isNative && midiState.value === 'idle') listenToMidi();
    return onNote(({ pitch, vel }) => { if (vel) now.current(pitch); });
  }, []);
}
const Connect = () => keyboards.value.length ? <span class="hint">{keyboards.value.join(', ')} is connected.</span>
  : midiState.value === 'idle' ? <button type="button" class="btn small" onClick={listenToMidi}>Connect a MIDI keyboard</button> : null;

const STR = ['low E', 'A', 'D', 'G', 'B', 'high E'];
function NeckGame() {
  const s = useStreak('neck');
  const ask = (old?: number) => ({ pc: pickOther([...Array(12).keys()], old), string: Math.floor(Math.random() * 6) });
  const [q, setQ] = useState(() => ask());
  const [answer, setAnswer] = useState<{ string: number; fret: number; ok: boolean } | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const tap = (string: number, fret: number, midi: number) => {
    if (answer) return;
    preview('steel', [midi], 0.8);
    const ok = string === q.string && midi % 12 === q.pc;
    if (ok) s.hit(); else s.miss();
    setAnswer({ string, fret, ok });
    timer.current = window.setTimeout(() => { setAnswer(null); setQ(ask(q.pc)); }, ok ? 650 : 2000);
  };
  return (
    <>
      <p class="train-q" aria-live="polite">Find {pretty(SHARP_NAMES[q.pc])} on the {STR[q.string]} string</p>
      <Neck onTap={tap} mark={(st, f, m) => {
        if (answer && st === answer.string && f === answer.fret) return answer.ok ? good(nameOf(m)) : wrong(nameOf(m));
        if (answer && !answer.ok && st === q.string && m % 12 === q.pc) return good(nameOf(m));
        return null;
      }} />
      <p class="hint num">{s.line}</p>
    </>
  );
}

function BuildGame() {
  const level = useLevel('build');
  const s = useStreak(level.id);
  const [sym, setSym] = useState(() => askChord(level.up));
  const [got, setGot] = useState<string[]>([]); // 'midi' on the keys, 'midi:string' on the neck
  const [bad, setBad] = useState<{ key: string; pc: number } | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const want = pcsOf(sym);
  const pcs = new Set(got.map((k) => parseInt(k) % 12));
  const done = pcs.size === want.length;
  const next = (up = level.up) => { clearTimeout(timer.current); setSym(askChord(up, sym)); setGot([]); setBad(null); };
  const tap = (midi: number, string?: number) => {
    if (done || bad) return;
    const key = string == null ? `${midi}` : `${midi}:${string}`;
    preview(onNeck.value && string != null ? 'steel' : 'piano', [midi], 0.8);
    if (!want.includes(midi % 12)) { s.miss(); setBad({ key, pc: midi % 12 }); return; }
    if (got.includes(key)) return;
    const all = [...got, key];
    setGot(all);
    if (new Set(all.map((k) => parseInt(k) % 12)).size === want.length) {
      s.hit();
      const notes = all.map((k) => parseInt(k)).sort((a, b) => a - b);
      timer.current = window.setTimeout(() => { preview('piano', notes, 1.2); timer.current = window.setTimeout(next, 1300); }, 350);
    }
  };
  useKeyboard((p) => tap(p));
  const mark = (midi: number, string?: number): Mark | null => {
    const key = string == null ? `${midi}` : `${midi}:${string}`;
    if (bad?.key === key) return wrong(nameOf(midi));
    if (got.includes(key)) return good(nameOf(midi));
    return bad && want.includes(midi % 12) ? { ...good(nameOf(midi)), faint: true } : null;
  };
  return (
    <>
      <Level level={level} easy="Triads and sevenths" more="Jazz chords" onChange={(up) => { s.reset(); next(up); }} />
      <p class="train-q" aria-live="polite">{bad ? `${pretty(SHARP_NAMES[bad.pc])} is not in ${pretty(sym)}` : done ? `Yes, that’s ${pretty(sym)}` : `Play the notes of ${pretty(sym)}`}</p>
      <p class="hint">{pcs.size} of {want.length} notes. Any order, any octave.</p>
      {onNeck.value ? <Neck frets={12} onTap={(st, _f, m) => tap(m, st)} mark={(st, _f, m) => mark(m, st)} /> : <Keys from={48} to={67} onTap={(m) => tap(m)} mark={(m) => mark(m)} />}
      <div class="row">
        {bad && <button type="button" class="btn main" onClick={() => next()}>Next chord</button>}
        <Seg label="Play on" value={onNeck.value ? 'neck' : 'keys'} options={[['keys', 'Keys'], ['neck', 'Guitar']]} onChange={(v) => { onNeck.value = v === 'neck'; setGot([]); setBad(null); }} />
        <Connect />
      </div>
      <p class="hint num">{s.line}</p>
    </>
  );
}

/** Listen, then pick one of the answers. */
function Choice({ question, options, right, label, play, playName, onAnswer, onNext, line, compare }: {
  question: string; options: string[]; right: string; label?: (x: string) => string; play: () => void; playName: string; onAnswer: (ok: boolean) => void; onNext: () => void; line: string; compare: (x: string) => void;
}) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [heard, setHeard] = useState(false);
  const show = label ?? ((x: string) => x);
  return (
    <>
      <p class="train-q" aria-live="polite">{answer == null ? question : answer === right ? `Yes: ${show(right)}` : `No, that was ${show(right)}`}</p>
      <div class="row">
        <button type="button" class={`btn ${answer == null ? 'main' : ''}`} onClick={() => { setHeard(true); play(); }}>{heard ? 'Play again' : playName}</button>
        {answer != null && <button type="button" class="btn main" onClick={() => { setAnswer(null); setHeard(true); onNext(); }}>Next</button>}
      </div>
      <div class="answers">
        {options.map((x) => (
          <button type="button" key={x} class={`btn ${answer != null && x === right ? 'right' : answer === x ? 'wrong' : ''}`} disabled={!heard} onClick={() => {
            if (answer != null) return compare(x);
            setAnswer(x);
            onAnswer(x === right);
          }}>{show(x)}</button>
        ))}
      </div>
      <p class="hint num">{line}{answer != null && '. Tap any answer to hear it.'}</p>
    </>
  );
}

const CHORDS: Record<string, number[]> = { Major: [0, 4, 7], Minor: [0, 3, 7], Dominant: [0, 4, 7, 10], 'Major 7': [0, 4, 7, 11], 'Minor 7': [0, 3, 7, 10], Diminished: [0, 3, 6, 9] };
function EarGame() {
  const s = useStreak('ear');
  const names = Object.keys(CHORDS);
  const ask = () => ({ name: pickOther(names), root: 52 + Math.floor(Math.random() * 12) });
  const [q, setQ] = useState(ask);
  const play = (x = q) => preview('piano', CHORDS[x.name].map((i) => x.root + i), 1.6);
  return <Choice question="What kind of chord is this?" options={names} right={q.name} play={() => play()} playName="Play the chord" compare={(name) => play({ ...q, name })}
    onAnswer={(ok) => (ok ? s.hit() : s.miss())} onNext={() => { const x = ask(); setQ(x); play(x); }} line={s.line} />;
}

function IntervalGame() {
  const level = useLevel('interval');
  const s = useStreak(level.id);
  const list = INTERVALS.filter(([, n]) => level.up || EASY_INTERVALS.includes(n));
  const ask = (up: boolean) => ({ name: pickOther(INTERVALS.filter(([, n]) => up || EASY_INTERVALS.includes(n)))[0], root: 55 + Math.floor(Math.random() * 12), down: up && Math.random() < 0.4 });
  const [q, setQ] = useState(() => ask(level.up));
  const play = (x = q) => {
    const by = INTERVALS.find(([n]) => n === x.name)![1] * (x.down ? -1 : 1);
    playLine([{ instrument: 'piano', pitch: x.root, at: 0, dur: 0.6 }, { instrument: 'piano', pitch: x.root + by, at: 0.65, dur: 1.1 }]);
  };
  return (
    <>
      <Level level={level} easy="Common ones" more="All, up and down" onChange={(up) => { s.reset(); setQ(ask(up)); }} />
      <Choice key={level.id} question="How far apart are these notes?" options={list.map(([n]) => n)} right={q.name} play={() => play()} playName="Play the notes" compare={(name) => play({ ...q, name })}
        onAnswer={(ok) => (ok ? s.hit() : s.miss())} onNext={() => { const x = ask(level.up); setQ(x); play(x); }} line={s.line} />
    </>
  );
}

function MoveGame() {
  const s = useStreak('move');
  const [q, setQ] = useState(() => askMove());
  const play = (x = q, move = x.move) => playLine(playMove(move, x.key).flatMap(([low, ...up], i): LineNote[] => [
    { instrument: 'bass', pitch: low, at: i * 0.95, dur: 0.85 }, ...up.map((pitch) => ({ instrument: 'piano', pitch, at: i * 0.95, dur: 0.85 })),
  ]));
  const show = (m: string) => m.split(' ').join(' – ');
  return <Choice question="Which chords are these?" options={q.options} right={q.move} label={show} play={() => play()} playName="Play the chords" compare={(m) => play(q, m)}
    onAnswer={(ok) => (ok ? s.hit() : s.miss())} onNext={() => { const x = askMove(q.move); setQ(x); play(x); }} line={`${s.line}. ${MOVES.length} sets of chords`} />;
}

function PhraseGame() {
  const s = useStreak('phrase');
  const [q, setQ] = useState(() => askPhrase(3));
  const [got, setGot] = useState<number[]>([]);
  const [heard, setHeard] = useState(false);
  const failed = got.length > 0 && !samePhrase(q, got);
  const done = !failed && got.length === q.length;
  const play = (x = q) => { setHeard(true); playLine(x.map((pitch, i) => ({ instrument: 'piano', pitch, at: i * 0.5, dur: i === x.length - 1 ? 1 : 0.45 }))); };
  const next = () => { const x = askPhrase(Math.min(8, 3 + Math.floor(s.streak / 3))); setQ(x); setGot([]); play(x); };
  const tap = (pitch: number) => {
    preview('piano', [pitch], 0.6);
    if (!heard || failed || done) return;
    const all = [...got, pitch];
    setGot(all);
    if (!samePhrase(q, all)) s.miss();
    else if (all.length === q.length) s.hit();
  };
  useKeyboard(tap);
  const by = failed ? 0 : (got[0] ?? q[0]) - q[0];
  return (
    <>
      <p class="train-q" aria-live="polite">{!heard ? 'Listen, then play it back' : failed ? `Not quite: note ${got.length} was ${nameOf(q[got.length - 1])}` : done ? 'Yes, that’s it' : `Play it back: ${got.length} of ${q.length}`}</p>
      <div class="row">
        <button type="button" class={`btn ${!heard ? 'main' : ''}`} onClick={() => play()}>{heard ? 'Play again' : 'Play the phrase'}</button>
        {failed && <button type="button" class="btn" onClick={() => setGot([])}>Try again</button>}
        {(done || failed) && <button type="button" class="btn main" onClick={next}>Next</button>}
      </div>
      <Keys from={white(Math.min(...q) - 3, -1)} to={white(Math.max(...q) + 3, 1)} onTap={tap} mark={(m) => {
        if (failed) return m === got[got.length - 1] ? wrong(nameOf(m)) : m === q[got.length - 1] ? good(nameOf(m)) : null;
        if (got.some((p) => p === m)) return good(nameOf(m));
        return heard && !got.length && m === q[0] + by ? { color: 'var(--accent)', label: nameOf(m) } : null;
      }} />
      <p class="hint">It starts on the marked key. On a MIDI keyboard any octave is fine. Phrases get longer as your streak grows.</p>
      <div class="row"><Connect /></div>
      <p class="hint num">{s.line}</p>
    </>
  );
}

const BPM = 84;
const BEAT = 60 / BPM;
function RhythmGame() {
  const level = useLevel('rhythm');
  const s = useStreak(level.id);
  const [q, setQ] = useState(() => askRhythm(level.up));
  const [phase, setPhase] = useState<'idle' | 'listen' | 'tap' | 'done'>('idle');
  const [result, setResult] = useState<Judged | null>(null);
  const taps = useRef<number[]>([]);
  const start = useRef(0); // when the bar to tap begins, on the clock of the taps
  const timers = useRef<number[]>([]);
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; hush(); };
  useEffect(() => clear, []);
  const streak = useRef(s);
  streak.current = s;

  const go = async (x: number[]) => {
    clear();
    setResult(null);
    setPhase('listen');
    taps.current = [];
    // Four clicks, the rhythm over four more, then four for you.
    const line: LineNote[] = Array.from({ length: 12 }, (_, i) => ({ instrument: 'drums', pitch: 42, at: i * BEAT, dur: 0.1, vel: i % 4 ? 60 : 95 }));
    for (const h of x) line.push({ instrument: 'drums', pitch: 38, at: (4 + h) * BEAT, dur: 0.1, vel: 100 });
    const at = await playLine(line);
    if (at == null) return;
    start.current = performance.now() / 1000 + (at - audioCtx().currentTime) + 8 * BEAT;
    const wait = (sec: number, fn: () => void) => timers.current.push(window.setTimeout(fn, (start.current + sec) * 1000 - performance.now()));
    wait(-0.3, () => setPhase('tap'));
    wait(4 * BEAT + 0.35, () => {
      const r = judge(x.map((h) => h * BEAT), taps.current.map((t) => t - start.current), level.up ? 0.075 : 0.09);
      setResult(r);
      setPhase('done');
      if (r.ok) streak.current.hit(); else streak.current.miss();
    });
  };
  const tap = (time = performance.now()) => { if (phase === 'tap') taps.current.push(time / 1000); };
  useKeyboard(() => tap());
  const now = useRef(tap);
  now.current = tap;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === ' ' && !e.repeat) { e.preventDefault(); now.current(e.timeStamp); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const late = result?.off.filter((x): x is number => x != null) ?? [];
  const spread = late.length ? Math.round((late.reduce((a, x) => a + Math.abs(x), 0) / late.length) * 1000) : 0;
  const missed = result?.off.filter((x) => x == null).length ?? 0;
  return (
    <>
      <Level level={level} easy="Eighth notes" more="Sixteenths" onChange={(up) => { clear(); s.reset(); setQ(askRhythm(up)); setPhase('idle'); setResult(null); }} />
      <p class="train-q" aria-live="polite">{phase === 'idle' ? 'Hear a bar, then tap it back' : phase === 'listen' ? 'Listen…' : phase === 'tap' ? 'Now you' : result?.ok ? 'Yes, in time' : [missed && `${missed} missed`, result?.extra && `${result.extra} too many`].filter(Boolean).join(', ')}</p>
      <div class="beats" aria-hidden="true">
        {[0, 1, 2, 3].map((b) => <i key={b} style={{ left: `${b * 25}%` }} />)}
        {result && q.map((h, i) => <b key={h} class={result.off[i] == null ? 'miss' : ''} style={{ left: `${h * 25}%` }} />)}
        {result && q.map((h, i) => result.off[i] != null && <u key={h} style={{ left: `${(h + result.off[i]! / BEAT) * 25}%` }} />)}
      </div>
      <button type="button" class="tap-pad" disabled={phase === 'idle' || phase === 'done'} onPointerDown={(e) => tap(e.timeStamp)}>Tap here</button>
      <div class="row">
        {phase !== 'done' ? <button type="button" class="btn main" disabled={phase !== 'idle'} onClick={() => go(q)}>Start</button> : <>
          <button type="button" class="btn" onClick={() => go(q)}>Same again</button>
          <button type="button" class="btn main" onClick={() => { const x = askRhythm(level.up); setQ(x); go(x); }}>Next</button>
        </>}
      </div>
      <p class="hint">{result && late.length ? `On average ${spread} ms off. The delay of your headphones is left out.` : 'Tap the pad, the space bar or a MIDI keyboard.'}</p>
      <p class="hint num">{s.line}</p>
    </>
  );
}
