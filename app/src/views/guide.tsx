// Lead guide: the scale over the chord that's playing, and the notes to land on when the next chord comes.
import { useComputed } from '@preact/signals';
import { Seg } from '../ui/bits';
import { Keys, Neck, type Mark } from '../ui/instruments';
import { compiled, nowBar, nowChord, pref, tick } from '../state';
import { chordOf, nextChord } from '../compile';
import { moveChord, moveScale, targets } from '../related';
import { mod12, pretty, spellScale, SCALES } from '@engine/lib/theory.js';
import { noteNameFor } from '@engine/lib/chords.js';

type For = 'guitar' | 'keys' | 'alto' | 'bb';
const FOR: [For, string][] = [['guitar', 'Guitar'], ['keys', 'Keys'], ['alto', 'Alto sax'], ['bb', 'Tenor, trp.']];
/** Semitones from what sounds to what the player reads. */
const SHIFT: Record<For, number> = { guitar: 0, keys: 0, alto: 9, bb: 2 };
const RANGE: Record<For, [number, number]> = { guitar: [0, 0], keys: [48, 84], alto: [58, 89], bb: [58, 89] };
const forWho = pref<For>('guideFor', 'guitar');

const TOKEN: Record<string, string> = { '1': 'root', '3': '3rd', b3: '♭3rd', '4': '4th', '6': '6th', '7': '7th', b7: '♭7th', bb7: '♭♭7th' };

export function GuideLane() {
  const c = compiled.value;
  const now = nowChord.value;
  const bar = nowBar.value;
  const next = nextChord(c, now ? now.end - 1 : bar.tick);
  const beat = 1920 / bar.meter.den;
  const left = useComputed(() => (next ? Math.max(0, Math.ceil((next.tick - tick.value) / beat - 0.001)) : null)).value;
  const who = forWho.value;
  const shift = SHIFT[who];
  const scale = now?.scale ? { root: now.scale.root as string, id: now.scale.scale as string } : { root: bar.key, id: bar.scale };
  const read = moveScale(scale, shift); // what the player reads
  const spelled: Map<number, { name: string }> = spellScale(read.root, read.id);
  const chord = now && chordOf(moveChord(now.sym, shift));
  const nextRead = next && chordOf(moveChord(next.sym, shift));
  const inScale = new Set<number>(spelled.keys());
  const chordPcs = new Set<number>(chord?.tones.map((t: any) => t.pc) ?? []);
  const aim = next ? targets(moveChord(next.sym, shift)) : [];
  const aimPcs = new Set(aim.map((t) => t.pc));
  const soon = left != null && left <= 2;
  /** Each note is spelled the way its chord spells it: the next chord's targets by the next chord. */
  const name = (pc: number) => pretty(nextRead && aimPcs.has(pc) ? noteNameFor(nextRead, pc) : chord && chordPcs.has(pc) ? noteNameFor(chord, pc) : spelled.get(pc)?.name ?? '');
  /** pc as the player reads it. */
  const mark = (pc: number): Mark | null => {
    if (aimPcs.has(pc)) return { label: name(pc), color: 'var(--target)', faint: !soon && !chordPcs.has(pc) };
    if (chordPcs.has(pc)) return { label: name(pc), color: pc === chord.rootPc ? 'var(--accent)' : 'var(--cool)' };
    if (inScale.has(pc)) return { label: name(pc), color: 'var(--dim)', ink: 'var(--bg)', faint: true };
    return null;
  };
  const [lo, hi] = RANGE[who];
  return (
    <div class="lane guide">
      <div class="guide-head">
        <Seg label="Show for" value={who} options={FOR} onChange={(v) => (forWho.value = v)} />
        {shift > 0 && <span class="hint">Written notes, as you read them{who === 'bb' ? ' on tenor sax, trumpet or clarinet' : ''}</span>}
      </div>
      <p class="guide-line">
        {now ? <>Over <b>{pretty(chord ? chord.symbol : now.sym)}</b>: {pretty(read.root)} {SCALES[read.id].name.toLowerCase()}</> : <>{pretty(read.root)} {SCALES[read.id].name.toLowerCase()}</>}
        {next && nextRead && aim.length > 0 && (
          <span class={`guide-next ${soon ? 'soon' : ''}`}>
            {' · '}{left === 0 ? 'Now' : `In ${left} ${left === 1 ? 'beat' : 'beats'}`} <b>{pretty(nextRead.symbol)}</b>: land on {aim.map((t, i) => <span key={t.pc}>{i ? ' or ' : ''}<b>{name(t.pc)}</b> ({TOKEN[t.token] ?? t.token})</span>)}
          </span>
        )}
      </p>
      <div class="guide-board">
        {who === 'guitar'
          ? <Neck mark={(_s, _f, m) => mark(mod12(m))} />
          : <Keys from={lo} to={hi} mark={(m) => mark(mod12(m))} />}
      </div>
      <p class="hint guide-key"><i style={{ background: 'var(--accent)' }} />root <i style={{ background: 'var(--cool)' }} />chord notes <i style={{ background: 'var(--dim)', opacity: 0.5 }} />scale <i style={{ background: 'var(--target)' }} />land on these next</p>
    </div>
  );
}
