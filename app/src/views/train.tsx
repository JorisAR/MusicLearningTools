// Train: short games. The first two; more to come.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Seg } from '../ui/bits';
import { Neck } from '../ui/instruments';
import { preview } from '../audio';
import { pref } from '../state';
import { SHARP_NAMES, pretty } from '@engine/lib/theory.js';

const best = pref<Record<string, number>>('best', {});
const pickFrom = <T,>(list: T[], not?: T): T => { const l = list.filter((x) => x !== not); return l[Math.floor(Math.random() * l.length)]; };

export function Train() {
  const [game, setGame] = useState<'neck' | 'ear'>('neck');
  return (
    <div class="page"><div class="page-in train-page">
      <div class="songs-head"><h1>Train</h1><Seg label="Game" value={game} options={[['neck', 'Notes on the neck'], ['ear', 'Hear the chord']]} onChange={setGame} /></div>
      {game === 'neck' ? <NeckGame /> : <EarGame />}
    </div></div>
  );
}

function useStreak(id: string) {
  const [streak, setStreak] = useState(0);
  return {
    streak,
    hit: () => { const n = streak + 1; setStreak(n); if (n > (best.value[id] ?? 0)) best.value = { ...best.value, [id]: n }; },
    miss: () => setStreak(0),
    line: `Streak ${streak}, best ${best.value[id] ?? 0}`,
  };
}

const STR = ['low E', 'A', 'D', 'G', 'B', 'high E'];
function NeckGame() {
  const s = useStreak('neck');
  const ask = (old?: number) => ({ pc: pickFrom([...Array(12).keys()], old), string: Math.floor(Math.random() * 6) });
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
        if (answer && st === answer.string && f === answer.fret) return { color: answer.ok ? 'var(--cool)' : 'var(--bad)', label: pretty(SHARP_NAMES[m % 12]) };
        if (answer && !answer.ok && st === q.string && m % 12 === q.pc) return { color: 'var(--cool)', label: pretty(SHARP_NAMES[q.pc]) };
        return null;
      }} />
      <p class="hint num">{s.line}</p>
    </>
  );
}

const CHORDS: Record<string, number[]> = { Major: [0, 4, 7], Minor: [0, 3, 7], Dominant: [0, 4, 7, 10], 'Major 7': [0, 4, 7, 11], 'Minor 7': [0, 3, 7, 10], Diminished: [0, 3, 6, 9] };
function EarGame() {
  const s = useStreak('ear');
  const names = Object.keys(CHORDS);
  const [q, setQ] = useState(() => ({ name: pickFrom(names), root: 52 + Math.floor(Math.random() * 12) }));
  const [answer, setAnswer] = useState<string | null>(null);
  const play = (x = q) => preview('piano', CHORDS[x.name].map((i) => x.root + i), 1.6);
  const next = () => { const x = { name: pickFrom(names), root: 52 + Math.floor(Math.random() * 12) }; setQ(x); setAnswer(null); play(x); };
  return (
    <>
      <p class="train-q" aria-live="polite">{answer == null ? 'What kind of chord is this?' : answer === q.name ? `Yes, ${q.name.toLowerCase()}` : `No, that was ${q.name.toLowerCase()}`}</p>
      <div class="row"><button type="button" class="btn main" onClick={() => play()}>Play the chord</button>{answer != null && <button type="button" class="btn" onClick={next}>Next</button>}</div>
      <div class="row">
        {names.map((n) => <button type="button" key={n} class="btn" disabled={answer != null && n !== q.name && n !== answer} onClick={() => { if (answer != null) return play({ ...q, name: n }); setAnswer(n); if (n === q.name) s.hit(); else s.miss(); }}>{n}</button>)}
      </div>
      <p class="hint num">{s.line}{answer != null && answer !== q.name && '. Tap both names to compare them.'}</p>
    </>
  );
}
