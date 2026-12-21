import { describe, it, expect } from 'vitest';
import { keysWith, moveChord, moveScale, relatedChords, relatedScales, sameNotes } from '../src/related';
import { chordOf } from '../src/compile';
import { SCALES, KEYS } from '@engine/lib/theory.js';

const rel = (root: string, id: string, kind: string) => { const r = relatedScales({ root, id }).find((x) => x.label.startsWith(kind)); return r && `${r.label.split(' ')[1]}: ${r.to.root} ${r.to.id}`; };
describe('related scales', () => {
  it('finds relatives and parallels', () => {
    expect(rel('C', 'major', 'Relative')).toBe('minor: A minor');
    expect(rel('A', 'minorPentatonic', 'Relative')).toBe('major: C majorPentatonic');
    expect(rel('D', 'dorian', 'Relative')).toBe('major: C major');
    expect(rel('E', 'major', 'Relative')).toBe('minor: C# minor');
    expect(rel('A', 'harmonicMinor', 'Relative')).toBe('major: C major');
    expect(rel('A', 'major', 'Parallel')).toBe('minor: A minor');
    expect(sameNotes({ root: 'C', id: 'major' }).map((x) => x.root + x.id)).toContain('Ddorian');
    expect(sameNotes({ root: 'C', id: 'major' })).toHaveLength(6);
  });
  it('never breaks, in any key or scale', () => {
    for (const root of KEYS) for (const id of Object.keys(SCALES)) {
      for (const x of [...sameNotes({ root, id }), ...relatedScales({ root, id }).map((r) => r.to)]) expect(SCALES).toHaveProperty(x.id);
      expect(moveScale(moveScale({ root, id }, 5), -5).id).toBe(id);
    }
  });
});
describe('related chords', () => {
  const to = (sym: string, label: string) => relatedChords(sym).find((x) => x.label === label)?.to;
  it('transposes and relates', () => {
    expect(moveChord('Cmaj9', 9)).toBe('Amaj9');
    expect(moveChord('C/E', 2)).toBe('D/F#');
    expect(moveChord('Cm7', 1)).toBe('C#m7');
    expect(moveChord('Abm', 0)).toBe('Abm');
    expect(moveScale({ root: 'Ab', id: 'dorian' }, 12).root).toBe('Ab');
    expect(to('Cmaj7', 'Relative minor')).toBe('Am7');
    expect(to('F#m', 'Relative major')).toBe('A');
    expect(to('G7', 'Tritone substitute')).toBe('Db7');
    expect(to('G7', 'Leads to')).toBe('Cmaj7');
    expect(keysWith('Dm7').map((k) => k.key + k.degree)).toEqual(['Cii', 'Fvi', 'Bbiii']);
    for (const s of ['C', 'Bm', 'Ebmaj9', 'A6', 'F#m9', 'E7#9', 'Dadd9', 'Gm(add9)', 'Bb13']) for (const r of relatedChords(s)) expect(chordOf(r.to), r.to).toBeTruthy();
  });
});

import { targets } from '../src/related';
describe('lead guide', () => {
  it('aims for the notes that define the next chord', () => {
    const t = (s: string) => targets(s).map((x) => x.token).sort().join(' ');
    expect(t('G7')).toBe('3 b7');
    expect(t('Dm7')).toBe('b3 b7');
    expect(t('Cmaj7')).toBe('3 7');
    expect(t('C')).toBe('1 3');
    expect(t('Am')).toBe('1 b3');
    expect(t('C6')).toBe('3 6');
    expect(t('nonsense')).toEqual('');
  });
});
